import { random } from '../core/mathx.js';

/**
 * Krung Mai, district Bang Saeng. Metres; x runs east, z runs south, the clock tower stands north.
 * Streets come first and everything else is built on what they leave over.
 */
export const KERB = 0.15;
export const WATER = -1.5;
export const TOWER = { x: 0, z: -96 };
export const START = { x: -6.3, z: 80.5, yaw: Math.PI };
export const EDGE = { x0: -72, x1: 84, z0: -126, z1: 98, top: 64 };

/** Where the quay behind the workshops fell into the canal. */
export const GAP = { x0: 49.6, x1: 56.2, z0: -28, z1: -21.5 };

/** Walkable ground: [x0, x1, z0, z1, height, material]. */
export const GROUND = [
  [-5, 5, 40, 92, 0, 'asphalt'], [-5, 5, -24.5, 30, 0, 'asphalt'], [-5, 5, 30, 40, 0, 'asphalt'], [-5, 5, -62, -39.5, 0, 'asphalt'],
  [-8, -5, 66, 92, KERB, 'pavers'], [5, 8, 66, 92, KERB, 'pavers'], [-8, -5, 40, 58, KERB, 'pavers'], [5, 8, 40, 58, KERB, 'pavers'],
  [-8, -5, 58, 66, KERB, 'pavers'], [5, 8, 58, 66, KERB, 'pavers'],
  [-8, -5, 30, 40, KERB, 'pavers'], [5, 8, 30, 40, KERB, 'pavers'],
  [-8, -5, -24.5, 30, KERB, 'pavers'], [5, 8, -24.5, 30, KERB, 'pavers'], [-8, -5, -62, -39.5, KERB, 'pavers'], [5, 8, -62, -39.5, KERB, 'pavers'],
  [-62, -8, 30, 40, KERB, 'pavers'], [8, 62, 30, 40, KERB, 'pavers'],
  [-47, -8, 58, 66, KERB, 'concrete'], [8, 47, 58, 66, KERB, 'concrete'],
  [-47, -40, -21.5, 30, KERB, 'stone'], [40, 47, -21.5, 30, KERB, 'concrete'],
  [-47, -40, 40, 58, KERB, 'concrete'], [40, 47, 40, 58, KERB, 'concrete'],
  [-62, -8, -28, -21.5, KERB, 'stone'], [8, GAP.x0, -28, -21.5, KERB, 'stone'], [GAP.x1, 80, -28, -21.5, KERB, 'stone'],
  [-62, -8, -42.5, -36, KERB, 'stone'], [8, 80, -42.5, -36, KERB, 'stone'],
  [-34, 34, -118, -62, KERB, 'stone'],
];

export const CANAL = { x0: -62, x1: 80, z0: -36, z1: -28 };
/** The mud a body would stand on, well under water. */
export const BED = -2.7;
export const overWater = (x, z) => (x > CANAL.x0 && x < CANAL.x1 && z > CANAL.z0 && z < CANAL.z1) || (x > GAP.x0 && x < GAP.x1 && z > GAP.z0 && z < GAP.z1);

/** A row of plots: front line start, direction, length, which way the fronts look. */
const ROWS = [
  { id: 'avE1', x: 8, z: 30, dx: 0, dz: -1, len: 51.5, face: 'w', style: 'avenue' }, { id: 'avW1', x: -8, z: -21.5, dx: 0, dz: 1, len: 51.5, face: 'e', style: 'avenue' },
  { id: 'avE2', x: 8, z: 58, dx: 0, dz: -1, len: 18, face: 'w', style: 'avenue' }, { id: 'avW2', x: -8, z: 40, dx: 0, dz: 1, len: 18, face: 'e', style: 'avenue' },
  { id: 'avE3', x: 8, z: 92, dx: 0, dz: -1, len: 26, face: 'w', style: 'home' }, { id: 'avW3', x: -8, z: 66, dx: 0, dz: 1, len: 26, face: 'e', style: 'kram' },
  { id: 'avE4', x: 8, z: -42.5, dx: 0, dz: -1, len: 19.5, face: 'w', style: 'civic' }, { id: 'avW4', x: -8, z: -62, dx: 0, dz: 1, len: 19.5, face: 'e', style: 'civic' },
  { id: 'mkE1', x: 31, z: 30, dx: -1, dz: 0, len: 14, face: 's', style: 'market' }, { id: 'mkW1', x: -17, z: 30, dx: -1, dz: 0, len: 14, face: 's', style: 'market' },
  { id: 'mkE2', x: 17, z: 40, dx: 1, dz: 0, len: 14, face: 'n', style: 'market' }, { id: 'mkW2', x: -31, z: 40, dx: 1, dz: 0, len: 14, face: 'n', style: 'market' },
  { id: 'mkE3', x: 62, z: 30, dx: -1, dz: 0, len: 6, face: 's', style: 'market' }, { id: 'mkW3', x: -56, z: 30, dx: -1, dz: 0, len: 6, face: 's', style: 'market' },
  { id: 'mkE4', x: 56, z: 40, dx: 1, dz: 0, len: 6, face: 'n', style: 'market' }, { id: 'mkW4', x: -62, z: 40, dx: 1, dz: 0, len: 6, face: 'n', style: 'market' },
  { id: 'mkEnd', x: 62, z: 40, dx: 0, dz: -1, len: 10, face: 'w', style: 'cinema' }, { id: 'mkEndW', x: -62, z: 30, dx: 0, dz: 1, len: 10, face: 'e', style: 'cinema' },
  { id: 'alE1', x: 40, z: -21.5, dx: 0, dz: 1, len: 51.5, face: 'e', style: 'workshop' }, { id: 'alE2', x: 47, z: 30, dx: 0, dz: -1, len: 51.5, face: 'w', style: 'workshop' },
  { id: 'alE3', x: 40, z: 40, dx: 0, dz: 1, len: 18, face: 'e', style: 'workshop' }, { id: 'alE4', x: 47, z: 58, dx: 0, dz: -1, len: 18, face: 'w', style: 'workshop' },
  { id: 'shW1', x: -40, z: 30, dx: 0, dz: -1, len: 51.5, face: 'w', style: 'shrine' }, { id: 'shW2', x: -47, z: -21.5, dx: 0, dz: 1, len: 51.5, face: 'e', style: 'shrine' },
  { id: 'shW3', x: -40, z: 58, dx: 0, dz: -1, len: 18, face: 'w', style: 'shrine' }, { id: 'shW4', x: -47, z: 40, dx: 0, dz: 1, len: 18, face: 'e', style: 'shrine' },
  { id: 'unE1', x: 31, z: 58, dx: -1, dz: 0, len: 14, face: 's', style: 'under' }, { id: 'unW1', x: -17, z: 58, dx: -1, dz: 0, len: 14, face: 's', style: 'under' },
  { id: 'unE2', x: 17, z: 66, dx: 1, dz: 0, len: 30, face: 'n', style: 'under' }, { id: 'unW2', x: -47, z: 66, dx: 1, dz: 0, len: 30, face: 'n', style: 'under' },
  { id: 'unE3', x: 47, z: 66, dx: 0, dz: -1, len: 8, face: 'w', style: 'under' }, { id: 'unW3', x: -47, z: 58, dx: 0, dz: 1, len: 8, face: 'e', style: 'under' },
  { id: 'caE1', x: 17, z: -21.5, dx: 1, dz: 0, len: 14, face: 'n', style: 'canal' }, { id: 'caW1', x: -31, z: -21.5, dx: 1, dz: 0, len: 14, face: 'n', style: 'canal' },
  { id: 'caE2', x: 56, z: -21.5, dx: 1, dz: 0, len: 24, face: 'n', style: 'canal' }, { id: 'caW2', x: -62, z: -21.5, dx: 1, dz: 0, len: 6, face: 'n', style: 'canal' },
  { id: 'caE3', x: 80, z: -42.5, dx: -1, dz: 0, len: 63, face: 's', style: 'canal' }, { id: 'caW3', x: -17, z: -42.5, dx: -1, dz: 0, len: 45, face: 's', style: 'canal' },
  { id: 'caEnd', x: -62, z: -42.5, dx: 0, dz: 1, len: 21, face: 'e', style: 'under' },
  { id: 'plE', x: 34, z: -62, dx: 0, dz: -1, len: 56, face: 'w', style: 'plaza' }, { id: 'plW', x: -34, z: -118, dx: 0, dz: 1, len: 56, face: 'e', style: 'plaza' },
  { id: 'plSE', x: 17, z: -62, dx: 1, dz: 0, len: 17, face: 'n', style: 'plaza' }, { id: 'plSW', x: -34, z: -62, dx: 1, dz: 0, len: 17, face: 'n', style: 'plaza' },
  { id: 'plN', x: 34, z: -118, dx: -1, dz: 0, len: 68, face: 's', style: 'plaza' },
];

const STYLES = {
  avenue: { shops: ['noodle', 'mart', 'gold', 'umbrella', 'medicine', 'fabric', 'barber', 'home', 'shut_a', 'garage'], floors: [3, 6], walls: [0, 1, 2, 0, 1, 5, 4], awn: 0.75, neon: 0.95 },
  kram: { shops: ['home', 'noodle', 'clock', 'shut_b'], floors: [3, 4], walls: [0, 1, 0, 2], awn: 0.8, neon: 0.9 },
  home: { shops: ['mart', 'home', 'shut_a', 'medicine'], floors: [3, 5], walls: [1, 2, 0, 1], awn: 0.6, neon: 0.7 },
  market: { shops: ['umbrella', 'fabric', 'noodle', 'gold', 'home', 'medicine'], floors: [2, 4], walls: [0, 0, 1, 4], awn: 1, neon: 0.7 },
  cinema: { shops: ['mart', 'home'], floors: [5, 5], walls: [5], awn: 0, neon: 1 },
  workshop: { shops: ['garage', 'shut_a', 'shut_c', 'home', 'shut_b', 'garage', 'barber', 'shut_a'], floors: [2, 5], walls: [4, 4, 1, 5], awn: 0.4, neon: 0.55 },
  shrine: { shops: ['home', 'shut_b', 'medicine', 'home', 'fabric', 'shut_c', 'home', 'shut_b'], floors: [2, 4], walls: [0, 0, 1, 2], awn: 0.6, neon: 0.5 },
  under: { shops: ['shut_a', 'home', 'shut_c', 'garage', 'shut_b'], floors: [1, 2], walls: [4, 1, 5], awn: 0.3, neon: 0.5 },
  canal: { shops: ['home', 'noodle', 'shut_b', 'barber', 'home', 'shut_a', 'mart', 'shut_c'], floors: [2, 5], walls: [0, 1, 4, 2, 0], awn: 0.6, neon: 0.7 },
  civic: { shops: ['mart', 'shut_b', 'gold'], floors: [4, 6], walls: [5, 2, 5], awn: 0.2, neon: 0.9 },
  plaza: { shops: ['shut_b', 'home', 'shut_a', 'mart', 'shut_b', 'home'], floors: [3, 5], walls: [5, 0, 5, 2], awn: 0.15, neon: 0.35 },
};

export const YAW = { s: 0, e: Math.PI / 2, n: Math.PI, w: -Math.PI / 2 };
export const NORMAL = { s: [0, 1], e: [1, 0], n: [0, -1], w: [-1, 0] };
export const SHOP_H = 3.8;
const DEPTH = 9;

export function plots() {
  const out = [];
  let seed = 7;
  for (const row of ROWS) {
    const rnd = random(seed += 91);
    const st = STYLES[row.style];
    const n = Math.max(1, Math.round(row.len / 6));
    const w = row.len / n;
    const [nx, nz] = NORMAL[row.face];
    for (let i = 0; i < n; i++) {
      const s = (i + 0.5) * w;
      const wall = st.walls[Math.floor(rnd() * st.walls.length)];
      const floors = st.floors[0] + Math.floor(rnd() * (st.floors[1] - st.floors[0] + 1));
      const px = row.x + row.dx * s;
      const pz = row.z + row.dz * s;
      const h = SHOP_H + (wall === 0 ? Math.max(1, Math.round(floors * 0.68)) * 4.6 : wall === 3 ? Math.ceil(floors / 2) * 7 : floors * 2.8);
      out.push({
        id: `${row.id}-${i}`, row: row.id, i, n, style: row.style, face: row.face, x: px, z: pz, w, d: DEPTH, h, wall, nx, nz,
        cx: px - nx * DEPTH / 2, cz: pz - nz * DEPTH / 2, first: i === 0, last: i === n - 1,
        shop: st.shops[(i + Math.floor(rnd() * 1.6)) % st.shops.length], awning: rnd() < st.awn, neon: rnd() < st.neon, rnd: Math.floor(rnd() * 1e6), roof: rnd(),
      });
    }
  }
  const kram = out.find((p) => p.row === 'avW3' && p.i === 2);
  kram.shop = 'clock';
  kram.awning = false;
  return out;
}

/** Tall buildings inside the blocks and out in the haze: [x, z, width, depth, height, wall]. */
export function towers() {
  const inner = [
    [24, 12, 13, 13, 62, 3], [24, -6, 12, 10, 44, 5], [-24, 14, 12, 14, 52, 5], [-24, -5, 13, 12, 70, 3], [24, 49, 12, 0.1, 0, 1],
    [30, 80, 14, 12, 56, 2], [-30, 81, 15, 13, 48, 3], [56, -4, 15, 16, 58, 5], [57, 18, 14, 14, 74, 3], [-56, 3, 15, 15, 66, 3], [-57, 20, 14, 13, 46, 1],
    [55, 50, 13, 13, 50, 2], [-55, 50, 13, 13, 60, 5], [24, -56, 13, 8, 38, 5], [-24, -56, 13, 8, 46, 3], [50, -58, 16, 14, 64, 3], [-50, -58, 14, 14, 54, 5],
    [70, -60, 14, 14, 78, 5], [48, -90, 14, 18, 60, 3], [-48, -90, 14, 18, 68, 5], [48, -112, 14, 14, 50, 2], [-48, -112, 14, 12, 44, 3],
  ].filter((t) => t[4] > 0);
  const far = [];
  const rnd = random(4242);
  for (let ring = 0; ring < 3; ring++) {
    const r = 135 + ring * 58;
    const n = 26 + ring * 8;
    for (let i = 0; i < n; i++) {
      const a = ((i + rnd() * 0.7) / n) * Math.PI * 2;
      const x = 6 + Math.sin(a) * (r + rnd() * 26);
      const z = -14 + Math.cos(a) * (r * 1.12 + rnd() * 26);
      const w = 16 + rnd() * 18;
      if (Math.abs(x) < 34 && z < 0) continue;
      if (Math.abs(x) < 16) continue;
      far.push([x, z, w, 16 + rnd() * 14, 46 + rnd() * 90 + ring * 14, [3, 5, 5, 3, 2, 1][Math.floor(rnd() * 6)]]);
    }
  }
  return { inner, far };
}

/** Street furniture: [module, x, z, facing, options]. */
export function furniture() {
  const out = [];
  const put = (name, x, z, yaw = 0, o = {}) => out.push({ name, x, z, yaw, ...o });
  const { PI } = Math;
  for (const z of [84, 70, 52, 24, 10, -4, -18, -46, -58]) {
    put('lamp', 5.5, z, PI / 2);
    put('lamp', -5.5, z - 7, PI / 2);
  }
  for (const z of [76, 47, 18, -11, -52]) put('pole', 5.6, z, PI / 2, { line: 'E' });
  for (const z of [88, 60.5, 45, 27, 2, -21, -60]) put('pole', -5.6, z, PI / 2, { line: 'W' });
  for (const [x, z] of [[-52, 38.6], [-30, 31.4], [-13, 38.7], [14, 31.4], [33, 38.7], [54, 31.5]]) put('lamp', x, z, 0);
  for (const [x, z, y, k] of [[-22, 34.9, 0, 'a'], [-27, 35.2, PI, 'b'], [-34, 34.8, 0, 'c'], [-51, 35.2, PI, 'a'], [-16, 35.2, PI, 'c'], [16, 35, 0, 'b'], [22, 35.2, PI, 'a'], [28, 34.8, 0, 'c'], [35, 35.1, PI, 'b'], [52, 35, 0, 'a']]) put(`stall_${k}`, x, z, y);
  for (const [x, z, k] of [[-19.2, 34.6, 'parasol'], [19, 35.6, 'parasol_b'], [31.6, 34.6, 'parasol'], [-38, 35.4, 'parasol_b'], [-55, 34.8, 'parasol']]) put(k, x, z);
  for (const [x, z, y] of [[-10.5, 31, 0], [12, 39, PI], [37.6, 31, 0], [-37, 39, PI]]) put('crates', x, z, y);
  for (const z of [22, 8, -8]) put('lamp', 46.4, z, PI / 2);
  for (const z of [26, 12, -2, -16]) put('lamp', -46.4, z, PI / 2);
  for (const [x, z, y] of [[41, 24, PI / 2], [46, 15.5, -PI / 2], [41, 3, PI / 2], [46.2, -10, -PI / 2], [41, 47, PI / 2]]) put('barrels', x, z, y);
  for (const [x, z] of [[41.2, 12], [46, -3], [-10, 60], [30, 64.8], [46, 52]]) put('bags', x, z, x);
  put('shrine', -45.6, 4.5, PI / 2);
  put('shrine', -43.5, 20, 0);
  put('shrine', 14, -26.4, PI);
  for (const [x, z, y] of [[-41, 12, -PI / 2], [-41, -8, -PI / 2], [-46, 17, PI / 2], [-41, 26, -PI / 2]]) put('plants', x, z, y);
  for (const [x, z, y] of [[-46, -12, PI / 2], [20, -26.8, PI], [44, -26.8, PI], [-24, -26.8, PI], [-20, -37.4, 0], [28, -37.4, 0], [52, -37.4, 0]]) put('bench', x, z, y);
  for (const x of [-56, -36, -14, 13, 34, 47.6, 74]) put('lamp', x, -27.2, 0);
  for (const x of [-48, -26, 24, 46, 66]) put('lamp', x, -36.9, 0);
  for (const [x, z, y] of [[-7.4, 71.4, PI / 2], [7.45, 22, -PI / 2], [-7.45, 6.2, PI / 2], [46.4, 27, -PI / 2], [36.4, 58.8, 0]]) put('vending', x, z, y);
  for (const [x, z] of [[6.9, 66.8], [-7, 41], [7, 29], [-7, -20], [38, 31], [-38, 31], [20, 59], [-14, -22.4]]) put('bin', x, z);
  put('kiosk', -20, 63.6, PI);
  put('kiosk', 26, 60.2, 0);
  put('board', 6.6, 9, -PI / 2);
  put('board', -6.4, 48, PI / 2);
  for (const [x, z] of [[-13, 62], [-29, 62], [13, 62], [29, 62], [45, 62.6], [-45, 62.6]]) put('pillar', x, z);
  for (let x = -66; x <= 66; x += 12) put('viaduct', x, 62, 0, { y: 0 });
  put('gate', 0, 91, PI, { y: 0 });
  put('bridge', 0, -32, 0, { y: 0 });
  put('pier', 60, -28, PI, { y: 0 });
  put('sampan', -18, -33.4, 0.1, { y: WATER + 0.1 });
  put('sampan', 30, -30.4, 3.0, { y: WATER + 0.1 });
  put('sampan', 41, -34, 0.05, { y: WATER + 0.1 });
  for (let x = -61; x < 80; x += 2) {
    if (x > -9 && x < 9) continue;
    if ((x < 57.5 && (x < 50 || x > 56)) || (x > 62.5 && (x < 62.9 || x > 73.1))) put('rail', x, -28.1, 0);
    put('rail', x, -35.9, PI);
  }
  for (const [x, z] of [[-14, -70], [14, -70], [-26, -84], [26, -84], [-26, -106], [26, -106], [-12, -114], [12, -114]]) put('lamp', x, z, 0);
  for (const x of [-7, -4.2, -1.4, 1.4, 4.2, 7]) put('bollard', x, -63.2);
  put('quay_break', (GAP.x0 + GAP.x1) / 2, (GAP.z0 + GAP.z1) / 2, PI, { y: KERB });
  for (const [x, z, y] of [[48.3, -26.5, -1.5], [48.5, -22.8, -1.72], [57.5, -22.7, 1.66]]) put('barricade', x, z, y);
  for (const h of HOISTS) put('jib', h.x, h.z, h.yaw, { y: h.y });
  for (const [x, z, y] of [[-20, -66, PI / 4], [20, -66, -PI / 4], [-30, -90, PI / 2], [30, -90, -PI / 2]]) put('bench', x, z, y);
  return out;
}

/**
 * Hoist beams on house fronts, [x, y, z, yaw]. Each carries a brass ring at the end that the clockwork arm can catch.
 * The first hangs over the broken quay; the others stand two houses apart, so that one swing reaches the next.
 */
const EAST = Math.PI / 2;
const WEST = -Math.PI / 2;
export const HOISTS = [
  [52.9, 8.4, -21.5, Math.PI],
  [-8, 7.4, 55, EAST], [-8, 8.9, 43, EAST],
  [8, 7.4, 21.42, WEST], [8, 7.4, -1.47, WEST], [-8, 8.9, 9.97, EAST], [-8, 7.4, -12.92, EAST],
  [47, 7.4, 21.42, WEST], [47, 7.4, 9.97, WEST], [40, 8.9, -1.47, EAST],
  [27.5, 7.4, -21.5, Math.PI], [-27.5, 7.9, -21.5, Math.PI], [-47, 7.4, -12.92, EAST],
  [-34, 7.4, -83.78, EAST], [-34, 7.4, -96.22, EAST],
].map(([x, y, z, yaw]) => ({ x, y, z, yaw }));
const RING = { out: 3.3, down: 0.45 };
export const HOOKS = HOISTS.map((h) => ({ x: h.x + Math.sin(h.yaw) * RING.out, y: h.y - RING.down, z: h.z + Math.cos(h.yaw) * RING.out }));

/** Where strings of lanterns and washing cross the lanes: [x0,z0,x1,z1,height,module]. */
export const STRINGS = [
  [-54, 30.5, -48, 39.5, 5.2, 'lantern'], [-38, 30.5, -32, 39.5, 5.4, 'lantern_red'], [-25, 30.5, -20, 39.5, 5.2, 'lantern'], [-14, 39.5, -9.5, 30.5, 5.4, 'lantern_red'],
  [10, 30.5, 15, 39.5, 5.3, 'lantern'], [21, 39.5, 26, 30.5, 5.2, 'lantern_red'], [31, 30.5, 37, 39.5, 5.4, 'lantern'], [49, 39.5, 54, 30.5, 5.2, 'lantern_red'],
  [-46.6, 24, -40.4, 21, 5.4, 'lantern_red'], [-46.6, 9, -40.4, 12, 5.2, 'lantern_red'], [-46.6, -4, -40.4, -7, 5.4, 'lantern_red'], [-46.6, -17, -40.4, -14, 5.2, 'lantern_red'],
];
