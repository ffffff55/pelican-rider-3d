import * as THREE from 'three';
import { CFG, clamp, lerp, damp } from './config.js';

export const CAM_NAMES = ['追随', '电影', '鹈鹕视角', '贴地追拍', '航拍'];

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _q = new THREE.Quaternion();

/** 电影镜头的分镜表 */
const SHOTS = [
  { name: '侧摇长焦', dur: 6.5, fn: (s, u) => ({
    pos: [15.5 - u * 2.0, 2.35 + Math.sin(u * 3) * 0.12, -3.4 + u * 4.2],
    look: [s.x * 0.6, 1.55, 0.4], fov: 26,
  }) },
  { name: '贴地车轮', dur: 5.2, fn: (s, u) => ({
    pos: [3.1 + u * 0.4, 0.34, 2.2 - u * 0.8],
    look: [s.x, 0.95, -1.2], fov: 42,
  }) },
  { name: '正面英雄', dur: 6.0, fn: (s, u) => ({
    pos: [s.x * 0.7, 1.75 - u * 0.25, -7.4 + u * 0.9],
    look: [s.x, 1.45, 0], fov: 34,
  }) },
  { name: '摇臂升起', dur: 7.0, fn: (s, u) => ({
    pos: [5.5 - u * 1.2, 0.7 + Math.pow(u, 1.6) * 8.6, 5.4 - u * 2.2],
    look: [s.x, 1.2, -2.0], fov: lerp(52, 38, u),
  }) },
  { name: '海上剪影', dur: 6.4, fn: (s, u) => ({
    pos: [-11 + u * 2.4, 1.35 + u * 0.5, -3.6 - u * 4.2],
    look: [s.x * 0.4, 1.5, 0.6], fov: 30,
  }) },
];

export class CameraRig {
  constructor(camera) {
    this.camera = camera;
    this.mode = 0;
    this.shotIdx = 0;
    this.shotT = 0;
    this.pos = new THREE.Vector3(0, 3, 8);
    this.smoothPos = new THREE.Vector3(0, 3, 8);
    this.look = new THREE.Vector3(0, 1.2, 0);
    this.fov = 58;
    this.roll = 0;
    this.shake = 0;
    this.onShot = null;
    this.cut = true;
  }

  setMode(i) {
    this.mode = ((i % 5) + 5) % 5;
    this.cut = true;
    this.shotT = 0;
    this.shotIdx = Math.floor(Math.random() * SHOTS.length);
    this.shotLen = SHOTS[this.shotIdx].dur;
    if (this.onShot) this.onShot(this.mode, this.shotName());
  }
  get name() { return CAM_NAMES[this.mode]; }
  shotName() { return this.mode === 1 ? SHOTS[this.shotIdx].name : CAM_NAMES[this.mode]; }

  update(dt, st, ctx) {
    const cam = this.camera;
    let fovT = this.fov;
    let rollT = 0;
    const shakeAmt = this.shake;
    this.shake = Math.max(0, this.shake - dt * 2.6);

    if (this.mode === 1) {
      this.shotT += dt;
      const shot = SHOTS[this.shotIdx];
      if (this.shotT > shot.dur) {
        this.shotT = 0;
        this.shotIdx = (this.shotIdx + 1) % SHOTS.length;
        this.cut = true;
        if (this.onShot) this.onShot(this.mode, this.shotName());
      }
      const s = SHOTS[this.shotIdx];
      const u = clamp(this.shotT / s.dur, 0, 1);
      const o = s.fn(st, u);
      this.pos.set(o.pos[0], o.pos[1], o.pos[2]);
      this.look.set(o.look[0], o.look[1], o.look[2]);
      fovT = o.fov;
      cam.position.copy(this.pos);
      cam.fov = fovT;
      cam.updateProjectionMatrix();
      cam.lookAt(this.look);
      // 轻微手持感
      const j = 0.006 + shakeAmt * 0.05;
      cam.position.x += Math.sin(st.t * 23) * j;
      cam.position.y += Math.cos(st.t * 19) * j;
      return;
    }

    if (this.mode === 2) {
      // 鹈鹕视角
      const headWorld = ctx.head;
      if (headWorld) {
        headWorld.updateWorldMatrix(true, false);
        // 站在头骨前上方,能看见自己的喙
        _v1.set(0, 0.15, -0.205);
        headWorld.localToWorld(_v1);
        const q = ctx.headQuat;
        _q.copy(q);
        const e = new THREE.Euler(-0.02 + st.wheelie * -0.12, st.steer * -0.16, 0.02 * Math.sin(st.t * 2));
        const qOff = new THREE.Quaternion().setFromEuler(e);
        _q.multiply(qOff);
        cam.position.copy(_v1);
        cam.quaternion.copy(_q);
        cam.fov = lerp(cam.fov, 74 + st.speed * 0.5, 1 - Math.exp(-6 * dt));
        cam.updateProjectionMatrix();
        // 头部抖动
        if (shakeAmt > 0.001) {
          cam.position.y += Math.sin(st.t * 41) * shakeAmt * 0.08;
          cam.rotation.z += Math.sin(st.t * 33) * shakeAmt * 0.03;
        }
        return;
      }
    }

    if (this.mode === 3) {
      // 贴地追拍
      const x = Math.sin(st.t * 0.35) * 0.4;
      this.pos.set(st.x * 0.5 + 5.4 + x, 0.58 + Math.sin(st.t * 1.7) * 0.03, 3.9);
      this.look.set(st.x, 1.35, -2.6);
      fovT = 40 + st.speed * 0.3;
      rollT = st.lean * 0.25;
    } else if (this.mode === 4) {
      // 航拍环绕
      const a = st.t * 0.15 + 1.1;
      const r = 13.5 + Math.sin(st.t * 0.21) * 1.8;
      this.pos.set(Math.cos(a) * r + st.x * 0.3, 6.2 + Math.sin(st.t * 0.3) * 1.2, Math.sin(a) * r * 0.8 + 1.5);
      this.look.set(st.x, 2.2, -7.0);
      fovT = 48;
    } else {
      // 追随
      const back = 7.2 + st.speed * 0.075;
      this.pos.set(st.x * 0.86, 3.25 + st.y * 0.55, back);
      this.look.set(st.x * 0.96, 1.92 + st.y * 0.9, -6.4);
      fovT = 54 + st.speed * 0.4;
      rollT = st.lean * 0.16;
    }

    const lam = this.cut ? 1e3 : 6.5;
    if (this.cut) this.smoothPos.copy(this.pos);
    else this.smoothPos.lerp(this.pos, 1 - Math.exp(-lam * dt));
    cam.position.copy(this.smoothPos);

    _v2.copy(this.look);
    cam.lookAt(_v2);

    fovT += (this.mode === 2 ? 0 : shakeAmt * 1.6);
    cam.fov = damp(cam.fov, fovT, 5, dt);
    cam.updateProjectionMatrix();

    this.roll = damp(this.roll, rollT, 4, dt);
    if (Math.abs(this.roll) > 1e-4) cam.rotateZ(this.roll);

    if (shakeAmt > 0.001) {
      cam.position.x += (Math.random() - 0.5) * shakeAmt * 0.16;
      cam.position.y += (Math.random() - 0.5) * shakeAmt * 0.16;
      cam.position.z += (Math.random() - 0.5) * shakeAmt * 0.08;
    }
    this.cut = false;
  }
}
