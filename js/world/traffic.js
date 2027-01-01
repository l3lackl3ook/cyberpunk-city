import { CatmullRomCurve3, DynamicDrawUsage, InstancedMesh, Matrix4, Quaternion, Vector3, Euler } from '../../vendor/three/three.module.min.js';
import { clamp, damp, random } from '../core/mathx.js';
import { kitGeometry } from './props.js';

/** Half the width of a cab's bumper bubble. */
const BODY = 1.45;

/** Closed lanes in the air: height, then corners. Each keeps above a street, so no lane meets a wall. */
const LANES = [
  { y: 9.6, speed: 9, cars: 6, at: [[2.7, 84], [2.7, 40], [2.7, 0], [2.7, -40], [2.2, -57], [-2.2, -57], [-2.7, -40], [-2.7, 0], [-2.7, 40], [-2.7, 84], [-2.2, 88], [2.2, 88]] },
  { y: 13.4, speed: 10, cars: 5, at: [[-56, -33.8], [-20, -34], [20, -34], [70, -34], [75, -33], [75, -30], [70, -29.6], [20, -29.6], [-20, -29.6], [-56, -30], [-59, -32]] },
  { y: 19.2, speed: 8, cars: 4, at: [[-54, 33], [-20, 33], [20, 33], [54, 33], [58, 35], [54, 37], [20, 37], [-20, 37], [-54, 37], [-58, 35]] },
  { y: 41, speed: 13, cars: 5, at: [[43.5, -28], [43.5, 0], [43.5, 30], [40, 35], [0, 35], [-40, 35], [-43.5, 30], [-43.5, 0], [-43.5, -28], [-40, -32], [0, -32], [40, -32]] },
  { y: 47, speed: 14, cars: 4, at: [[-43.5, -28], [-43.5, 0], [-43.5, 28], [-40, 34], [0, 34], [40, 34], [43.5, 28], [43.5, 0], [43.5, -28], [40, -33], [0, -33], [-40, -33]] },
];
const KINDS = { taxi: 0, tuktuk: 1 };
const m = new Matrix4();
const q = new Quaternion();
const e = new Euler(0, 0, 0, 'YXZ');
const one = new Vector3(1, 1, 1);
const at = new Vector3();
const ball = new Vector3();

/** Hover cabs and flying tuk-tuks that keep their lane, brake for the boat, and swing back on a spring when they are hit. */
export class Traffic {
  constructor(things, material, root, limit, solids) {
    const r = random(9);
    this.solids = solids;
    this.cars = [];
    this.lanes = LANES.map((l) => {
      const curve = new CatmullRomCurve3(l.at.map(([x, z]) => new Vector3(x, l.y, z)), true, 'centripetal');
      const length = curve.getLength();
      const n = Math.round(length);
      const pts = curve.getSpacedPoints(n);
      return { ...l, length, pts, n };
    });
    this.lanes.forEach((l, k) => {
      for (let i = 0; i < l.cars; i++) this.cars.push({ lane: l, s: ((i + r() * 0.5) / l.cars) * l.length, v: l.speed, top: l.speed * (0.85 + r() * 0.3), kind: r() < 0.5 ? 'taxi' : 'tuktuk', seed: r() * 6, bank: 0, order: (i * LANES.length + k), off: new Vector3(), kick: new Vector3(), roll: 0, rollV: 0, r: BODY, vel: new Vector3(), push(x, y, z) { this.kick.x += x; this.kick.y += y; this.kick.z += z; this.rollV += (x * this.dir.z - z * this.dir.x) * 0.35; } });
    });
    this.sets = Object.keys(KINDS).map((kind) => {
      const g = kitGeometry(things[kind]);
      return [0, 1].map((layer) => {
        const mesh = new InstancedMesh(g, material, this.cars.length);
        mesh.instanceMatrix.setUsage(DynamicDrawUsage);
        mesh.frustumCulled = false;
        mesh.layers.set(layer);
        mesh.count = 0;
        root.add(mesh);
        return mesh;
      });
    });
    this.limit = limit;
    this.t = 0;
  }

  /** Cabs close enough to be touched. */
  near(p, reach) {
    return this.cars.filter((c) => c.order < this.limit && c.pos && Math.abs(c.pos.x - p.x) < reach && Math.abs(c.pos.y - p.y) < reach && Math.abs(c.pos.z - p.z) < reach);
  }

  update(dt, eye, ship, fx) {
    this.t += dt;
    const count = this.sets.map(() => [0, 0]);
    for (const c of this.cars) {
      if (c.order >= this.limit) continue;
      const l = c.lane;
      let top = c.top;
      if (ship.manned && c.pos) {
        const dx = ship.pos.x - c.pos.x;
        const dy = ship.pos.y + 0.8 - c.pos.y;
        const dz = ship.pos.z - c.pos.z;
        const far = Math.hypot(dx, dy, dz);
        if (far < 13 && dx * c.dir.x + dz * c.dir.z > -2) top = far < 8 ? 0 : top * 0.3;
      }
      for (const o of this.cars) if (o !== c && o.lane === l && o.order < this.limit) { const gap = (o.s - c.s + l.length) % l.length; if (gap < 9) top = Math.min(top, o.v * 0.8); }
      c.v = damp(c.v, top, 1.6, dt);
      c.s = (c.s + c.v * dt) % l.length;
      const f = (c.s / l.length) * l.n;
      const i = Math.floor(f);
      const a = l.pts[i % l.n];
      const b = l.pts[(i + 1) % l.n];
      at.lerpVectors(a, b, f - i);
      at.y += Math.sin(this.t * 1.1 + c.seed) * 0.16;
      const next = l.pts[(i + 4) % l.n];
      const yaw = Math.atan2(next.x - at.x, next.z - at.z);
      const later = l.pts[(i + 9) % l.n];
      let bend = Math.atan2(later.x - next.x, later.z - next.z) - yaw;
      bend = Math.atan2(Math.sin(bend), Math.cos(bend));
      c.bank = damp(c.bank, clamp(-bend * 0.5, -0.45, 0.45), 3, dt);
      this.knocked(c, dt);
      at.add(c.off);
      c.pos = (c.pos || new Vector3()).copy(at).setY(at.y + 0.75);
      c.dir = { x: Math.sin(yaw), z: Math.cos(yaw) };
      c.vel.set(c.dir.x * c.v + c.kick.x, c.kick.y, c.dir.z * c.v + c.kick.z);
      const far = Math.hypot(at.x - eye.x, at.z - eye.z);
      if (far > 130) continue;
      e.set(Math.sin(this.t * 0.8 + c.seed) * 0.03, yaw, c.bank + c.roll);
      m.compose(at, q.setFromEuler(e), one);
      const k = KINDS[c.kind];
      this.sets[k][0].setMatrixAt(count[k][0]++, m);
      if (far < 34 && at.y < 25) this.sets[k][1].setMatrixAt(count[k][1]++, m);
      const s = Math.sin(yaw);
      const z = Math.cos(yaw);
      fx.glow(at.x + s * 2.1, at.y + 0.55, at.z + z * 2.1, 0.75, 0xffe0a8, 0.8);
      fx.glow(at.x - s * 2.1, at.y + 0.6, at.z - z * 2.1, 0.5, 0xff2a20, 0.7);
    }
    this.sets.forEach((pair, k) => pair.forEach((mesh, layer) => { mesh.count = count[k][layer]; mesh.instanceMatrix.needsUpdate = true; }));
  }
  /** A cab off its line is pulled back by a soft spring and never through a wall. */
  knocked(c, dt) {
    if (c.off.lengthSq() + c.kick.lengthSq() + Math.abs(c.roll) + Math.abs(c.rollV) < 1e-5) return;
    c.kick.addScaledVector(c.off, -5 * dt).multiplyScalar(Math.exp(-1.5 * dt));
    c.off.addScaledVector(c.kick, dt);
    c.rollV += (-34 * c.roll - 3.2 * c.rollV) * dt;
    c.roll = clamp(c.roll + c.rollV * dt, -0.9, 0.9);
    ball.copy(at).add(c.off);
    ball.y += 0.75;
    const x = ball.x, y = ball.y, z = ball.z;
    const wall = this.solids.pushSphere(ball, BODY);
    if (!wall) return;
    c.off.set(c.off.x + ball.x - x, c.off.y + ball.y - y, c.off.z + ball.z - z);
    const into = c.kick.x * wall.x + c.kick.y * wall.y + c.kick.z * wall.z;
    if (into < 0) c.kick.addScaledVector(wall, -into * 1.4);
  }
}
