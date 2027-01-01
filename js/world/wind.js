import { U } from '../render/materials.js';

const STRONG = 2.6;
/** For models looked at outside the city. */
export const CALM = { at: (p, out) => out.set(0, 0, 0) };

/**
 * The air of the city: a slow wind that gusts, and the wash under the sky boat.
 * Cloth in the street hangs on four springs that this air pushes, so it overshoots and settles instead of following a sine.
 */
export class Wind {
  constructor() {
    this.t = 0;
    this.x = -1.1;
    this.z = 0.66;
    this.sway = [0, 1, 2, 3].map((i) => ({ p: 0, v: 0, k: 22 + i * 9, c: 1.5 + i * 0.3, seed: i * 2.4 }));
    this.wash = { x: 0, y: 0, z: 0, power: 0 };
  }

  gust(t, seed) {
    return 0.55 + 0.35 * Math.sin(t * 0.7 + seed) + 0.3 * Math.sin(t * 1.9 + seed * 2.1) * Math.sin(t * 0.31 + seed) + 0.12 * Math.sin(t * 5.3 + seed * 3);
  }

  /** Air speed at a point, metres a second. */
  at(p, out) {
    const g = this.gust(this.t, p.x * 0.05) * STRONG;
    out.set(this.x * g, 0, this.z * g);
    const { wash } = this;
    if (wash.power < 0.02) return out;
    const dx = p.x - wash.x;
    const dz = p.z - wash.z;
    const d = Math.hypot(dx, dz);
    const near = wash.power * Math.max(0, 1 - d / 13) * Math.max(0, 1 - Math.max(0, wash.y - p.y) / 16);
    if (near > 0) {
      out.x += dx / Math.max(d, 0.6) * near * 11;
      out.z += dz / Math.max(d, 0.6) * near * 11;
    }
    return out;
  }

  update(dt, ship) {
    this.t += dt;
    const { wash } = this;
    Object.assign(wash, { x: ship.pos.x, y: ship.pos.y, z: ship.pos.z });
    wash.power += ((ship.manned ? 0.35 + ship.power * 0.65 : 0) - wash.power) * Math.min(1, dt * 2.5);
    this.sway.forEach((s, i) => {
      const push = this.gust(this.t, s.seed) * 26;
      s.v += (push - s.k * s.p - s.c * s.v) * dt;
      s.p += s.v * dt;
      U.uSway.value.setComponent(i, s.p);
    });
    U.uWash.value.set(wash.x, wash.y, wash.z, wash.power);
  }
}
