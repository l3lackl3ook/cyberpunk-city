import { clamp, damp, dampAngle, wrapAngle } from '../core/mathx.js';

/** One gravity for the hero, the line he swings on and everything that is shot down. */
export const GRAVITY = 13;
export const RADIUS = 0.3;
export const HEIGHT = 1.85;
/** From the boots to the fist that holds the line. */
export const HAND = 2.02;
const STEP = 0.5;
/** Falling boots climb nothing; this much only lets him leave an edge without a push. */
const BRUSH = 0.25;
const START = 15;
const STOP = 19;
/** On wet tile a hard stop above this speed slides, and the soles can only give so much. */
export const SLIDE = 4.7;
export const WET = 10.4;
const REEL = 6.5;
const PUMP = 3.2;
const FINE = 1 / 240;
const LIMBS = [[0.42, 0.24], [0.95, 0.3], [1.72, 0.24]];

/**
 * How a body of flesh and brass moves: friction on wet tile, weight in the air, a true pendulum on the line.
 * It only knows boxes and numbers; clips and cameras read the result.
 */
export class Motor {
  constructor(solids, speeds, pos) {
    this.solids = solids;
    this.speeds = speeds;
    this.pos = pos;
    this.vel = { x: 0, y: 0, z: 0 };
    this.yaw = Math.PI;
    this.mode = 'walk';
    this.t = 0;
    this.pace = 0;
    this.pull = { x: 0, y: 0, z: 0 };
    this.line = null;
    this.down = { x: 0, y: -1, z: 0 };
    this.events = [];
    this.side = 1;
  }

  place(x, y, z, yaw = this.yaw) {
    Object.assign(this.pos, { x, y, z });
    Object.assign(this.vel, { x: 0, y: 0, z: 0 });
    this.pull.x = this.pull.y = this.pull.z = this.pace = 0;
    this.yaw = yaw;
    this.line = null;
    this.go('walk');
  }

  go(mode) {
    this.mode = mode;
    this.t = 0;
  }

  get speed() {
    return Math.hypot(this.vel.x, this.vel.z);
  }

  get grounded() {
    return this.mode === 'walk' || this.mode === 'skid';
  }

  say(type, more = {}) {
    this.events.push({ type, ...more });
  }

  /** want: {x, z} speed the legs ask for, top: how hard they were asked, cap: acceleration limit, face: heading or null, turn: rate */
  step(dt, want) {
    if (dt <= 0) return;
    this.t += dt;
    const { pos, vel, pull } = this;
    const before = { x: pos.x, y: pos.y, z: pos.z };
    const v0 = { x: vel.x, y: vel.y, z: vel.z };
    if (this.mode === 'swing') this.swing(dt, want);
    else if (this.mode === 'air') this.air(dt, want);
    else this.ground(dt, want);
    const k = 1 - Math.exp(-14 * dt);
    pull.x += ((vel.x - v0.x) / dt - pull.x) * k;
    pull.y += ((vel.y - v0.y) / dt - pull.y) * k;
    pull.z += ((vel.z - v0.z) / dt - pull.z) * k;
    this.pace = Math.min(Math.hypot(pos.x - before.x, pos.z - before.z) / dt, this.speed + 0.02);
  }

  ground(dt, want) {
    const { pos, vel } = this;
    const speed = this.speed;
    const ask = Math.hypot(want.x, want.z);
    const against = ask > 0.3 && speed > 0.3 ? (want.x * vel.x + want.z * vel.z) / (ask * speed) : 1;
    if (this.mode === 'walk') {
      if (!want.sure && speed > SLIDE && (ask < 0.3 || against < 0.3)) {
        this.slip(ask >= 0.3);
      } else {
        const dx = want.x - vel.x;
        const dz = want.z - vel.z;
        const need = Math.hypot(dx, dz);
        const cap = want.cap ?? (ask > speed + 0.2 ? START : STOP);
        const k = Math.min(1, need > 1e-6 ? Math.min(cap * dt, need * (1 - Math.exp(-16 * dt))) / need : 1);
        vel.x += dx * k;
        vel.z += dz * k;
        if (ask < 0.05 && this.speed < 0.05) vel.x = vel.z = 0;
        if (want.face !== null && want.face !== undefined) this.yaw = dampAngle(this.yaw, want.face, want.turn ?? 10, dt);
      }
    }
    if (this.mode === 'skid') {
      const s = Math.max(speed, 1e-3);
      const give = Math.min(WET * dt, speed);
      const nx = vel.x / s;
      const nz = vel.z / s;
      vel.x -= nx * give;
      vel.z -= nz * give;
      if (ask > 0.3) {
        const across = (want.x * -nz + want.z * nx) / ask;
        vel.x += -nz * across * 2.4 * dt;
        vel.z += nx * across * 2.4 * dt;
      }
      const slide = Math.atan2(nx, nz);
      const late = ask > 0.3 && this.turned && speed < 2.6;
      this.yaw = dampAngle(this.yaw, late ? Math.atan2(want.x, want.z) : slide + this.side * 0.32, late ? 9 : 12, dt);
      if (want.sure || this.speed < (this.turned && ask > 0.3 ? 2.3 : 0.85) || (ask > 0.3 && against > 0.6 && this.t > 0.14 && this.speed < ask + 0.8)) this.go('walk');
    }

    const old = { x: pos.x, z: pos.z };
    pos.x += vel.x * dt;
    pos.z += vel.z * dt;
    this.clear(old);
    const floor = this.floor(STEP);
    if (!Number.isFinite(floor) || (this.fenced && this.fenced(pos.x, pos.z))) {
      pos.x = old.x;
      pos.z = old.z;
      vel.x = vel.z = 0;
      return;
    }
    if (pos.y - floor > STEP) {
      vel.y = 0;
      this.go('air');
      this.say('fall');
      return;
    }
    pos.y = damp(pos.y, floor, floor < pos.y ? 15 : 18, dt);
    if (Math.abs(pos.y - floor) < 0.004) pos.y = floor;
    vel.y = 0;
  }

  /** The soles lose the wet tile. */
  slip(turned) {
    const { vel } = this;
    this.go('skid');
    this.side = Math.sin(this.yaw - Math.atan2(vel.x, vel.z)) > 0 ? -1 : 1;
    this.turned = turned;
    this.say('skid', { speed: this.speed });
  }

  /** Leave every wall behind; when two of them hold the body, go back to where it was free. */
  clear(old, step = STEP) {
    const { pos, vel } = this;
    const x = pos.x;
    const z = pos.z;
    const got = this.solids.pushOut(pos, RADIUS, HEIGHT, step);
    if (!got) return false;
    if (got === 2) {
      pos.x = old.x;
      pos.z = old.z;
      vel.x = vel.z = 0;
      return true;
    }
    const nx = pos.x - x;
    const nz = pos.z - z;
    const l = Math.hypot(nx, nz);
    if (l > 1e-5) {
      const into = (vel.x * nx + vel.z * nz) / l;
      if (into < 0) {
        if (into < -3.4) this.say('bump', { speed: -into });
        vel.x -= nx / l * into;
        vel.z -= nz / l * into;
      }
    }
    return true;
  }

  /**
   * Another body in the way at `p`, `r` wide. He gives `share` of the ground; the other one has to give the rest,
   * which comes back as {x, z, speed}, or null when they do not touch.
   */
  meet(p, r, share) {
    const { pos, vel } = this;
    const dx = pos.x - p.x;
    const dz = pos.z - p.z;
    const d = Math.hypot(dx, dz);
    const gap = RADIUS + r - d;
    if (gap <= 0 || pos.y > p.y + 1.7 || pos.y + HEIGHT < p.y) return null;
    const nx = d > 1e-3 ? dx / d : Math.sin(this.yaw);
    const nz = d > 1e-3 ? dz / d : Math.cos(this.yaw);
    const old = { x: pos.x, z: pos.z };
    pos.x += nx * gap * share;
    pos.z += nz * gap * share;
    if (this.line) {
      this.line.b.x += nx * gap * share;
      this.line.b.z += nz * gap * share;
    } else this.clear(old);
    const into = Math.min(0, vel.x * nx + vel.z * nz);
    vel.x -= nx * into * share;
    vel.z -= nz * into * share;
    const left = Math.max(0, RADIUS + r - Math.hypot(pos.x - p.x, pos.z - p.z));
    return { x: -nx * left, z: -nz * left, speed: -into };
  }

  floor(step) {
    return this.solids.floor(this.pos.x, this.pos.z, this.pos.y, step, 0.12, true);
  }

  air(dt, want) {
    const { pos, vel } = this;
    const l = Math.hypot(want.x, want.z);
    if (l > 0.3) {
      const nx = want.x / l;
      const nz = want.z / l;
      if (vel.x * nx + vel.z * nz < 4.2) {
        vel.x += nx * 5 * dt;
        vel.z += nz * 5 * dt;
      }
      this.yaw = dampAngle(this.yaw, Math.atan2(want.x, want.z), 5, dt);
    }
    const high = pos.y;
    const old = { x: pos.x, z: pos.z };
    vel.y -= GRAVITY * dt;
    pos.x += vel.x * dt;
    pos.z += vel.z * dt;
    this.clear(old, BRUSH);
    pos.y += vel.y * dt;
    const floor = this.solids.floor(pos.x, pos.z, high, 0.06, 0.16, true);
    if (Number.isFinite(floor) && pos.y <= floor) {
      pos.y = floor;
      this.say('land', { speed: -vel.y });
      vel.y = 0;
      if (this.speed > Math.max(SLIDE, l + 1.2)) this.slip(false);
      else this.go('walk');
    } else if (vel.y > 0) {
      const lid = this.solids.lid(pos.x, pos.z, high + HEIGHT, RADIUS * 0.7);
      if (pos.y + HEIGHT > lid) {
        pos.y = lid - HEIGHT;
        vel.y = 0;
      }
    }
  }

  /** Catch the line at `anchor`; the winch then takes it in to `goal` metres. */
  hook(anchor, goal) {
    const b = this.grip();
    const l = Math.hypot(b.x - anchor.x, b.y - anchor.y, b.z - anchor.z);
    this.line = { a: anchor, l, goal: Math.min(goal, l), b, taut: 0 };
    this.down = { x: 0, y: -1, z: 0 };
    this.go('swing');
  }

  grip() {
    const { pos } = this;
    return { x: pos.x, y: pos.y + HAND, z: pos.z };
  }

  /** Let go: whatever speed he has, he keeps. */
  release() {
    if (this.mode !== 'swing') return;
    this.line = null;
    this.go('air');
    this.say('release', { speed: Math.hypot(this.vel.x, this.vel.y, this.vel.z) });
  }

  swing(dt, want) {
    const { line, vel, pos, solids } = this;
    const { a, b } = line;
    const ask = Math.hypot(want.x, want.z);
    const n = Math.max(1, Math.ceil(dt / FINE));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      if (line.l > line.goal) line.l = Math.max(line.goal, line.l - REEL * h);
      vel.y -= GRAVITY * h;
      if (ask > 0.3) {
        vel.x += want.x / ask * PUMP * h;
        vel.z += want.z / ask * PUMP * h;
      }
      b.x += vel.x * h;
      b.y += vel.y * h;
      b.z += vel.z * h;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dz = b.z - a.z;
      const d = Math.hypot(dx, dy, dz);
      line.taut = d >= line.l ? 1 : Math.max(0, line.taut - h * 6);
      if (d <= line.l) continue;
      const nx = dx / d;
      const ny = dy / d;
      const nz = dz / d;
      b.x = a.x + nx * line.l;
      b.y = a.y + ny * line.l;
      b.z = a.z + nz * line.l;
      const out = vel.x * nx + vel.y * ny + vel.z * nz;
      const reel = line.l > line.goal ? -REEL : 0;
      if (out > reel) {
        vel.x -= nx * (out - reel);
        vel.y -= ny * (out - reel);
        vel.z -= nz * (out - reel);
      }
    }
    const lx = b.x - a.x;
    const ly = b.y - a.y;
    const lz = b.z - a.z;
    const ll = Math.max(1e-3, Math.hypot(lx, ly, lz));
    const k = 1 - Math.exp(-9 * dt);
    const { down } = this;
    down.x += (lx / ll * 0.75 - down.x) * k;
    down.z += (lz / ll * 0.75 - down.z) * k;
    down.y = -Math.sqrt(Math.max(0.2, 1 - Math.min(0.8, down.x * down.x + down.z * down.z)));

    for (const [reach, r] of LIMBS) {
      const q = { x: b.x + down.x * reach, y: b.y + down.y * reach, z: b.z + down.z * reach };
      const p = { ...q };
      const hit = solids.pushSphere(q, r);
      if (!hit) continue;
      b.x += q.x - p.x;
      b.y += q.y - p.y;
      b.z += q.z - p.z;
      const into = vel.x * hit.x + vel.y * hit.y + vel.z * hit.z;
      if (into < 0) {
        if (into < -2) this.say('bump', { speed: -into, wall: true });
        vel.x -= hit.x * into * 1.25;
        vel.y -= hit.y * into * 1.25;
        vel.z -= hit.z * into * 1.25;
      }
    }
    pos.x = b.x + down.x * HAND;
    pos.y = b.y + down.y * HAND;
    pos.z = b.z + down.z * HAND;
    const floor = solids.floor(pos.x, pos.z, pos.y + 0.3, 0.3, 0.12, true);
    if (Number.isFinite(floor) && pos.y < floor) {
      b.y += floor - pos.y;
      pos.y = floor;
      if (vel.y < 0) vel.y = 0;
    }
    const flat = Math.hypot(vel.x, vel.z);
    if (flat > 1.4) {
      const way = Math.atan2(vel.x, vel.z);
      if (Math.abs(wrapAngle(way - this.yaw)) < 1.7) this.yaw = dampAngle(this.yaw, way, 6, dt);
    }
    const sight = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    const o = { x: a.x, y: a.y, z: a.z };
    const dir = { x: (b.x - a.x) / sight, y: (b.y - a.y) / sight, z: (b.z - a.z) / sight };
    o.x += dir.x * 0.5;
    o.y += dir.y * 0.5;
    o.z += dir.z * 0.5;
    if (sight > 1 && solids.ray(o, dir, sight - 0.8, 0) < sight - 0.82) {
      this.say('cut');
      this.release();
    }
  }

  /** How far the body leans against what pushes it: into turns, forward when starting, back when stopping. */
  tilt() {
    const k = this.grounded ? 0.62 : 0;
    const cap = this.mode === 'skid' ? 0.1 : 0.3;
    const x = clamp(Math.atan(this.pull.x / GRAVITY) * k, -cap, cap);
    const z = clamp(Math.atan(this.pull.z / GRAVITY) * k, -cap, cap);
    return { x, z };
  }
}
