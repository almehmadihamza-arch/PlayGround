/* ============================================================================
   Tiny procedural WebAudio soundscape — no asset downloads, starts on the
   first user gesture and never blocks gameplay.
   ========================================================================== */

export class GameAudio {
  constructor() {
    this.ctx = null;
    this.ready = false;
    this.muted = false;
    this.engine = null;
    this.lastImpact = 0;
  }

  init() {
    if (this.ready) {
      if (this.ctx?.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      this.ctx = ctx;
      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.38;
      master.connect(ctx.destination);
      this.master = master;

      // Shared noise buffer
      const buf = ctx.createBuffer(1, ctx.sampleRate * 1.5, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      this.noise = buf;

      // Engine: two stacked oscillators through a low-pass
      const engGain = ctx.createGain();
      engGain.gain.value = 0.0001;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 520;
      lp.Q.value = 0.8;
      const osc1 = ctx.createOscillator();
      osc1.type = 'sawtooth';
      osc1.frequency.value = 48;
      const osc2 = ctx.createOscillator();
      osc2.type = 'square';
      osc2.frequency.value = 24;
      const g2 = ctx.createGain();
      g2.gain.value = 0.45;
      const g1 = ctx.createGain();
      g1.gain.value = 0.55;
      osc1.connect(g1).connect(lp);
      osc2.connect(g2).connect(lp);
      lp.connect(engGain).connect(master);
      osc1.start();
      osc2.start();
      this.engine = { gain: engGain, lp, osc1, osc2, target: 0.0001 };

      // Tire squeal / scrub noise
      const tireSrc = ctx.createBufferSource();
      tireSrc.buffer = buf;
      tireSrc.loop = true;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1550;
      bp.Q.value = 3.2;
      const tg = ctx.createGain();
      tg.gain.value = 0.0001;
      tireSrc.connect(bp).connect(tg).connect(master);
      tireSrc.start();
      this.tire = { gain: tg, bp };

      // Continuous scrape loop (dangling metal on asphalt)
      const scrSrc = ctx.createBufferSource();
      scrSrc.buffer = buf;
      scrSrc.loop = true;
      const scrHp = ctx.createBiquadFilter();
      scrHp.type = 'bandpass';
      scrHp.frequency.value = 2650;
      scrHp.Q.value = 1.4;
      const sg = ctx.createGain();
      sg.gain.value = 0.0001;
      scrSrc.connect(scrHp).connect(sg).connect(master);
      scrSrc.start();
      this.scrape = { gain: sg };

      this.ready = true;
    } catch (err) {
      console.warn('Audio unavailable', err);
    }
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.38, this.ctx.currentTime, 0.03);
  }

  update({ speed01, throttle, skid, scrape, airborne, active }) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const e = this.engine;
    // Fake a 4-speed gearbox so the engine note rises and falls
    let rpm;
    if (speed01 < 0.24) rpm = 0.16 + speed01 * 3.1;
    else if (speed01 < 0.52) rpm = 0.24 + (speed01 - 0.24) * 2.5;
    else if (speed01 < 0.8) rpm = 0.3 + (speed01 - 0.52) * 2.3;
    else rpm = 0.36 + (speed01 - 0.8) * 2.0;
    rpm = Math.min(1.15, rpm + throttle * 0.14 * (1 - speed01 * 0.4));
    const f = 42 + rpm * 118;
    e.osc1.frequency.setTargetAtTime(f, t, 0.045);
    e.osc2.frequency.setTargetAtTime(f * 0.5, t, 0.045);
    e.lp.frequency.setTargetAtTime(360 + rpm * 900 + throttle * 420, t, 0.06);
    const eg = active && !airborne ? 0.035 + throttle * 0.055 + rpm * 0.015 : 0.012;
    e.gain.gain.setTargetAtTime(eg, t, 0.07);

    this.tire.gain.gain.setTargetAtTime(Math.min(0.09, skid * 0.095), t, 0.05);
    this.tire.bp.frequency.setTargetAtTime(1250 + skid * 950, t, 0.08);
    this.scrape.gain.gain.setTargetAtTime(Math.min(0.11, scrape * 0.12), t, 0.04);
  }

  impact(power = 1, kind = 'metal') {
    if (!this.ready) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    if (now - this.lastImpact < 0.045) return;
    this.lastImpact = now;
    const p = Math.min(2.4, power);
    // Low thump
    const osc = ctx.createOscillator();
    const og = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(kind === 'glass' ? 170 : 95, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.24);
    og.gain.setValueAtTime(0.0001, now);
    og.gain.exponentialRampToValueAtTime(0.62 * p, now + 0.008);
    og.gain.exponentialRampToValueAtTime(0.0001, now + 0.32);
    osc.connect(og).connect(this.master);
    osc.start(now);
    osc.stop(now + 0.35);

    // Noise crunch
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 0.85 + Math.random() * 0.3;
    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(2400 + p * 700, now);
    filt.frequency.exponentialRampToValueAtTime(380, now + 0.28);
    filt.Q.value = 0.9;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, now);
    ng.gain.exponentialRampToValueAtTime(0.38 * p, now + 0.012);
    ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.36);
    src.connect(filt).connect(ng).connect(this.master);
    src.start(now, Math.random() * 0.5, 0.45);
  }

  glass() {
    if (!this.ready) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 1.25;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 3200;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.3, now + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);
    src.connect(hp).connect(g).connect(this.master);
    src.start(now, Math.random() * 0.4, 0.5);
    // sparkly tinkles
    for (let i = 0; i < 4; i++) {
      const o = ctx.createOscillator();
      const og = ctx.createGain();
      o.type = 'triangle';
      const f0 = 1900 + Math.random() * 2800;
      o.frequency.setValueAtTime(f0, now + i * 0.018);
      o.frequency.exponentialRampToValueAtTime(f0 * 0.72, now + i * 0.018 + 0.16);
      og.gain.setValueAtTime(0.0001, now + i * 0.018);
      og.gain.exponentialRampToValueAtTime(0.075, now + i * 0.018 + 0.006);
      og.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.018 + 0.22);
      o.connect(og).connect(this.master);
      o.start(now + i * 0.018);
      o.stop(now + i * 0.018 + 0.25);
    }
  }

  hubcap() {
    if (!this.ready) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    for (let i = 0; i < 3; i++) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      const f = 900 + i * 420 + Math.random() * 180;
      o.frequency.setValueAtTime(f, now + i * 0.055);
      o.frequency.exponentialRampToValueAtTime(f * 0.84, now + i * 0.055 + 0.3);
      g.gain.setValueAtTime(0.0001, now + i * 0.055);
      g.gain.exponentialRampToValueAtTime(0.09 / (1 + i), now + i * 0.055 + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.055 + 0.4);
      o.connect(g).connect(this.master);
      o.start(now + i * 0.055);
      o.stop(now + i * 0.055 + 0.44);
    }
  }

  ui() {
    if (!this.ready) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(720, now);
    o.frequency.exponentialRampToValueAtTime(1080, now + 0.055);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.055, now + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
    o.connect(g).connect(this.master);
    o.start(now);
    o.stop(now + 0.13);
  }
}
