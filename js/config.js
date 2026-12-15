// 全局调参
export const CFG = {
  lanes: [-3.6, 0, 3.6],   // 车道中心 x
  roadHalf: 6,             // 路面半宽
  shoreX: -30,             // 海岸线 x
  seaY: -1.15,             // 海平面高度
  maxSpeed: 26,            // m/s
  cruiseSpeed: 11.5,       // 松手巡航速度
  accel: 5.2,
  brake: 9.5,
  gravity: -22,
  jumpV: 7.6,
  cycleDur: 78,            // 黄昏→深夜单程秒数
  shadowY: 0,
};

export const lerp = (a, b, t) => a + (b - a) * t;
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const damp = (cur, target, lambda, dt) => lerp(cur, target, 1 - Math.exp(-lambda * dt));
export const mod = (n, m) => ((n % m) + m) % m;
export const rand = (a = 0, b = 1) => a + Math.random() * (b - a);
export const pick = arr => arr[(Math.random() * arr.length) | 0];
