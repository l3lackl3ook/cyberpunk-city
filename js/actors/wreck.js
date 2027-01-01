import { Matrix4, Quaternion, Vector3 } from '../../vendor/three/three.module.min.js';

const GRAVITY = 9.8;
const FINE = 1 / 120;
const v = new Vector3();
const w = new Vector3();
const n = new Vector3();
const ex = new Vector3();
const ey = new Vector3();
const ez = new Vector3();
const basis = new Matrix4();
const turn = new Quaternion();

/** Balls tied to each other by rods: [x, y, z, radius, weight] where the thing would touch the ground. */
export const SHAPES = {
  body: [[0, 0.02, 0, 0.3, 5], [0, 1.2, 0, 0.05, 1], [0.3, -0.12, 0.05, 0.05, 1], [-0.3, -0.12, 0.05, 0.05, 1], [0, -0.26, -0.12, 0.07, 1]],
  canopy: [[0, 0.24, 0, 0.05, 1.6], ...Array.from({ length: 6 }, (_, i) => [Math.cos(i * Math.PI / 3) * 0.84, -0.16, Math.sin(i * Math.PI / 3) * 0.8, 0.035, 0.7])],
};

const frame = (o, a, b, out) => {
  ex.subVectors(a, o).normalize();
  ez.crossVectors(ex, v.subVectors(b, o)).normalize();
  ey.crossVectors(ez, ex);
  return out.makeBasis(ex, ey, ez);
};

/** One broken piece: it falls, turns, bounces, slides to rest, and moves again when something shoves it. */
export class Wreck {
  constructor(shape, { bounce = 0.46, grip = 0.5, sail = 0 } = {}) {
    Object.assign(this, { bounce, grip, sail });
    this.nodes = SHAPES[shape].map(([x, y, z, r, m]) => ({ rest: new Vector3(x, y, z), p: new Vector3(), q: new Vector3(), r, w: 1 / m, m }));
    this.rods = [];
    this.nodes.forEach((a, i) => this.nodes.slice(i + 1).forEach((b) => this.rods.push({ a, b, l: a.rest.distanceTo(b.rest) })));
    this.home = new Matrix4();
    const [o, a, b] = this.nodes;
    frame(o.rest, a.rest, b.rest, this.home).invert();
    this.pos = new Vector3();
    this.quat = new Quaternion();
    this.live = false;
    this.asleep = true;
    this.calm = 0;
    this.age = 0;
  }

  /** Let go at a pose with a speed and a spin around its middle. */
  drop(pos, quat, vel, spin) {
    for (const k of this.nodes) {
      k.p.copy(k.rest).applyQuaternion(quat);
      w.crossVectors(spin, k.p).add(vel);
      k.p.add(pos);
      k.q.copy(k.p).addScaledVector(w, -FINE);
    }
    this.live = true;
    this.asleep = false;
    this.calm = this.age = this.carry = 0;
    this.pose();
  }

  /** Returns the hardest knock of this step in metres a second, 0 when it lies still. */
  step(dt, solids, shove, wind) {
    if (!this.live) return 0;
    this.age += dt;
    if (shove) this.shoved(shove);
    if (this.asleep) return 0;
    let knock = 0;
    this.carry += Math.min(dt, 0.1);
    while (this.carry >= FINE) {
      this.carry -= FINE;
      knock = Math.max(knock, this.fine(solids, wind));
    }
    let fast = 0;
    for (const k of this.nodes) fast = Math.max(fast, k.p.distanceToSquared(k.q) / (FINE * FINE));
    this.calm = fast < 0.02 ? this.calm + dt : 0;
    if (this.calm > 0.4 || this.age > 11) this.asleep = true;
    this.pose();
    return knock;
  }

  fine(solids, wind) {
    let knock = 0;
    if (this.sail) {
      ey.subVectors(this.nodes[0].p, w.set(0, 0, 0));
      for (let i = 1; i < this.nodes.length; i++) w.add(this.nodes[i].p);
      ey.subVectors(this.nodes[0].p, w.multiplyScalar(1 / (this.nodes.length - 1))).normalize();
    }
    for (const k of this.nodes) {
      v.subVectors(k.p, k.q).divideScalar(FINE);
      if (this.sail) {
        const along = v.dot(ey) - (wind ? wind.dot(ey) : 0);
        v.addScaledVector(ey, -along * Math.min(1, this.sail * Math.min(5, 0.4 + Math.abs(along)) * FINE));
      }
      v.y -= GRAVITY * FINE;
      v.multiplyScalar(1 - (0.12 + Math.max(0, this.age - 5) * 1.2) * FINE);
      k.q.copy(k.p);
      k.p.addScaledVector(v, FINE);
    }
    for (let i = 0; i < 5; i++) {
      for (const { a, b, l } of this.rods) {
        v.subVectors(b.p, a.p);
        const d = v.length() || 1e-6;
        v.multiplyScalar((d - l) / d / (a.w + b.w));
        a.p.addScaledVector(v, a.w);
        b.p.addScaledVector(v, -b.w);
      }
    }
    for (const k of this.nodes) {
      w.copy(k.p);
      const wall = solids.pushSphere(k.p, k.r);
      if (!wall) continue;
      n.set(wall.x, wall.y, wall.z);
      v.subVectors(w, k.q).divideScalar(FINE);
      const into = v.dot(n);
      if (into >= 0) {
        k.q.add(k.p).sub(w);
        continue;
      }
      knock = Math.max(knock, -into);
      v.addScaledVector(n, -into);
      const slide = v.length();
      if (slide > 1e-6) v.multiplyScalar(Math.max(0, 1 - Math.max(this.grip * -into, 1.6 * FINE) / slide));
      v.addScaledVector(n, -into < 0.7 ? 0 : -into * this.bounce);
      k.q.copy(k.p).addScaledVector(v, -FINE);
    }
    return knock;
  }

  /** Out of the way of an upright body {x, y, z, r, h}; the push becomes speed. */
  shoved({ x, y, z, r, h }) {
    if (Math.hypot(this.pos.x - x, this.pos.z - z) > 2.2 + r) return;
    for (const k of this.nodes) {
      if (k.p.y > y + h || k.p.y < y - 0.3) continue;
      const dx = k.p.x - x;
      const dz = k.p.z - z;
      const d = Math.hypot(dx, dz);
      const deep = r + k.r - d;
      if (deep <= 0) continue;
      const s = Math.min(deep, 0.05) / Math.max(d, 1e-3);
      k.p.x += dx * s;
      k.p.z += dz * s;
      this.asleep = false;
      this.calm = 0;
      this.age = Math.min(this.age, 5);
    }
  }

  pose() {
    const [o, a, b] = this.nodes;
    turn.setFromRotationMatrix(frame(o.p, a.p, b.p, basis).multiply(this.home));
    this.quat.copy(turn);
    this.pos.copy(o.p).sub(v.copy(o.rest).applyQuaternion(turn));
  }
}
