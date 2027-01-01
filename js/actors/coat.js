import { Quaternion, Vector3 } from '../../vendor/three/three.module.min.js';
import { GRAVITY } from './motor.js';

const TICK = 1 / 120;
const LAST = 0.275;
const DRAG = 3.1;
const HOLD = 0.055;
const q0 = new Quaternion();
const q1 = new Quaternion();
const q2 = new Quaternion();
const u = new Vector3();
const w = new Vector3();
const air = new Vector3();

/** Push a point off a leg. */
const keepOff = (p, a, b, ra, rb) => {
  u.subVectors(b, a);
  const k = Math.min(1, Math.max(0, w.subVectors(p, a).dot(u) / u.lengthSq()));
  w.copy(a).addScaledVector(u, k);
  const r = ra + (rb - ra) * k;
  u.subVectors(p, w);
  const d = u.length();
  if (d < r && d > 1e-5) p.addScaledVector(u, (r - d) / d);
};

/** Wet wool on two joints a side: it hangs, drags behind, takes the wind and gives way to the legs. */
export class Coat {
  constructor(hero, wind) {
    this.hero = hero;
    this.wind = wind;
    const { bones } = hero;
    this.chains = ['F', 'B'].flatMap((f) => ['L', 'R'].map((s) => ({
      a: bones[`tail${f}1${s}`], b: bones[`tail${f}2${s}`], l1: bones[`tail${f}2${s}`].position.length(), l2: LAST, live: false,
      root: new Vector3(), p: [new Vector3(), new Vector3()], o: [new Vector3(), new Vector3()], goal: [new Vector3(), new Vector3()],
    })));
    this.legs = ['L', 'R'].map((s) => ({ s, hip: new Vector3(), knee: new Vector3(), ankle: new Vector3() }));
    this.left = 0;
  }

  reset() {
    for (const c of this.chains) c.live = false;
  }

  /** Call when the legs have their final pose and every matrix is fresh. */
  solve(dt) {
    const { bones, pos } = this.hero;
    for (const l of this.legs) {
      l.hip.setFromMatrixPosition(bones[`thigh${l.s}`].matrixWorld);
      l.knee.setFromMatrixPosition(bones[`shin${l.s}`].matrixWorld);
      l.ankle.setFromMatrixPosition(bones[`foot${l.s}`].matrixWorld);
    }
    for (const c of this.chains) {
      c.root.setFromMatrixPosition(c.a.matrixWorld);
      c.goal[0].setFromMatrixPosition(c.b.matrixWorld);
      c.goal[1].set(0, c.l2, 0).applyMatrix4(c.b.matrixWorld);
      if (!c.live || c.p[0].distanceTo(c.goal[0]) > 1.2) {
        c.p.forEach((p, i) => { p.copy(c.goal[i]); c.o[i].copy(p); });
        c.live = true;
      }
    }
    this.wind.at(pos, air);
    this.left = Math.min(this.left + dt, TICK * 5);
    while (this.left >= TICK) {
      this.left -= TICK;
      for (const c of this.chains) {
        c.p.forEach((p, i) => {
          const o = c.o[i];
          const vx = (p.x - o.x) / TICK;
          const vy = (p.y - o.y) / TICK;
          const vz = (p.z - o.z) / TICK;
          o.copy(p);
          const loose = i ? 1.15 : 0.8;
          p.x += (vx + (air.x - vx) * DRAG * loose * TICK) * TICK;
          p.y += (vy + (-GRAVITY - vy * DRAG * loose) * TICK) * TICK;
          p.z += (vz + (air.z - vz) * DRAG * loose * TICK) * TICK;
          p.lerp(c.goal[i], i ? HOLD : HOLD * 1.7);
        });
        for (let k = 0; k < 2; k++) {
          for (const l of this.legs) {
            for (const p of c.p) {
              keepOff(p, l.hip, l.knee, 0.125, 0.1);
              keepOff(p, l.knee, l.ankle, 0.1, 0.08);
            }
          }
          u.subVectors(c.p[0], c.root).setLength(c.l1);
          c.p[0].copy(c.root).add(u);
          u.subVectors(c.p[1], c.p[0]).setLength(c.l2);
          c.p[1].copy(c.p[0]).add(u);
        }
        if (c.p[1].y < pos.y + 0.03) c.p[1].y = pos.y + 0.03;
      }
    }
    const above = q2.setFromRotationMatrix(bones.hips.matrixWorld);
    for (const c of this.chains) {
      const a = q0.copy(above).multiply(c.a.quaternion);
      u.set(0, 1, 0).applyQuaternion(a);
      a.premultiply(q1.setFromUnitVectors(u, w.subVectors(c.p[0], c.root).normalize()));
      c.a.quaternion.copy(q1.copy(above).invert()).multiply(a);
      const b = q1.copy(a).multiply(c.b.quaternion);
      u.set(0, 1, 0).applyQuaternion(b);
      const turn = new Quaternion().setFromUnitVectors(u, w.subVectors(c.p[1], c.p[0]).normalize());
      b.premultiply(turn);
      c.b.quaternion.copy(a.invert()).multiply(b);
    }
  }
}
