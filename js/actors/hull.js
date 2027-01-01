import { clamp, wrapAngle } from '../core/mathx.js';
import { EDGE, WATER } from '../world/layout.js';

/** Balls that fill the boat from prow to stern: how far ahead of the middle, how far to the side, how high, how wide. The last one is the pilot's head. */
export const KEEL = [[4.35, 0, 1.95, 0.5], [2.9, 0, 0.95, 0.8], [0.9, 0.45, 0.78, 0.74], [0.9, -0.45, 0.78, 0.74], [-1.2, 0.8, 0.85, 0.83], [-1.2, -0.8, 0.85, 0.83], [-3.3, 0, 0.95, 0.75], [0.3, 0, 1.75, 0.45]];
/** Turning a boat of one mass unit is as hard as this. */
const SPIN = 7.5;
const THRUST = 15.2;
const BOOST = 1.78;
const BACK = 0.42;
const DRAG = 0.0467;
const SKIN = 0.1;
/** The keel hates to go sideways, so a turn drifts a little and then bites. */
const SIDE = 2.7;
const SIDE2 = 0.11;
const BOUNCE = 0.42;
const GRIP = 0.3;
const CUSHION = 1.55;
const FINE = 1 / 120;
const LEAN = 0.52;

/**
 * The sky boat as a body of its own: four springs hold it up, a propeller pushes it, the air drags at it, and walls push back.
 * It knows only boxes and numbers. The prow leads: +z at yaw 0.
 */
export class Hull {
  constructor(pos) {
    this.pos = pos;
    this.vel = { x: 0, y: 0, z: 0 };
    this.set(0, 0, 0, 0);
  }

  set(x, y, z, yaw) {
    Object.assign(this.pos, { x, y, z });
    Object.assign(this.vel, { x: 0, y: 0, z: 0 });
    this.yaw = yaw;
    this.hold = y;
    this.good = null;
    this.rate = this.roll = this.rollV = this.pitch = this.pitchV = this.power = this.speed = this.side = 0;
  }

  /**
   * want: {gas, fast, climb: metres a second, yaw: heading or null, at: {x, z, y} to come to rest, or null, air: 0..1 of the cushion}.
   * others: things that move by themselves, {pos, r, push(x, y, z)}.
   * Returns the worst contact of the step or null: {knock, scrape, x, y, z, nx, ny, nz}.
   */
  step(dt, want, solids, others = []) {
    if (dt <= 0) return null;
    const n = Math.max(1, Math.ceil(dt / FINE));
    let worst = null;
    for (let i = 0; i < n; i++) {
      this.push(dt / n, want, solids);
      const hit = this.meet(solids, others);
      if (hit && (!worst || hit.knock > worst.knock || (hit.knock === worst.knock && hit.scrape > worst.scrape))) worst = hit;
    }
    return worst;
  }

  push(h, want, solids) {
    const { pos, vel } = this;
    const fx = Math.sin(this.yaw);
    const fz = Math.cos(this.yaw);
    const v = vel.x * fx + vel.z * fz;
    const s = vel.x * fz - vel.z * fx;
    this.speed = v;
    this.side = s;

    this.power += (want.gas - this.power) * (1 - Math.exp(-(want.gas ? 3.4 : 2.2) * h));
    let ax = this.power * THRUST * (this.power < 0 ? BACK : want.fast ? BOOST : 1) - DRAG * v * Math.abs(v) - SKIN * v - (want.gas ? 0 : 0.16 * v);
    let az = -SIDE * s - SIDE2 * s * Math.abs(s) - 9 * Math.tan(this.roll);
    if (want.at) {
      const dx = want.at.x - pos.x;
      const dz = want.at.z - pos.z;
      const far = Math.max(1, Math.hypot(dx, dz) / 8);
      ax = (dx * fx + dz * fz) / far * 1.9 - v * 2.5;
      az = (dx * fz - dz * fx) / far * 1.9 - s * 2.5;
    }
    vel.x += (fx * ax + fz * az) * h;
    vel.z += (fz * ax - fx * az) * h;

    this.hold += want.climb * h;
    if (want.at) this.hold += (want.at.y - this.hold) * (1 - Math.exp(-1.5 * h));
    this.hold = clamp(this.hold, WATER + 0.7, EDGE.top - 0.4);
    this.hold = clamp(this.hold, pos.y - 1.7, pos.y + 1.7);
    vel.y += (9.5 * (this.hold - pos.y) - 2.3 * (vel.y - want.climb)) * h;
    const lift = [];
    for (const k of [2.9, -2.6]) {
      const x = pos.x + fx * k;
      const z = pos.z + fz * k;
      const under = Math.max(WATER, solids.floor(x, z, pos.y + 1.2, 0));
      const up = pos.y - under;
      lift.push(up < CUSHION ? (1 - clamp(up / CUSHION, -0.4, 1)) ** 2 : 0);
    }
    vel.y += (lift[0] + lift[1]) * 17 * (want.air ?? 1) * h;
    if (lift[0] + lift[1] > 0.02) vel.y *= 1 - Math.min(0.5, 2.2 * h);

    let turn = 0;
    if (want.yaw !== null && want.yaw !== undefined) turn = clamp(wrapAngle(want.yaw - this.yaw) * 3.1, -1.5, 1.5);
    this.rate += clamp((turn - this.rate) * 7, -5.2, 5.2) * h;
    this.yaw = wrapAngle(this.yaw + this.rate * h);

    const bank = clamp(-Math.atan(this.rate * v / 13) * 0.62, -LEAN, LEAN);
    this.rollV += ((bank - this.roll) * 30 - this.rollV * 6.4) * h;
    this.roll += this.rollV * h;
    const nose = clamp(-vel.y * 0.04 - ax * 0.0075, -0.38, 0.38);
    this.pitchV += ((nose - this.pitch) * 26 - this.pitchV * 5.6 - (lift[0] - lift[1]) * 7) * h;
    this.pitch += this.pitchV * h;

    pos.x += vel.x * h;
    pos.y += vel.y * h;
    pos.z += vel.z * h;
    const low = WATER + 0.45;
    if (pos.y < low) { pos.y = low; vel.y = Math.max(0, vel.y); }
    this.out = pos.x < EDGE.x0 || pos.x > EDGE.x1 || pos.z < EDGE.z0 || pos.z > EDGE.z1;
    if (this.out) {
      vel.x += (clamp(pos.x, EDGE.x0, EDGE.x1) - pos.x) * 14 * h - vel.x * 1.5 * h;
      vel.z += (clamp(pos.z, EDGE.z0, EDGE.z1) - pos.z) * 14 * h - vel.z * 1.5 * h;
    }
  }

  /** Centre of one ball of the keel. */
  ball([reach, side, up]) {
    const { pos } = this;
    const s = Math.sin(this.yaw);
    const c = Math.cos(this.yaw);
    return { x: pos.x + s * reach + c * side, y: pos.y + up - Math.sin(this.pitch) * reach + Math.sin(this.roll) * side, z: pos.z + c * reach - s * side };
  }

  meet(solids, others) {
    const worst = this.touch(solids, others);
    for (let i = 0; i < 4; i++) {
      let moved = false;
      for (const k of KEEL) {
        const p = this.ball(k);
        const q = { ...p };
        if (!solids.pushSphere(q, k[3])) continue;
        moved = moved || Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z) > 0.004;
        this.shift(p, q);
      }
      if (!moved) {
        this.good = { x: this.pos.x, y: this.pos.y, z: this.pos.z, yaw: this.yaw, pitch: this.pitch, roll: this.roll };
        return worst;
      }
    }
    if (this.good) {
      Object.assign(this.pos, { x: this.good.x, y: this.good.y, z: this.good.z });
      this.yaw = this.good.yaw;
      this.pitch = this.good.pitch;
      this.roll = this.good.roll;
      this.pitchV = this.rollV = 0;
      this.rate *= -0.3;
      this.vel.x *= -0.2;
      this.vel.y *= -0.2;
      this.vel.z *= -0.2;
    }
    return worst;
  }

  shift(from, to) {
    this.pos.x += to.x - from.x;
    this.pos.y += to.y - from.y;
    this.pos.z += to.z - from.z;
  }

  touch(solids, others) {
    const { pos } = this;
    let worst = null;
    for (const k of KEEL) {
      const r = k[3];
      const p = this.ball(k);
      const q = { ...p };
      const wall = solids.pushSphere(q, r);
      if (wall) {
        this.shift(p, q);
        if (wall.y > 0.5) this.hold = Math.max(this.hold, pos.y);
        else if (wall.y < -0.5) this.hold = Math.min(this.hold, pos.y);
        worst = keep(worst, this.kick(k, wall, 1), { x: q.x - wall.x * r, y: q.y - wall.y * r, z: q.z - wall.z * r });
      }
      for (const o of others) {
        const dx = q.x - o.pos.x;
        const dy = q.y - o.pos.y;
        const dz = q.z - o.pos.z;
        const d = Math.hypot(dx, dy, dz);
        if (d >= r + o.r || d < 1e-4) continue;
        const n = { x: dx / d, y: dy / d, z: dz / d };
        const deep = r + o.r - d;
        pos.x += n.x * deep * 0.5;
        pos.y += n.y * deep * 0.5;
        pos.z += n.z * deep * 0.5;
        const hit = this.kick(k, n, 0.55, o.vel);
        o.push(-n.x * (hit.j + deep * 2), -n.y * (hit.j + deep * 2), -n.z * (hit.j + deep * 2));
        worst = keep(worst, hit, { x: o.pos.x + n.x * o.r, y: o.pos.y + n.y * o.r, z: o.pos.z + n.z * o.r });
      }
    }
    return worst;
  }

  /** Bounce and rub at one ball of the keel. `share` is how much of the blow this boat takes. */
  kick([reach, side], n, share, other = null) {
    const { vel } = this;
    const cx = Math.cos(this.yaw);
    const cz = -Math.sin(this.yaw);
    const rx = -cz * reach + cx * side;
    const rz = cx * reach + cz * side;
    const ux = vel.x + this.rate * rz - (other?.x ?? 0);
    const uy = vel.y - (other?.y ?? 0);
    const uz = vel.z - this.rate * rx - (other?.z ?? 0);
    const into = ux * n.x + uy * n.y + uz * n.z;
    const tx = ux - n.x * into;
    const ty = uy - n.y * into;
    const tz = uz - n.z * into;
    const rub = Math.hypot(tx, ty, tz);
    if (into >= 0) return { knock: 0, scrape: rub, j: 0, n };
    const arm = n.x * rz - n.z * rx;
    const j = -into * (1 + (into < -1 ? BOUNCE : 0)) / (1 + arm * arm / SPIN) * share;
    vel.x += n.x * j;
    vel.y += n.y * j;
    vel.z += n.z * j;
    this.rate += arm * j / SPIN;
    if (rub > 0.05) {
      const f = Math.min(GRIP * j, rub * 0.8);
      const gx = -tx / rub * f;
      const gz = -tz / rub * f;
      vel.x += gx;
      vel.y -= ty / rub * f;
      vel.z += gz;
      this.rate += (gx * rz - gz * rx) / SPIN * 0.6;
    }
    this.rate = clamp(this.rate, -2.6, 2.6);
    this.rollV += (n.x * cx + n.z * cz) * Math.min(j, 12) * 0.34;
    this.pitchV += -n.y * Math.sign(reach) * Math.min(j, 8) * 0.12 + (n.x * Math.sin(this.yaw) + n.z * Math.cos(this.yaw)) * Math.min(j, 12) * -0.12;
    return { knock: -into, scrape: rub, j, n };
  }
}

const keep = (worst, hit, at) => (worst && worst.knock >= hit.knock ? worst : { knock: hit.knock, scrape: hit.scrape, ...at, nx: hit.n.x, ny: hit.n.y, nz: hit.n.z });
