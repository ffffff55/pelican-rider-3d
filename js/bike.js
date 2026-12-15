import * as THREE from 'three';
import { tubeBetween, taperTube } from './util.js';

const matFrame = new THREE.MeshStandardMaterial({ color: 0xe4553a, roughness: 0.35, metalness: 0.45 });
const matMetal = new THREE.MeshStandardMaterial({ color: 0xc9ced8, roughness: 0.28, metalness: 0.9 });
const matDark = new THREE.MeshStandardMaterial({ color: 0x14161c, roughness: 0.85, metalness: 0.1 });
const matTire = new THREE.MeshStandardMaterial({ color: 0x0e1014, roughness: 0.95 });
const matSaddle = new THREE.MeshStandardMaterial({ color: 0x241f1b, roughness: 0.7 });
const matGrip = new THREE.MeshStandardMaterial({ color: 0x1b1d22, roughness: 0.8 });

const V = (x, y, z) => new THREE.Vector3(x, y, z);

function makeWheel() {
  const g = new THREE.Group();

  const tire = new THREE.Mesh(new THREE.TorusGeometry(0.345, 0.042, 10, 32), matTire);
  tire.rotation.y = Math.PI / 2;
  g.add(tire);

  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.305, 0.016, 8, 32), matMetal);
  rim.rotation.y = Math.PI / 2;
  g.add(rim);

  for (let i = 0; i < 12; i++) {
    const sp = new THREE.Mesh(new THREE.BoxGeometry(0.007, 0.6, 0.007), matMetal);
    sp.rotation.x = (i / 12) * Math.PI * 2;
    g.add(sp);
  }
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.1, 8), matMetal);
  hub.rotation.z = Math.PI / 2;
  g.add(hub);

  return g;
}

export function createBike() {
  const group = new THREE.Group();

  const rearHub = V(0, 0.36, 0.62);
  const frontHub = V(0, 0.36, -0.62);
  const crank = V(0, 0.35, 0.06);
  const seatTop = V(0, 0.94, 0.26);
  const headTop = V(0, 0.88, -0.46);
  const headBot = V(0, 0.66, -0.52);

  const add = m => { group.add(m); return m; };

  // 主车架
  add(tubeBetween(crank, seatTop, 0.026, matFrame));
  add(tubeBetween(seatTop, headTop, 0.024, matFrame));
  add(tubeBetween(crank, headBot, 0.026, matFrame));
  add(tubeBetween(headTop, headBot, 0.030, matFrame));
  add(tubeBetween(crank, rearHub, 0.017, matFrame));
  add(tubeBetween(seatTop, rearHub, 0.017, matFrame));
  [-1, 1].forEach(s => add(tubeBetween(headBot, frontHub, 0.014, matFrame)));

  // 座杆 + 车座
  add(tubeBetween(seatTop, V(0, 1.04, 0.27), 0.014, matMetal));
  const saddle = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.05, 0.30), matSaddle);
  saddle.position.set(0, 1.06, 0.28);
  saddle.rotation.x = -0.06;
  add(saddle);

  // 车把
  add(tubeBetween(headTop, V(0, 1.02, -0.50), 0.018, matMetal));
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.56, 8), matMetal);
  bar.position.set(0, 1.02, -0.50);
  bar.rotation.z = Math.PI / 2;
  add(bar);
  [-1, 1].forEach(s => {
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.14, 8), matGrip);
    grip.position.set(s * 0.235, 1.02, -0.50);
    grip.rotation.z = Math.PI / 2;
    add(grip);
  });
  // 铃铛
  const bell = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.6), matMetal);
  bell.position.set(0.14, 1.055, -0.5);
  add(bell);

  // 车轮
  const rearWheel = makeWheel();
  rearWheel.position.copy(rearHub);
  group.add(rearWheel);
  const frontWheel = makeWheel();
  frontWheel.position.copy(frontHub);
  group.add(frontWheel);

  // 前叉 + 挡泥板(简化)
  const fender = new THREE.Mesh(new THREE.TorusGeometry(0.375, 0.02, 6, 20, Math.PI * 0.7), matDark);
  fender.position.copy(frontHub);
  fender.rotation.y = Math.PI / 2;
  fender.rotation.z = 0.4;
  add(fender);

  // 曲柄 / 牙盘 / 脚踏
  const crankGroup = new THREE.Group();
  crankGroup.position.copy(crank);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.012, 6, 24), matMetal);
  ring.rotation.y = Math.PI / 2;
  ring.position.x = 0.06;
  crankGroup.add(ring);
  [-1, 1].forEach(s => {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.19, 0.032), matMetal);
    arm.position.set(s * 0.09, 0, 0);
    arm.rotation.x = s > 0 ? 0 : 0;
    // 手臂沿 y 向外延伸
    arm.position.y = 0;
    const holder = new THREE.Group();
    holder.rotation.x = s > 0 ? 0 : Math.PI;
    holder.add(arm);
    arm.position.set(s * 0.09, 0.095, 0);
    const pedal = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.018, 0.085), matDark);
    pedal.position.set(s * 0.09, 0.19, 0);
    holder.add(pedal);
    crankGroup.add(holder);
  });
  group.add(crankGroup);

  // 链条(示意)
  const chainTop = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.012, 0.76), matDark);
  chainTop.position.set(0.06, 0.46, 0.32);
  add(chainTop);
  const chainBot = chainTop.clone();
  chainBot.position.y = 0.26;
  add(chainBot);

  // 后货架 + 鱼篮
  const rackMat = new THREE.MeshStandardMaterial({ color: 0x5a5148, roughness: 0.6, metalness: 0.5 });
  add(tubeBetween(V(0, 0.6, 0.72), V(0, 0.78, 0.78), 0.012, rackMat));
  const basket = new THREE.Mesh(
    new THREE.CylinderGeometry(0.17, 0.14, 0.16, 12, 1, true),
    new THREE.MeshStandardMaterial({ color: 0x6b5a3c, roughness: 0.9, side: THREE.DoubleSide })
  );
  basket.position.set(0, 0.86, 0.76);
  add(basket);

  const basketFish = [];
  for (let i = 0; i < 5; i++) {
    const f = new THREE.Mesh(
      new THREE.ConeGeometry(0.035, 0.16, 6),
      new THREE.MeshStandardMaterial({ color: 0x8fb6c9, roughness: 0.35, metalness: 0.5 })
    );
    f.position.set((i % 2 ? 0.05 : -0.05), 0.9 + i * 0.008, 0.76 + (i % 3 - 1) * 0.05);
    f.rotation.set(Math.PI / 2.2, 0, (Math.random() - 0.5) * 0.7);
    f.visible = false;
    add(f);
    basketFish.push(f);
  }

  // 前灯
  const headlight = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8),
    new THREE.MeshBasicMaterial({ color: 0xffe9c9, fog: false }));
  headlight.position.set(0, 0.80, -0.56);
  add(headlight);
  const beam = new THREE.SpotLight(0xffdcb0, 0, 34, 0.46, 0.55, 1.4);
  beam.position.set(0, 0.8, -0.56);
  beam.target.position.set(0, 0.05, -14);
  group.add(beam);
  group.add(beam.target);

  // 尾灯
  const tail = new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 6),
    new THREE.MeshBasicMaterial({ color: 0xff3b2f, fog: false }));
  tail.position.set(0, 0.62, 0.78);
  add(tail);

  // 鹈鹕乘坐点
  const riderMount = new THREE.Group();
  riderMount.position.set(0, 1.06, 0.28);
  group.add(riderMount);

  // 反光片
  const reflectors = [];
  for (let i = 0; i < 4; i++) {
    const r = new THREE.Mesh(new THREE.PlaneGeometry(0.03, 0.06),
      new THREE.MeshBasicMaterial({ color: 0xffa030, fog: false, side: THREE.DoubleSide }));
    r.position.set(i % 2 ? 0.06 : -0.06, 0.36, i < 2 ? -0.66 : 0.66);
    reflectors.push(r);
    group.add(r);
  }

  const pedals = [V(0.09, 0.19, 0), V(-0.09, 0.19, 0)];
  const _tmp = new THREE.Vector3();

  return {
    group, riderMount, crankGroup, rearWheel, frontWheel, basketFish, headlight, beam,
    /** 在 bike 局部空间里取踏板位置(给鹈鹕的脚做简易 IK) */
    getPedals(angle, out = pedals) {
      out[0].set(0.09, 0.35 + Math.cos(angle) * 0.19, 0.06 - Math.sin(angle) * 0.19);
      out[1].set(-0.09, 0.35 + Math.cos(angle + Math.PI) * 0.19, 0.06 - Math.sin(angle + Math.PI) * 0.19);
      return out;
    },
    update(dt, st) {
      const spin = (st.speed / 0.345) * dt;
      rearWheel.rotation.x -= spin;
      frontWheel.rotation.x -= spin;
      crankGroup.rotation.x = -st.crank;
      beam.intensity = st.night * 3.2;
      headlight.material.color.setRGB(1, 0.9 - st.night * 0.1, 0.75 + st.night * 0.2);
      const n = Math.min(5, Math.floor(st.caught / 3));
      for (let i = 0; i < basketFish.length; i++) basketFish[i].visible = i < n;
    },
  };
}
