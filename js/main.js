import * as THREE from 'three';
import { CFG, clamp, damp, lerp, smoothstep } from './config.js';
import { createWorld } from './world.js';
import { createBike } from './bike.js';
import { createPelican } from './pelican.js';
import { createFishManager } from './fish.js';
import { CameraRig } from './cameras.js';
import { AudioEngine } from './audio.js';
import { Tracker } from './achievements.js';
import { HUD } from './hud.js';

/* 运行期错误兜底(便于排查) */
addEventListener('error', e => {
  let d = document.getElementById('__err');
  if (!d) {
    d = document.createElement('pre');
    d.id = '__err';
    d.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:99;margin:0;color:#ff9a8a;font:11px/1.5 ui-monospace,monospace;background:rgba(0,0,0,.72);padding:8px 10px;border-radius:8px;max-width:90vw;white-space:pre-wrap';
    document.body.appendChild(d);
  }
  d.textContent += (e.message || 'error') + ' @ ' + ((e.filename || '').split('/').pop()) + ':' + (e.lineno || 0) + '\n';
});

/* ------------------------------------------------------------------ *
 *  渲染器
 * ------------------------------------------------------------------ */
const app = document.getElementById('app');
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
const viewSize = () => {
  const w = app.clientWidth || window.innerWidth || 800;
  const h = app.clientHeight || window.innerHeight || 600;
  return { w: Math.max(w, 320), h: Math.max(h, 240) };
};
const vs = viewSize();
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(vs.w, vs.h, false);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(58, vs.w / vs.h, 0.1, 2800);

/* ------------------------------------------------------------------ *
 *  世界 / 角色
 * ------------------------------------------------------------------ */
const world = createWorld(scene, renderer);
const bike = createBike();
const rig = new THREE.Group();
rig.scale.setScalar(1.16);
rig.add(bike.group);
scene.add(rig);
const pelican = createPelican(scene);
bike.riderMount.add(pelican.group);
const fishMgr = createFishManager(scene);

// 相机侧的柔光,保证夜里主体看得清(不投影)
const camFill = new THREE.PointLight(0xdfe9ff, 0.4, 26, 2);
scene.add(camFill);
const camRig = new CameraRig(camera);
const audio = new AudioEngine();
const tracker = new Tracker((a, n) => {
  hud.toast(a, n);
  hud.markAch(a);
  audio.achievement();
});
const hud = new HUD(tracker);
hud.setQuality(3);

/* ------------------------------------------------------------------ *
 *  状态
 * ------------------------------------------------------------------ */
const st = {
  t: 0, distance: 0, speed: 0,
  lane: 1, x: CFG.lanes[1], lean: 0, steer: 0,
  y: 0, vy: 0, airborne: false, jumps: 0, crank: 0,
  caught: 0, airCatches: 0, escapes: 0, combo: 0,
  night: 0, camMode: 0, autopilot: false, idle: 0,
  wingFlare: 0, wingUses: 0, wheelie: 0, shake: 0, maxSpeed: 0,
  targetFish: null, autopilotT: 0,
};

const keys = new Set();
let running = false;
const Q = new URLSearchParams(location.search);
if (Q.has('night')) st.t = parseFloat(Q.get('night') || '0') * CFG.cycleDur;
if (Q.has('cam')) { camRig.setMode(parseInt(Q.get('cam') || '0', 10) || 0); st.camMode = camRig.mode; }
const DEBUG_CAM = Q.has('dbg') ? Q.get('dbg').split(',').map(Number) : null;
const headQuat = new THREE.Quaternion();

/* ------------------------------------------------------------------ *
 *  输入
 * ------------------------------------------------------------------ */
const KEYMAP = {
  KeyW: 'w', ArrowUp: 'w', KeyS: 's', ArrowDown: 's',
  KeyA: 'a', ArrowLeft: 'a', KeyD: 'd', ArrowRight: 'd',
  Space: 'jump', KeyT: 'wing', KeyC: 'cam', KeyH: 'help', KeyM: 'mute',
};

function press(k) {
  if (!running) return;
  st.idle = 0;
  if (st.autopilot) st.autopilot = false;
  if (k === 'a') st.lane = Math.max(0, st.lane - 1);
  if (k === 'd') st.lane = Math.min(2, st.lane + 1);
  if (k === 'jump') doJump();
  if (k === 'wing') doWings();
  if (k === 'cam') cycleCam();
  if (k === 'help') hud.togglePanel();
  if (k === 'mute') toggleMute();
}

addEventListener('keydown', e => {
  const k = KEYMAP[e.code];
  if (!k) return;
  e.preventDefault();
  if (e.repeat) return;
  keys.add(k);
  if (k === 'w' || k === 's') { st.idle = 0; st.autopilot = false; }
  press(k);
});
addEventListener('keyup', e => {
  const k = KEYMAP[e.code];
  if (k) keys.delete(k);
});

// 触屏
document.querySelectorAll('.tbtn').forEach(btn => {
  const k = btn.dataset.key;
  const down = e => {
    e.preventDefault();
    btn.classList.add('hit');
    keys.add(k);
    press(k);
  };
  const up = () => {
    btn.classList.remove('hit');
    keys.delete(k);
  };
  btn.addEventListener('pointerdown', down);
  btn.addEventListener('pointerup', up);
  btn.addEventListener('pointercancel', up);
  btn.addEventListener('pointerleave', up);
});

function doJump() {
  if (st.airborne) return;
  st.vy = CFG.jumpV;
  st.airborne = true;
  st.jumps++;
  st.shake = 0.35;
  audio.jump();
}
function doWings() {
  st.wingFlare = 1;
  st.wingUses++;
  st.wheelie = 1;
  st.speed = Math.min(CFG.maxSpeed, st.speed + 2.2);
  audio.flap();
}
function cycleCam() {
  camRig.setMode(camRig.mode + 1);
  st.camMode = camRig.mode;
  hud.camName(camRig.mode, camRig.name);
  audio.bell();
}
function toggleMute() {
  audio.setMuted(!audio.muted);
  hud.setMuted(audio.muted);
}

document.getElementById('btn-sound').addEventListener('click', toggleMute);

/* ------------------------------------------------------------------ *
 *  画质自适应
 * ------------------------------------------------------------------ */
let quality = 3;
let fpsAcc = 0, fpsFrames = 0, fpsWindow = 0, lowStreak = 0, highStreak = 0;
function setQuality(q) {
  q = clamp(q, 1, 3);
  if (q === quality && fpsWindow > 0) return;
  quality = q;
  st.quality = q;
  const cap = [1.0, 1.35, 2.0][q - 1];
  renderer.setPixelRatio(Math.min(devicePixelRatio, cap));
  renderer.shadowMap.enabled = q >= 2;
  world.sunLight.castShadow = q >= 3;
  world.setQuality(q);
  renderer.shadowMap.needsUpdate = true;
  hud.setQuality(q);
}
setQuality(matchMedia('(pointer:coarse)').matches ? 2 : 3);

function monitor(dt) {
  fpsAcc += dt; fpsFrames++; fpsWindow += dt;
  if (fpsWindow < 1.4) return;
  const fps = fpsFrames / fpsAcc;
  fpsAcc = 0; fpsFrames = 0; fpsWindow = 0;
  window.__fps = fps;
  if (fps < 47) { lowStreak++; highStreak = 0; } 
  else if (fps > 57) { highStreak++; lowStreak = 0; } 
  else { lowStreak = 0; highStreak = 0; }
  if (lowStreak >= 2 && quality > 1) { setQuality(quality - 1); lowStreak = 0; }
  if (highStreak >= 5 && quality < 3) { setQuality(quality + 1); highStreak = 0; }
}

/* ------------------------------------------------------------------ *
 *  相机切换提示
 * ------------------------------------------------------------------ */
camRig.onShot = (mode, name) => hud.camName(mode, name);
hud.camName(0, camRig.name);

/* ------------------------------------------------------------------ *
 *  每帧
 * ------------------------------------------------------------------ */
window.__state = st;
window.__jump = () => doJump();
window.__wings = () => doWings();
window.__cam0 = () => cycleCam();
window.__fish = fishMgr;
window.__cam = camRig;
const clock = new THREE.Clock();
let hudTick = 0;

function tick() {
  requestAnimationFrame(tick);
  if (!running) return;
  const dt = Math.min(clock.getDelta(), 0.05);
  st.t += dt;

  updateRide(dt);
  updateAutopilot(dt);

  // 昼夜
  const ph = (st.t / CFG.cycleDur) % 2;
  const k = ph < 1 ? ph : 2 - ph;
  st.night = smoothstep(0, 1, k);

  // 世界 / 车 / 鸟 / 鱼
  world.update(dt, st.t, st);
  rig.position.set(st.x, st.y, 0);
  rig.rotation.z = st.lean;
  rig.rotation.y = -st.steer * 0.14;
  rig.rotation.x = -st.wheelie * 0.17 + (st.airborne ? -0.04 : 0);
  rig.updateMatrixWorld(true);

  bike.update(dt, st);
  st.targetFish = fishMgr.nearest;
  pelican.update(dt, st, st.t, bike);

  fishMgr.update(dt, st);
  for (const ev of fishMgr.events) {
    if (ev.type === 'catch') {
      st.caught++;
      if (ev.air) st.airCatches++;
      st.combo++;
      st.shake = Math.max(st.shake, 0.22);
      pelican.onCatch();
      audio.catchFish(st.combo);
      if (st.combo % 5 === 0) audio.achievement();
    } else if (ev.type === 'escape') {
      st.escapes++;
      if (st.combo > 2) audio.escape();
      st.combo = 0;
    }
  }

  // 相机
  camRig.shake = st.shake;
  st.shake = Math.max(0, st.shake - dt * 1.9);
  pelican.head.getWorldQuaternion(headQuat);
  camRig.update(dt, st, { head: pelican.head, headQuat });
  if (DEBUG_CAM) {
    const [px, py, pz, tx, ty, tz, fv] = DEBUG_CAM;
    camera.position.set(px, py, pz);
    camera.lookAt(tx, ty, tz);
    camera.fov = fv; camera.updateProjectionMatrix();
  }
  camFill.position.copy(camera.position).add(new THREE.Vector3(0, 1.4, 0));
  camFill.intensity = 0.18 + st.night * 0.9;

  // 音效
  audio.update(dt, st);

  // 成就
  tracker.update({
    ...st,
    maxSpeed: st.maxSpeed,
    camMode: camRig.mode,
    autopilot: st.autopilot,
  }, dt);

  hudTick += dt;
  if (hudTick > 0.08) { hudTick = 0; hud.update(st); }
  monitor(dt);

  renderer.render(scene, camera);
}

/* ------------------------------------------------------------------ *
 *  骑行物理
 * ------------------------------------------------------------------ */
function updateRide(dt) {
  const throttle = keys.has('w');
  const brake = keys.has('s');

  if (throttle) st.speed += CFG.accel * dt;
  else if (brake) st.speed -= CFG.brake * dt;
  else st.speed = damp(st.speed, CFG.cruiseSpeed, 0.5, dt);

  if (st.wingFlare > 0.35) st.speed += 1.6 * dt;
  st.speed = clamp(st.speed, 0, CFG.maxSpeed);
  st.maxSpeed = Math.max(st.maxSpeed, st.speed);
  st.distance += st.speed * dt;

  // 车把转向 → 车身倾斜
  const tx = CFG.lanes[st.lane];
  const prevX = st.x;
  st.x = damp(st.x, tx, 3.0, dt);
  const vx = (st.x - prevX) / Math.max(dt, 1e-4);
  st.steer = damp(st.steer, clamp(-vx * 0.14, -1, 1), 7, dt);
  st.lean = damp(st.lean, clamp(-vx * 0.075, -0.38, 0.38) - st.steer * 0.06, 6, dt);

  // 踏频
  st.crank += (st.speed * 0.62 + 0.35) * dt;

  // 跳跃
  if (st.airborne) {
    st.vy += CFG.gravity * dt;
    st.y += st.vy * dt;
    if (st.y <= 0) {
      const impact = clamp(-st.vy / 9, 0.35, 1);
      st.y = 0; st.vy = 0; st.airborne = false;
      st.shake = Math.max(st.shake, 0.55 * impact);
      audio.land(impact);
    }
  }

  st.wingFlare = Math.max(0, st.wingFlare - dt * 0.9);
  st.wheelie = damp(st.wheelie, 0, 3.4, dt);

  // 闲置 → 自动驾驶
  st.idle += dt;
  if (!st.autopilot && st.idle > 3.2 && st.speed > 0.2) {
    st.autopilot = true;
    st.autopilotT = 0;
  }
}

function updateAutopilot(dt) {
  if (!st.autopilot) { st.autopilotT = 0; return; }
  st.autopilotT += dt;
  const f = fishMgr.nearest;
  if (f) {
    const targetLane = f.position.x < -4 ? 0 :
      (f.position.x < CFG.lanes[1] ? Math.min(st.lane, 1) : st.lane);
    // 追最近的车道
    const laneXs = CFG.lanes.map((x, i) => ({ x, i }));
    let best = st.lane, bd = 1e9;
    for (const l of laneXs) {
      const d = Math.abs(l.x - f.position.x);
      if (d < bd) { bd = d; best = l.i; }
    }
    st.lane = best;
    if (f.position.z > -32 && f.position.z < -6) {
      // 空中鱼 → 起跳
      if (f.userData.air && !st.airborne && f.position.y > 2.2) doJump();
      else if (!f.userData.air && Math.random() < 0.006) doJump();
    }
    if (Math.random() < 0.0016) doWings();
  } else {
    st.lane = st.lane;
  }
}

/* ------------------------------------------------------------------ *
 *  Loading / 启动
 * ------------------------------------------------------------------ */
const loader = document.getElementById('loader');
const startBtn = document.getElementById('start');
const lbar = document.getElementById('lbar');

let progress = 0;
const progTimer = setInterval(() => {
  progress = Math.min(96, progress + 6 + Math.random() * 12);
  lbar.style.width = progress + '%';
  if (progress >= 90) {
    clearInterval(progTimer);
    lbar.style.width = '100%';
    startBtn.disabled = false;
    startBtn.textContent = '开始骑行';
  }
}, 90);

startBtn.addEventListener('click', async () => {
  startBtn.disabled = true;
  try { await audio.start(); } catch (e) { /* 静音也能玩 */ }
  loader.classList.add('gone');
  setTimeout(() => loader.remove(), 800);
  st.speed = 4.5;
  running = true;
  audio.bell();
  clock.getDelta();
  setTimeout(() => {
    hud.camName(0, camRig.name);
    audio.ready && audio.bell();
  }, 900);
});

addEventListener('resize', () => {
  const { w, h } = viewSize();
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
});
new ResizeObserver(() => {
  const { w, h } = viewSize();
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
}).observe(app);

// 首帧预览(不跑逻辑,让加载页后面有画面)
camRig.update(0.016, st, { head: null, headQuat });
renderer.render(scene, camera);
requestAnimationFrame(tick);

// URL 参数:?auto=1 直接起飞(截图 / 自动展示用),?night=0.8,?cam=1
if (Q.has('auto')) {
  loader.classList.add('gone');
  loader.style.display = 'none';
  setTimeout(() => { if (loader.parentNode) loader.remove(); }, 200);
  startBtn.disabled = true;
  st.speed = 6;
  running = true;
  clock.getDelta();
}

document.addEventListener('visibilitychange', () => { if (document.hidden) clock.getDelta(); });
