const CELL = 8;
const key = (i, k) => (i + 512) * 1024 + (k + 512);

/**
 * Solid world made of upright boxes {x0,x1,y0,y1,z0,z1}.
 * `walk` boxes can be stood on; every box stops bodies, cameras and shots.
 */
export class Solids {
  constructor(boxes) {
    this.boxes = [];
    this.grid = new Map();
    this.stamp = 0;
    this.extra = [];
    boxes.forEach((b) => this.insert(b));
  }

  insert(b) {
    b.seen = 0;
    b.post = b.x1 - b.x0 < 0.75 && b.z1 - b.z0 < 0.75;
    this.boxes.push(b);
    for (let i = Math.floor(b.x0 / CELL); i <= Math.floor(b.x1 / CELL); i++) {
      for (let k = Math.floor(b.z0 / CELL); k <= Math.floor(b.z1 / CELL); k++) {
        const id = key(i, k);
        if (!this.grid.has(id)) this.grid.set(id, []);
        this.grid.get(id).push(b);
      }
    }
    return b;
  }

  near(x0, x1, z0, z1, visit) {
    const s = ++this.stamp;
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) {
      for (let k = Math.floor(z0 / CELL); k <= Math.floor(z1 / CELL); k++) {
        const list = this.grid.get(key(i, k));
        if (!list) continue;
        for (const b of list) {
          if (b.seen === s || b.off) continue;
          b.seen = s;
          visit(b);
        }
      }
    }
  }

  /** Highest floor under a point that a person at height y can stand on. `any` counts the tops of things he is already above. */
  floor(x, z, y, step = 0.5, r = 0.12, any = false) {
    let best = -Infinity;
    this.near(x - r, x + r, z - r, z + r, (b) => {
      if ((!b.walk && !any) || x < b.x0 - r || x > b.x1 + r || z < b.z0 - r || z > b.z1 + r) return;
      const top = b.slope ? b.slope(x, z) : b.y1;
      if (top <= y + (b.walk ? step : 0.06) && top > best) best = top;
    });
    return best;
  }

  /** Lowest ceiling above a height. */
  lid(x, z, y, r) {
    let best = Infinity;
    this.near(x - r, x + r, z - r, z + r, (b) => {
      if (!b.slope && x > b.x0 - r && x < b.x1 + r && z > b.z0 - r && z < b.z1 + r && b.y0 >= y - 0.1 && b.y0 < best) best = b.y0;
    });
    return best;
  }

  /** Push an upright cylinder out of everything taller than a step: 0 it was free, 1 it was moved, 2 it is still held. */
  pushOut(p, r, h, step = 0.5) {
    let hit = 0;
    for (let pass = 0; pass < 5; pass++) {
      let moved = false;
      this.near(p.x - r, p.x + r, p.z - r, p.z + r, (b) => {
        if (b.slope || b.y1 <= p.y + (b.walk ? step : 0.05) || b.y0 >= p.y + h) return;
        const cx = Math.min(b.x1, Math.max(b.x0, p.x));
        const cz = Math.min(b.z1, Math.max(b.z0, p.z));
        const dx = p.x - cx;
        const dz = p.z - cz;
        const d2 = dx * dx + dz * dz;
        if (d2 >= r * r - 1e-6) return;
        hit = 1;
        if (pass > 0 && d2 > (r - 0.012) ** 2) return;
        moved = true;
        if (d2 > 1e-8) {
          const d = Math.sqrt(d2);
          p.x = cx + (dx / d) * r;
          p.z = cz + (dz / d) * r;
          return;
        }
        const out = [p.x - b.x0, b.x1 - p.x, p.z - b.z0, b.z1 - p.z];
        const i = out.indexOf(Math.min(...out));
        if (i === 0) p.x = b.x0 - r;
        else if (i === 1) p.x = b.x1 + r;
        else if (i === 2) p.z = b.z0 - r;
        else p.z = b.z1 + r;
      });
      if (!moved) return hit;
    }
    return 2;
  }

  /** Push a sphere out; returns the surface normal of the deepest contact or null. */
  pushSphere(p, r) {
    let normal = null;
    for (let pass = 0; pass < 3; pass++) {
      let moved = false;
      this.near(p.x - r, p.x + r, p.z - r, p.z + r, (b) => {
        if (b.slope) {
          if (p.x < b.x0 || p.x > b.x1 || p.z < b.z0 || p.z > b.z1 || p.y < b.y0) return;
          const top = b.slope(p.x, p.z);
          if (p.y - r >= top) return;
          p.y = top + r;
          moved = true;
          normal = { x: 0, y: 1, z: 0 };
          return;
        }
        const cx = Math.min(b.x1, Math.max(b.x0, p.x));
        const cy = Math.min(b.y1, Math.max(b.y0, p.y));
        const cz = Math.min(b.z1, Math.max(b.z0, p.z));
        let dx = p.x - cx;
        let dy = p.y - cy;
        let dz = p.z - cz;
        let d = Math.hypot(dx, dy, dz);
        if (d >= r - 1e-6) return;
        moved = true;
        if (d < 1e-5) {
          const out = [p.x - b.x0, b.x1 - p.x, p.y - b.y0, b.y1 - p.y, p.z - b.z0, b.z1 - p.z];
          const i = out.indexOf(Math.min(...out));
          dx = dy = dz = 0;
          if (i < 2) dx = i ? 1 : -1; else if (i < 4) dy = i === 3 ? 1 : -1; else dz = i === 5 ? 1 : -1;
          d = -out[i];
          p.x += dx * (r - d);
          p.y += dy * (r - d);
          p.z += dz * (r - d);
        } else {
          dx /= d; dy /= d; dz /= d;
          p.x = cx + dx * r;
          p.y = cy + dy * r;
          p.z = cz + dz * r;
        }
        normal = { x: dx, y: dy, z: dz };
      });
      if (!moved) break;
    }
    return normal;
  }

  /** Distance along a ray to the first box grown by `pad`, or max. The camera (`small` false) looks past posts, counters and crates, but not past an awning overhead. */
  ray(o, d, max, pad = 0, small = true) {
    let best = max;
    const ex = o.x + d.x * max;
    const ez = o.z + d.z * max;
    const ix = Math.abs(d.x) < 1e-9 ? 1e9 : 1 / d.x;
    const iy = Math.abs(d.y) < 1e-9 ? 1e9 : 1 / d.y;
    const iz = Math.abs(d.z) < 1e-9 ? 1e9 : 1 / d.z;
    this.near(Math.min(o.x, ex) - pad, Math.max(o.x, ex) + pad, Math.min(o.z, ez) - pad, Math.max(o.z, ez) + pad, (b) => {
      if (b.slope || (!small && (b.post || (b.thin && b.y0 < o.y + 0.25)))) return;
      const x1 = (b.x0 - pad - o.x) * ix;
      const x2 = (b.x1 + pad - o.x) * ix;
      const y1 = (b.y0 - pad - o.y) * iy;
      const y2 = (b.y1 + pad - o.y) * iy;
      const z1 = (b.z0 - pad - o.z) * iz;
      const z2 = (b.z1 + pad - o.z) * iz;
      const t0 = Math.max(Math.min(x1, x2), Math.min(y1, y2), Math.min(z1, z2));
      const t1 = Math.min(Math.max(x1, x2), Math.max(y1, y2), Math.max(z1, z2));
      if (t1 < Math.max(t0, 0) || t0 >= best) return;
      best = Math.max(t0, 0);
    });
    return best;
  }

  inside(x, y, z, pad = 0) {
    let hit = false;
    this.near(x - pad, x + pad, z - pad, z + pad, (b) => {
      if (!b.slope && x > b.x0 - pad && x < b.x1 + pad && y > b.y0 - pad && y < b.y1 + pad && z > b.z0 - pad && z < b.z1 + pad) hit = true;
    });
    return hit;
  }
}
