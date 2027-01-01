import { Group, Vector3 } from '../../vendor/three/three.module.min.js';
import { clamp, damp, dampAngle, lerp } from '../core/mathx.js';
import { Scrap } from './scrap.js';

const CALM = 0x5fe3e8;
const ANGRY = 0xff3b20;
const HOVER = 2.35;
const PACE = [{ wait: 2.3, at: 1 }, { wait: 1.8, at: 2 }, { wait: 1.5, at: 2 }];
const RADIUS = 0.42;
const chest = new Vector3();
const d = new Vector3();

/** A company umbrella with one eye. Folded it watches, open it attacks, turned forward it is a shield. */
class Drone {
  constructor(stage) {
    this.root = new Group();
    this.body = stage.mesh('drone', this.root);
    this.hinge = new Group();
    this.canopy = stage.mesh('drone_canopy', this.hinge);
    this.canopy.position.y = 0.98;
    this.root.add(this.hinge);
    stage.root.add(this.root);
    this.root.visible = false;
    this.pos = this.root.position;
    this.vel = new Vector3();
    this.state = 'gone';
  }

  start(x, y, z, slot) {
    this.pos.set(x, y, z);
    this.vel.set(0, 0, 0);
    this.slot = slot;
    this.hp = 3;
    this.open = 1;
    this.shield = 0;
    this.yaw = 0;
    this.wait = 1.4 + slot * 0.7;
    this.side = slot % 2 ? 1 : -1;
    this.seed = slot * 1.7;
    this.turn = 0;
    this.shift = 0;
    this.blind = 0;
    this.blink = slot * 0.05;
    this.seen = true;
    this.tip = { x: 0, z: 0, vx: 0, vz: 0 };
    this.root.visible = true;
    this.go('arrive');
  }

  go(state) {
    this.state = state;
    this.t = 0;
  }

  get alive() {
    return this.state !== 'gone';
  }

  get attacking() {
    return this.state === 'charge' || this.state === 'fold' || this.state === 'dive';
  }

  hit(damage, dir, how, world) {
    const { fx, sound } = world;
    if (how === 'shot' && this.shield > 0.5) {
      d.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
      if (d.x * dir.x + d.z * dir.z < -0.2) {
        fx.sparks({ x: this.pos.x + d.x * 0.8, y: this.pos.y, z: this.pos.z + d.z * 0.8 }, 10, 0xbfeaff, { speed: 5 });
        sound.play('clang', this.pos);
        return 'block';
      }
    }
    this.hp -= damage;
    this.vel.addScaledVector(dir, how === 'blade' ? 7 : 3.4);
    const lean = how === 'blade' ? 9 : 5;
    this.tip.vx += (dir.z * Math.cos(this.yaw) + dir.x * Math.sin(this.yaw)) * lean;
    this.tip.vz -= (dir.x * Math.cos(this.yaw) - dir.z * Math.sin(this.yaw)) * lean;
    fx.sparks(this.pos, how === 'blade' ? 22 : 12, 0xffc070, { speed: 6 });
    if (this.hp <= 0) {
      this.fall(dir, how, world);
      return 'down';
    }
    sound.play('dent', this.pos);
    if (how === 'blade' || this.state === 'fold') this.go('stagger');
    return 'hurt';
  }

  fall(dir, how, { fx, sound, squad }) {
    squad.scrap.drop(this, dir, how === 'blade' ? 5 : 3.2);
    fx.flash(this.pos, 0.9, 0xffa050, 7, 0.22);
    fx.sparks(this.pos, 34, 0xff9a40, { speed: 9, life: 0.8 });
    fx.smoke(this.pos, 9, { size: 0.3, grow: 1.3, life: 1.3, solid: 0.55, color: 0x9a94a8 });
    fx.light(this.pos, 0xff8a30, 7, 11, 5);
    sound.play('burst', this.pos);
    this.remove();
  }

  update(dt, w) {
    if (this.state === 'gone') return;
    this.t += dt;
    const { hero, solids, fx, squad } = w;
    const p = this.pos;
    chest.set(hero.pos.x, hero.pos.y + 1.25, hero.pos.z);
    const to = chest.clone().sub(p);
    const far = Math.hypot(to.x, to.z);
    const floor = hero.pos.y;
    const bob = Math.sin(squad.t * 1.6 + this.seed) * 0.22;
    let open = 0.32;
    let shield = 0;
    let spin = 5;
    const want = new Vector3();
    const n = Math.max(1, squad.living.length);
    this.look(dt, to, solids);
    const a = squad.t * 0.22 * this.side + (squad.living.indexOf(this) / n) * 6.283 + this.shift;
    const ring = (6.4 + Math.sin(squad.t * 0.5 + this.seed) * 1.3) * (1 - 0.35 * Math.min(1, this.blind));
    const hold = () => want.set(chest.x + Math.sin(a) * ring - p.x, floor + HOVER + bob - p.y, chest.z + Math.cos(a) * ring - p.z).multiplyScalar(1.5).clampLength(0, 5.2);

    if (this.state === 'arrive') {
      open = 1;
      want.set((chest.x + Math.sin(a) * ring - p.x) * 0.6, -3.1, (chest.z + Math.cos(a) * ring - p.z) * 0.6).clampLength(0, 4.4);
      if (p.y < floor + HOVER + 0.3) this.go('roam');
    } else if (this.state === 'roam') {
      hold();
      this.wait -= dt;
      if (this.wait <= 0 && far < 15 && this.seen) {
        if (squad.level > 0 && this.turn % 3 === 2) this.go('guard');
        else if (squad.attackers < squad.pace.at) this.go(this.turn % 2 === this.slot % 2 ? 'charge' : 'fold');
        if (this.state !== 'roam') this.turn++;
        if (this.state === 'charge') w.sound.play('charge', p);
      }
    } else if (this.state === 'charge') {
      hold();
      want.multiplyScalar(0.25);
      open = 1;
      spin = 9;
      const k = clamp(this.t / 0.95);
      const e = this.eye();
      fx.glow(e.x, e.y, e.z, 0.25 + k * 0.55, ANGRY, 0.6 + k * 1.8);
      if (k > 0.45) fx.beam(e, chest, 0.006 + k * 0.006, ANGRY, { gain: 1.4, life: 0.03 });
      if (this.t > 0.95) {
        squad.shoot(this, e, chest, w);
        this.cool(squad);
      }
    } else if (this.state === 'fold') {
      hold();
      want.multiplyScalar(0.2).add(d.set(0, 1.1, 0));
      open = 0.12;
      const e = this.eye();
      fx.glow(e.x, e.y, e.z, 0.4, ANGRY, 1.2 + Math.sin(this.t * 40) * 0.6);
      if (this.t > 0.62) {
        this.go('dive');
        this.aim = to.clone().normalize();
        w.sound.play('dive', p);
      }
    } else if (this.state === 'dive') {
      open = 0.1;
      want.copy(this.aim).multiplyScalar(12.5);
      this.vel.lerp(want, 1 - Math.exp(-14 * dt));
      if (to.length() < 0.95 && !this.struck) {
        this.struck = true;
        w.hurt(14, this.aim);
        this.vel.multiplyScalar(-0.4);
        this.cool(squad);
      } else if (this.t > 0.8 || p.y < floor + 0.55) this.cool(squad);
    } else if (this.state === 'guard') {
      hold();
      want.multiplyScalar(0.5);
      open = 0.9;
      shield = 1;
      if (this.t > 1.9) this.cool(squad);
    } else if (this.state === 'stagger') {
      open = 0.6;
      if (this.t > 0.4) this.cool(squad);
    }

    for (const o of squad.living) {
      if (o === this) continue;
      const k = 1.7 - o.pos.distanceTo(p);
      if (k > 0) want.addScaledVector(d.copy(p).sub(o.pos).normalize(), k * 5);
    }
    if (this.state !== 'dive') this.vel.lerp(want, 1 - Math.exp(-(this.state === 'stagger' ? 1.5 : 3.6) * dt));
    p.addScaledVector(this.vel, dt);
    if (this.state !== 'dive') this.part(hero);
    const n0 = solids.pushSphere(p, RADIUS);
    if (n0) {
      const into = this.vel.x * n0.x + this.vel.y * n0.y + this.vel.z * n0.z;
      if (into < 0) this.vel.addScaledVector(d.set(n0.x, n0.y, n0.z), -into);
    }
    this.yaw = dampAngle(this.yaw, Math.atan2(to.x, to.z), spin, dt);
    const { tip } = this;
    tip.vx += (-70 * tip.x - 6 * tip.vx) * dt;
    tip.vz += (-70 * tip.z - 6 * tip.vz) * dt;
    tip.x = clamp(tip.x + tip.vx * dt, -1.3, 1.3);
    tip.z = clamp(tip.z + tip.vz * dt, -1.3, 1.3);
    this.open = damp(this.open, open, 9, dt);
    this.shield = damp(this.shield, shield, 10, dt);
    this.pose();
    const e = this.eye();
    if (!this.attacking) fx.glow(e.x, e.y, e.z, 0.3, CALM, 0.7);
    fx.glow(p.x, p.y - 0.42, p.z, 0.22, 0xff6a40, 0.35);
  }

  cool(squad) {
    this.struck = false;
    this.wait = squad.pace.wait * (0.8 + Math.random() * 0.5);
    this.go('roam');
  }

  eye() {
    return { x: this.pos.x + Math.sin(this.yaw) * 0.27, y: this.pos.y, z: this.pos.z + Math.cos(this.yaw) * 0.27 };
  }

  pose() {
    const f = this.vel.x * Math.sin(this.yaw) + this.vel.z * Math.cos(this.yaw);
    const s = this.vel.x * Math.cos(this.yaw) - this.vel.z * Math.sin(this.yaw);
    this.root.rotation.set(clamp(f * 0.07, -0.9, 0.9) + this.tip.x, this.yaw, clamp(-s * 0.07, -0.5, 0.5) + this.tip.z, 'YXZ');
    if (this.state === 'dive' || this.state === 'fold') this.root.rotation.x = lerp(this.root.rotation.x, 1.5, this.state === 'dive' ? 1 : clamp(this.t / 0.6));
    this.hinge.rotation.x = this.shield * 1.45;
    this.canopy.position.y = 0.98 - this.shield * 0.25;
    this.canopy.scale.set(lerp(0.16, 1, this.open), lerp(1.55, 1, this.open), lerp(0.16, 1, this.open));
  }

  /** Can it see him? When something stands between, it drifts round and closer until it can. */
  look(dt, to, solids) {
    this.blink -= dt;
    if (this.blink <= 0) {
      this.blink = 0.2;
      const l = to.length();
      this.seen = l < 0.8 || solids.ray(this.pos, d.copy(to).divideScalar(l), l - 0.4, 0.06) >= l - 0.45;
    }
    this.blind = this.seen ? Math.max(0, this.blind - dt) : this.blind + dt;
    if (this.blind > 0.3) this.shift += this.side * dt * 1.5;
  }

  /** Two bodies never share a place: it gives way to him. */
  part(hero) {
    const p = this.pos;
    if (p.y > hero.pos.y + 1.85 + RADIUS || p.y < hero.pos.y - RADIUS) return;
    const x = p.x - hero.pos.x;
    const z = p.z - hero.pos.z;
    const l = Math.hypot(x, z) || 1;
    const deep = RADIUS + 0.32 - l;
    if (deep <= 0) return;
    p.x += x / l * deep;
    p.z += z / l * deep;
    this.vel.x += x / l * deep * 9;
    this.vel.z += z / l * deep * 9;
  }

  remove() {
    this.state = 'gone';
    this.root.visible = false;
  }
}

/** One wave at a time: who is alive, who may attack, and every bolt in the air. */
export class Squad {
  constructor(stage) {
    this.drones = Array.from({ length: 6 }, () => new Drone(stage));
    this.scrap = new Scrap(stage);
    this.bolts = [];
    this.t = 0;
    this.level = 0;
    this.pace = PACE[0];
    this.active = false;
  }

  get living() {
    return this.drones.filter((q) => q.alive);
  }

  get attackers() {
    return this.living.filter((q) => q.attacking).length;
  }

  wave(level, count, centre, floor) {
    this.clear();
    this.level = level;
    this.pace = PACE[Math.min(level, PACE.length - 1)];
    for (let i = 0; i < count; i++) {
      const a = (i / count) * 6.283 + level;
      this.drones[i].start(centre.x + Math.sin(a) * 6.5, floor + 11 + i * 1.6, centre.z + Math.cos(a) * 6.5, i);
    }
    this.active = true;
  }

  clear() {
    for (const q of this.drones) if (q.state !== 'gone') q.remove();
    this.bolts.length = 0;
    this.active = false;
  }

  shoot(owner, from, to, { sound, fx }) {
    const v = to.clone().sub(from).normalize().multiplyScalar(13.5);
    this.bolts.push({ p: new Vector3(from.x, from.y, from.z), v, life: 3, owner, ours: false });
    fx.flash(from, 0.3, ANGRY, 5, 0.12);
    sound.play('bolt', owner.pos);
  }

  /** Nearest living drone along a ray, forgiving by `assist` metres per metre. */
  pick(eye, dir, assist, max) {
    let best = null;
    for (const q of this.living) {
      d.copy(q.pos).sub(eye);
      const t = d.dot(dir);
      if (t < 0.5 || t > max + 0.5) continue;
      const off = Math.sqrt(Math.max(0, d.lengthSq() - t * t));
      if (off > 0.5 + t * assist) continue;
      const score = t + off * 6;
      if (!best || score < best.score) best = { drone: q, score, point: q.pos.clone() };
    }
    return best;
  }

  near(pos, range) {
    let best = null;
    for (const q of this.living) {
      const k = Math.hypot(q.pos.x - pos.x, q.pos.z - pos.z);
      if (k < range && (!best || k < best.k)) best = { drone: q, k };
    }
    return best?.drone;
  }

  update(dt, w) {
    this.t += dt;
    w.squad = this;
    for (const q of this.drones) q.update(dt, w);
    this.scrap.update(dt, w);
    const { hero, solids, fx } = w;
    this.bolts = this.bolts.filter((b) => {
      b.life -= dt;
      const step = b.v.length() * dt;
      d.copy(b.v).normalize();
      const wall = solids.ray(b.p, d, step + 0.1);
      b.p.addScaledVector(b.v, dt);
      const color = b.ours ? 0xffc070 : ANGRY;
      fx.glow(b.p.x, b.p.y, b.p.z, 0.55, color, 1.6);
      fx.glow(b.p.x, b.p.y, b.p.z, 0.14, 0xfff0e0, 5);
      if (Math.random() < 0.6) fx.emit(0, b.p.x, b.p.y, b.p.z, 0, 0, 0, 0.22, 0.12, { color, gain: 1.6 });
      if (wall < step) {
        fx.sparks(b.p, 10, color, { speed: 4 });
        return false;
      }
      if (b.ours) {
        for (const q of this.living) {
          if (q.pos.distanceTo(b.p) < 0.7) {
            q.hit(3, d.clone(), 'blade', w);
            return false;
          }
        }
      } else {
        const flat = Math.hypot(b.p.x - hero.pos.x, b.p.z - hero.pos.z);
        const up = b.p.y - hero.pos.y;
        if (w.parry && flat < 1.9 && up < 2.4) {
          b.ours = true;
          b.v.copy(b.owner.alive ? b.owner.pos : b.p.clone().addScaledVector(d, -10)).sub(b.p).normalize().multiplyScalar(24);
          b.life = 2;
          fx.sparks(b.p, 16, 0xfff0c0, { speed: 6 });
          w.sound.play('clang', b.p);
          w.parried?.();
        } else if (flat < 0.42 && up > 0.15 && up < 1.9) {
          if (!w.hurt(12, d.clone())) return true;
          fx.sparks(b.p, 14, ANGRY, { speed: 5 });
          return false;
        }
      }
      return b.life > 0;
    });
  }
}
