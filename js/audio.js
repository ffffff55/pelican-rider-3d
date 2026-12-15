import { clamp, lerp } from './config.js';

/**
 * 全部音色实时合成:风声、胎噪、海浪、音乐(随踏频变速)、以及各种音效。
 */
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.ready = false;
    this.muted = false;
    this.bpm = 68;
    this.step = 0;
    this.nextStep = 0;
    this.bar = 0;
    this.roots = [0, -4, 3, -2];
    this.scale = [0, 3, 5, 7, 10, 12, 15, 19];
    this.arpStep = 0;
  }

  async start() {
    if (this.ctx) { await this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    const ctx = new AC();
    this.ctx = ctx;

    const master = ctx.createGain();
    master.gain.value = 0.0001;
    master.connect(ctx.destination);

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 22;
    comp.ratio.value = 3.5;
    comp.attack.value = 0.004;
    comp.release.value = 0.22;
    comp.connect(master);

    this.master = master;
    this.comp = comp;

    this.music = ctx.createGain();
    this.music.gain.value = 0.55;
    this.music.connect(comp);

    this.amb = ctx.createGain();
    this.amb.gain.value = 0.9;
    this.amb.connect(comp);

    this.sfx = ctx.createGain();
    this.sfx.gain.value = 0.85;
    this.sfx.connect(comp);

    // 音乐延迟
    const delay = ctx.createDelay(1.0);
    delay.delayTime.value = 0.32;
    const fb = ctx.createGain();
    fb.gain.value = 0.3;
    const wet = ctx.createGain();
    wet.gain.value = 0.28;
    delay.connect(fb); fb.connect(delay);
    delay.connect(wet); wet.connect(this.music);
    this.delay = delay;

    // 噪声缓冲
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;

    this._ambience();
    this.nextStep = ctx.currentTime + 0.15;
    this.ready = true;

    master.gain.cancelScheduledValues(ctx.currentTime);
    master.gain.setTargetAtTime(this.muted ? 0 : 0.8, ctx.currentTime, 0.8);
  }

  _ambience() {
    const ctx = this.ctx;

    // 风
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = this.noiseBuf;
    windSrc.loop = true;
    const windFilt = ctx.createBiquadFilter();
    windFilt.type = 'bandpass';
    windFilt.frequency.value = 520;
    windFilt.Q.value = 0.7;
    const windGain = ctx.createGain();
    windGain.gain.value = 0.03;
    windSrc.connect(windFilt).connect(windGain).connect(this.amb);
    windSrc.start();
    this.windFilt = windFilt;
    this.windGain = windGain;

    // 胎噪
    const tireSrc = ctx.createBufferSource();
    tireSrc.buffer = this.noiseBuf;
    tireSrc.loop = true;
    const tireFilt = ctx.createBiquadFilter();
    tireFilt.type = 'lowpass';
    tireFilt.frequency.value = 240;
    tireFilt.Q.value = 1.4;
    const tireGain = ctx.createGain();
    tireGain.gain.value = 0.02;
    tireSrc.connect(tireFilt).connect(tireGain).connect(this.amb);
    tireSrc.start();
    this.tireFilt = tireFilt;
    this.tireGain = tireGain;

    // 海浪:低频噪声 + 慢速 LFO 起伏
    const waveSrc = ctx.createBufferSource();
    waveSrc.buffer = this.noiseBuf;
    waveSrc.loop = true;
    const waveFilt = ctx.createBiquadFilter();
    waveFilt.type = 'lowpass';
    waveFilt.frequency.value = 420;
    const waveGain = ctx.createGain();
    waveGain.gain.value = 0.035;
    waveSrc.connect(waveFilt).connect(waveGain).connect(this.amb);
    waveSrc.start();
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.11;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.028;
    lfo.connect(lfoGain).connect(waveGain.gain);
    lfo.start();
    this.waveGain = waveGain;
  }

  setMuted(m) {
    this.muted = m;
    if (!this.ctx) return;
    this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.12);
  }

  /* ---------------- 音乐 ---------------- */
  _note(freq, time, dur, type, gain, filterFreq, dest, detune = 0) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    if (detune) o.detune.value = detune;
    const g = ctx.createGain();
    g.gain.value = 0;
    let node = o;
    if (filterFreq) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = filterFreq;
      f.Q.value = 0.8;
      o.connect(f);
      node = f;
    }
    node.connect(g).connect(dest || this.music);
    const a = Math.min(0.02, dur * 0.2);
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(gain, time + a);
    g.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    o.start(time);
    o.stop(time + dur + 0.05);
    return g;
  }

  _kick(time, dest) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = 'sine';
    const g = ctx.createGain();
    o.frequency.setValueAtTime(150, time);
    o.frequency.exponentialRampToValueAtTime(42, time + 0.13);
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(0.7, time + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.34);
    o.connect(g).connect(dest || this.music);
    o.start(time); o.stop(time + 0.36);
  }

  _noise(time, dur, gain, type, freq, q = 1, dest) {
    const ctx = this.ctx;
    const s = ctx.createBufferSource();
    s.buffer = this.noiseBuf;
    s.loop = true;
    s.playbackRate.value = 1;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(gain, time + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    s.connect(f).connect(g).connect(dest || this.music);
    s.start(time);
    s.stop(time + dur + 0.02);
  }

  _scheduleStep(step, time) {
    const beat = step % 16;
    const bar = Math.floor(step / 16) % 4;
    const root = this.roots[bar];
    const rootHz = 110 * Math.pow(2, root / 12);

    // 鼓
    if (beat === 0 || beat === 8) this._kick(time);
    if (beat === 6 || beat === 14) this._kick(time, this.music);
    if (beat === 4 || beat === 12) this._noise(time, 0.16, 0.13, 'bandpass', 1900, 1.2, this.music);
    if (beat % 2 === 1) this._noise(time, 0.045, 0.05, 'highpass', 8200, 1, this.music);

    // 贝斯
    const bassPat = [0, -1, 0, 7, -1, 0, 3, -1, 0, -1, 10, -1, 7, 3, -1, 0];
    const b = bassPat[beat];
    if (b >= 0) {
      const f = rootHz * Math.pow(2, b / 12);
      this._note(f, time, 0.3, 'sawtooth', 0.16, 340, this.music);
      this._note(f / 2, time, 0.26, 'sine', 0.12, 0, this.music);
    }

    // 琶音(每 2 步)
    if (step % 2 === 0) {
      const seq = [0, 2, 4, 5, 4, 2, 7, 5];
      const semi = this.scale[seq[this.arpStep % seq.length] % this.scale.length];
      this.arpStep++;
      const f = rootHz * 4 * Math.pow(2, semi / 12);
      this._note(f, time + 0.01, 0.22, 'triangle', 0.045, 0, this.delay);
    }

    // Pad:每小节
    if (beat === 0) {
      [0, 7, 12, 15].forEach((s, i) => {
        const f = rootHz * Math.pow(2, s / 12) * (i === 3 ? 2 : 1);
        this._note(f, time, 1.9, 'sawtooth', 0.018, 780, this.music, i % 2 ? 7 : -7);
      });
    }
  }

  update(dt, st) {
    if (!this.ready) return;
    const ctx = this.ctx;

    // 环境声随速度
    const spd = st.speed;
    this.windFilt.frequency.setTargetAtTime(360 + spd * 55, ctx.currentTime, 0.25);
    this.windGain.gain.setTargetAtTime(0.02 + spd * 0.0042, ctx.currentTime, 0.3);
    this.tireGain.gain.setTargetAtTime(0.012 + spd * 0.0034, ctx.currentTime, 0.3);
    this.tireFilt.frequency.setTargetAtTime(180 + spd * 14, ctx.currentTime, 0.3);

    // 节拍跟随踏频
    const targetBpm = clamp(58 + spd * 2.9, 58, 146);
    this.bpm = lerp(this.bpm, targetBpm, 1 - Math.exp(-1.4 * dt));
    const stepDur = 60 / this.bpm / 4;

    let guard = 0;
    while (this.nextStep < ctx.currentTime + 0.14 && guard++ < 32) {
      this._scheduleStep(this.step, this.nextStep);
      this.nextStep += stepDur;
      this.step = (this.step + 1) % 64;
    }
    if (this.nextStep < ctx.currentTime) this.nextStep = ctx.currentTime + 0.05;
  }

  /* ---------------- 音效 ---------------- */
  catchFish(combo = 1) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const base = 660 * Math.pow(2, Math.min(combo, 6) / 12);
    this._note(base, t, 0.22, 'triangle', 0.16, 0, this.sfx);
    this._note(base * 1.5, t + 0.07, 0.26, 'triangle', 0.12, 0, this.sfx);
    this._noise(t, 0.18, 0.12, 'bandpass', 1600, 1.4, this.sfx);
  }

  jump() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(320, t);
    o.frequency.exponentialRampToValueAtTime(760, t + 0.16);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.12, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    o.connect(g).connect(this.sfx);
    o.start(t); o.stop(t + 0.32);
    this._noise(t, 0.28, 0.07, 'bandpass', 900, 0.7, this.sfx);
  }

  land(force = 1) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(120, t);
    o.frequency.exponentialRampToValueAtTime(38, t + 0.2);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.28 * force, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    o.connect(g).connect(this.sfx);
    o.start(t); o.stop(t + 0.32);
    this._noise(t, 0.12, 0.1 * force, 'lowpass', 600, 1, this.sfx);
  }

  flap() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this._noise(t, 0.26, 0.16, 'bandpass', 640, 0.6, this.sfx);
    this._noise(t + 0.24, 0.22, 0.1, 'bandpass', 520, 0.6, this.sfx);
  }

  bell() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    [1760, 2640].forEach((f, i) => {
      const o = this.ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = f;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t + i * 0.06);
      g.gain.linearRampToValueAtTime(0.09, t + i * 0.06 + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.06 + 0.7);
      o.connect(g).connect(this.sfx);
      o.start(t + i * 0.06); o.stop(t + i * 0.06 + 0.75);
    });
  }

  achievement() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    [0, 4, 7, 12].forEach((s, i) => {
      const f = 523.25 * Math.pow(2, s / 12);
      this._note(f, t + i * 0.075, 0.42, 'triangle', 0.1, 0, this.sfx);
    });
    this._note(1046.5, t + 0.3, 0.7, 'sine', 0.06, 0, this.sfx);
  }

  escape() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this._note(220, t, 0.16, 'sawtooth', 0.05, 900, this.sfx);
    this._note(180, t + 0.1, 0.2, 'sawtooth', 0.04, 700, this.sfx);
  }
}
