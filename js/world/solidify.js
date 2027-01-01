/** Cell sizes in metres: finer for small things. */
const grain = (size) => (size < 5 ? 0.12 : size < 14 ? 0.2 : 0.34);
/** Things that reach below the street, where a falling body or the boat can touch them. */
export const SUNK = new Set(['quay_break']);
const known = new Map();

/** Every triangle of a module as points no further apart than `gap`. */
function* surface(m, gap) {
  const { P, I } = m;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3;
    const b = I[t + 1] * 3;
    const c = I[t + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
    const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    const n = Math.max(1, Math.ceil(Math.max(Math.hypot(ux, uy, uz), Math.hypot(vx, vy, vz), Math.hypot(ux - vx, uy - vy, uz - vz)) / gap));
    for (let i = 0; i <= n; i++) for (let k = 0; k <= n - i; k++) yield [P[a] + (ux * i + vx * k) / n, P[a + 1] + (uy * i + vy * k) / n, P[a + 2] + (uz * i + vz * k) / n];
  }
}

/**
 * Boxes for whatever a module shows and its hand-made solids leave open, so nothing that can be seen can be walked through.
 * `bare` ignores the hand-made ones, `low` is for things on the ground: finer boxes, without what lies flat on it.
 * `buried(x, y, z)` tells of points that steps and arches already carry.
 */
export function gaps(name, m, bare, low, buried) {
  const id = `${name}|${bare}|${low}`;
  if (known.has(id)) return known.get(id);
  let size = 0;
  for (let i = 0; i < m.n; i++) size = Math.max(size, Math.abs(m.P[i * 3]), Math.abs(m.P[i * 3 + 2]));
  const c = low ? grain(size * 2) : 0.5;
  const RISE = low ? 0.3 : 0.6;
  const base = low && !SUNK.has(name) ? 0.14 : -Infinity;
  const made = bare ? [] : m.solids;
  const cells = new Map();
  const at = (x, y, z) => (x + 512) * 4194304 + (y + 512) * 2048 + (z + 1024);
  for (const [x, y, z] of surface(m, c * 0.75)) {
    if (y < base || buried?.(x, y, z) || made.some((q) => x > q[0] - 0.05 && x < q[1] + 0.05 && z > q[4] - 0.05 && z < q[5] + 0.05 && y > q[2] - 0.1 && y < q[3] + 0.06)) continue;
    const ix = Math.floor(x / c);
    const iy = Math.floor(y / RISE);
    const iz = Math.floor(z / c);
    const k = at(ix, iy, iz);
    const v = cells.get(k);
    if (!v) cells.set(k, { ix, iy, iz, b: [x, x, y, y, z, z] });
    else {
      const { b } = v;
      if (x < b[0]) b[0] = x; if (x > b[1]) b[1] = x;
      if (y < b[2]) b[2] = y; if (y > b[3]) b[3] = y;
      if (z < b[4]) b[4] = z; if (z > b[5]) b[5] = z;
    }
  }
  const out = [];
  const free = (x0, x1, y0, y1, z0, z1) => {
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) if (!cells.has(at(x, y, z))) return false;
    return true;
  };
  for (const v of cells.values()) {
    if (v.done) continue;
    let { ix: x0, iy: y0, iz: z0 } = v;
    let x1 = x0, y1 = y0, z1 = z0;
    while (free(x0, x1, y1 + 1, y1 + 1, z0, z1)) y1++;
    while (free(x0, x1, y0 - 1, y0 - 1, z0, z1)) y0--;
    while (free(x1 + 1, x1 + 1, y0, y1, z0, z1)) x1++;
    while (free(x0 - 1, x0 - 1, y0, y1, z0, z1)) x0--;
    while (free(x0, x1, y0, y1, z1 + 1, z1 + 1)) z1++;
    while (free(x0, x1, y0, y1, z0 - 1, z0 - 1)) z0--;
    const b = [Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity];
    let fresh = 0;
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        for (let z = z0; z <= z1; z++) {
          const q = cells.get(at(x, y, z));
          if (!q.done) fresh++;
          q.done = true;
          for (let i = 0; i < 6; i += 2) { b[i] = Math.min(b[i], q.b[i]); b[i + 1] = Math.max(b[i + 1], q.b[i + 1]); }
        }
      }
    }
    if (fresh && Math.max(b[1] - b[0], b[3] - b[2], b[5] - b[4]) > 0.03) out.push(b);
  }
  known.set(id, out);
  return out;
}
