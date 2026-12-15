import { clamp } from './config.js';

export const ACHIEVEMENTS = [
  { id: 'go', icon: '🚲', name: '启程', desc: '骑出第一米', test: s => s.distance > 1 },
  { id: 'wind', icon: '💨', name: '破风手', desc: '速度超过 20 m/s', test: s => s.maxSpeed > 20 },
  { id: 'first', icon: '🐟', name: '第一条鱼', desc: '抓到第一条鱼', test: s => s.caught >= 1 },
  { id: 'ten', icon: '🎣', name: '海上渔夫', desc: '累计抓到 10 条鱼', test: s => s.caught >= 10 },
  { id: 'sack', icon: '🦤', name: '喉囊满载', desc: '累计抓到 25 条鱼', test: s => s.caught >= 25 },
  { id: 'jump3', icon: '⤴️', name: '三连跳', desc: '起跳 5 次', test: s => s.jumps >= 5 },
  { id: 'airfish', icon: '🪶', name: '空中捕鱼', desc: '在跳跃中抓到鱼', test: s => s.airCatches >= 1 },
  { id: 'wings', icon: '🪽', name: '展翅', desc: '抬起前轮,张开双翼', test: s => s.wingUses >= 1 },
  { id: 'dusk', icon: '🌇', name: '黄昏入夜', desc: '等到太阳沉进海里', test: s => s.night > 0.55 },
  { id: 'stars', icon: '✨', name: '星空漫步', desc: '在夜色里骑行 15 秒', test: (s, tm) => tm.night > 15 },
  { id: 'cinema', icon: '🎬', name: '电影时刻', desc: '电影镜头停留 10 秒', test: (s, tm) => tm.cinema > 10 },
  { id: 'pov', icon: '👀', name: '鹈鹕视角', desc: '用它的眼睛看世界 8 秒', test: (s, tm) => tm.pov > 8 },
  { id: 'km', icon: '🛣️', name: '千里之行', desc: '沿海岸推进 1 公里', test: s => s.distance >= 1000 },
  { id: 'auto', icon: '🤖', name: '放手一搏', desc: '让自动驾驶跑 12 秒', test: (s, tm) => tm.auto > 12 },
];

export class Tracker {
  constructor(onUnlock) {
    this.got = new Set();
    this.onUnlock = onUnlock;
    this.tm = { night: 0, cinema: 0, pov: 0, auto: 0 };
    this.pending = [];
  }
  get count() { return this.got.size; }
  get total() { return ACHIEVEMENTS.length; }

  reset() {
    this.got.clear();
    this.tm = { night: 0, cinema: 0, pov: 0, auto: 0 };
  }

  update(s, dt) {
    if (s.night > 0.5) this.tm.night += dt;
    if (s.camMode === 1) this.tm.cinema += dt;
    if (s.camMode === 2) this.tm.pov += dt;
    if (s.autopilot) this.tm.auto += dt;

    for (const a of ACHIEVEMENTS) {
      if (this.got.has(a.id)) continue;
      if (a.test(s, this.tm)) {
        this.got.add(a.id);
        this.onUnlock && this.onUnlock(a, this.got.size);
      }
    }
  }
}
