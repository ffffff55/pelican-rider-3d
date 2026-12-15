import * as THREE from 'three';
import { CFG, rand, clamp, lerp } from './config.js';

const FISH_MAT = new THREE.MeshStandardMaterial({
  color: 0xa9c8d8, roughness: 0.28, metalness: 0.55, flatShading: true,
  emissive: 0x1d3345, emissiveIntensity: 0.9,
});
const FISH_MAT2 = new THREE.MeshStandardMaterial({
  color: 0x7fa7bd, roughness: 0.3, metalness: 0.5, flatShading: true,
  emissive: 0x16283a, emissiveIntensity: 0.9,
});
const FIN_MAT = new THREE.MeshStandardMaterial({
  color: 0xd8e7ef, roughness: 0.5, side: THREE.DoubleSide, transparent: true, opacity: 0.9,
});

function makeFish() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), FISH_MAT);
  body.scale.set(0.075, 0.105, 0.26);
  g.add(body);

  const head = new THREE.Mesh(new THREE.SphereGeometry(1, 8, 6), FISH_MAT2);
  head.scale.set(0.07, 0.09, 0.11);
  head.position.z = -0.18;
  g.add(head);

  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.10, 0.20, 4, 1, true), FIN_MAT);
  tail.position.z = 0.30;
  tail.rotation.x = -Math.PI / 2;
  tail.rotation.z = Math.PI / 4;
  g.add(tail);

  const dorsal = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.14, 3), FIN_MAT);
  dorsal.position.set(0, 0.10, 0.02);
  dorsal.rotation.z = Math.PI;
  g.add(dorsal);

  const eye = new THREE.Mesh(new THREE.SphereGeometry(0.022, 6, 6),
    new THREE.MeshStandardMaterial({ color: 0x0a0d12, roughness: 0.2 }));
  [-1, 1].forEach(s => {
    const e = eye.clone();
    e.position.set(s * 0.055, 0.022, -0.22);
    g.add(e);
  });

  g.userData.tail = tail;
  return g;
}

export function createFishManager(scene) {
  const group = new THREE.Group();
  scene.add(group);

  const active = [];
  const pool = [];
  let timer = 2.2;
  let nearest = null;

  const events = [];

  function spawn() {
    const laneIdx = Math.random() < 0.12 ? -1 : (Math.random() * 3) | 0;
    const laneX = laneIdx < 0 ? -4.6 : CFG.lanes[laneIdx];
    const air = Math.random() < 0.34;
    const fish = pool.pop() || makeFish();
    fish.visible = true;
    fish.scale.setScalar(rand(1.25, 1.75));
    fish.position.set(-34, CFG.seaY + 0.2, rand(-140, -95));
    fish.rotation.set(0, 0, 0);
    fish.userData = {
      tail: fish.userData.tail,
      age: 0,
      air,
      laneX,
      startX: -34,
      startZ: fish.position.z,
      leap: air ? rand(2.4, 3.4) : rand(0.9, 1.3),
      apex: air ? rand(2.2, 3.0) : rand(3.6, 4.6),
      phase: rand(0, 6.28),
      alive: true,
      wobble: rand(0.8, 1.6),
    };
    group.add(fish);
    active.push(fish);
  }

  function recycle(f) {
    group.remove(f);
    f.visible = false;
    pool.push(f);
  }

  return {
    group,
    events,
    get nearest() { return nearest; },
    get list() { return active; },

    clear() {
      while (active.length) recycle(active.pop());
      timer = 1.4;
    },

    update(dt, st) {
      events.length = 0;

      // 生成节奏随速度变化
      const interval = clamp(3.6 - st.speed * 0.055, 1.35, 3.6);
      timer -= dt;
      if (timer <= 0 && active.length < 9) {
        spawn();
        timer = interval * rand(0.7, 1.3);
      }

      nearest = null;
      let bestZ = -1e9;

      for (let i = active.length - 1; i >= 0; i--) {
        const f = active[i];
        const d = f.userData;
        d.age += dt;

        // 向前推进(相对运动)
        const push = 9 * Math.exp(-d.age * 1.1) + 2.0;
        f.position.z += (st.speed + push) * dt;

        if (d.air) {
          // 全程滑翔,需要跳跃才够得着
          const k = clamp(d.age / 2.6, 0, 1);
          f.position.x = lerp(d.startX, d.laneX + 7, k * k * 0.35 + k * 0.65);
          const arc = Math.sin(clamp(k, 0, 1) * Math.PI);
          f.position.y = CFG.seaY + 1.6 + arc * d.apex * 0.62 + Math.sin(d.age * 3 + d.phase) * 0.16;
        } else {
          const k = clamp(d.age / d.leap, 0, 1);
          const e = k * k * (3 - 2 * k);
          f.position.x = lerp(d.startX, d.laneX, e);
          if (k < 1) {
            f.position.y = CFG.seaY + 0.2 + Math.sin(k * Math.PI) * d.apex;
          } else {
            // 落地后扑腾
            const t2 = d.age - d.leap;
            f.position.y = 0.28 + Math.abs(Math.sin(t2 * 7)) * 0.16 * Math.exp(-t2 * 0.6);
            f.rotation.z = Math.sin(t2 * 9) * 0.4 * Math.exp(-t2 * 0.4);
          }
        }

        // 摆动
        f.rotation.y = Math.sin(d.age * 8 + d.phase) * 0.25 + (d.air ? -0.3 : 0);
        if (f.userData.tail) f.userData.tail.rotation.y = Math.sin(d.age * 16 + d.phase) * 0.7;

        // 追赶提示
        if (f.position.z < 0 && f.position.z > -60) {
          if (f.position.z > bestZ) { bestZ = f.position.z; nearest = f; }
        }

        // 抓鱼判定
        const dx = Math.abs(f.position.x - st.x);
        const dz = Math.abs(f.position.z);
        const dy = Math.abs(f.position.y - (st.y + 0.95));
        const reachZ = 3.6, reachX = 2.4, reachY = 1.9;
        if (dx < reachX && dz < reachZ && dy < reachY) {
          events.push({ type: 'catch', fish: f, air: st.airborne });
          recycle(f);
          active.splice(i, 1);
          continue;
        }

        // 错过
        if (f.position.z > 12 || d.age > 22) {
          events.push({ type: 'escape' });
          recycle(f);
          active.splice(i, 1);
        }
      }
    },
  };
}
