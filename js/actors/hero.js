import { Group, Quaternion, Vector3 } from '../../vendor/three/three.module.min.js';
import { ClipSet, Poser } from '../core/motion.js';
import { clamp, damp, dampAngle, smooth, wrapAngle } from '../core/mathx.js';
import { skinOf } from '../core/clone.js';
import { inhabit } from '../render/materials.js';
import { Coat } from './coat.js';
import { Feet } from './feet.js';
import { Motor } from './motor.js';

const UP = new Vector3(0, 1, 0);
const SIDE = new Vector3(1, 0, 0);
const LOWER = /^(hips|thigh|shin|foot|toe|tail)/;
/** A thumb this far out still means a walk. */
const STROLL = 0.6;
/** The clips reach a little short of their speed; quicker steps make up half of it and planted boots the rest. */
const CADENCE = 1.13;
const local = new Vector3();

const ACTIONS = {
  slash1: { fade: 0.06, out: 0.16, hit: [0.17, 0.34], legs: 1, push: 2.6 },
  slash2: { fade: 0.06, out: 0.16, hit: [0.15, 0.32], legs: 1, push: 2.6 },
  slash3: { fade: 0.07, out: 0.2, hit: [0.26, 0.5], legs: 1, push: 3.6 },
  hurt: { fade: 0.04, out: 0.16, legs: 0.4 },
  dodge: { fade: 0.04, out: 0.12, legs: 1 },
  cast: { fade: 0.05, out: 0.12, legs: 1 },
  wind: { fade: 0.18, out: 0.2, legs: 1, loop: true },
  pickup: { fade: 0.14, out: 0.25, legs: 1, rooted: true },
  work: { fade: 0.2, out: 0.25, legs: 1, rooted: true, loop: true },
  talk: { fade: 0.3, out: 0.3, legs: 0, loop: true },
  down: { fade: 0.08, out: 0.4, legs: 1, rooted: true, stay: true },
  pilot: { fade: 0.01, out: 0.01, legs: 1, rooted: true, loop: true },
};

/** Kram: a body that the motor moves, clips that show it, boots and a coat that answer to the street. */
export class Hero {
  constructor(gltf, meta, solids, wind) {
    this.root = new Group();
    this.model = gltf.scene;
    this.root.add(this.model);
    this.solids = solids;
    this.skin = skinOf(this.model);
    this.skin.frustumCulled = false;
    this.skin.layers.enable(1);
    inhabit(this.skin.material, { rim: 0.5, wet: 0.35, key: 'hero' });
    this.skin.material.envMapIntensity = 0.9;
    this.speeds = meta.speed;
    this.clips = new ClipSet(gltf);
    this.poser = new Poser(this.skin.skeleton, this.clips);
    this.lower = this.clips.mask((n) => LOWER.test(n));
    this.upper = this.clips.mask((n) => !LOWER.test(n));
    this.bones = Object.fromEntries(this.skin.skeleton.bones.map((b) => [b.name, b]));

    this.pos = this.root.position;
    this.motor = new Motor(solids, this.speeds, this.pos);
    this.motor.vel = new Vector3();
    this.feet = new Feet(this);
    this.coat = new Coat(this, wind);
    this.mix = { skid: 0, fall: 0, hang: 0, kick: 0 };
    this.up = new Vector3(0, 1, 0);
    this.squat = { p: 0, v: 0 };
    this.phase = 0;
    this.time = 0;
    this.gait = 0;
    this.step = 1;
    this.strafe = 0;
    this.pitch = 0;
    this.stance = 0;
    this.aiming = 0;
    this.weapon = 'none';
    this.layers = [];
    this.action = null;
    this.seated = false;
  }

  get yaw() { return this.motor.yaw; }

  set yaw(v) { this.motor.yaw = v; }

  get vel() { return this.motor.vel; }

  get pace() { return this.motor.pace; }

  place(x, y, z, yaw = this.yaw) {
    this.motor.place(x, y, z, yaw);
    this.motor.events.length = 0;
    this.root.rotation.y = yaw;
    this.up.set(0, 1, 0);
    this.squat.p = this.squat.v = 0;
    this.mix.skid = this.mix.fall = this.mix.hang = this.gait = 0;
    this.feet.reset();
    this.coat.reset();
  }

  play(name) {
    const spec = ACTIONS[name];
    if (this.action) this.action.leaving = true;
    this.action = { name, spec, t: 0, w: spec.fade < 0.02 ? 1 : 0, dur: this.clips.clips[name].dur };
    this.layers.push(this.action);
    return this.action;
  }

  stop(name) {
    if (this.action && (!name || this.action.name === name)) {
      this.action.leaving = true;
      this.action = null;
    }
  }

  get busy() {
    return Boolean(this.action);
  }

  get rooted() {
    return Boolean(this.action?.spec.rooted);
  }

  /** Darken the ground under the coat and under each boot. */
  shade(shadows) {
    const { x, y, z } = this.pos;
    const floor = this.solids.floor(x, z, y, 0.5);
    const up = clamp((y - floor) / 2);
    shadows.add(x, floor, z, 0.62 + up * 0.3, 0.62 + up * 0.3, 0, 0.5 * (1 - up));
    for (const n of ['footL', 'footR']) {
      const p = this.bones[n].getWorldPosition(new Vector3());
      shadows.add(p.x + Math.sin(this.yaw) * 0.07, floor, p.z + Math.cos(this.yaw) * 0.07, 0.13, 0.24, this.yaw, 0.75 * clamp(1 - (p.y - floor - 0.1) / 0.28));
    }
  }

  /** wish: {x,z,l} in world space, sprint, aim, look(yaw), pitch */
  move(dt, wish, { sprint = false, aim = false, look = 0, pitch = 0 } = {}) {
    const { motor, action: a, speeds: S } = this;
    const l = Math.max(wish.l, 1e-4);
    let top = l < STROLL ? S.walk * l / STROLL : S.walk + (S.run - S.walk) * (l - STROLL) / (1 - STROLL);
    if (sprint && l > 0.5) top = S.sprint;
    if (aim) top = S.walk * 1.25 * l;
    const want = { x: wish.x / l * top, z: wish.z / l * top, face: null };
    if (a?.name === 'dodge') {
      const k = 8.6 * Math.max(0, 1 - a.t / a.dur);
      Object.assign(want, { x: a.dx * k, z: a.dz * k, cap: 90, sure: true });
    } else if (a?.spec.push) {
      const k = a.t < 0.22 ? a.push ?? a.spec.push : 0;
      Object.assign(want, { x: Math.sin(this.yaw) * k, z: Math.cos(this.yaw) * k, cap: 70, sure: true });
    } else if (this.rooted) Object.assign(want, { x: 0, z: 0, cap: 40, sure: true });
    else if (aim) Object.assign(want, { face: look, turn: 18, sure: true });
    else if (wish.l > 0.05) Object.assign(want, { face: Math.atan2(wish.x, wish.z), turn: sprint ? 8 : 11 });
    if (a?.name === 'hurt') Object.assign(want, { sure: true, cap: 14 });
    motor.step(dt, want);

    let turn = 0;
    this.reverse = 1;
    if (aim && motor.pace > 0.1) {
      turn = wrapAngle(Math.atan2(motor.vel.x, motor.vel.z) - this.yaw);
      if (Math.abs(turn) > 1.75) {
        turn = wrapAngle(turn + Math.PI);
        this.reverse = -1;
      }
    }
    this.strafe = dampAngle(this.strafe, turn, 10, dt);
    this.aiming = damp(this.aiming, aim ? 1 : 0, 14, dt);
    this.pitch = damp(this.pitch, pitch, 20, dt);
    this.root.rotation.y = this.yaw;
  }

  /** What the motor felt since the last call: skids, landings, knocks. */
  *felt() {
    const { events } = this.motor;
    while (events.length) {
      const e = events.shift();
      if (e.type === 'land') this.squat.v += Math.min(5.2, e.speed * 0.42);
      yield e;
    }
  }

  dodge(x, z) {
    const a = this.play('dodge');
    const l = Math.hypot(x, z);
    a.dx = l > 0.1 ? x / l : -Math.sin(this.yaw);
    a.dz = l > 0.1 ? z / l : -Math.cos(this.yaw);
    if (l > 0.1) this.yaw = Math.atan2(a.dx, a.dz);
    return a;
  }

  /** Clips first; then the boots find the ground and the coat finds the wind. */
  animate(dt) {
    this.pose(dt);
    if (this.seated) {
      this.model.quaternion.identity();
      return;
    }
    const { motor, bones, squat: q } = this;
    this.lean(dt);
    q.v += (-190 * q.p - 21 * q.v) * dt;
    q.p = clamp(q.p + q.v * dt, 0, 0.42);
    this.root.updateMatrixWorld(true);
    this.feet.solve(dt, { grounded: motor.grounded, sliding: motor.mode === 'skid' || this.action?.name === 'dodge', still: motor.pace < 0.12 && !this.action?.spec.push, squash: q.p });
    bones.hips.updateMatrixWorld(true);
    this.coat.solve(dt);
    bones.hips.updateMatrixWorld(true);
  }

  /** The head points against gravity, into the turn, or along the line he hangs on. */
  lean(dt) {
    const { motor, up } = this;
    const hanging = motor.mode === 'swing';
    if (hanging) local.set(-motor.down.x, -motor.down.y, -motor.down.z);
    else {
      const t = motor.tilt();
      local.set(Math.tan(t.x), 1, Math.tan(t.z));
    }
    up.lerp(local.normalize(), 1 - Math.exp(-(hanging ? 30 : 11) * dt)).normalize();
    const c = Math.cos(this.yaw);
    const s = Math.sin(this.yaw);
    this.model.quaternion.setFromUnitVectors(UP, local.set(up.x * c - up.z * s, up.y, up.x * s + up.z * c));
  }

  pose(dt) {
    const { speeds: S, clips: { clips }, mix, motor } = this;
    this.time += dt;
    const { mode } = motor;
    mix.skid = damp(mix.skid, mode === 'skid' ? 1 : 0, mode === 'skid' ? 14 : 10, dt);
    mix.fall = damp(mix.fall, mode === 'air' ? 1 : 0, mode === 'air' ? 9 : 16, dt);
    mix.hang = damp(mix.hang, mode === 'swing' ? 1 : 0, mode === 'swing' ? 15 : 12, dt);
    const ahead = motor.vel.x * Math.sin(this.yaw) + motor.vel.z * Math.cos(this.yaw);
    mix.kick = damp(mix.kick, smooth(-2.4, 2.8, ahead), 4.5, dt);
    const away = Math.min(1, mix.skid + mix.fall + mix.hang);

    this.gait = damp(this.gait, mode === 'walk' ? motor.pace : 0, 14, dt);
    const g = this.gait;
    const w = { idle: 0, walk: 0, run: 0, sprint: 0 };
    let stride;
    if (g < S.walk) {
      w.walk = clamp(g / 0.8);
      w.idle = 1 - w.walk;
      stride = S.walk * clips.walk.dur * Math.max(w.walk, 0.25);
    } else if (g < S.run) {
      w.run = clamp((g - S.walk) / (S.run - S.walk));
      w.walk = 1 - w.run;
      stride = S.walk * clips.walk.dur * w.walk + S.run * clips.run.dur * w.run;
    } else {
      w.sprint = clamp((g - S.run) / (S.sprint - S.run));
      w.run = 1 - w.sprint;
      stride = S.run * clips.run.dur * w.run + S.sprint * clips.sprint.dur * w.sprint;
    }
    this.step = clamp(1 - w.idle, 0.3);
    this.phase = (this.phase + (this.reverse || 1) * CADENCE * g * dt / stride + 1) % 1;

    let legs = 0;
    let arms = 0;
    for (const l of this.layers) {
      l.t += dt;
      const rate = l.leaving ? -1 / l.spec.out : 1 / l.spec.fade;
      l.w = clamp(l.w + rate * dt);
      if (!l.leaving && !l.spec.loop && !l.spec.stay && l.t > l.dur - l.spec.out * 0.6) {
        l.leaving = true;
        if (this.action === l) this.action = null;
      }
      l.legs = l.w * (l.spec.rooted ? 1 : l.spec.legs * clamp(1.4 - (l.spec.push || l.name === 'dodge' ? 0 : g))) * (1 - away);
      l.arms = l.w * (1 - mix.hang);
      legs = Math.max(legs, l.legs);
      arms = Math.max(arms, l.arms);
    }
    this.layers = this.layers.filter((l) => l.w > 0 || !l.leaving);

    const armed = this.weapon === 'sword' ? 'guard' : this.weapon === 'gun' ? 'carry' : null;
    this.stance = damp(this.stance, armed ? 1 : 0, 9, dt);
    if (armed) this.armed = armed;
    const loop = (name, t) => ((t % clips[name].dur) + clips[name].dur) % clips[name].dur;
    const P = this.poser;
    P.begin();
    const base = (mask, k) => {
      if (k <= 0) return;
      for (const n of ['walk', 'run', 'sprint']) P.add(n, this.phase * clips[n].dur, w[n] * k, mask);
      P.add('idle', loop('idle', this.time), w.idle * k, mask);
    };
    const still = w.idle;
    const mine = (1 - legs) * (1 - away);
    const stanceLegs = this.stance * still * mine;
    base(this.lower, mine * (1 - this.stance * still));
    if (this.armed) P.add(this.armed, loop(this.armed, this.time), stanceLegs * (1 - this.aiming), this.lower);
    P.add('aim', loop('aim', this.time), stanceLegs * this.aiming, this.lower);
    const hold = this.stance * (1 - clamp((g - 3) / 1.2) * (this.weapon === 'sword' ? 0.75 : 0.55));
    const free = (1 - arms) * (1 - away);
    base(this.upper, free * (1 - this.aiming) * (1 - hold));
    if (this.armed) P.add(this.armed, loop(this.armed, this.time), free * (1 - this.aiming) * hold, this.upper);
    P.add('aim', loop('aim', this.time), free * this.aiming, this.upper);
    for (const l of this.layers) {
      const t = l.spec.loop ? loop(l.name, l.t) : l.t;
      P.add(l.name, t, l.legs, this.lower);
      P.add(l.name, t, l.arms, this.upper);
    }
    for (const [name, k, solo] of [['skid', mix.skid, 1 - arms], ['fall', mix.fall, 1 - arms], ['hangF', mix.hang * mix.kick, 1], ['hangB', mix.hang * (1 - mix.kick), 1]]) {
      P.add(name, loop(name, this.time), k, this.lower);
      P.add(name, loop(name, this.time), k * solo, this.upper);
    }
    P.end();

    const B = this.bones;
    if (Math.abs(this.strafe) > 0.01) {
      this.twist(B.hips, UP, this.strafe * 0.85);
      this.twist(B.spine, UP, -this.strafe * 0.85);
    }
    const bend = this.pitch * this.aiming * free;
    if (Math.abs(bend) > 0.002) {
      this.twist(B.spine, SIDE, -bend * 0.25);
      this.twist(B.chest, SIDE, -bend * 0.35);
      this.twist(B.shoulderL, SIDE, -bend * 0.4);
      this.twist(B.shoulderR, SIDE, -bend * 0.4);
      this.twist(B.neck, SIDE, -bend * 0.2);
    }
  }

  /** Turn a bone about an axis of the model rather than its own. */
  twist(bone, axis, angle) {
    const above = Hero.q0.identity();
    for (let b = bone.parent; b && b !== this.model; b = b.parent) above.premultiply(b.quaternion);
    const turn = Hero.q1.setFromAxisAngle(axis, angle);
    bone.quaternion.premultiply(Hero.q2.copy(above).invert().multiply(turn).multiply(above));
  }
}
Hero.q0 = new Quaternion();
Hero.q1 = new Quaternion();
Hero.q2 = new Quaternion();
