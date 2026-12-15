import * as THREE from 'three';
import { wingShape, taperTube } from './util.js';
import { clamp, lerp } from './config.js';

/* ================================================================== *
 *  围巾:Verlet 布料模拟(世界空间)
 * ================================================================== */
class Scarf {
  constructor(scene, anchor, { cols = 5, rows = 22, across = 0.05, along = 0.05 } = {}) {
    this.anchor = anchor;
    this.cols = cols; this.rows = rows;
    this.across = across; this.along = along;
    this._w = new THREE.Vector3();
    this._ax = new THREE.Vector3();
    this._m4 = new THREE.Matrix4();
    this._inv = new THREE.Matrix4();
    this._bv = new THREE.Vector3();
    this.body = { center: new THREE.Vector3(0, 0.30, 0.04), radii: new THREE.Vector3(0.245, 0.30, 0.385) };
    this.acc = 0;

    const n = cols * rows;
    this.pos = new Float32Array(n * 3);
    this.prev = new Float32Array(n * 3);
    this.pinned = new Float32Array(n);
    for (let i = 0; i < cols; i++) this.pinned[i] = 1;

    this.cons = [];
    const idx = (i, j) => j * cols + i;
    const addC = (a, b, stiff) => {
      const dx = this.pos[a * 3] - this.pos[b * 3];
      const dy = this.pos[a * 3 + 1] - this.pos[b * 3 + 1];
      const dz = this.pos[a * 3 + 2] - this.pos[b * 3 + 2];
      this.cons.push([a, b, Math.hypot(dx, dy, dz) || 1e-3, stiff]);
    };
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        if (i < cols - 1) addC(idx(i, j), idx(i + 1, j), 0.9);
        if (j < rows - 1) addC(idx(i, j), idx(i, j + 1), 0.88);
        if (i < cols - 1 && j < rows - 1) {
          addC(idx(i, j), idx(i + 1, j + 1), 0.35);
          addC(idx(i + 1, j), idx(i, j + 1), 0.35);
        }
        if (j < rows - 2) addC(idx(i, j), idx(i, j + 2), 0.09);
      }
    }

    // 初始位置:从锚点垂下来,避免第一帧从原点飞过来
    this._anchorPts = [];
    this._writeAnchors();
    for (let i = 0; i < cols; i++) {
      this._anchorPts.push(new THREE.Vector3(
        this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2]
      ));
    }
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const k = j * cols + i;
        const a = this._anchorPts[i];
        this.pos[k * 3] = a.x;
        this.pos[k * 3 + 1] = a.y - j * along * 0.9;
        this.pos[k * 3 + 2] = a.z + j * along * 0.25;
        this.prev[k * 3] = this.pos[k * 3];
        this.prev[k * 3 + 1] = this.pos[k * 3 + 1];
        this.prev[k * 3 + 2] = this.pos[k * 3 + 2];
      }
    }
    // 约束长度按行相对位置重算
    const tmpPos = this.pos.slice();
    this.pos.set(tmpPos);
    for (const c of this.cons) {
      const a = c[0] * 3, b = c[1] * 3;
      c[2] = Math.hypot(
        this.pos[a] - this.pos[b],
        this.pos[a + 1] - this.pos[b + 1],
        this.pos[a + 2] - this.pos[b + 2]
      ) || 1e-3;
    }

    const verts = new Float32Array(this.pos);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
    const indices = [];
    for (let j = 0; j < rows - 1; j++) {
      for (let i = 0; i < cols - 1; i++) {
        const a = idx(i, j), b = idx(i + 1, j), c = idx(i, j + 1), d = idx(i + 1, j + 1);
        indices.push(a, c, b, b, c, d);
      }
    }
    geo.setIndex(indices);
    geo.computeVertexNormals();
    this.geo = geo;

    this.mat = new THREE.MeshStandardMaterial({
      color: 0xd93a28, roughness: 0.72, metalness: 0.02,
      side: THREE.DoubleSide, emissive: 0x340604, emissiveIntensity: 0.8,
    });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    scene.add(this.mesh);
  }

  _writeAnchors() {
    const a = this.anchor;
    a.updateWorldMatrix(true, false);
    a.getWorldPosition(this._w);
    this._m4.extractRotation(a.matrixWorld);
    this._ax.set(1, 0, 0).applyMatrix4(this._m4).normalize();
    const { cols, across } = this;
    for (let i = 0; i < cols; i++) {
      const u = (i - (cols - 1) / 2) * across;
      const k = i;
      const x = this._w.x + this._ax.x * u;
      const y = this._w.y + this._ax.y * u;
      const z = this._w.z + this._ax.z * u;
      this.pos[k * 3] = x; this.pos[k * 3 + 1] = y; this.pos[k * 3 + 2] = z;
      this.prev[k * 3] = x; this.prev[k * 3 + 1] = y; this.prev[k * 3 + 2] = z;
    }
  }

  update(dt, st, t) {
    this._writeAnchors();
    const parent = this.anchor.parent;
    if (parent) {
      parent.updateWorldMatrix(true, false);
      this._inv.copy(parent.matrixWorld).invert();
    }
    this.acc = Math.min(this.acc + dt, 0.05);
    const step = 1 / 60;
    let guard = 0;
    while (this.acc >= step && guard++ < 3) { this._step(step, st, t); this.acc -= step; }
    this._apply();
  }

  _step(h, st, t) {
    const { pos, prev, cols, rows } = this;
    const spd = st.speed || 0;
    const gust = 0.5 + Math.sin(t * 2.1) * 0.28 + Math.sin(t * 4.7 + 1.7) * 0.16;
    const windZ = spd * 1.75 + gust * 2.4;
    const windX = Math.sin(t * 1.3) * 1.4 + (st.lean || 0) * 7;
    const g = -8.0;
    const h2 = h * h;

    for (let j = 0; j < rows; j++) {
      const rf = j / rows;
      const f = 0.45 + rf * 1.15;
      for (let i = 0; i < cols; i++) {
        const k = j * cols + i;
        const i3 = k * 3;
        if (this.pinned[k]) continue;
        const vx = (pos[i3] - prev[i3]) * 0.986;
        const vy = (pos[i3 + 1] - prev[i3 + 1]) * 0.986;
        const vz = (pos[i3 + 2] - prev[i3 + 2]) * 0.986;
        prev[i3] = pos[i3];
        prev[i3 + 1] = pos[i3 + 1];
        prev[i3 + 2] = pos[i3 + 2];

        // 高频抖动 + 低频卷曲,让布面有褶皱
        const fl1 = Math.sin(t * 8.4 + i * 1.9 + j * 0.55) * Math.cos(t * 3.7 + j * 0.9);
        const fl2 = Math.cos(t * 6.1 + j * 0.75 - i * 0.7);
        const fl3 = Math.sin(t * 11.3 + i * 0.8 - j * 0.4);
        const twist = Math.sin(t * 2.6 + rf * 7.0) * ((i / (cols - 1)) - 0.5) * 34.0 * rf;
        pos[i3] = pos[i3] + vx + (windX * f * 0.5 + fl1 * 9.0 * rf + twist) * h2;
        pos[i3 + 1] = pos[i3 + 1] + vy + (g + fl2 * 7.0 * rf + Math.abs(windZ) * 0.22) * h2;
        pos[i3 + 2] = pos[i3 + 2] + vz + (windZ * f + fl3 * 2.0 * rf) * h2;
      }
    }

    // 与身体做椭球排斥,让围巾搭在背上而不是穿过去
    if (this.anchor.parent) {
      const bc = this.body.center, br = this.body.radii;
      const mw = this.anchor.parent.matrixWorld;
      for (let j = 1; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
          const k = j * cols + i, i3 = k * 3;
          const v = this._bv.set(pos[i3], pos[i3 + 1], pos[i3 + 2]).applyMatrix4(this._inv);
          v.sub(bc).divide(br);
          const L = v.length();
          if (L < 1.0 && L > 1e-5) {
            v.multiplyScalar(1.015 / L).multiply(br).add(bc);
            v.applyMatrix4(mw);
            pos[i3] = v.x; pos[i3 + 1] = v.y; pos[i3 + 2] = v.z;
          }
        }
      }
    }

    for (let it = 0; it < 3; it++) {
      for (let ci = 0; ci < this.cons.length; ci++) {        const c = this.cons[ci];
        const a = c[0] * 3, b = c[1] * 3;
        const dx = pos[b] - pos[a];
        const dy = pos[b + 1] - pos[a + 1];
        const dz = pos[b + 2] - pos[a + 2];
        const d = Math.hypot(dx, dy, dz) || 1e-5;
        const diff = (d - c[2]) / d * 0.5 * c[3];
        const ox = dx * diff, oy = dy * diff, oz = dz * diff;
        const pa = this.pinned[c[0]], pb = this.pinned[c[1]];
        if (!pa && !pb) {
          pos[a] += ox; pos[a + 1] += oy; pos[a + 2] += oz;
          pos[b] -= ox; pos[b + 1] -= oy; pos[b + 2] -= oz;
        } else if (!pa) {
          pos[a] += ox * 2; pos[a + 1] += oy * 2; pos[a + 2] += oz * 2;
        } else if (!pb) {
          pos[b] -= ox * 2; pos[b + 1] -= oy * 2; pos[b + 2] -= oz * 2;
        }
      }
    }
  }

  _apply() {
    const arr = this.geo.attributes.position.array;
    arr.set(this.pos);
    this.geo.attributes.position.needsUpdate = true;
    this.geo.computeVertexNormals();
    this.geo.computeBoundingSphere();
  }
}

/* ================================================================== *
 *  鹈鹕
 * ================================================================== */
export function createPelican(scene) {
  const bird = new THREE.Group();

  const matWhite = new THREE.MeshStandardMaterial({ color: 0xf8f4ec, roughness: 0.8, metalness: 0.02 });
  const matShade = new THREE.MeshStandardMaterial({ color: 0xe6e2d8, roughness: 0.85 });
  const matWing = new THREE.MeshStandardMaterial({ color: 0xeceff1, roughness: 0.78, side: THREE.DoubleSide });
  const matTip = new THREE.MeshStandardMaterial({ color: 0x2f3540, roughness: 0.7, side: THREE.DoubleSide });
  const matBeak = new THREE.MeshStandardMaterial({ color: 0xf3a93c, roughness: 0.42, metalness: 0.06 });
  const matPouch = new THREE.MeshStandardMaterial({ color: 0xf7cf8c, roughness: 0.5 });
  const matLeg = new THREE.MeshStandardMaterial({ color: 0xe8973f, roughness: 0.62 });
  const matHelmet = new THREE.MeshStandardMaterial({ color: 0x2fd8c3, roughness: 0.3, metalness: 0.4 });
  const matStripe = new THREE.MeshStandardMaterial({ color: 0xf8f4ec, roughness: 0.4, metalness: 0.2 });
  const matGlass = new THREE.MeshStandardMaterial({
    color: 0x0b0f16, roughness: 0.1, metalness: 0.9, emissive: 0x0e1c2c, emissiveIntensity: 0.6,
  });
  const matScarf = new THREE.MeshStandardMaterial({ color: 0xd93a28, roughness: 0.75 });

  /* ---- 躯干 ---- */
  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 26, 20), matWhite);
  body.scale.set(0.225, 0.275, 0.36);
  body.position.set(0, 0.30, 0.04);
  bird.add(body);

  const breast = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 16), matWhite);
  breast.scale.set(0.175, 0.215, 0.19);
  breast.position.set(0, 0.385, -0.15);
  bird.add(breast);

  // 背上的覆羽
  const backWing = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), matShade);
  backWing.scale.set(0.20, 0.16, 0.28);
  backWing.position.set(0, 0.47, 0.11);
  bird.add(backWing);

  /* ---- 尾羽 ---- */
  for (let i = 0; i < 3; i++) {
    const f = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.22, 5), matShade);
    f.position.set((i - 1) * 0.055, 0.295 + i * 0.012, 0.42);
    f.rotation.x = -Math.PI / 2 - 0.46;
    f.rotation.z = (i - 1) * 0.22;
    bird.add(f);
  }

  /* ---- 脖子 ---- */
  const neckCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.44, -0.12),
    new THREE.Vector3(0, 0.56, -0.22),
    new THREE.Vector3(0, 0.68, -0.245),
    new THREE.Vector3(0, 0.775, -0.295),
  ]);
  const neck = new THREE.Mesh(new THREE.TubeGeometry(neckCurve, 18, 0.083, 12, false), matWhite);
  bird.add(neck);

  /* ---- 头 ---- */
  const head = new THREE.Group();
  head.position.set(0, 0.795, -0.30);
  bird.add(head);

  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.152, 22, 18), matWhite);
  skull.scale.set(1, 1.02, 1.15);
  head.add(skull);

  // 喙:从头部向前伸出的扁长锥
  const beakA = new THREE.Vector3(0, -0.018, -0.08);
  const beakB = new THREE.Vector3(0, -0.075, -0.70);
  const beak = taperTube(beakA, beakB, 0.068, 0.019, matBeak, 10);
  head.add(beak);

  const upperRidge = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.014, 0.52), matBeak);
  upperRidge.position.set(0, 0.006, -0.36);
  upperRidge.rotation.x = 0.075;
  head.add(upperRidge);

  const beakTip = new THREE.Mesh(new THREE.SphereGeometry(0.028, 10, 8),
    new THREE.MeshStandardMaterial({ color: 0xd8622f, roughness: 0.5 }));
  beakTip.position.set(0, -0.076, -0.70);
  head.add(beakTip);

  // 喉囊
  const pouch = new THREE.Mesh(new THREE.SphereGeometry(0.152, 20, 16), matPouch);
  pouch.scale.set(0.55, 0.58, 1.62);
  pouch.position.set(0, -0.125, -0.35);
  pouch.rotation.x = 0.05;
  head.add(pouch);

  // 眼(藏在墨镜后)
  [-1, 1].forEach(s => {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.034, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0xfaf6ef, roughness: 0.4 }));
    eye.position.set(s * 0.098, 0.008, -0.082);
    head.add(eye);
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 6),
      new THREE.MeshStandardMaterial({ color: 0x111318, roughness: 0.2 }));
    pupil.position.set(s * 0.103, 0.008, -0.106);
    head.add(pupil);
  });

  /* ---- 头盔 ---- */
  const helmet = new THREE.Mesh(
    new THREE.SphereGeometry(0.178, 26, 18, 0, Math.PI * 2, 0, Math.PI * 0.58), matHelmet
  );
  helmet.position.set(0, 0.02, 0.008);
  helmet.rotation.x = -0.1;
  head.add(helmet);

  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.168, 0.015, 8, 28), matStripe);
  rim.rotation.x = Math.PI / 2;
  rim.position.set(0, 0.022, 0.008);
  head.add(rim);

  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.013, 0.29), matStripe);
  stripe.position.set(0, 0.172, 0.012);
  stripe.rotation.x = -0.12;
  head.add(stripe);

  const visor = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.14, 0.022, 18, 1, false), matHelmet);
  visor.position.set(0, 0.05, -0.165);
  visor.rotation.x = 0.3;
  head.add(visor);

  for (let i = 0; i < 3; i++) {
    const v = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.028, 0.09), matGlass);
    v.position.set(-0.065 + i * 0.065, 0.158, 0.022);
    v.rotation.x = -0.18;
    head.add(v);
  }

  /* ---- 墨镜 ---- */
  const glasses = new THREE.Group();
  [-1, 1].forEach(s => {
    const lens = new THREE.Mesh(new THREE.SphereGeometry(0.068, 16, 12), matGlass);
    lens.scale.set(1.2, 0.9, 0.35);
    lens.position.set(s * 0.078, 0.004, -0.128);
    glasses.add(lens);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.013, 0.015, 0.14), matGlass);
    arm.position.set(s * 0.145, 0.012, -0.02);
    arm.rotation.y = s * 0.24;
    glasses.add(arm);
  });
  const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.013, 0.02), matGlass);
  bridge.position.set(0, 0.012, -0.138);
  glasses.add(bridge);
  head.add(glasses);

  /* ---- 翅膀 ---- */
  function makeWing(side) {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.224, 0.405, -0.02);

    const upper = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), matWing);
    upper.scale.set(0.05, 0.10, 0.175);
    upper.position.set(0, -0.02, 0.09);
    upper.rotation.x = 0.1;
    pivot.add(upper);

    const fore = new THREE.Group();
    fore.position.set(0, -0.045, 0.19);
    fore.rotation.x = 0.12;

    const foreMesh = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 10), matWing);
    foreMesh.scale.set(0.04, 0.085, 0.17);
    foreMesh.position.set(0, -0.03, 0.10);
    fore.add(foreMesh);

    for (let i = 0; i < 4; i++) {
      const f = new THREE.Mesh(new THREE.BoxGeometry(0.011, 0.038, 0.18 - i * 0.018), i < 2 ? matTip : matWing);
      f.position.set(0.003 * side, -0.082 - i * 0.01, 0.235 + i * 0.014);
      f.rotation.x = 0.12 + i * 0.09;
      f.rotation.z = 0.04;
      fore.add(f);
    }
    pivot.add(fore);

    pivot.scale.x = side;
    bird.add(pivot);
    return { pivot, fore };
  }
  const wingR = makeWing(1);
  const wingL = makeWing(-1);

  /* ---- 腿 / 脚 ---- */
  const legs = [];
  [-1, 1].forEach(s => {
    const legGroup = new THREE.Group();
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.026, 1, 8), matLeg);
    leg.position.y = -0.5;
    legGroup.add(leg);
    const knee = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), matLeg);
    knee.position.y = -0.45;
    legGroup.add(knee);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.018, 0.15), matLeg);
    foot.position.set(0, -1, -0.035);
    legGroup.add(foot);
    legGroup.userData.side = s;
    bird.add(legGroup);
    legs.push(legGroup);
  });

  /* ---- 围巾 ---- */
  const neckAnchor = new THREE.Object3D();
  neckAnchor.position.set(0, 0.625, -0.225);
  neckAnchor.rotation.z = 1.0;   // 让布面斜着,侧面也看得出宽度
  bird.add(neckAnchor);

  const knot = new THREE.Mesh(new THREE.TorusGeometry(0.097, 0.033, 8, 20), matScarf);
  knot.position.set(0, 0.605, -0.215);
  knot.rotation.x = Math.PI / 2 + 0.18;
  bird.add(knot);

  const knotTail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.13, 0.04), matScarf);
  knotTail.position.set(0.075, 0.53, -0.185);
  knotTail.rotation.z = -0.32;
  bird.add(knotTail);

  const scarf = new Scarf(scene, neckAnchor, { cols: 9, rows: 30, across: 0.05, along: 0.05 });

  /* ---- 动画状态 ---- */
  const state = { flap: 0, pouch: 0, bob: 0, headYaw: 0, headPitch: 0 };
  const _v = new THREE.Vector3();
  const _ped = [new THREE.Vector3(), new THREE.Vector3()];
  const _dir = new THREE.Vector3();
  const _q = new THREE.Quaternion();
  const DOWN = new THREE.Vector3(0, -1, 0);

  return {
    group: bird,
    head,
    neckAnchor,
    scarf,
    onCatch() { state.pouch = 1; },

    update(dt, st, t, bike) {
      const spd = st.speed;

      state.bob += dt * (2.2 + spd * 0.5);
      bird.position.y = Math.sin(state.bob * 2) * 0.014 + (st.airborne ? 0.035 : 0);
      bird.rotation.x = clamp(spd * 0.008, 0, 0.16) + (st.wheelie || 0) * -0.1;

      // 头:跟随鱼 / 转弯
      let yawT = -st.steer * 0.4;
      if (st.targetFish) {
        const fx = st.targetFish.position.x - st.x;
        const fz = st.targetFish.position.z;
        yawT = clamp(-Math.atan2(fx, Math.max(4, -fz)) * 1.7, -0.6, 0.6);
      }
      state.headYaw = lerp(state.headYaw, yawT, 1 - Math.exp(-6 * dt));
      state.headPitch = lerp(state.headPitch,
        st.airborne ? -0.2 : Math.sin(state.bob * 0.8) * 0.05, 1 - Math.exp(-4 * dt));
      head.rotation.y = state.headYaw;
      head.rotation.x = state.headPitch + (st.wheelie || 0) * -0.1;

      // 翅膀:t 键展翅 + 扇动
      const flare = st.wingFlare || 0;
      const flapT = flare > 0.02 ? Math.sin(t * 12) * 0.5 + 0.55 : 0;
      state.flap = lerp(state.flap, flapT, 1 - Math.exp(-12 * dt));
      const spread = clamp(flare * 1.8, 0, 1);
      const idle = Math.sin(t * 2.4) * 0.03;

      wingR.pivot.rotation.y = lerp(0.12, 1.5, spread);
      wingL.pivot.rotation.y = lerp(0.12, 1.5, spread);
      wingR.pivot.rotation.z = lerp(-0.14, 0.3, spread) + state.flap * 0.5 + idle;
      wingL.pivot.rotation.z = lerp(-0.14, 0.3, spread) + state.flap * 0.5 + idle;
      wingR.fore.rotation.y = lerp(-0.55, 0.05, spread);
      wingL.fore.rotation.y = lerp(-0.55, 0.05, spread);
      wingR.fore.rotation.z = lerp(0.1, -0.05, spread);
      wingL.fore.rotation.z = lerp(0.1, -0.05, spread);

      // 喉囊回弹
      state.pouch = lerp(state.pouch, 0, 1 - Math.exp(-5 * dt));
      pouch.scale.set(
        0.52 + state.pouch * 0.22,
        0.52 + state.pouch * 0.5,
        1.55 + state.pouch * 0.1
      );

      // 腿踩踏板
      if (bike) {
        bike.getPedals(st.crank, _ped);
        bird.updateWorldMatrix(true, false);
        for (let i = 0; i < 2; i++) {
          const side = legs[i].userData.side;
          const target = (side > 0 ? _ped[0] : _ped[1]).clone();
          target.applyMatrix4(bike.group.matrixWorld);
          bird.worldToLocal(target);
          const hip = _v.set(side * 0.085, 0.10, -0.02);
          legs[i].position.copy(hip);
          _dir.subVectors(target, hip);
          const len = _dir.length();
          legs[i].quaternion.setFromUnitVectors(DOWN, _dir.normalize());
          legs[i].scale.y = len;
          const foot = legs[i].children[2];
          foot.position.y = -1;
        }
      }

      scarf.update(dt, st, t);
    },
  };
}
