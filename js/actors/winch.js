import { BufferAttribute, BufferGeometry, Mesh, MeshStandardMaterial, Quaternion, Vector3 } from '../../vendor/three/three.module.min.js';
import { clamp } from '../core/mathx.js';
import { inhabit } from '../render/materials.js';
import { HAND } from './motor.js';

/** Turns of the spring. A swing costs one. */
export const SPRING = 3;
const NEAR = 2.6;
const REACH = 12.5;
const ABOVE = 1.7;
const THROW = 0.15;
const FLY = 46;
const HOME = 0.24;
const TAP = 0.28;
const NOTCH = 0.62;
/** Boots clear the street by this much at the lowest point. */
const CLEAR = 0.55;
const RINGS = 16;
const SIDES = 5;
const UP = new Vector3(0, 1, 0);
const hand = new Vector3();
const a = new Vector3();
const b = new Vector3();
const c = new Vector3();
const u = new Vector3();
const w = new Vector3();
const e = new Vector3();
const q = new Quaternion();

/** A line that is redrawn every frame: straight under load, hanging when slack. */
class Cable {
  constructor(parent) {
    const g = new BufferGeometry();
    this.P = new BufferAttribute(new Float32Array(RINGS * SIDES * 3), 3);
    this.N = new BufferAttribute(new Float32Array(RINGS * SIDES * 3), 3);
    g.setAttribute('position', this.P);
    g.setAttribute('normal', this.N);
    const I = [];
    for (let i = 0; i < RINGS - 1; i++) for (let k = 0; k < SIDES; k++) {
      const n = (k + 1) % SIDES;
      const o = i * SIDES;
      I.push(o + k, o + n, o + SIDES + n, o + k, o + SIDES + n, o + SIDES + k);
    }
    g.setIndex(I);
    this.mesh = new Mesh(g, inhabit(new MeshStandardMaterial({ color: 0xc9b48a, roughness: 0.32, metalness: 0.75 }), { rim: 0.7, key: 'cable' }));
    this.mesh.frustumCulled = false;
    this.mesh.layers.enable(1);
    this.mesh.visible = false;
    parent.add(this.mesh);
  }

  draw(from, to, sag, shiver, t) {
    u.subVectors(to, from);
    const long = u.length() || 1e-3;
    u.divideScalar(long);
    w.crossVectors(u, UP);
    if (w.lengthSq() < 1e-4) w.set(1, 0, 0);
    w.normalize();
    e.crossVectors(w, u);
    for (let i = 0; i < RINGS; i++) {
      const k = i / (RINGS - 1);
      const belly = 4 * k * (1 - k);
      a.lerpVectors(from, to, k);
      a.y -= belly * sag;
      a.addScaledVector(w, belly * shiver * Math.sin(k * 19 - t * 60));
      for (let s = 0; s < SIDES; s++) {
        const turn = (s / SIDES) * 6.283;
        b.copy(w).multiplyScalar(Math.cos(turn)).addScaledVector(e, Math.sin(turn));
        const n = i * SIDES + s;
        this.N.setXYZ(n, b.x, b.y, b.z);
        this.P.setXYZ(n, a.x + b.x * 0.011, a.y + b.y * 0.011, a.z + b.z * 0.011);
      }
    }
    this.P.needsUpdate = this.N.needsUpdate = true;
  }
}

/**
 * The clockwork arm. It throws a claw on a line to a brass ring overhead, hangs Kram on it and takes the line in.
 * What happens on the line is the motor's business; this decides when he is on it.
 * States: rest, cast, fly, hold, back, wind.
 */
export class Winch {
  constructor({ hero, solids, stage, fx, sound, hooks }) {
    Object.assign(this, { hero, solids, fx, sound, hooks });
    this.claw = stage.mesh('claw');
    this.cable = new Cable(stage.root);
    this.tip = new Vector3();
    this.from = new Vector3();
    this.clock = 0;
    this.reset();
  }

  reset() {
    this.go('rest');
    this.charge = SPRING;
    this.target = null;
    this.hook = null;
    this.notch = 0;
    this.finger = null;
    this.look = 0;
    this.claw.visible = this.cable.mesh.visible = false;
  }

  get hanging() {
    return this.state === 'hold';
  }

  /** Is there anything the arm could do now? */
  get useful() {
    return this.state !== 'rest' || Boolean(this.target) || this.charge < SPRING;
  }

  go(state) {
    this.state = state;
    this.t = 0;
  }

  /** The ring he means: near, high enough, where the camera looks, with nothing in between. */
  find(eye, dir) {
    const { pos } = this.hero;
    const seen = [];
    for (const h of this.hooks) {
      const up = h.y - pos.y - HAND;
      const far = Math.hypot(h.x - pos.x, up, h.z - pos.z);
      if (up < ABOVE || far < NEAR || far > REACH) continue;
      a.set(h.x, h.y, h.z).sub(eye).normalize();
      const off = Math.acos(clamp(a.dot(dir), -1, 1));
      if (off < 1.15) seen.push({ score: off * 7 + far * 0.3, h });
    }
    seen.sort((p, q) => p.score - q.score);
    return seen.find(({ h }) => this.sees(h))?.h ?? null;
  }

  sees(h) {
    const { pos } = this.hero;
    a.set(pos.x, pos.y + 1.6, pos.z);
    b.set(h.x, h.y - 0.1, h.z).sub(a);
    const l = b.length();
    return this.solids.ray(a, b.divideScalar(l), l, 0.05) > l - 0.7;
  }

  /** view: {eye, dir}; key: {down: pressed in this step, held, jump}; able: may he use it now. */
  update(dt, view, key, able) {
    this.t += dt;
    this.clock += dt;
    if (!able) {
      this.target = null;
      if (this.state !== 'rest' && this.state !== 'back') this.drop();
      if (this.state === 'back') this.back();
      return;
    }
    this.look -= dt;
    if (this.look <= 0) {
      this.look = 0.08;
      this.target = this.find(view.eye, view.dir);
    }
    if (this.finger) {
      this.finger.t += dt;
      if (!key.held) this.finger.up = true;
      else if (!this.finger.up && this.finger.t > TAP) this.finger.long = true;
    }
    this[this.state](dt, key);
    if (this.state === 'rest' && this.target && this.charge > 0) {
      const { x, y, z } = this.target;
      this.fx.glow(x, y, z, 0.55 + 0.08 * Math.sin(this.clock * 7), 0xffb347, 1.2);
      this.fx.glow(x, y, z, 0.17, 0xfff0c8, 2.4);
    }
  }

  rest(dt, key) {
    if (!key.down) return;
    const { hero, sound } = this;
    this.finger = { t: 0, up: false, long: false };
    if (this.target && this.charge > 0) {
      this.hook = this.target;
      hero.yaw = Math.atan2(this.hook.x - hero.pos.x, this.hook.z - hero.pos.z);
      hero.play('cast');
      sound.play('cast');
      this.go('cast');
    } else if (this.charge < SPRING && hero.motor.grounded) {
      this.notch = 0;
      hero.play('wind');
      this.go('wind');
    } else {
      sound.play('empty');
      this.missed?.();
    }
  }

  cast() {
    if (this.t < THROW) return;
    this.from.copy(this.wrist());
    this.go('fly');
  }

  fly() {
    const { hook, hero, solids } = this;
    if (this.t * FLY < this.from.distanceTo(c.set(hook.x, hook.y, hook.z))) return;
    const { pos } = hero;
    if (Math.hypot(hook.x - pos.x, hook.y - pos.y - HAND, hook.z - pos.z) > REACH + 2 || hook.y - pos.y - HAND < 0.6 || !this.sees(hook)) {
      this.go('back');
      return;
    }
    hero.stop('cast');
    const under = solids.floor(hook.x, hook.z, pos.y + 0.6, 0.6, 0.12, true);
    const street = Number.isFinite(under) ? Math.max(pos.y, under) : pos.y;
    hero.motor.hook({ x: hook.x, y: hook.y, z: hook.z }, Math.max(2.1, hook.y - street - HAND - CLEAR));
    this.charge -= 1;
    this.sound.play('latch', hook);
    this.fx.sparks(hook, 9, 0xffc070, { speed: 2.6 });
    this.go('hold');
  }

  /** A short press holds on until the next one; a long press lets go when the finger does. */
  hold(dt, key) {
    const { motor } = this.hero;
    const swinging = motor.mode === 'swing';
    if (swinging && !key.jump && !(key.down && this.finger.up) && !(this.finger.long && this.finger.up)) {
      if (key.down) this.finger.up = false;
      return;
    }
    if (swinging) motor.release();
    this.sound.play('letgo');
    this.go('back');
  }

  back() {
    if (this.t > HOME) this.go('rest');
  }

  wind(dt, key) {
    const { hero } = this;
    if (!key.held || hero.motor.pace > 2.2 || !hero.motor.grounded || hero.action?.name !== 'wind') {
      hero.stop('wind');
      this.go('rest');
      return;
    }
    this.notch += dt / NOTCH;
    if (this.notch < 1) return;
    this.notch -= 1;
    this.charge += 1;
    this.sound.play(this.charge < SPRING ? 'notch' : 'wound', null, this.charge / SPRING);
    if (this.charge < SPRING) return;
    hero.stop('wind');
    this.go('rest');
  }

  drop() {
    const out = this.state === 'fly' || this.state === 'hold';
    if (this.hero.motor.mode === 'swing') this.hero.motor.release();
    this.hero.stop('cast');
    this.hero.stop('wind');
    this.go(out ? 'back' : 'rest');
  }

  wrist() {
    return this.hero.bones.handL.getWorldPosition(hand);
  }

  /** After the body has its pose: where the claw is and how the line hangs. */
  draw() {
    const { state, claw, cable, tip, hook } = this;
    const out = state === 'fly' || state === 'hold' || state === 'back';
    claw.visible = cable.mesh.visible = out;
    if (!out) return;
    const from = this.wrist();
    c.set(hook.x, hook.y - 0.12, hook.z);
    let sag = 0;
    let shiver = 0;
    if (state === 'fly') {
      const k = Math.min(1, this.t * FLY / Math.max(0.1, this.from.distanceTo(c)));
      tip.lerpVectors(from, c, k);
      sag = 0.1;
      shiver = 0.07 * (1 - k * 0.6);
    } else if (state === 'hold') {
      tip.copy(c);
      sag = 0.34 * (1 - (this.hero.motor.line?.taut ?? 1));
      shiver = 0.05 * Math.exp(-this.t * 9);
    } else {
      const k = Math.min(1, this.t / HOME);
      tip.lerpVectors(c, from, k * k);
      sag = 0.5 * (1 - k);
      shiver = 0.09 * (1 - k);
    }
    claw.position.copy(tip);
    u.subVectors(tip, from);
    if (u.lengthSq() > 1e-4) claw.quaternion.copy(q.setFromUnitVectors(UP, u.normalize()));
    cable.draw(from, tip, sag, shiver, this.clock);
  }
}
