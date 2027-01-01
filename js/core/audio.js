const NOTE = (n) => 440 * 2 ** ((n - 69) / 12);
const pick = (list) => list[Math.floor(Math.random() * list.length)];

/** Five-note scales and four-bar harmonies. Numbers are MIDI notes. */
const SCORES = {
  calm: { bpm: 66, roots: [45, 41, 48, 43], chord: [0, 7, 12, 16], scale: [57, 60, 62, 64, 67, 69, 72, 74, 76], mallet: 0.55, pad: 0.5, bass: 0.35, drum: 0,
    tune: ['4 . . 3 . . 2 . 1 . . . . . . .', '2 . . 3 . . 4 . . . 5 . . . . .', '6 . . 5 . . 4 . 3 . . . 2 . . .', '1 . . . 2 . . . 0 . . . . . . .'] },
  fight: { bpm: 124, roots: [45, 45, 41, 43], chord: [0, 7, 12, 15], scale: [57, 60, 62, 64, 67, 69, 72, 74, 76], mallet: 0.4, pad: 0.24, bass: 0.7, drum: 1,
    tune: ['5 . 5 . 4 . 5 . 6 . 5 . 4 . 3 .', '5 . 5 . 4 . 5 . 3 . . . 2 . 3 .', '4 . 4 . 3 . 4 . 5 . 4 . 3 . 1 .', '2 . 3 . 4 . 5 . 6 . 6 . 7 . . .'] },
  ship: { bpm: 104, roots: [48, 43, 45, 41], chord: [0, 7, 12, 16], scale: [60, 62, 64, 67, 69, 72, 74, 76, 79], mallet: 0.5, pad: 0.42, bass: 0.5, drum: 0.45,
    tune: ['0 . 2 . 3 . 4 . 5 . . . 4 . 3 .', '4 . . . 3 . 2 . 3 . . . . . . .', '2 . 3 . 4 . 5 . 7 . . . 6 . 5 .', '4 . . . 5 . . . 3 . . . . . . .'] },
  dawnA: { bpm: 56, roots: [48, 45, 41, 43], chord: [0, 7, 14, 16], scale: [60, 62, 64, 67, 69, 72, 74, 76, 79], mallet: 0.34, pad: 0.4, bass: 0.2, drum: 0,
    tune: ['4 . . . . . . . 3 . . . . . . .', '2 . . . . . . . . . . . . . . .', '1 . . . . . 2 . . . . . . . . .', '0 . . . . . . . . . . . . . . .'] },
  dawnB: { bpm: 76, roots: [48, 43, 41, 48], chord: [0, 7, 12, 16], scale: [60, 62, 64, 67, 69, 72, 74, 76, 79], mallet: 0.6, pad: 0.55, bass: 0.4, drum: 0.18,
    tune: ['2 . 3 . 4 . . . 5 . 4 . 3 . . .', '4 . . . 5 . 7 . 6 . . . 5 . . .', '5 . 6 . 7 . . . 5 . 4 . 3 . 2 .', '3 . . . 2 . . . 0 . . . . . . .'] },
};
const VOICES = { kram: 150, nuan: 235, mekha: 420, fueang: 118 };

/** All sound is made here, from noise and oscillators. Without permission to play it stays silent. */
export class Sound {
  constructor(settings) {
    this.settings = settings;
    this.ctx = null;
    this.score = 'calm';
    this.held = false;
    this.beat = 0;
    this.nextBeat = 0;
    this.ear = { x: 0, y: 0, z: 0, rx: 1, rz: 0 };
    document.addEventListener('visibilitychange', () => {
      if (!this.ctx) return;
      if (document.hidden) this.ctx.suspend().catch(() => {});
      else this.ctx.resume().catch(() => {});
    });
  }

  /** Must be called from a click or a key. */
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    try {
      this.build(new Context({ latencyHint: 'interactive' }));
    } catch {
      this.ctx = null;
    }
  }

  build(ctx) {
    this.ctx = ctx;
    const gain = (v, to) => {
      const g = ctx.createGain();
      g.gain.value = v;
      g.connect(to);
      return g;
    };
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -14;
    limit.ratio.value = 5;
    limit.release.value = 0.18;
    limit.connect(ctx.destination);
    this.out = limit;
    this.master = gain(0, limit);
    this.duck = gain(1, this.master);
    this.music = gain(0, this.duck);
    this.effects = gain(0, this.master);
    this.world = gain(1, this.effects);

    const n = ctx.sampleRate * 4;
    this.noise = ctx.createBuffer(1, n, ctx.sampleRate);
    this.brown = ctx.createBuffer(1, n, ctx.sampleRate);
    const w = this.noise.getChannelData(0);
    const b = this.brown.getChannelData(0);
    let low = 0;
    for (let i = 0; i < n; i++) {
      w[i] = Math.random() * 2 - 1;
      low = (low + 0.02 * w[i]) / 1.02;
      b[i] = low * 3.4;
    }
    const tail = ctx.createBuffer(2, ctx.sampleRate * 2.4, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = tail.getChannelData(c);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3.2;
    }
    const room = ctx.createConvolver();
    room.buffer = tail;
    room.connect(gain(0.42, this.master));
    this.room = room;
    this.wetMusic = gain(0.35, room);
    this.music.connect(this.wetMusic);
    this.wetWorld = gain(0.16, room);
    this.world.connect(this.wetWorld);

    this.rain = this.loop(this.noise, [['highpass', 900], ['lowpass', 6800]], 0);
    this.gutter = this.loop(this.brown, [['bandpass', 420, 0.6]], 0);
    this.city = this.loop(this.brown, [['lowpass', 150]], 0.25);
    this.engine = this.motor();
    this.swarm = this.hum();
    this.volumes();
    this.nextBeat = ctx.currentTime + 0.4;
  }

  loop(buffer, filters, level, to = this.world) {
    const { ctx } = this;
    const s = ctx.createBufferSource();
    s.buffer = buffer;
    s.loop = true;
    let node = s;
    for (const [type, f, q = 0.7] of filters) {
      const b = ctx.createBiquadFilter();
      b.type = type;
      b.frequency.value = f;
      b.Q.value = q;
      node.connect(b);
      node = b;
    }
    const g = ctx.createGain();
    g.gain.value = level;
    node.connect(g).connect(to);
    s.start(0, Math.random() * 3);
    return g.gain;
  }

  /** A long-tail engine: two low saws chopped by the firing of the cylinders. */
  motor() {
    const { ctx } = this;
    const out = ctx.createGain();
    out.gain.value = 0;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 380;
    const chop = ctx.createGain();
    chop.gain.value = 0.55;
    const osc = [1, 1.5, 0.5].map((k, i) => {
      const o = ctx.createOscillator();
      o.type = i === 2 ? 'square' : 'sawtooth';
      o.frequency.value = 46 * k;
      o.connect(chop);
      o.start();
      return [o, k];
    });
    const fire = ctx.createOscillator();
    fire.type = 'square';
    fire.frequency.value = 11;
    const depth = ctx.createGain();
    depth.gain.value = 0.4;
    fire.connect(depth).connect(chop.gain);
    fire.start();
    chop.connect(lp).connect(out).connect(this.world);
    const wind = this.loop(this.noise, [['bandpass', 700, 0.5]], 0);
    return { out: out.gain, lp: lp.frequency, osc, fire: fire.frequency, wind };
  }

  hum() {
    const { ctx } = this;
    const out = ctx.createGain();
    out.gain.value = 0;
    const pan = ctx.createStereoPanner();
    for (const f of [196, 197.4, 294.5]) {
      const o = ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.value = f;
      o.connect(out);
      o.start();
    }
    out.connect(pan).connect(this.world);
    return { out: out.gain, pan: pan.pan };
  }

  volumes() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const s = this.settings;
    this.master.gain.setTargetAtTime(s.master * 0.9, t, 0.05);
    this.music.gain.setTargetAtTime(s.music * 0.62, t, 0.05);
    this.effects.gain.setTargetAtTime(s.effects, t, 0.05);
  }

  hold(on) {
    this.held = on;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.duck.gain.setTargetAtTime(on ? 0.25 : 1, t, 0.12);
    this.world.gain.setTargetAtTime(on ? 0.12 : 1, t, 0.12);
  }

  mood(name) {
    if (this.score === name) return;
    this.score = name;
    if (this.ctx) {
      this.beat = 0;
      this.nextBeat = Math.max(this.nextBeat, this.ctx.currentTime + 0.5);
    }
  }

  /* Building blocks */

  /** Where a sound in the street reaches the ear: louder when near, left or right of the camera. */
  spot(p, level) {
    const { ctx } = this;
    const g = ctx.createGain();
    if (!p) {
      g.gain.value = level;
      g.connect(this.world);
      return g;
    }
    const dx = p.x - this.ear.x;
    const dy = p.y - this.ear.y;
    const dz = p.z - this.ear.z;
    const d = Math.hypot(dx, dy, dz);
    g.gain.value = level / (1 + (d / 7) ** 1.4);
    const pan = ctx.createStereoPanner();
    pan.pan.value = Math.max(-0.85, Math.min(0.85, (dx * this.ear.rx + dz * this.ear.rz) / Math.max(d, 1.5)));
    g.connect(pan).connect(this.world);
    return g;
  }

  tone(to, { type = 'sine', from, till = from, at = 0, attack = 0.004, hold = 0, decay = 0.2, level = 0.3 }) {
    const { ctx } = this;
    const t = ctx.currentTime + at;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    if (till !== from) o.frequency.exponentialRampToValueAtTime(till, t + attack + hold + decay);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(level, t + attack);
    g.gain.setValueAtTime(level, t + attack + hold);
    g.gain.exponentialRampToValueAtTime(level * 0.001, t + attack + hold + decay);
    o.connect(g).connect(to);
    o.start(t);
    o.stop(t + attack + hold + decay + 0.02);
  }

  hiss(to, { type = 'bandpass', from, till = from, q = 1, at = 0, attack = 0.003, decay = 0.2, level = 0.3, buffer = this.noise }) {
    const { ctx } = this;
    const t = ctx.currentTime + at;
    const s = ctx.createBufferSource();
    s.buffer = buffer;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(from, t);
    if (till !== from) f.frequency.exponentialRampToValueAtTime(till, t + attack + decay);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(level, t + attack);
    g.gain.exponentialRampToValueAtTime(level * 0.001, t + attack + decay);
    s.connect(f).connect(g).connect(to);
    s.start(t, Math.random() * 3);
    s.stop(t + attack + decay + 0.02);
  }

  metal(to, base, level, decay, at = 0) {
    [1, 1.47, 2.09, 2.76, 3.71].forEach((k, i) => this.tone(to, { from: base * k * (1 + (Math.random() - 0.5) * 0.01), at, decay: decay / (1 + i * 0.5), level: level / (1 + i * 0.7) }));
  }

  play(name, p = null, k = 0) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    SOUNDS[name]?.(this, p, k);
  }

  /* Score */

  mallet(f, t, level) {
    const at = t - this.ctx.currentTime;
    this.tone(this.music, { from: f, at, decay: 0.95, level: level * 0.34 });
    this.tone(this.music, { from: f * 3.98, at, decay: 0.16, level: level * 0.12 });
    this.tone(this.music, { type: 'triangle', from: f * 2, at, decay: 0.32, level: level * 0.07 });
  }

  pad(notes, t, length, level) {
    const { ctx } = this;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(420, t);
    lp.frequency.linearRampToValueAtTime(1150, t + length * 0.5);
    lp.frequency.linearRampToValueAtTime(420, t + length * 1.15);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(level * 0.075, t + length * 0.35);
    g.gain.setValueAtTime(level * 0.075, t + length * 0.8);
    g.gain.linearRampToValueAtTime(0, t + length * 1.2);
    lp.connect(g).connect(this.music);
    for (const m of notes) {
      for (const cents of [-6, 6]) {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = NOTE(m);
        o.detune.value = cents;
        o.connect(lp);
        o.start(t);
        o.stop(t + length * 1.22);
      }
    }
  }

  /** One sixteenth of the score. */
  tick(t) {
    const S = SCORES[this.score];
    const step = this.beat % 16;
    const bar = Math.floor(this.beat / 16) % 4;
    const verse = Math.floor(this.beat / 64) % 3;
    const at = t - this.ctx.currentTime;
    const sixteenth = 15 / S.bpm;
    if (step === 0) this.pad(S.chord.map((c) => S.roots[bar] + 12 + c), t, sixteenth * 16, S.pad);
    const degree = S.tune[bar].split(' ')[step];
    if (degree !== '.' && !(verse === 2 && S.drum === 0 && bar % 2 === 1)) {
      const up = verse === 1 && S.drum === 0 ? 12 : 0;
      this.mallet(NOTE(S.scale[+degree] + up), t + (Math.random() - 0.5) * 0.012, S.mallet * (0.8 + Math.random() * 0.25));
    }
    const bass = S.drum >= 1 ? [0, 3, 6, 8, 11, 14] : S.drum > 0.3 ? [0, 6, 10] : [0, 10];
    if (S.bass && bass.includes(step)) this.tone(this.music, { type: 'triangle', from: NOTE(S.roots[bar] - (step === 11 ? 5 : 0)), at, attack: 0.01, decay: S.drum >= 1 ? 0.26 : 0.9, level: S.bass * 0.3 });
    if (S.drum) {
      const hit = (from, level, decay) => this.tone(this.music, { from, till: from * 0.42, at, decay, level: level * S.drum });
      if (step % 8 === 0) hit(118, 0.5, 0.24);
      if (step === 6 || step === 14) hit(168, 0.24, 0.16);
      if (step % 8 === 4) this.hiss(this.music, { type: 'highpass', from: 1700, at, decay: 0.12, level: 0.11 * S.drum });
      if (step % 2 === 0) this.hiss(this.music, { type: 'highpass', from: 7200, at, decay: 0.035, level: 0.045 * S.drum });
    }
    this.beat++;
    this.nextBeat += sixteenth;
  }

  update(dt, camera, game) {
    const { ctx } = this;
    if (!ctx || ctx.state !== 'running') return;
    const e = camera.matrixWorld.elements;
    Object.assign(this.ear, { x: e[12], y: e[13], z: e[14], rx: e[0], rz: e[2] });
    const t = ctx.currentTime;
    const set = (param, v, slow = 0.15) => param.setTargetAtTime(v, t, slow);
    const wet = Math.max(0, game.weather.amount) * (1 - 0.75 * (game.weather.rain.material.uniforms.uSlow.value || 0));
    set(this.rain, 0.085 * wet);
    set(this.gutter, 0.5 * wet);
    const { ship, squad } = game;
    const far = game.aboard ? 0 : Math.hypot(ship.pos.x - this.ear.x, ship.pos.y - this.ear.y, ship.pos.z - this.ear.z);
    const near = 1 / (1 + (far / 7) ** 1.5);
    const run = ship.power;
    set(this.engine.out, run > 0.01 ? (0.05 + run * 0.12) * near : 0);
    set(this.engine.lp, 260 + run * 620);
    for (const [o, k] of this.engine.osc) set(o.frequency, (40 + run * 34) * k);
    set(this.engine.fire, 9 + run * 15);
    const { motor } = game.hero;
    const rush = motor.grounded ? 0 : Math.max(0, Math.hypot(motor.vel.x, motor.vel.y, motor.vel.z) - 3) * 0.013;
    set(this.engine.wind, Math.min(0.12, game.aboard ? Math.abs(ship.speed) * 0.005 : rush), 0.06);
    let close = 99;
    let pan = 0;
    for (const q of squad.living) {
      const dx = q.pos.x - this.ear.x;
      const dz = q.pos.z - this.ear.z;
      const d = Math.hypot(dx, q.pos.y - this.ear.y, dz);
      if (d < close) { close = d; pan = (dx * this.ear.rx + dz * this.ear.rz) / Math.max(d, 2); }
    }
    set(this.swarm.out, close < 40 ? 0.05 / (1 + close / 6) : 0);
    set(this.swarm.pan, Math.max(-0.8, Math.min(0.8, pan)));
    if (this.nextBeat < t - 0.5) this.nextBeat = t + 0.05;
    while (this.nextBeat < t + 0.14) this.tick(this.nextBeat);
  }
}

const SOUNDS = {
  step: (s, p, k) => {
    const o = s.spot(null, 0.12 + k * 0.16);
    s.hiss(o, { from: 260 + Math.random() * 90, q: 1.4, decay: 0.07, level: 0.8, buffer: s.brown });
    s.hiss(o, { from: 2600 + Math.random() * 1400, q: 0.8, at: 0.012, attack: 0.008, decay: 0.09 + k * 0.05, level: 0.16 });
  },
  skid: (s, p, k) => {
    const o = s.spot(p, 0.3 + k * 0.35);
    s.hiss(o, { from: 1900, till: 620, q: 0.7, attack: 0.03, decay: 0.28 + k * 0.36, level: 0.5 });
    s.hiss(o, { type: 'highpass', from: 4200, attack: 0.05, decay: 0.3 + k * 0.3, level: 0.16 });
  },
  thud: (s, p, k) => {
    const o = s.spot(p, 0.25 + k * 0.6);
    s.tone(o, { from: 128, till: 46, decay: 0.16 + k * 0.1, level: 0.7 });
    s.hiss(o, { from: 1500, till: 500, q: 0.7, decay: 0.16 + k * 0.2, level: 0.3 });
  },
  cast: (s) => {
    const o = s.spot(null, 0.5);
    s.metal(o, 1180, 0.14, 0.12);
    s.hiss(o, { from: 900, till: 5200, q: 2.4, at: 0.02, attack: 0.05, decay: 0.16, level: 0.45 });
  },
  latch: (s, p) => {
    const o = s.spot(p, 0.8);
    s.metal(o, 1560, 0.3, 0.42);
    s.tone(o, { type: 'sawtooth', from: 92, till: 138, at: 0.04, attack: 0.03, decay: 0.3, level: 0.12 });
  },
  letgo: (s) => {
    const o = s.spot(null, 0.4);
    s.metal(o, 860, 0.12, 0.1);
    s.hiss(o, { from: 3800, till: 900, q: 1.2, attack: 0.02, decay: 0.3, level: 0.3 });
  },
  notch: (s, p, k) => {
    const o = s.spot(null, 0.3);
    s.tone(o, { type: 'square', from: 1500 + k * 700, decay: 0.022, level: 0.12 });
    s.metal(o, 700 + k * 420, 0.1, 0.05);
  },
  wound: (s) => s.metal(s.spot(null, 0.45), 1240, 0.22, 0.5),
  plunge: (s, p) => {
    const o = s.spot(p, 1);
    s.tone(o, { from: 96, till: 34, decay: 0.42, level: 0.8 });
    s.hiss(o, { from: 1700, till: 260, q: 0.6, attack: 0.02, decay: 0.95, level: 0.8 });
    s.hiss(o, { type: 'highpass', from: 3200, at: 0.12, attack: 0.1, decay: 0.8, level: 0.2 });
  },
  scrape: (s, p, k) => {
    const o = s.spot(null, 0.2 + k * 0.4);
    s.hiss(o, { from: 2300 + Math.random() * 700, q: 5, attack: 0.02, decay: 0.16, level: 0.6 });
    s.tone(o, { type: 'sawtooth', from: 84 + Math.random() * 20, attack: 0.02, decay: 0.14, level: 0.2 });
  },
  wreck: (s, p, k) => {
    const o = s.spot(p, 0.3 + k * 0.6);
    s.metal(o, 310 + Math.random() * 130, 0.3, 0.3);
    s.hiss(o, { from: 900, till: 300, decay: 0.12, level: 0.4 });
  },
  shot: (s) => {
    const o = s.spot(null, 0.5);
    s.hiss(o, { from: 3400, till: 480, q: 0.7, decay: 0.17, level: 0.75 });
    s.tone(o, { from: 210, till: 52, decay: 0.16, level: 0.6 });
    s.hiss(o, { type: 'highpass', from: 4200, at: 0.05, attack: 0.03, decay: 0.34, level: 0.12 });
  },
  empty: (s) => {
    const o = s.spot(null, 0.3);
    s.tone(o, { type: 'square', from: 900, decay: 0.03, level: 0.2 });
    s.hiss(o, { type: 'highpass', from: 5000, at: 0.03, attack: 0.02, decay: 0.2, level: 0.14 });
  },
  draw: (s, p, name) => {
    const o = s.spot(null, 0.24);
    if (name === 'sword') {
      s.hiss(o, { from: 2200, till: 6200, q: 3, attack: 0.05, decay: 0.2, level: 0.4 });
      s.metal(o, 1320, 0.12, 0.6, 0.08);
    } else if (name === 'gun') {
      s.metal(o, 540, 0.16, 0.09);
      s.metal(o, 760, 0.16, 0.1, 0.09);
    } else s.hiss(o, { from: 900, till: 400, decay: 0.12, level: 0.4 });
  },
  swing: (s, p, i) => {
    const o = s.spot(null, 0.42);
    s.hiss(o, { from: 700, till: 2600 + i * 500, q: 1.6, attack: 0.09, decay: 0.16, level: 0.55 });
    s.tone(o, { type: 'sawtooth', from: 150, till: 96, attack: 0.06, decay: 0.2, level: 0.07 });
  },
  dent: (s, p) => s.metal(s.spot(p, 0.75), 620 + Math.random() * 90, 0.24, 0.22),
  clang: (s, p) => {
    const o = s.spot(p, 0.9);
    s.metal(o, 980, 0.28, 0.7);
    s.hiss(o, { type: 'highpass', from: 3800, decay: 0.08, level: 0.3 });
  },
  burst: (s, p) => {
    const o = s.spot(p, 1);
    s.hiss(o, { type: 'lowpass', from: 2600, till: 120, decay: 0.75, level: 0.9 });
    s.tone(o, { from: 120, till: 32, decay: 0.5, level: 0.7 });
    s.metal(o, 430, 0.18, 0.8, 0.05);
  },
  charge: (s, p) => s.tone(s.spot(p, 0.5), { type: 'triangle', from: 330, till: 1180, attack: 0.6, decay: 0.32, level: 0.2 }),
  bolt: (s, p) => {
    const o = s.spot(p, 0.8);
    s.tone(o, { type: 'sawtooth', from: 1150, till: 190, decay: 0.2, level: 0.22 });
    s.hiss(o, { from: 2400, till: 700, decay: 0.14, level: 0.3 });
  },
  dive: (s, p) => s.tone(s.spot(p, 0.7), { type: 'triangle', from: 1500, till: 380, attack: 0.03, decay: 0.55, level: 0.24 }),
  dodge: (s) => s.hiss(s.spot(null, 0.3), { from: 420, till: 1500, q: 0.9, attack: 0.07, decay: 0.24, level: 0.6 }),
  hurt: (s) => {
    const o = s.spot(null, 0.7);
    s.tone(o, { from: 170, till: 58, decay: 0.24, level: 0.7 });
    s.hiss(o, { from: 900, till: 300, decay: 0.16, level: 0.5 });
  },
  down: (s) => [57, 53, 50, 45].forEach((n, i) => s.tone(s.spot(null, 0.4), { type: 'triangle', from: NOTE(n), till: NOTE(n - 2), at: i * 0.22, decay: 0.5, level: 0.4 })),
  wave: (s) => {
    const o = s.spot(null, 0.4);
    [0, 0.34].forEach((at) => s.tone(o, { type: 'square', from: 440, till: 392, at, attack: 0.02, hold: 0.12, decay: 0.12, level: 0.13 }));
    s.hiss(o, { from: 500, till: 2600, q: 0.8, at: 0.2, attack: 0.16, decay: 0.34, level: 0.5 });
  },
  gear: (s, p) => {
    const o = s.spot(p, 0.8);
    [76, 81, 84, 88, 93].forEach((n, i) => s.tone(o, { from: NOTE(n), at: i * 0.085, decay: 1.1, level: 0.15 }));
    s.hiss(o, { type: 'highpass', from: 5200, attack: 0.4, decay: 0.9, level: 0.05 });
  },
  ring: (s, p, i) => {
    const o = s.spot(null, 0.55);
    const n = [60, 62, 64, 67, 69, 72, 74, 76][i] + 12;
    [0, 7, 12].forEach((k, j) => s.tone(o, { from: NOTE(n + k), at: j * 0.05, decay: 0.9, level: 0.2 }));
    s.hiss(o, { from: 1200, till: 4200, attack: 0.12, decay: 0.3, level: 0.2 });
  },
  lost: (s) => [67, 60].forEach((n, i) => s.tone(s.spot(null, 0.4), { type: 'triangle', from: NOTE(n), at: i * 0.2, decay: 0.4, level: 0.4 })),
  knock: (s, p, k) => {
    const o = s.spot(null, 0.5 + k * 0.5);
    s.tone(o, { from: 130, till: 44, decay: 0.26, level: 0.7 });
    s.metal(o, 260, 0.22, 0.5);
  },
  board: (s) => {
    const o = s.spot(null, 0.5);
    [0, 0.16, 0.34].forEach((at) => s.tone(o, { type: 'sawtooth', from: 52, till: 38, at, decay: 0.13, level: 0.35 }));
    s.metal(o, 330, 0.1, 0.25);
  },
  land: (s) => {
    const o = s.spot(null, 0.6);
    s.tone(o, { from: 90, till: 38, decay: 0.3, level: 0.6 });
    s.hiss(o, { type: 'highpass', from: 2600, attack: 0.05, decay: 0.8, level: 0.2 });
  },
  lever: (s) => {
    const o = s.spot(null, 0.8);
    s.metal(o, 190, 0.4, 0.5);
    s.tone(o, { from: 100, till: 40, decay: 0.3, level: 0.7 });
    s.tone(o, { type: 'sawtooth', from: 620, till: 34, at: 0.18, attack: 0.05, decay: 1.9, level: 0.13 });
  },
  bell: (s) => {
    for (let i = 0; i < 6; i++) {
      const o = s.spot(null, 0.42);
      [[0.5, 0.35, 5], [1, 0.4, 4], [1.19, 0.26, 3], [1.5, 0.2, 2.6], [2, 0.24, 2.2], [2.74, 0.12, 1.4], [3.76, 0.07, 0.8]].forEach(([k, level, decay]) => s.tone(o, { from: 174.6 * k, at: i * 1.55, decay, level }));
    }
  },
  ticket: (s) => [0, 0.05, 0.11].forEach((at) => s.hiss(s.spot(null, 0.1), { from: 3600 + Math.random() * 1800, at, decay: 0.05, level: 0.6 })),
  ui: (s) => s.metal(s.spot(null, 0.13), 1500, 0.2, 0.05),
  letter: (s, p, who) => s.tone(s.spot(null, 0.09), { type: who === 'mekha' ? 'sine' : 'triangle', from: (VOICES[who] || 200) * pick([1, 1.06, 1.12, 0.94]), decay: 0.05, level: 0.5 }),
};

export { SCORES, SOUNDS };
