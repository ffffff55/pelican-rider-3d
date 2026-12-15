import * as THREE from 'three';

let _glow = null;
/** 径向渐变贴图,用于光晕 / 星星 / 灯光 */
export function glowTexture(inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)') {
  if (_glow) return _glow;
  const s = 128;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  grd.addColorStop(0, inner);
  grd.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  grd.addColorStop(0.55, 'rgba(255,255,255,0.14)');
  grd.addColorStop(1, outer);
  g.fillStyle = grd;
  g.fillRect(0, 0, s, s);
  _glow = new THREE.CanvasTexture(c);
  _glow.colorSpace = THREE.SRGBColorSpace;
  return _glow;
}

/** 路面纹理:沥青 + 车道线,纵向可循环滚动 */
export function roadTexture() {
  const w = 256, h = 512;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = '#22242c';
  g.fillRect(0, 0, w, h);
  // 沥青颗粒
  const img = g.getImageData(0, 0, w, h);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (Math.random() - 0.5) * 34;
    img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
  // 轻微车辙
  g.globalAlpha = 0.10; g.fillStyle = '#0d0f14';
  [0.18, 0.30].forEach(u => g.fillRect(u * w, 0, w * 0.1, h));
  [0.70, 0.82].forEach(u => g.fillRect(u * w, 0, w * 0.1, h));
  g.globalAlpha = 1;
  // 车道虚线(两条分隔线) —— 上半段实,下半段空
  const dash = (u, wdt, a, b, alpha) => {
    g.globalAlpha = alpha; g.fillStyle = '#e8e4d8';
    g.fillRect(u * w - wdt / 2, a * h, wdt, (b - a) * h);
    g.globalAlpha = 1;
  };
  dash(0.170, 0.026 * w, 0.0, 0.46, 0.62);
  dash(0.830, 0.026 * w, 0.0, 0.46, 0.62);
  dash(0.500, 0.022 * w, 0.0, 0.46, 0.55);
  // 边线
  g.globalAlpha = 0.55; g.fillStyle = '#e8e4d8';
  g.fillRect(0.035 * w, 0, 0.012 * w, h);
  g.fillRect(0.953 * w, 0, 0.012 * w, h);
  g.globalAlpha = 1;
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** 月面贴图 */
export function moonTexture() {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d');
  const base = g.createRadialGradient(s * 0.42, s * 0.38, s * 0.05, s / 2, s / 2, s / 2);
  base.addColorStop(0, '#ffffff');
  base.addColorStop(0.72, '#f2f6ff');
  base.addColorStop(1, '#dfe8f8');
  g.fillStyle = base;
  g.beginPath(); g.arc(s / 2, s / 2, s / 2 - 1, 0, Math.PI * 2); g.fill();
  g.save();
  g.beginPath(); g.arc(s / 2, s / 2, s / 2 - 1, 0, Math.PI * 2); g.clip();
  for (let i = 0; i < 18; i++) {
    const r = 8 + Math.random() * 30;
    const x = s / 2 + (Math.random() - 0.5) * s * 0.8;
    const y = s / 2 + (Math.random() - 0.5) * s * 0.8;
    const grd = g.createRadialGradient(x, y, 0, x, y, r);
    grd.addColorStop(0, 'rgba(176,190,214,0.30)');
    grd.addColorStop(1, 'rgba(176,190,214,0)');
    g.fillStyle = grd; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  g.restore();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** 羽毛/翼形:返回一个羽状 2D 形状 */
export function wingShape(len = 1, width = 0.42) {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.bezierCurveTo(len * 0.35, width * 0.55, len * 0.72, width * 0.42, len, width * 0.06);
  s.lineTo(len * 0.94, -width * 0.16);
  s.bezierCurveTo(len * 0.6, -width * 0.3, len * 0.3, -width * 0.26, 0, -width * 0.2);
  s.lineTo(0, 0);
  return s;
}

/** 羽片(带分叉的尾羽) */
export function featherShape(len = 1, width = 0.2) {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.quadraticCurveTo(len * 0.5, width, len, 0.02);
  s.quadraticCurveTo(len * 0.5, -width, 0, 0);
  return s;
}

export function tubeBetween(a, b, r, mat, radial = 8) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const geo = new THREE.CylinderGeometry(r, r, len, radial, 1, false);
  const m = new THREE.Mesh(geo, mat);
  m.position.copy(a).addScaledVector(dir, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  return m;
}

export function taperTube(a, b, ra, rb, mat, radial = 8) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const geo = new THREE.CylinderGeometry(rb, ra, len, radial, 1, false);
  const m = new THREE.Mesh(geo, mat);
  m.position.copy(a).addScaledVector(dir, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
  return m;
}

export function setShadows(obj, cast = true, receive = false) {
  obj.traverse(o => { if (o.isMesh) { o.castShadow = cast; o.receiveShadow = receive; } });
}
