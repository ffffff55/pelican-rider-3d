import { CFG } from './config.js';
import { ACHIEVEMENTS } from './achievements.js';

const $ = id => document.getElementById(id);

export class HUD {
  constructor(tracker) {
    this.tracker = tracker;
    this.el = {
      speed: $('speed'), bar: $('speedbar'),
      fish: $('stat-fish'), dist: $('stat-dist'), ach: $('stat-ach'),
      auto: $('auto-badge'),
      cam: $('pill-cam').querySelector('span'),
      sky: $('pill-sky').querySelector('span'),
      q: $('pill-q').querySelector('span'),
      toasts: $('toasts'),
      panel: $('panel'), list: $('ach-list'),
      panelCount: $('panel-count'),
      hint: $('cam-hint'),
      sound: $('btn-sound'),
    };
    this._lastSpeed = -1;
    this._lastDist = -1;
    this._lastCam = '';
    this._lastSky = '';
    this._buildList();
    this._hintTimer = 0;
    $('btn-panel').addEventListener('click', () => this.togglePanel());
    $('panel-close').addEventListener('click', () => this.closePanel());
  }

  _buildList() {
    this.el.list.innerHTML = '';
    this.rows = {};
    for (const a of ACHIEVEMENTS) {
      const li = document.createElement('li');
      li.innerHTML = `<span class="ico">${a.icon}</span><span class="txt"><b>${a.name}</b><span>${a.desc}</span></span>`;
      this.el.list.appendChild(li);
      this.rows[a.id] = li;
    }
  }

  markAch(a) {
    const li = this.rows[a.id];
    if (li) li.classList.add('got');
    const n = this.tracker.count;
    this.el.panelCount.textContent = `${n}/${this.tracker.total}`;
    this.el.ach.textContent = n;
  }

  toast(a, n) {
    const d = document.createElement('div');
    d.className = 'toast';
    d.innerHTML = `<span class="ico">${a.icon}</span><span><b>成就解锁 · ${a.name}</b><br>${a.desc}<span style="opacity:.7">(${n}/${this.tracker.total})</span></span>`;
    this.el.toasts.appendChild(d);
    setTimeout(() => {
      d.classList.add('out');
      setTimeout(() => d.remove(), 450);
    }, 3200);
    while (this.el.toasts.children.length > 3) this.el.toasts.firstChild.remove();
  }

  togglePanel() { this.el.panel.classList.toggle('open'); }
  closePanel() { this.el.panel.classList.remove('open'); }

  camName(mode, name) {
    this.el.cam.textContent = `镜头 ${mode + 1}/5 · ${name}`;
    this.el.hint.textContent = `CAM ${mode + 1} · ${name}`;
    this.el.hint.classList.add('show');
    clearTimeout(this._hintTimer);
    this._hintTimer = setTimeout(() => this.el.hint.classList.remove('show'), 1600);
  }

  setQuality(q) {
    this.el.q.textContent = `画质 ${['低', '中', '高'][q - 1]}`;
  }

  setMuted(m) {
    this.el.sound.textContent = m ? '🔇' : '🔊';
    this.el.sound.classList.toggle('off', m);
  }

  update(st) {
    const kmh = Math.round(st.speed * 3.6);
    if (kmh !== this._lastSpeed) {
      this.el.speed.firstChild.nodeValue = kmh;
      this._lastSpeed = kmh;
    }
    this.el.bar.style.width = `${Math.min(100, (st.speed / CFG.maxSpeed) * 100)}%`;

    const d = Math.floor(st.distance);
    if (d !== this._lastDist) {
      this.el.dist.textContent = d;
      this._lastDist = d;
    }
    this.el.fish.textContent = st.caught;
    this.el.auto.classList.toggle('on', st.autopilot);

    const sky = st.night < 0.15 ? '黄昏' : st.night < 0.4 ? '暮色' :
      st.night < 0.7 ? '入夜' : st.night < 0.92 ? '月夜' : '星夜';
    if (sky !== this._lastSky) { this.el.sky.textContent = sky; this._lastSky = sky; }
  }
}
