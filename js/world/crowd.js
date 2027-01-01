import { Frustum, Matrix4, Sphere, Vector3 } from '../../vendor/three/three.module.min.js';
import { clamp, damp, random } from '../core/mathx.js';

/** Pavement graph: corners people walk between. */
const N = {
  w88: [-6.7, 88], w62: [-6.7, 62], w41: [-6.3, 40.9], w29: [-6.3, 29.1], w0: [-6.7, 4], wq: [-6.6, -24.2], wb: [-6.4, -32], wn: [-6.6, -40], w60: [-6.7, -59.4],
  e88: [6.7, 88], e62: [6.7, 62], e41: [6.3, 40.9], e29: [6.3, 29.1], e0: [6.7, 4], eq: [6.6, -24.2], eb: [6.4, -32], en: [6.6, -40], e60: [6.7, -59.4],
  mw0: [-8.6, 33.35], mw1: [-15.2, 33.4], mw2: [-18, 32.4], mw3: [-43, 32.4], mw4: [-58, 32.6], mw5: [-18, 37.7], mw6: [-43, 37.7], mw7: [-58, 37.6],
  me0: [8.6, 33.3], me2: [18, 32.4], me3: [43.5, 32.4], me4: [58.5, 32.6], me5: [18, 37.6], me6: [43.5, 37.6], me7: [58.5, 37.6],
  sh: [-42.4, -23.6], ss: [-43.5, 59.8], al: [44.2, -23.6], as: [44, 59.8], pw: [-58, -24.4], pe: [64, -24.4], nw: [-40, -39.4], ne: [58, -39.4],
  p1: [-13, -66], p2: [-22, -78], p3: [-22, -102], p4: [0, -115], p5: [24, -102], p6: [28.4, -80], p7: [13, -67.5], p8: [0, -67], p9: [24.5, -68.6],
};
const E = `w88-w62 w62-w41 w41-w29 w29-w0 w0-wq wq-wb wb-wn wn-w60 e88-e62 e62-e41 e41-e29 e29-e0 e0-eq eq-eb eb-en en-e60 w41-e41 w29-e29 w62-e62
  w29-mw0 mw0-mw1 mw1-mw2 mw1-mw5 mw2-mw3 mw3-mw4 mw5-mw6 mw6-mw7 mw4-mw7 mw3-mw6 e29-me0 me0-me2 me0-me5 me2-me3 me3-me4 me5-me6 me6-me7 me4-me7 me3-me6
  mw3-sh mw6-ss ss-w62 me3-al me6-as as-e62 sh-wq sh-pw eq-al wn-nw en-ne w60-p1 e60-p7 p1-p2 p2-p3 p3-p4 p4-p5 p5-p6 p6-p9 p9-p7 p1-p8 p7-p8`.split(/\s+/).map((k) => k.split('-'));
const LINKS = {};
for (const [a, b] of E) {
  (LINKS[a] ??= []).push(b);
  (LINKS[b] ??= []).push(a);
}

/** People with a reason to stand still: [kind, x, z, yaw, mood]. */
const POSTS = [
  ['tum', -12.3, 31.1, -1.2, 'idle'], ['lung', -14.7, 31.9, 1.5, 'talk'], ['chai', -22, 33.8, 0, 'work'], ['tum', 16.2, 33.9, 0, 'work'], ['ploy', 21.6, 33.6, 0.3, 'talk'], ['rin', -26.6, 33.8, 0.2, 'idle'],
  ['chai', 45.2, 13.4, -1.9, 'talk'], ['bank', 44.2, 12.6, 0.9, 'idle'], ['ploy', -43.6, 21.3, Math.PI, 'idle'], ['lung', 52.2, 33.7, 0, 'work'], ['bank', -5.9, 14.5, 1.2, 'idle'],
  ['rin', -9.6, -66.4, 0.9, 'talk'], ['lung', -8.6, -65.6, -2.2, 'idle'], ['tum', 18.6, -67.6, -2.5, 'idle'], ['ploy', 9.4, -68.2, 2.9, 'idle'], ['chai', 25, -80.5, -2.0, 'idle'], ['bank', -25.2, -86.8, 1.7, 'talk'],
];
const KINDS = ['rin', 'bank', 'lung', 'ploy', 'tum', 'chai'];
const ball = new Sphere(new Vector3(), 1.7);
/** Half the width of a passer-by. */
export const BODY = 0.24;
const step = new Vector3();

/** Everybody else out in the rain: walkers on the pavements around the player and people at their posts. */
export class Crowd {
  constructor(people, solids, root, limit) {
    this.solids = solids;
    this.r = random(12);
    this.view = new Frustum();
    this.vp = new Matrix4();
    this.walkers = Array.from({ length: 14 }, (_, i) => {
      const p = people.make(KINDS[i % KINDS.length]);
      root.add(p.root);
      return { p, lane: 0, base: 1.1 + this.r() * 0.45, out: true };
    });
    this.posts = POSTS.map(([kind, x, z, yaw, mood]) => {
      const p = people.make(kind);
      p.place(x, solids.floor(x, z, 0.5), z, yaw);
      p.mood = mood;
      if (mood === 'work' && p.umbrella) { p.umbrella.removeFromParent(); p.umbrella = null; p.hold = 0; }
      root.add(p.root);
      return { p, yaw };
    });
    this.limit = limit;
    this.open = 1;
    this.fear = 0;
  }

  pick(list) {
    return list[Math.floor(this.r() * list.length)];
  }

  spawn(w, eye, min, max) {
    for (let i = 0; i < 40; i++) {
      const [a, b] = this.pick(E);
      const k = this.r();
      const x = N[a][0] + (N[b][0] - N[a][0]) * k;
      const z = N[a][1] + (N[b][1] - N[a][1]) * k;
      const far = Math.hypot(x - eye.x, z - eye.z);
      if (far < min || far > max) continue;
      const y = this.solids.floor(x, z, 1.5);
      if (!Number.isFinite(y) || this.solids.inside(x, y + 0.9, z, 0.3) || this.crowded(x, z, w)) continue;
      [w.from, w.to] = this.r() < 0.5 ? [a, b] : [b, a];
      w.lane = (this.r() - 0.5) * 0.8;
      w.p.place(x, y, z, Math.atan2(N[w.to][0] - x, N[w.to][1] - z));
      w.stuck = w.shift = 0;
      w.out = false;
      return;
    }
    w.out = true;
  }

  crowded(x, z, me) {
    const near = (p) => Math.hypot(p.pos.x - x, p.pos.z - z) < 1.1;
    return this.walkers.some((w) => w !== me && !w.out && near(w.p)) || this.posts.some((q) => near(q.p));
  }

  /** Shoulders are solid: whoever still overlaps after a step is moved apart. */
  part() {
    const all = this.walkers.filter((w) => !w.out).map((w) => w.p);
    all.forEach((p, i) => {
      for (const o of all.slice(i + 1)) this.nudge(p, o, 0.5);
      for (const { p: o } of this.posts) this.nudge(p, o, 1);
    });
  }

  nudge(p, o, share) {
    const dx = p.pos.x - o.pos.x;
    const dz = p.pos.z - o.pos.z;
    const d = Math.hypot(dx, dz);
    if (d >= BODY * 2) return;
    const nx = d > 1e-3 ? dx / d : 1;
    const nz = d > 1e-3 ? dz / d : 0;
    const gap = BODY * 2 - d;
    this.shove(p, nx * gap * share, nz * gap * share);
    if (share < 1) this.shove(o, -nx * gap * share, -nz * gap * share);
  }

  /** Move somebody sideways, but not into a wall or off a kerb. */
  shove(p, x, z) {
    step.copy(p.pos);
    p.pos.x += x;
    p.pos.z += z;
    this.solids.pushOut(p.pos, 0.26, 1.6);
    const y = this.solids.floor(p.pos.x, p.pos.z, p.pos.y + 0.1);
    if (!Number.isFinite(y) || y < p.pos.y - 0.4) p.pos.copy(step);
  }

  fill(eye) {
    this.walkers.forEach((w) => this.spawn(w, eye, 5, 46));
  }

  /** hero: where to give way. scared: run from the drones. */
  update(dt, hero, camera, shadows, scared) {
    this.view.setFromProjectionMatrix(this.vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    this.fear = damp(this.fear, scared ? 1 : 0, 3, dt);
    const eye = camera.position;
    this.walkers.forEach((w, i) => {
      const { p } = w;
      if (i >= this.limit) { p.root.visible = false; return; }
      const far = Math.hypot(p.pos.x - hero.x, p.pos.z - hero.z);
      if (w.out || far > 56) { this.spawn(w, hero, 34, 50); if (w.out) { p.root.visible = false; return; } }
      this.walk(w, dt, hero, far);
    });
    this.part();
    this.walkers.forEach((w, i) => { if (i < this.limit && !w.out) this.show(w.p, dt, eye, shadows); });
    for (const { p, yaw } of this.posts) {
      const dx = hero.x - p.pos.x;
      const dz = hero.z - p.pos.z;
      const far = Math.hypot(dx, dz);
      if (far > 48) { p.root.visible = false; continue; }
      const scare = scared && far < 26;
      p.mood = scare ? 'hurt' : p.moodWas ?? p.mood;
      if (!scare) p.moodWas = p.mood;
      p.face(far < 2.6 && p.mood !== 'work' ? Math.atan2(dx, dz) : yaw, dt, 3);
      this.show(p, dt, eye, shadows);
    }
  }

  /**
   * Whoever stands or walks where Kram wants to be: both give ground, those with a post give none.
   * Returns the hardest knock.
   */
  jostle(motor, others) {
    let knock = 0;
    for (const p of [...this.posts.map((q) => q.p), ...others]) motor.meet(p.pos, BODY, 1);
    for (const w of this.walkers) {
      const { p } = w;
      if (w.out || !p.root.visible) continue;
      const hit = motor.meet(p.pos, BODY, motor.grounded ? 0.5 : 0.2);
      if (!hit) continue;
      p.pos.x += hit.x;
      p.pos.z += hit.z;
      if (this.solids.pushOut(p.pos, 0.26, 1.6)) motor.meet(p.pos, BODY, 1);
      if (hit.speed < 2.2) continue;
      knock = Math.max(knock, hit.speed);
      w.dazed = 0.7;
      p.speed = 0;
      p.lean.vx += (Math.random() - 0.3) * hit.speed;
      p.lean.vz += (Math.random() - 0.5) * hit.speed * 1.5;
    }
    return knock;
  }

  walk(w, dt, hero, far) {
    const { p } = w;
    if (w.dazed > 0) {
      w.dazed -= dt;
      p.speed = 0;
      p.mood = w.dazed > 0 ? 'hurt' : 'idle';
      return;
    }
    const [bx, bz] = N[w.to];
    const [ax, az] = N[w.from];
    const L = Math.hypot(bx - ax, bz - az);
    const tx = (bx - ax) / L;
    const tz = (bz - az) / L;
    w.shift = damp(w.shift, 0, 0.5, dt);
    const side = w.lane + w.shift;
    const gx = bx - tz * side - p.pos.x;
    const gz = bz + tx * side - p.pos.z;
    const left = Math.hypot(gx, gz);
    const along = (bx - p.pos.x) * tx + (bz - p.pos.z) * tz;
    if (along < 0.7 || left < 0.6) {
      const options = LINKS[w.to].filter((k) => k !== w.from);
      const next = this.pick(options.length ? options : [w.from]);
      w.from = w.to;
      w.to = next;
      return;
    }
    let dx = gx / left;
    let dz = gz / left;
    const off = (p.pos.x - ax) * -tz + (p.pos.z - az) * tx - side;
    dx += tz * off * 0.5;
    dz -= tx * off * 0.5;
    if (far < 2.4) {
      const k = (2.4 - far) * 0.9 / Math.max(far, 0.2);
      dx += (p.pos.x - hero.x) * k;
      dz += (p.pos.z - hero.z) * k;
    }
    for (const o of this.walkers) {
      if (o === w || o.out) continue;
      const ox = p.pos.x - o.p.pos.x;
      const oz = p.pos.z - o.p.pos.z;
      const d = Math.hypot(ox, oz);
      if (d < 1.3 && d > 0.01) { dx += ox / d * (1.3 - d); dz += oz / d * (1.3 - d); }
    }
    const l = Math.hypot(dx, dz) || 1;
    const goal = w.base * p.scale / 0.9 * (1 + this.fear * 2.1);
    p.speed = damp(p.speed, goal, 4, dt);
    step.set(p.pos.x, p.pos.y, p.pos.z);
    p.face(Math.atan2(dx / l, dz / l), dt, 5);
    p.pos.x += Math.sin(p.yaw) * p.speed * dt;
    p.pos.z += Math.cos(p.yaw) * p.speed * dt;
    this.solids.pushOut(p.pos, 0.26, 1.6);
    const y = this.solids.floor(p.pos.x, p.pos.z, p.pos.y + 0.1);
    if (Number.isFinite(y)) p.pos.y = damp(p.pos.y, y, 16, dt);
    else p.pos.copy(step);
    const real = Math.hypot(p.pos.x - step.x, p.pos.z - step.z) / Math.max(dt, 1e-3);
    p.speed = Math.min(p.speed, real + 0.15);
    w.stuck = real < goal * 0.45 ? w.stuck + dt : Math.max(0, w.stuck - dt * 2);
    if (w.stuck > 0.35) w.shift += (Math.sin(w.lane * 90) > 0 ? 1 : -1) * dt * 3.2;
    if (w.stuck > 2.2) {
      [w.from, w.to] = [w.to, w.from];
      w.stuck = w.shift = 0;
    }
  }

  show(p, dt, eye, shadows) {
    ball.center.set(p.pos.x, p.pos.y + 1.1, p.pos.z);
    const far = ball.center.distanceTo(eye);
    p.root.visible = far < 52 && this.view.intersectsSphere(ball);
    if (p.umbrella) p.open = damp(p.open, this.open ? 1 : 0.2, 3, dt);
    if (!p.root.visible) {
      p.time += dt;
      return;
    }
    p.mirror(far < 17);
    p.animate(dt);
    shadows.add(p.pos.x, p.pos.y, p.pos.z, 0.5 * p.scale, 0.42 * p.scale, p.yaw, 0.62 * clamp((50 - far) / 14));
  }
}
