// Tiny procedural WebAudio layer: engine, tyre squeal, crashes and glass. Zero assets.
export class GameAudio {
  constructor() {
    this.ctx = null; this.master = null; this.muted = false; this.engineOn = false;
    this.engineGain = null; this.skidGain = null; this.osc = []; this.lastCrash = 0;
  }
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {}); return; }
    try {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      const ctx = this.ctx = new AC();
      this.master = ctx.createGain(); this.master.gain.value = this.muted ? 0 : 0.55; this.master.connect(ctx.destination);
      // --- engine: two detuned oscillators + sub, low-passed
      const eg = this.engineGain = ctx.createGain(); eg.gain.value = 0.0;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420; lp.Q.value = 1.2;
      eg.connect(lp); lp.connect(this.master); this.engineLP = lp;
      const mk = (type, det, gain) => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = 45; o.detune.value = det; const g = ctx.createGain(); g.gain.value = gain; o.connect(g); g.connect(eg); o.start(); return o; };
      this.osc = [mk('sawtooth', -6, 0.42), mk('sawtooth', 7, 0.36), mk('triangle', 0, 0.5)];
      // --- tyre / wind noise
      const len = ctx.sampleRate * 2; const buf = ctx.createBuffer(1, len, ctx.sampleRate); const d = buf.getChannelData(0); let last = 0;
      for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = last * 0.72 + w * 0.28; d[i] = last; }
      this.noise = buf;
      const sg = this.skidGain = ctx.createGain(); sg.gain.value = 0; const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1450; bp.Q.value = 1.8;
      const ns = ctx.createBufferSource(); ns.buffer = buf; ns.loop = true; ns.connect(bp); bp.connect(sg); sg.connect(this.master); ns.start();
      const wg = this.windGain = ctx.createGain(); wg.gain.value = 0; const wf = ctx.createBiquadFilter(); wf.type = 'lowpass'; wf.frequency.value = 500;
      const ws = ctx.createBufferSource(); ws.buffer = buf; ws.loop = true; ws.playbackRate.value = 0.6; ws.connect(wf); wf.connect(wg); wg.connect(this.master); ws.start();
      this.skidBP = bp;
    } catch (e) { this.ctx = null; }
  }
  toggleMute() { this.muted = !this.muted; if (this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.55, this.ctx.currentTime, 0.03); return this.muted; }
  updateEngine(rpm, throttle, speed, skid) {
    if (!this.ctx || !this.engineGain) return;
    const t = this.ctx.currentTime;
    const f = 34 + rpm * 0.00095 * 62;
    this.osc[0].frequency.setTargetAtTime(f, t, 0.04); this.osc[1].frequency.setTargetAtTime(f * 1.005, t, 0.04); this.osc[2].frequency.setTargetAtTime(f * 0.5, t, 0.05);
    this.engineGain.gain.setTargetAtTime(0.035 + throttle * 0.06 + Math.min(1, speed / 55) * 0.035, t, 0.06);
    this.engineLP.frequency.setTargetAtTime(320 + throttle * 900 + speed * 14, t, 0.08);
    this.skidGain.gain.setTargetAtTime(skid * 0.15, t, 0.06);
    this.windGain.gain.setTargetAtTime(Math.min(0.12, speed * 0.0017), t, 0.15);
    if (this.skidBP) this.skidBP.frequency.setTargetAtTime(1150 + speed * 8 + skid * 500, t, 0.1);
  }
  _noiseBurst(dur, freq, q, gain, type = 'bandpass', rate = 1) {
    if (!this.ctx) return; const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this.noise; src.playbackRate.value = rate; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(this.master); src.start(t); src.stop(t + dur + 0.02);
  }
  _tone(type, f0, f1, dur, gain, delay = 0) {
    if (!this.ctx) return; const ctx = this.ctx, t = ctx.currentTime + delay;
    const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + 0.02);
  }
  crash(s, kind = 'box') {
    if (!this.ctx) return; const now = this.ctx.currentTime; if (now - this.lastCrash < 0.055) return; this.lastCrash = now;
    const k = Math.min(1.6, Math.max(0.15, s));
    this._tone('sine', 130, 34, 0.3, 0.75 * k); this._tone('square', 86, 30, 0.18, 0.22 * k);
    this._noiseBurst(0.22 + k * 0.22, kind === 'pole' ? 1500 : 620, 0.7, 0.55 * k, 'bandpass', 0.75);
    this._noiseBurst(0.12, 3900, 1.2, 0.24 * k, 'highpass', 1.3);
    if (k > 0.6) this._tone('triangle', 210 + Math.random() * 80, 120, 0.45, 0.12 * k, 0.03);
  }
  glass(s = 0.7) {
    if (!this.ctx) return; const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this.noise; src.playbackRate.value = 1.7; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 3300;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.24 * Math.min(1.2, s + 0.2), t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);
    src.connect(f); f.connect(g); g.connect(this.master); src.start(t); src.stop(t + 0.46);
    for (let i = 0; i < 5; i++) this._tone('sine', 2600 + Math.random() * 3800, 1800 + Math.random() * 1600, 0.16 + Math.random() * 0.2, 0.055 + Math.random() * 0.045, i * 0.025 + Math.random() * 0.04);
  }
  clank(g = 1) {
    if (!this.ctx) return;
    this._tone('triangle', 880 + Math.random() * 500, 420, 0.32, 0.09 * g);
    this._tone('sine', 2100 + Math.random() * 1600, 1700, 0.22, 0.045 * g, 0.01);
    this._tone('sine', 140, 62, 0.16, 0.2 * g);
  }
}
