import * as THREE from 'three';
import { CFG, mod, lerp, clamp, smoothstep } from './config.js';
import { glowTexture, roadTexture, moonTexture } from './util.js';

/* ------------------------------------------------------------------ *
 *  天空
 * ------------------------------------------------------------------ */
const SKY_VERT = /* glsl */`
varying vec3 vDir;
void main(){
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const SKY_FRAG = /* glsl */`
precision highp float;
uniform vec3 uTop, uMid, uHorizon, uGlow, uSunDir;
uniform float uNight, uTime, uWind;
varying vec3 vDir;

float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p){
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++){ v += a * noise(p); p *= 2.03; a *= 0.5; }
  return v;
}

void main(){
  vec3 d = normalize(vDir);
  float h = clamp(d.y, 0.0, 1.0);
  float t = pow(h, 0.62);
  vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.34, t));
  col = mix(col, uTop, smoothstep(0.16, 1.0, t));

  // 太阳/月亮方向的大气光晕
  float sd = max(dot(d, uSunDir), 0.0);
  col += uGlow * (pow(sd, 6.0) * 0.45 + pow(sd, 120.0) * 1.6);

  // 层云
  vec2 cp = vec2(atan(d.z, d.x) * 2.1 + uTime * 0.006 * uWind, d.y * 6.5);
  float cl = fbm(cp * 1.0);
  float band = smoothstep(0.015, 0.13, d.y) * (1.0 - smoothstep(0.34, 0.9, d.y));
  float cloud = smoothstep(0.54, 0.80, cl) * band;
  vec3 cc = mix(uHorizon * 1.25, uGlow, 0.42);
  col = mix(col, cc, cloud * (0.5 + 0.22 * uNight));

  // 地平线下压暗
  col = mix(col, uHorizon * 0.62, smoothstep(0.0, -0.16, d.y));
  gl_FragColor = vec4(col, 1.0);
}`;

const STAR_VERT = /* glsl */`
attribute float aSize;
attribute float aPhase;
uniform float uTime;
uniform float uOpacity;
varying float vA;
void main(){
  vA = uOpacity * (0.5 + 0.5 * sin(uTime * 1.7 + aPhase * 6.2831));
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * (900.0 / max(-mv.z, 1.0));
  gl_Position = projectionMatrix * mv;
}`;

const STAR_FRAG = /* glsl */`
precision highp float;
varying float vA;
void main(){
  float d = length(gl_PointCoord - vec2(0.5));
  float a = smoothstep(0.5, 0.02, d);
  a *= a;
  gl_FragColor = vec4(vec3(1.0, 0.97, 0.92), a * vA);
}`;

const OCEAN_VERT = /* glsl */`
precision highp float;
uniform float uTime;
varying vec3 vWorld;
varying vec3 vNrm;
varying float vH;

void waveAdd(vec2 p, vec2 dir, float k, float amp, float spd, float t,
             inout float h, inout float dx, inout float dz){
  float ph = dot(p, dir) * k + t * spd;
  h  += amp * sin(ph);
  float c = amp * cos(ph) * k;
  dx += c * dir.x;
  dz += c * dir.y;
}

void main(){
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vec2 p = wp.xz;
  float t = uTime;
  float h = 0.0, dx = 0.0, dz = 0.0;

  waveAdd(p, normalize(vec2( 0.86, 0.52)), 0.085, 0.95, 0.62, t, h, dx, dz);
  waveAdd(p, normalize(vec2( 0.42,-0.90)), 0.135, 0.55, 0.85, t, h, dx, dz);
  waveAdd(p, normalize(vec2(-0.70, 0.72)), 0.240, 0.24, 1.15, t, h, dx, dz);
  waveAdd(p, normalize(vec2( 0.20, 0.98)), 0.520, 0.10, 1.70, t, h, dx, dz);

  // 近岸涌浪更陡
  float nearShore = smoothstep(-150.0, -34.0, p.x);
  h *= 1.0 + nearShore * 0.45;

  wp.y += h;
  vWorld = wp.xyz;
  vH = h;
  vNrm = normalize(vec3(-dx, 1.0, -dz));
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const OCEAN_FRAG = /* glsl */`
precision highp float;
uniform vec3 uDeep, uShallow, uFoam, uFog, uHorizon, uSunColor, uMoonColor;
uniform vec3 uSunDir, uMoonDir;
uniform float uTime, uNight;
varying vec3 vWorld;
varying vec3 vNrm;
varying float vH;

float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}

void main(){
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 N = normalize(vNrm);

  // 细碎波纹
  float r1 = sin(vWorld.x * 1.9 + uTime * 1.7) + sin(vWorld.z * 2.6 - uTime * 1.25);
  float r2 = sin(vWorld.x * 4.3 - uTime * 2.4) * sin(vWorld.z * 3.7 + uTime * 1.9);
  N = normalize(N + vec3(r1 * 0.045, 0.0, r2 * 0.05));

  float fres = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 3.2);
  float shallow = smoothstep(-165.0, -33.0, vWorld.x);
  vec3 base = mix(uDeep, uShallow, shallow * 0.9 + clamp(vH, 0.0, 1.0) * 0.18);
  vec3 col = base;
  col = mix(col, uFog * 1.35, fres * 0.6);

  // 落日/月光镜面
  vec3 Hs = normalize(normalize(uSunDir) + V);
  float spec = pow(max(dot(N, Hs), 0.0), 110.0);
  col += uSunColor * spec * 3.0 * (1.0 - uNight);

  vec3 Hm = normalize(normalize(uMoonDir) + V);
  float mspec = pow(max(dot(N, Hm), 0.0), 70.0);
  float glit = 0.5 + 0.5 * sin(vWorld.z * 2.6 + vWorld.x * 0.7 + uTime * 2.6
              + noise(vWorld.xz * 0.45) * 9.0);
  col += uMoonColor * mspec * 3.4 * uNight * glit;

  // 岸边碎浪
  float shore = smoothstep(-52.0, -30.5, vWorld.x);
  float band = 0.5 + 0.5 * sin(vWorld.x * 0.95 - uTime * 1.5 + noise(vWorld.xz * 0.12) * 5.0);
  float breakers = smoothstep(0.42, 0.95, band * 0.75 + noise(vWorld.xz * 0.7 + uTime * 0.25) * 0.55);
  float foam = shore * breakers;
  // 浪尖白沫
  foam += smoothstep(0.55, 0.95, vH) * 0.55 * (0.35 + 0.65 * noise(vWorld.xz * 0.5 + uTime * 0.4));
  foam = clamp(foam, 0.0, 1.0) * (0.62 + 0.38 * (1.0 - uNight * 0.4));
  col = mix(col, uFoam, foam * 0.88);

  // 远处融进雾
  float d = length(cameraPosition - vWorld);
  float fogF = 1.0 - exp(-pow(d * 0.0021, 2.1));
  vec3 farCol = mix(uFog, uHorizon, 0.82);
  col = mix(col, farCol, clamp(fogF, 0.0, 0.94));

  gl_FragColor = vec4(col, 1.0);
}`;

/* ------------------------------------------------------------------ *
 *  世界
 * ------------------------------------------------------------------ */
export function createWorld(scene, renderer) {
  const group = new THREE.Group();
  scene.add(group);

  const C = hex => new THREE.Color(hex);
  const PAL = {
    dusk: {
      top: C('#0c1428'), mid: C('#39406e'), horizon: C('#ff8a4a'), glow: C('#ffb070'),
      fog: C('#2b3552'), deep: C('#0a2334'), shallow: C('#1d5e6d'), foam: C('#ffe8d6'),
      sun: C('#ffc08a'), moon: C('#b9d3ff'), hemi: C('#ffb98a'), ground: C('#2a2119'),
    },
    night: {
      top: C('#01030a'), mid: C('#061020'), horizon: C('#0b2138'), glow: C('#9dbdff'),
      fog: C('#04080f'), deep: C('#010914'), shallow: C('#082634'), foam: C('#c8dffa'),
      sun: C('#6f8fc4'), moon: C('#cfe2ff'), hemi: C('#243a63'), ground: C('#0a0d12'),
    },
  };
  const mix = (a, b, t) => a.clone().lerp(b, t);
  const cur = {}; // 当前插值后的配色

  /* ---------- 天空 ---------- */
  const skyUniforms = {
    uTop: { value: PAL.dusk.top.clone() },
    uMid: { value: PAL.dusk.mid.clone() },
    uHorizon: { value: PAL.dusk.horizon.clone() },
    uGlow: { value: PAL.dusk.glow.clone() },
    uSunDir: { value: new THREE.Vector3(-0.6, 0.1, -0.4) },
    uNight: { value: 0 },
    uTime: { value: 0 },
    uWind: { value: 1 },
  };
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(1500, 32, 24),
    new THREE.ShaderMaterial({
      uniforms: skyUniforms, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG,
      side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
    })
  );
  sky.renderOrder = -10;
  group.add(sky);

  /* ---------- 星空 ---------- */
  const STAR_N = 1800;
  const sPos = new Float32Array(STAR_N * 3);
  const sSize = new Float32Array(STAR_N);
  const sPhase = new Float32Array(STAR_N);
  for (let i = 0; i < STAR_N; i++) {
    const u = Math.random(), v = Math.random() * 0.92 + 0.02;
    const theta = u * Math.PI * 2;
    const phi = Math.acos(v);
    const r = 1200;
    sPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    sPos[i * 3 + 1] = r * Math.cos(phi);
    sPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    sSize[i] = Math.random() ** 2.2 * 5.0 + 1.0;
    sPhase[i] = Math.random();
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
  starGeo.setAttribute('aSize', new THREE.BufferAttribute(sSize, 1));
  starGeo.setAttribute('aPhase', new THREE.BufferAttribute(sPhase, 1));
  const starMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uOpacity: { value: 0 } },
    vertexShader: STAR_VERT, fragmentShader: STAR_FRAG,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
  });
  const stars = new THREE.Points(starGeo, starMat);
  stars.frustumCulled = false;
  group.add(stars);

  /* ---------- 太阳 / 月亮 ---------- */
  const glowTex = glowTexture();
  const sunDir = new THREE.Vector3(-0.6, 0.12, -0.38).normalize();
  const moonDir = new THREE.Vector3(0.55, 0.3, -0.62).normalize();

  const sunGlow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTex, color: 0xffb070, transparent: true, opacity: 0.9,
    blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, fog: false,
  }));
  sunGlow.scale.setScalar(430);
  sunGlow.position.copy(sunDir).multiplyScalar(1120);
  group.add(sunGlow);

  const sunDisc = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTex, color: 0xfff0d0, transparent: true, opacity: 0.85,
    blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, fog: false,
  }));
  sunDisc.scale.setScalar(78);
  sunDisc.position.copy(sunDir).multiplyScalar(1100);
  group.add(sunDisc);

  const moonGlow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTex, color: 0x9dbdff, transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, fog: false,
  }));
  moonGlow.scale.setScalar(250);
  group.add(moonGlow);

  const moon = new THREE.Mesh(
    new THREE.SphereGeometry(38, 28, 20),
    new THREE.MeshBasicMaterial({ color: 0xf7faff, fog: false })
  );
  moon.position.copy(moonDir).multiplyScalar(1000);
  group.add(moon);

  /* ---------- 灯光 ---------- */
  const hemi = new THREE.HemisphereLight(0xffb98a, 0x223044, 0.75);
  scene.add(hemi);

  const sunLight = new THREE.DirectionalLight(0xffc08a, 2.4);
  sunLight.position.copy(sunDir).multiplyScalar(70);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(1024, 1024);
  const sc = sunLight.shadow.camera;
  sc.left = -16; sc.right = 16; sc.top = 16; sc.bottom = -16; sc.near = 1; sc.far = 180;
  sunLight.shadow.bias = -0.0008;
  scene.add(sunLight);
  scene.add(sunLight.target);

  const moonLight = new THREE.DirectionalLight(0xa8c6ff, 0);
  moonLight.position.copy(moonDir).multiplyScalar(70);
  scene.add(moonLight);
  scene.add(moonLight.target);

  const fill = new THREE.DirectionalLight(0x88aaff, 0.25);
  fill.position.set(4, 6, 8);
  scene.add(fill);

  scene.fog = new THREE.FogExp2(PAL.dusk.fog.clone(), 0.0038);

  /* ---------- 海面 ---------- */
  const oceanUniforms = {
    uTime: { value: 0 },
    uNight: { value: 0 },
    uSunDir: { value: sunDir.clone() },
    uMoonDir: { value: moonDir.clone() },
    uDeep: { value: PAL.dusk.deep.clone() },
    uShallow: { value: PAL.dusk.shallow.clone() },
    uFoam: { value: PAL.dusk.foam.clone() },
    uFog: { value: PAL.dusk.fog.clone() },
    uHorizon: { value: PAL.dusk.horizon.clone() },
    uSunColor: { value: PAL.dusk.sun.clone() },
    uMoonColor: { value: PAL.dusk.moon.clone() },
  };
  const oceanGeo = new THREE.PlaneGeometry(640, 1500, 120, 180);
  const ocean = new THREE.Mesh(oceanGeo, new THREE.ShaderMaterial({
    uniforms: oceanUniforms, vertexShader: OCEAN_VERT, fragmentShader: OCEAN_FRAG,
  }));
  ocean.rotation.x = -Math.PI / 2;
  ocean.position.set(CFG.shoreX - 320, CFG.seaY, -450);
  group.add(ocean);

  /* ---------- 沙滩 ---------- */
  const beachGeo = new THREE.PlaneGeometry(24, 1500, 24, 40);
  beachGeo.rotateX(-Math.PI / 2);
  {
    const pos = beachGeo.attributes.position;
    const cols = [];
    const cDry = C('#6b5b46'), cWet = C('#2e3138'), cDark = C('#1b1d24');
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);           // -12 .. 12  → 世界 -30 .. -6
      const t = (x + 12) / 24;
      pos.setY(i, -1.22 + t * 1.24 + Math.sin(t * 9) * 0.05);
      const c = t < 0.16 ? cWet : (t < 0.5 ? cWet.clone().lerp(cDry, (t - 0.16) / 0.34) : cDry.clone().lerp(cDark, (t - 0.5) / 0.5));
      cols.push(c.r, c.g, c.b);
    }
    beachGeo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    beachGeo.computeVertexNormals();
  }
  const beach = new THREE.Mesh(beachGeo, new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.95, metalness: 0,
  }));
  beach.position.set(CFG.shoreX + 12, 0, -450);
  beach.receiveShadow = true;
  group.add(beach);

  /* ---------- 陆地 / 悬崖 ---------- */
  const land = new THREE.Mesh(
    new THREE.PlaneGeometry(320, 1500, 1, 1),
    new THREE.MeshStandardMaterial({ color: 0x1b2119, roughness: 1 })
  );
  land.rotation.x = -Math.PI / 2;
  land.position.set(6 + 160, 0.02, -450);
  group.add(land);

  const cliffMat = new THREE.MeshStandardMaterial({ color: 0x1d2026, roughness: 0.95, metalness: 0.05 });
  // 斜坡 + 台地(海岸内侧的土坡)
  const slopeGeo = new THREE.PlaneGeometry(36, 1500, 6, 1);
  slopeGeo.rotateX(-Math.PI / 2);
  {
    const pos = slopeGeo.attributes.position;
    const cols = [];
    const c0 = C('#2a2a24'), c1 = C('#14161b');
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const t = (x + 18) / 36;
      pos.setY(i, t * 7 + Math.sin(t * 5) * 0.4);
      const c = c0.clone().lerp(c1, t);
      cols.push(c.r, c.g, c.b);
    }
    slopeGeo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    slopeGeo.computeVertexNormals();
  }
  const slope = new THREE.Mesh(slopeGeo, new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 1, flatShading: true,
  }));
  slope.position.set(30, 0.05, -450);
  group.add(slope);

  const plateau = new THREE.Mesh(
    new THREE.PlaneGeometry(400, 1500),
    new THREE.MeshStandardMaterial({ color: 0x14161b, roughness: 1 })
  );
  plateau.rotation.x = -Math.PI / 2;
  plateau.position.set(248, 7, -450);
  group.add(plateau);

  // 崖顶随机岩峰剪影(循环)
  const peakGeo = new THREE.ConeGeometry(1, 1, 5, 1);
  const peaks = [];
  for (let i = 0; i < 18; i++) {
    const m = new THREE.Mesh(peakGeo, cliffMat);
    const h = 8 + Math.random() * 22;
    m.scale.set(22 + Math.random() * 34, h, 26 + Math.random() * 30);
    m.position.set(78 + Math.random() * 70, 7 + h * 0.42, 0);
    m.rotation.y = Math.random() * Math.PI;
    m.rotation.z = (Math.random() - 0.5) * 0.2;
    m.userData.base = -(Math.random() * 560);
    peaks.push(m);
    group.add(m);
  }

  /* ---------- 公路 ---------- */
  const roadTex = roadTexture();
  roadTex.repeat.set(1, 190);
  const road = new THREE.Mesh(
    new THREE.PlaneGeometry(CFG.roadHalf * 2, 1500, 1, 1),
    new THREE.MeshStandardMaterial({ map: roadTex, roughness: 0.82, metalness: 0.04 })
  );
  road.rotation.x = -Math.PI / 2;
  road.position.set(0, 0.012, -450);
  road.receiveShadow = true;
  group.add(road);

  // 路肩碎石
  const shoulderMat = new THREE.MeshStandardMaterial({ color: 0x2f3238, roughness: 1 });
  [-1, 1].forEach(s => {
    const sh = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1500), shoulderMat);
    sh.rotation.x = -Math.PI / 2;
    sh.position.set(s * (CFG.roadHalf + 1.2), 0.008, -450);
    group.add(sh);
  });

  /* ---------- 护栏 ---------- */
  const railMat = new THREE.MeshStandardMaterial({ color: 0x9aa3ad, roughness: 0.42, metalness: 0.8 });
  [0.82, 0.56].forEach(y => {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.13, 1500), railMat);
    rail.position.set(-6.55, y, -450);
    group.add(rail);
  });
  const postGeo = new THREE.BoxGeometry(0.09, 0.9, 0.09);
  const posts = [];
  const POST_N = 48, POST_SPAN = 576;
  for (let i = 0; i < POST_N; i++) {
    const p = new THREE.Mesh(postGeo, railMat);
    p.position.set(-6.55, 0.45, 0);
    p.userData.base = (i / POST_N) * POST_SPAN;
    posts.push(p);
    group.add(p);
  }

  /* ---------- 路灯 ---------- */
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x3a3f47, roughness: 0.6, metalness: 0.6 });
  const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffd9a0, fog: false });
  const lamps = [];
  const lampGlows = [];
  const LAMP_N = 8, LAMP_SPAN = 560;
  for (let i = 0; i < LAMP_N; i++) {
    const g = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 5.4, 8), poleMat);
    pole.position.y = 2.7;
    g.add(pole);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.5, 6), poleMat);
    arm.position.set(-0.72, 5.38, 0);
    arm.rotation.z = Math.PI / 2 - 0.22;
    g.add(arm);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), bulbMat);
    bulb.position.set(-1.4, 5.2, 0);
    g.add(bulb);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex, color: 0xffc98a, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    }));
    glow.scale.setScalar(6.5);
    glow.position.set(-1.4, 5.2, 0);
    g.add(glow);
    g.position.set(7.0, 0, 0);
    g.userData.base = (i / LAMP_N) * LAMP_SPAN;
    lamps.push(g);
    lampGlows.push(glow);
    group.add(g);
  }

  /* ---------- 棕榈树 ---------- */
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x3b3228, roughness: 1 });
  const leafMat = new THREE.MeshStandardMaterial({
    color: 0x24462f, roughness: 0.9, side: THREE.DoubleSide, flatShading: true,
  });
  const leafGeo = (() => {
    const s = new THREE.Shape();
    s.moveTo(0, 0);
    s.quadraticCurveTo(1.1, 0.30, 2.4, 0.02);
    s.quadraticCurveTo(1.1, -0.30, 0, 0);
    return new THREE.ShapeGeometry(s, 10);
  })();
  function makePalm() {
    const g = new THREE.Group();
    const h = 4.6 + Math.random() * 2.6;
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.19, h, 7), trunkMat);
    trunk.position.y = h / 2;
    trunk.rotation.z = (Math.random() - 0.5) * 0.22;
    g.add(trunk);
    for (let i = 0; i < 7; i++) {
      const leaf = new THREE.Mesh(leafGeo, leafMat);
      leaf.position.set(0, h, 0);
      leaf.rotation.y = (i / 7) * Math.PI * 2 + Math.random() * 0.4;
      leaf.rotation.z = -0.28 - Math.random() * 0.4;
      leaf.scale.setScalar(0.85 + Math.random() * 0.4);
      g.add(leaf);
    }
    return g;
  }
  const palms = [];
  for (let i = 0; i < 9; i++) {
    const p = makePalm();
    p.position.set(-9.5 - Math.random() * 5, 0, 0);
    p.rotation.y = Math.random() * Math.PI;
    p.userData.base = -(i / 9) * 720;
    palms.push(p);
    group.add(p);
  }

  /* ---------- 礁石 ---------- */
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x2a2c33, roughness: 1, flatShading: true });
  const rockGeo = new THREE.IcosahedronGeometry(1, 0);
  const rocks = [];
  for (let i = 0; i < 22; i++) {
    const r = new THREE.Mesh(rockGeo, rockMat);
    const s = 0.6 + Math.random() * 2.2;
    r.scale.set(s, s * (0.5 + Math.random() * 0.4), s * (0.7 + Math.random() * 0.6));
    r.position.set(-19 - Math.random() * 10, -1.0 + Math.random() * 0.35, 0);
    r.rotation.set(Math.random(), Math.random() * 6, Math.random());
    r.userData.base = -(i / 22) * 620;
    rocks.push(r);
    group.add(r);
  }

  /* ---------- 状态 ---------- */
  const api = {
    group, sky, ocean, sunDir, moonDir, sunLight, moonLight, hemi,
    night: 0,
    update(dt, t, st) { updateWorld(dt, t, st); },
    setQuality(q) {
      sunLight.castShadow = q >= 3;
    },
  };

  function updateWorld(dt, t, st) {
    const k = st.night;            // 0 黄昏 → 1 深夜
    api.night = k;
    const d = st.distance;

    /* --- 配色插值 --- */
    cur.top = mix(PAL.dusk.top, PAL.night.top, k);
    cur.mid = mix(PAL.dusk.mid, PAL.night.mid, k);
    cur.horizon = mix(PAL.dusk.horizon, PAL.night.horizon, k);
    cur.glow = mix(PAL.dusk.glow, PAL.night.glow, k);
    cur.fog = mix(PAL.dusk.fog, PAL.night.fog, k);

    /* --- 日月位置 --- */
    const sunH = lerp(0.14, -0.42, smoothstep(0.0, 0.72, k));
    sunDir.set(-0.62, sunH, -0.40).normalize();
    const moonH = lerp(-0.06, 0.30, smoothstep(0.15, 1.0, k));
    moonDir.set(-0.34, moonH, -0.78).normalize();

    skyUniforms.uTop.value.copy(cur.top);
    skyUniforms.uMid.value.copy(cur.mid);
    skyUniforms.uHorizon.value.copy(cur.horizon);
    skyUniforms.uGlow.value.copy(cur.glow);
    skyUniforms.uSunDir.value.copy(k < 0.75 ? sunDir : moonDir);
    skyUniforms.uNight.value = k;
    skyUniforms.uTime.value = t;

    sunGlow.position.copy(sunDir).multiplyScalar(1120);
    sunDisc.position.copy(sunDir).multiplyScalar(1100);
    sunGlow.material.opacity = 0.55 * (1 - smoothstep(0.55, 0.95, k));
    sunDisc.material.opacity = 0.9 * (1 - smoothstep(0.62, 0.98, k));

    moon.position.copy(moonDir).multiplyScalar(1000);
    moonGlow.position.copy(moonDir).multiplyScalar(990);
    const moonVis = smoothstep(0.15, 0.7, k);
    moon.material.opacity = moonVis;
    moon.material.transparent = true;
    moonGlow.material.opacity = 0.55 * moonVis;
    moon.visible = moonVis > 0.02;

    /* --- 灯光 --- */
    sunLight.position.copy(sunDir).multiplyScalar(70);
    sunLight.intensity = Math.pow(Math.max(0, 1 - k * 1.15), 1.5) * 2.6;
    sunLight.color.copy(PAL.dusk.sun).lerp(new THREE.Color('#ff7a3d'), smoothstep(0.1, 0.55, k) * 0.7);
    moonLight.position.copy(moonDir).multiplyScalar(70);
    moonLight.intensity = moonVis * 2.3;
    hemi.intensity = lerp(0.85, 0.56, k);
    hemi.color.copy(mix(PAL.dusk.hemi, PAL.night.hemi, k));
    hemi.groundColor.copy(mix(PAL.dusk.ground, PAL.night.ground, k));
    fill.intensity = lerp(0.34, 0.5, k);

    scene.fog.color.copy(cur.fog);
    scene.fog.density = lerp(0.0034, 0.0052, k);
    renderer.toneMappingExposure = lerp(1.06, 1.02, k);

    /* --- 星空 --- */
    starMat.uniforms.uTime.value = t;
    starMat.uniforms.uOpacity.value = smoothstep(0.28, 0.85, k) * 0.95;

    /* --- 海 --- */
    oceanUniforms.uTime.value = t;
    oceanUniforms.uNight.value = k;
    oceanUniforms.uSunDir.value.copy(sunDir);
    oceanUniforms.uMoonDir.value.copy(moonDir);
    oceanUniforms.uDeep.value.copy(mix(PAL.dusk.deep, PAL.night.deep, k));
    oceanUniforms.uShallow.value.copy(mix(PAL.dusk.shallow, PAL.night.shallow, k));
    oceanUniforms.uFoam.value.copy(mix(PAL.dusk.foam, PAL.night.foam, k));
    oceanUniforms.uFog.value.copy(cur.fog);
    oceanUniforms.uHorizon.value.copy(cur.horizon);
    oceanUniforms.uSunColor.value.copy(PAL.dusk.sun);
    oceanUniforms.uMoonColor.value.copy(PAL.night.moon);

    /* --- 路面滚动 --- */
    roadTex.offset.y = mod(d / 8, 1);

    /* --- 循环道具 --- */
    const span = POST_SPAN;
    for (const p of posts) {
      p.position.z = mod(p.userData.base + d, span) - span + 40;
    }
    for (const l of lamps) {
      l.position.z = mod(l.userData.base + d, LAMP_SPAN) - LAMP_SPAN + 40;
    }
    for (const p of palms) {
      p.position.z = mod(p.userData.base + d, 720) - 720 + 40;
    }
    for (const r of rocks) {
      r.position.z = mod(r.userData.base + d, 620) - 620 + 40;
    }
    for (const p of peaks) {
      p.position.z = mod(p.userData.base + d, 560) - 560 + 40;
    }
    const lampGlowOpacity = smoothstep(0.25, 0.75, k) * 0.85;
    for (const g of lampGlows) g.material.opacity = lampGlowOpacity;
  }

  return api;
}
