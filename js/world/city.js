import { BufferAttribute, BufferGeometry, Color, Group, Mesh, PlaneGeometry, Vector3 } from '../../vendor/three/three.module.min.js';
import { random } from '../core/mathx.js';
import { BED, CANAL, GAP, GROUND, HOISTS, KERB, SHOP_H, STRINGS, WATER, YAW, furniture, plots, towers } from './layout.js';
import { LAYERS, METRES, groundMaterial, kitMaterial, sheetToArray, signMaterial, wallMaterial, waterMaterial } from './surfaces.js';
import { SIGNS, SIGN_SHEET } from './signs-data.js';
import { Solids } from './collide.js';
import { softness, untie } from './fabric.js';
import { SUNK, gaps } from './solidify.js';
import { Cards, Props, SHOP_MIRROR, SHOP_REACH } from './props.js';

/** A step is asked for a little to every side, so that its own nosing belongs to it. */
const EDGE = [[0, 0], [0.05, 0], [-0.05, 0], [0, 0.05], [0, -0.05]];
/** Side of one merged mesh, in metres, per kind of surface. */
const CHUNK = { kit: 66, wall: 88, fine: 66, ground: 400, mark: 400, far: 400, farkit: 400 };
const lin = (hex) => new Color(typeof hex === 'string' ? `#${hex.replace('#', '')}` : hex);

/** Grows typed arrays for one merged mesh. */
class Bucket {
  constructor() {
    this.cap = 4096;
    this.icap = 8192;
    this.n = 0;
    this.i = 0;
    this.P = new Float32Array(this.cap * 3);
    this.N = new Int8Array(this.cap * 4);
    this.T = new Float32Array(this.cap * 2);
    this.M = new Uint8Array(this.cap * 4);
    this.C = new Uint8Array(this.cap * 4);
    this.I = new Uint32Array(this.icap);
  }

  room(v, t) {
    while (this.n + v > this.cap) {
      this.cap *= 2;
      for (const [k, w] of [['P', 3], ['N', 4], ['T', 2], ['M', 4], ['C', 4]]) {
        const a = new this[k].constructor(this.cap * w);
        a.set(this[k]);
        this[k] = a;
      }
    }
    while (this.i + t > this.icap) {
      this.icap *= 2;
      const a = new Uint32Array(this.icap);
      a.set(this.I);
      this.I = a;
    }
  }

  mesh(material) {
    const g = new BufferGeometry();
    const { n } = this;
    g.setAttribute('position', new BufferAttribute(this.P.slice(0, n * 3), 3));
    g.setAttribute('normal', new BufferAttribute(this.N.slice(0, n * 4), 4, true));
    g.setAttribute('uv', new BufferAttribute(this.T.slice(0, n * 2), 2));
    g.setAttribute('meta', new BufferAttribute(this.M.slice(0, n * 4), 4));
    g.setAttribute('tint', new BufferAttribute(this.C.slice(0, n * 4), 4, true));
    g.setIndex(new BufferAttribute(n < 65536 ? Uint16Array.from(this.I.subarray(0, this.i)) : this.I.slice(0, this.i), 1));
    g.computeBoundingSphere();
    const m = new Mesh(g, material);
    m.matrixAutoUpdate = false;
    return m;
  }
}

/** Reads the quantized street kit back into plain arrays. */
export function readModules(gltf) {
  const out = {};
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    const a = o.geometry.attributes;
    const s = o.scale.x;
    const n = a.position.count;
    const grab = (at, w) => {
      const v = new Float32Array(n * w);
      for (let i = 0; i < n; i++) {
        v[i * w] = at.array[at.data ? i * at.data.stride + at.offset : i * at.itemSize];
        for (let k = 1; k < w; k++) v[i * w + k] = at.array[(at.data ? i * at.data.stride + at.offset : i * at.itemSize) + k];
      }
      return v;
    };
    const P = grab(a.position, 3).map((v) => v * s);
    const col = grab(a.color, 4);
    out[o.name] = { n, P, N: grab(a.normal, 3), T: grab(a.uv, 2).map((v) => v / 1024), L: grab(a.uv1, 2), C: col, I: o.geometry.index.array, ...o.userData };
    out[o.name].S = softness(o.name, out[o.name]);
    if (a.skinIndex) Object.assign(out[o.name], { J: grab(a.skinIndex, 4), W: grab(a.skinWeight, 4), joints: gltf.scene.userData.joints });
  });
  if (out.ship) Object.assign(out, untie(out.ship));
  return out;
}

export class City {
  constructor(modules, images, quality) {
    this.modules = modules;
    this.root = new Group();
    this.lights = [];
    this.boxes = [];
    this.late = [];
    this.buckets = new Map();
    this.signs = [];
    this.plots = plots();
    const d = quality.detail ? 512 : 256;
    const kit = sheetToArray(images.kitColor, 6, 4, d, { color: true });
    const kitN = sheetToArray(images.kitSurface, 6, 4, d);
    const wd = quality.detail ? 768 : 384;
    const walls = sheetToArray(images.wallsColor, 3, 2, wd, { color: true });
    const wallsN = sheetToArray(images.wallsSurface, 3, 2, wd);
    this.mat = {
      kit: kitMaterial(kit, kitN, images.noise), wall: wallMaterial(walls, wallsN), ground: groundMaterial(kit, kitN, images.noise), mark: groundMaterial(kit, kitN, images.noise, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
      water: waterMaterial(images.noise), sign: signMaterial(images.signs),
    };
    this.props = new Props(modules, this.mat.kit);
  }

  bucket(kind, x, z) {
    const side = CHUNK[kind];
    const k = `${kind}|${Math.floor((x + 200) / side)}|${Math.floor((z + 250) / side)}`;
    if (!this.buckets.has(k)) this.buckets.set(k, new Bucket());
    return this.buckets.get(k);
  }

  /** Stand a module in the city: an instance, its lights and its solids. */
  place(name, x, y, z, yaw = 0, { sx = 1, sy = 1, sz = 1, solid = true, light = 1 } = {}) {
    const m = this.modules[name];
    if (!m) throw new Error(`no module ${name}`);
    this.props.add(name, x, y, z, yaw, sx, sy, sz, solid);
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    if (light) for (const l of m.lights) this.light(x + l[0] * sx * c + l[2] * sz * s, y + l[1], z - l[0] * sx * s + l[2] * sz * c, l[3] * light, l[4] * light, l[5] * light, l[6]);
    if (!solid) return;
    for (const q of m.solids) {
      const X = [];
      const Z = [];
      for (const u of [q[0] * sx, q[1] * sx]) for (const v of [q[4] * sz, q[5] * sz]) { X.push(x + u * c + v * s); Z.push(z - u * s + v * c); }
      this.solid(Math.min(...X), Math.max(...X), y + q[2] * sy, y + q[3] * sy, Math.min(...Z), Math.max(...Z), { thin: q[3] < 1.05 });
    }
  }

  light(x, y, z, r, g, b, reach, nx, nz) {
    this.lights.push({ x, y, z, r, g, b, reach, nx, nz });
  }

  solid(x0, x1, y0, y1, z0, z1, extra = {}) {
    const b = { x0, x1, y0, y1, z0, z1, ...extra };
    this.boxes.push(b);
    return b;
  }

  /** One flat quad with its own frame: origin, two edges. */
  quad(kind, bx, bz, o, u, v, uv, meta, tint, ao = [1, 1, 1, 1]) {
    const b = this.bucket(kind, bx, bz);
    b.room(4, 6);
    const n = new Vector3().crossVectors(u, v).normalize();
    [[0, 0], [1, 0], [1, 1], [0, 1]].forEach(([a, c], k) => {
      const i = b.n + k;
      b.P[i * 3] = o.x + u.x * a + v.x * c;
      b.P[i * 3 + 1] = o.y + u.y * a + v.y * c;
      b.P[i * 3 + 2] = o.z + u.z * a + v.z * c;
      b.N[i * 4] = n.x * 127;
      b.N[i * 4 + 1] = n.y * 127;
      b.N[i * 4 + 2] = n.z * 127;
      b.T[i * 2] = uv[0] + (uv[2] - uv[0]) * a;
      b.T[i * 2 + 1] = uv[1] + (uv[3] - uv[1]) * c;
      for (let q = 0; q < 4; q++) b.M[i * 4 + q] = meta[q] || 0;
      b.C[i * 4] = tint.r * 255;
      b.C[i * 4 + 1] = tint.g * 255;
      b.C[i * 4 + 2] = tint.b * 255;
      b.C[i * 4 + 3] = ao[k] * 255;
    });
    b.I.set([0, 1, 2, 0, 2, 3].map((k) => b.n + k), b.i);
    b.n += 4;
    b.i += 6;
  }

  /** Upright rectangle given its left foot, width and height, looking along (nx, nz). */
  face(kind, bx, bz, cx, cz, y0, y1, w, nx, nz, uv, meta, tint, ao) {
    const rx = nz;
    const rz = -nx;
    this.quad(kind, bx, bz, new Vector3(cx - rx * w / 2, y0, cz - rz * w / 2), new Vector3(rx * w, 0, rz * w), new Vector3(0, y1 - y0, 0), uv, meta, tint, ao);
  }

  slab(kind, x0, x1, y, z0, z1, layer, tint, glow = 0, ao) {
    const s = 1 / METRES[layer];
    this.quad(kind, (x0 + x1) / 2, (z0 + z1) / 2, new Vector3(x0, y, z1), new Vector3(x1 - x0, 0, 0), new Vector3(0, 0, z0 - z1), [x0 * s, -z1 * s, x1 * s, -z0 * s], [LAYERS[layer], glow], tint, ao);
  }

  block(cx, cy, cz, sx, sy, sz, yaw, layer, tint, glow = 0, kind = 'kit') {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const X = new Vector3(c, 0, -s);
    const Y = new Vector3(0, 1, 0);
    const Z = new Vector3(s, 0, c);
    const at = new Vector3(cx, cy, cz);
    const k = 1 / METRES[layer];
    const t = lin(tint);
    for (const [N, A, B, n, a, b] of [[Z, X, Y, sz, sx, sy], [Z.clone().negate(), X.clone().negate(), Y, sz, sx, sy], [X, Z.clone().negate(), Y, sx, sz, sy], [X.clone().negate(), Z, Y, sx, sz, sy], [Y, X, Z.clone().negate(), sy, sx, sz], [Y.clone().negate(), X, Z, sy, sx, sz]]) {
      const o = at.clone().addScaledVector(N, n / 2).addScaledVector(A, -a / 2).addScaledVector(B, -b / 2);
      this.quad(kind, cx, cz, o, A.clone().multiplyScalar(a), B.clone().multiplyScalar(b), [0, 0, a * k, b * k], [LAYERS[layer], glow], t);
    }
  }

  /** Hang a sign: a dark box with a lit face on one or both sides. */
  sign(id, x, y, z, w, h, yaw, { gain = 1.6, both = false, depth = 0.16, power = 1, frame = '26242c', flicker = 0, box = true } = {}) {
    const s = SIGNS[id];
    if (box) {
      this.block(x, y, z, w + 0.08, h + 0.08, depth, yaw, 'iron', frame, 0, 'kit');
      const across = Math.abs(Math.cos(yaw)) * (w + 0.08) + Math.abs(Math.sin(yaw)) * depth;
      const along = Math.abs(Math.sin(yaw)) * (w + 0.08) + Math.abs(Math.cos(yaw)) * depth;
      this.late.push({ x0: x - across / 2, x1: x + across / 2, y0: y - h / 2 - 0.04, y1: y + h / 2 + 0.04, z0: z - along / 2, z1: z + along / 2, thin: true });
    }
    const [u, v, uw, vh] = s.r.map((q) => q / SIGN_SHEET);
    const e = 0.0006;
    const uv = [u + e, 1 - v - vh + e, u + uw - e, 1 - v - e];
    const nx = Math.sin(yaw);
    const nz = Math.cos(yaw);
    const c = lin(s.c);
    const k = (power * 6.5 * Math.sqrt(w * h)) / (0.35 + Math.max(c.r, c.g, c.b));
    for (const sg of both ? [1, -1] : [1]) {
      this.signs.push({ x: x + nx * sg * (depth / 2 + 0.012), y, z: z + nz * sg * (depth / 2 + 0.012), w, h, nx: nx * sg, nz: nz * sg, uv, gain, flicker });
      if (power) this.light(x + nx * sg * 0.9, y, z + nz * sg * 0.9, c.r * k, c.g * k, c.b * k, 6 + Math.sqrt(w * h) * 2.6, nx * sg, nz * sg);
    }
  }

  buildPlot(p) {
    const r = random(p.rnd);
    const yaw = YAW[p.face];
    const rx = Math.cos(yaw);
    const rz = -Math.sin(yaw);
    const at = (u, y, out) => [p.x + rx * u + p.nx * out, y, p.z + rz * u + p.nz * out];
    const seed = p.rnd % 251;
    const tint = lin([0xffffff, 0xf2e2cc, 0xd8e4ea, 0xf0d4c8, 0xdfe8d4, 0xe6dcf0][Math.floor(r() * 6)]).multiplyScalar(0.72 + r() * 0.28);
    const [tw, th] = [[6, 4.6], [6, 5.6], [6, 5.6], [7, 7], [6, 5.6], [6, 5.6]][p.wall];
    const U1 = Math.max(1, Math.round(p.w / tw));
    const V1 = (p.h - SHOP_H) / th;
    const u0 = Math.floor(r() * 3);
    this.face('wall', p.x, p.z, p.x, p.z, SHOP_H, p.h, p.w, p.nx, p.nz, [u0, 0, u0 + U1, V1], [p.wall, seed, 40 + r() * 22, 0], tint, [0.7, 0.7, 1, 1]);
    const side = ['plaster', 'concrete', 'brick', 'tin', 'tile'][Math.floor(r() * 5)];
    const st = lin([0xb8ac94, 0x9aa0a4, 0xc8b8a8, 0x8f9c94][Math.floor(r() * 4)]);
    for (const sg of [-1, 1]) {
      const sx = p.cx + rx * sg * p.w / 2;
      const sz = p.cz + rz * sg * p.w / 2;
      const corner = sg < 0 ? p.first : p.last;
      const nx = rx * sg;
      const nz = rz * sg;
      const k = 1 / METRES[side];
      if (corner) {
        this.face('kit', p.x, p.z, sx, sz, 0, SHOP_H, p.d, nx, nz, [0, 0, p.d * k, SHOP_H * k], [LAYERS[side]], st, [0.55, 0.55, 0.9, 0.9]);
        const n = Math.max(1, Math.round(p.d / tw));
        this.face('wall', p.x, p.z, sx, sz, SHOP_H, p.h, p.d, nx, nz, [0, 0, n, V1], [p.wall, seed + 3, 38], tint, [0.7, 0.7, 1, 1]);
        const yawS = Math.atan2(nx, nz);
        if (r() < 0.8) this.place('pipes', sx - Math.sin(yaw) * (p.d / 2 - 0.6), 0, sz - Math.cos(yaw) * (p.d / 2 - 0.6), yawS, { sy: Math.min(1, p.h / 9.2) });
        if (p.neon) this.sign(`panel${Math.floor(r() * 16)}`, sx + nx * 0.72, SHOP_H + 2.3, sz + nz * 0.72, 0.95, 3.3, yaw, { both: true, gain: 1.15 });
      } else this.face('kit', p.x, p.z, sx, sz, 0, p.h, p.d, nx, nz, [0, 0, p.d * k, p.h * k], [LAYERS[side]], st, [0.6, 0.6, 1, 1]);
    }
    this.face('kit', p.x, p.z, p.cx - p.nx * p.d / 2, p.cz - p.nz * p.d / 2, 0, p.h, p.w, -p.nx, -p.nz, [0, 0, p.w / 3, p.h / 3], [LAYERS.concrete], st);
    const along = p.nx !== 0;
    const x0 = p.cx - (along ? p.d : p.w) / 2;
    const x1 = p.cx + (along ? p.d : p.w) / 2;
    const z0 = p.cz - (along ? p.w : p.d) / 2;
    const z1 = p.cz + (along ? p.w : p.d) / 2;
    this.solid(x0, x1, 0, p.h, z0, z1);
    this.slab('kit', x0, x1, p.h, z0, z1, 'concrete', lin(0x7c7a78));

    const k = p.w / 6;
    this.place(`shop_${p.shop}`, ...at(0, 0, 0), yaw, { sx: k, solid: false });
    this.place('cornice', ...at(0, SHOP_H + 0.02, 0), yaw, { sx: k, solid: false });

    const named = { noodle: r() < 0.7 ? 'noodle' : 'porridge', clock: 'clock', mart: 'mart', umbrella: 'umbrella', medicine: 'medicine', gold: 'gold', fabric: 'fabric', garage: 'garage', barber: 'barber', home: ['rent', 'tea', null][Math.floor(r() * 3)] }[p.shop] ?? (r() < 0.4 ? ['pawn', 'dry', 'tea'][Math.floor(r() * 3)] : null);
    if (named) this.sign(named, ...at(0, 3.44, 0.13), Math.min(p.w - 1.0, 5.1), 0.7, yaw, { gain: p.shop === 'clock' ? 1.9 : 1.05, power: 0.5, depth: 0.12 });
    if (p.awning) {
      const a = ['red', 'green', 'blue', 'amber', 'tin', 'tin'][Math.floor(r() * 6)];
      this.place(`awning_${a}`, ...at(0, a === 'tin' ? 2.95 : 2.92, 0.05), yaw, { sx: k, solid: false });
    }
    if (p.neon) {
      const both = { both: true };
      const kind = r() < 0.62 ? `blade${Math.floor(r() * 16)}` : `panel${Math.floor(r() * 16)}`;
      const s = 1 + r() * 0.35;
      const u = (r() < 0.5 ? -1 : 1) * (p.w / 2 - 0.35);
      const y = SHOP_H + 1.7 * s + 0.3 + r() * Math.max(0, p.h - SHOP_H - 4.6);
      this.sign(kind, ...at(u, y, 0.78 * s), 0.98 * s, 3.4 * s, yaw + Math.PI / 2, { ...both, gain: kind[0] === 'b' ? 3.4 : 1.15, power: 1, flicker: r() < 0.16 ? 1 + r() : 0 });
      for (const q of [-1, 1]) this.block(...at(u, y + q * 1.3 * s, 0.28), 0.05, 0.05, 0.56, yaw, 'iron', '4a4a50');
    }
    const hoist = HOISTS.find((h) => Math.abs(h.x - p.x) < 0.5 && Math.abs(h.z - p.z) < 0.5);
    const spots = [
      { 0: [], at: [[-1.5, 0.215], [1.5, 0.215]], mod: 'balcony', p: 0.85 }, { at: [[-1.52, 0.43], [0.97, 0.43]], mod: 'cage', p: 0.55 }, { at: [], mod: 'ac', p: 0 },
      { at: [], mod: 'ac', p: 0 }, { at: [[-1.35, 0.68], [-1.35, 0.22]], mod: 'cage', p: 0.3 }, { at: [], mod: 'ac', p: 0 },
    ][p.wall];
    const fine = { solid: false };
    for (let v = 0; v * th < p.h - SHOP_H - 1; v++) {
      for (const [u, f] of spots.at) {
        const y = SHOP_H + (v + f) * th;
        if (r() < spots.p && y < p.h - 1.2) this.place(spots.mod, ...at(u * k, y, 0.02), yaw, { ...fine, light: 0 });
      }
      for (const u of [-2.45, 0, 2.42]) {
        const y = SHOP_H + (v + 0.12 + r() * 0.55) * th;
        const q = r();
        if (y > p.h - 1 || (u === 0 && (p.wall === 0 || (hoist && Math.abs(y - hoist.y) < 3)))) continue;
        if (q < 0.34) this.place('ac', ...at(u * k, y, 0), yaw, fine);
        else if (q < 0.44 && u === 0) this.place('laundry', ...at(0, y + 1.1, 0), yaw, fine);
        else if (q < 0.50 && u === 0 && p.wall !== 0 && y + 2.5 < p.h) this.place('shed', ...at(0, y, 0), yaw, { solid: false });
        else if (q < 0.55) this.place('dish', ...at(u * k, y + 0.8, 0), yaw, fine);
      }
    }
    if (p.roof < 0.42 && p.h < 15) this.place(r() < 0.6 ? 'gable_tin' : 'gable_tile', ...at(0, p.h, 0.1), yaw, { sx: k, sz: 1.36, solid: false });
    else {
      this.place('parapet', ...at(0, p.h, 0), yaw, { sx: k, solid: false });
      const roof = (name, u, d) => this.place(name, ...at(u, p.h, -d), yaw, { solid: false });
      if (r() < 0.6) roof('tank', -1.7, 2 + r() * 3);
      if (r() < 0.5) roof('hut', 1.3, 6);
      if (r() < 0.5) roof('vent', 0.4, 2 + r() * 2);
      if (r() < 0.4) roof('antenna', 2.2, 3);
    }
  }

  buildTower([x, z, w, d, h, wall], near, r) {
    const tint = lin([0x8f98b4, 0xb0a8b8, 0x8aa0a8, 0xa89a9a][Math.floor(r() * 4)]);
    const tw = [6, 6, 6, 7, 6, 6][wall];
    const th = [4.6, 5.6, 5.6, 7, 5.6, 5.6][wall];
    const kind = near ? 'wall' : 'far';
    const seed = Math.floor(r() * 250);
    const part = (cx, cz, sw, sd, y0, y1) => {
      const nu = Math.max(1, Math.round(sw / tw));
      const nd = Math.max(1, Math.round(sd / tw));
      const nv = Math.max(1, Math.round((y1 - y0) / th));
      for (const [nx, nz, W, D, n] of [[0, 1, sw, sd, nu], [0, -1, sw, sd, nu], [1, 0, sd, sw, nd], [-1, 0, sd, sw, nd]]) {
        this.face(kind, x, z, cx + nx * D / 2, cz + nz * D / 2, y0, y1, W, nx, nz, [seed % 5, 0, (seed % 5) + n, nv], [wall, seed + nx * 3 + nz * 5 + 8, near ? 40 : 34], tint, [0.8, 0.8, 1, 1]);
      }
      this.slab(near ? 'kit' : 'farkit', cx - sw / 2, cx + sw / 2, y1, cz - sd / 2, cz + sd / 2, 'concrete', lin(0x6c6a70));
    };
    const step = h * (0.55 + r() * 0.2);
    part(x, z, w, d, 0, step);
    part(x, z, w * 0.78, d * 0.78, step, h);
    if (r() < 0.6) part(x, z, w * 0.4, d * 0.4, h, h + 6 + r() * 8);
    if (near) {
      this.solid(x - w / 2, x + w / 2, 0, step, z - d / 2, z + d / 2);
      this.solid(x - w * 0.39, x + w * 0.39, step, h, z - d * 0.39, z + d * 0.39);
    }
    const lamp = ['ff3020', '5fe3e8', 'ff3d7f', 'ffb347', '8c5bff'][Math.floor(r() * 5)];
    const K = near ? 'kit' : 'farkit';
    this.block(x, h + 7, z, 0.5, 14, 0.5, 0, 'iron', '50505a', 0, K);
    this.block(x, h + 14.2, z, 0.9, 0.9, 0.9, 0, 'paint', 'ff3020', 240, K);
    if (r() < 0.7) {
      const sx = r() < 0.5 ? -1 : 1;
      this.block(x + sx * w * 0.392, step + (h - step) / 2, z + d * 0.392, near ? 0.3 : 0.8, h - step, near ? 0.3 : 0.8, 0, 'paint', lamp, near ? 110 : 170, K);
    }
    if (r() < 0.45) for (const sg of [-1, 1]) this.block(x, step + 0.4, z + sg * d * 0.5, w, near ? 0.3 : 0.9, 0.4, 0, 'paint', lamp, near ? 90 : 160, K);
  }

  buildGround() {
    const white = lin(0xffffff);
    const paint = lin(0xcfcabc);
    for (const [x0, x1, z0, z1, y, layer] of GROUND) {
      this.slab('ground', x0, x1, y, z0, z1, layer, layer === 'stone' ? lin(0xc4c0cc) : white);
      this.solid(x0, x1, layer === 'stone' ? BED - 1 : y - 1, y, z0, z1, { walk: true });
    }
    this.slab('ground', -8, 8, 0, 92, 150, 'asphalt', white);
    const kerb = (x0, x1, z0, z1) => {
      this.block((x0 + x1) / 2, KERB / 2 + 0.004, (z0 + z1) / 2, x1 - x0, KERB + 0.008, z1 - z0, 0, 'concrete', 'b8b4aa', 0, 'ground');
    };
    for (const sg of [-1, 1]) {
      for (const [z0, z1] of [[-62, -39.5], [-24.5, 31], [39, 59], [65, 92]]) kerb(...[sg * 5.02, sg * 5.24].sort((a, b) => a - b), z0, z1);
      for (const [z0, z1] of [[31, 39], [59, 65]]) this.quad('ground', sg * 5, (z0 + z1) / 2, new Vector3(sg * 5, 0.001, sg > 0 ? z1 : z0), new Vector3(0, 0, sg > 0 ? z0 - z1 : z1 - z0), new Vector3(sg * 0.22, KERB, 0), [0, 0, 3, 0.1], [LAYERS.concrete], lin(0xb8b4aa));
      for (const z of [86, 73, 52, 44, 24, 11, -3, -17, -47, -57]) this.slab('mark', sg * 4.78 - 0.2, sg * 4.78 + 0.2, 0.01, z - 0.45, z + 0.45, 'grate', white);
    }
    const mark = (x0, x1, z0, z1) => this.slab('mark', x0, x1, 0.012, z0, z1, 'paint', paint);
    for (let z = 90; z > -62; z -= 5) if ((z > 42 || z < 28) && !(z > 56 && z < 68) && (z > -22 || z < -42)) mark(-0.07, 0.07, z - 2.6, z);
    for (const sg of [-1, 1]) for (const [a, b] of [[42.5, 57], [67, 91], [-24, 28], [-61, -40]]) mark(sg * 4.72 - 0.06, sg * 4.72 + 0.06, a, b);
    for (const [a, b] of [[28.2, 30], [40, 41.8], [56.2, 58], [66, 67.8], [-61.6, -59.6]]) for (let x = -4.5; x < 4.6; x += 0.95) mark(x - 0.24, x + 0.24, a, b);

    const wall = lin(0xb0b4a8);
    const s = 1 / METRES.canal;
    const bank = (x, z, L, nx, nz) => this.face('kit', x, z, x, z, WATER - 0.6, KERB, L, nx, nz, [0, 0, L * s, 2.25 * s], [LAYERS.canal], wall, [0.4, 0.4, 0.9, 0.9]);
    bank((CANAL.x0 + CANAL.x1) / 2, CANAL.z0, CANAL.x1 - CANAL.x0, 0, 1);
    for (const [x0, x1] of [[CANAL.x0, GAP.x0], [GAP.x1, CANAL.x1]]) bank((x0 + x1) / 2, CANAL.z1, x1 - x0, 0, -1);
    const deep = GAP.z1 - GAP.z0;
    bank(GAP.x0, GAP.z0 + deep / 2, deep, 1, 0);
    bank(GAP.x1, GAP.z0 + deep / 2, deep, -1, 0);
    bank((GAP.x0 + GAP.x1) / 2, GAP.z1, GAP.x1 - GAP.x0, 0, -1);
    const pool = (x0, x1, z0, z1) => {
      const m = new Mesh(new PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2), this.mat.water);
      m.position.set((x0 + x1) / 2, WATER, (z0 + z1) / 2);
      this.root.add(m);
    };
    pool(CANAL.x0, CANAL.x1 + 90, CANAL.z0 - 0.2, CANAL.z1 + 0.2);
    pool(GAP.x0 - 0.1, GAP.x1 + 0.1, CANAL.z1 + 0.2, GAP.z1 + 0.1);
    this.solid(CANAL.x0, CANAL.x1, BED - 1, BED, CANAL.z0, CANAL.z1, { walk: true });
    this.solid(GAP.x0, GAP.x1, BED - 1, BED, GAP.z0, GAP.z1, { walk: true });

    const arch = (z) => (Math.abs(z + 32) < 7.5 ? 0.95 * Math.cos((Math.PI * (z + 32)) / 15) : 0);
    for (let i = 0; i < 30; i++) {
      const [z0, z1] = [-24.5 - i / 2, -25 - i / 2];
      for (const [x0, x1, up, layer] of [[-7.7, -5, KERB, 'pavers'], [-5, 5, 0, 'asphalt'], [5, 7.7, KERB, 'pavers']]) {
        const k = 1 / METRES[layer];
        this.quad('ground', 0, 0, new Vector3(x0, arch(z0) + up + 0.012, z0), new Vector3(x1 - x0, 0, 0), new Vector3(0, arch(z1) - arch(z0), z1 - z0), [x0 * k, -z0 * k, x1 * k, -z1 * k], [LAYERS[layer]], white);
      }
    }
    for (const z of [-27, -37]) this.light(0, 3.6, z, 9, 5, 2, 9);
    this.solid(-8, 8, -1, 1.1, -39.5, -24.5, { walk: true, slope: (x, z) => arch(z) + (Math.abs(x) > 5 ? KERB : 0) });
    for (const sg of [-1, 1]) this.solid(...[sg * 7.68, sg * 8.04].sort((a, b) => a - b), 0, 2.2, -39.6, -24.4, { thin: true });
    for (const [x0, x1, z] of [[CANAL.x0, -8, -28], [8, 50, -28], [56, 57.6, -28], [62.4, CANAL.x1, -28], [CANAL.x0, -8, -36], [8, CANAL.x1, -36]]) this.solid(x0, x1, -1, 1.2, z - 0.12, z + 0.12, { thin: true });
    this.solid(58, 62, -1, 0.13, -34, -28, { walk: true });
    for (const x of [57.95, 62.05]) this.solid(x - 0.08, x + 0.08, -1, 1.0, -34, -28, { thin: true });
    this.solid(57.9, 60.2, -1, 1.0, -34.2, -34, { thin: true });
    this.solid(80, 80.4, -1, 3, -28, -21.5, { thin: true });
    this.solid(80, 80.4, -1, 3, -42.5, -36, { thin: true });
    this.solid(-9, 9, 0, 4, 92, 93, { thin: true });
    for (let x = -7; x <= 7; x += 2) {
      this.block(x, 0.55, 92.2, 1.7, 0.9, 0.16, 0, 'chip', x % 4 === 1 || x % 4 === -3 ? 'f08a1c' : 'e8e4d8');
      this.block(x, 1.12, 92.2, 0.16, 0.16, 0.16, 0, 'paint', 'ffb020', 160);
    }
  }

  buildCables() {
    const r = random(77);
    const run = (a, b, sag, rad, tint = '14141a') => {
      const n = 9;
      const pts = [];
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        pts.push(new Vector3().lerpVectors(a, b, t).add(new Vector3(0, -sag * 4 * t * (1 - t), 0)));
      }
      const dir = new Vector3().subVectors(b, a).normalize();
      const side = new Vector3(-dir.z, 0, dir.x);
      const t = lin(tint);
      for (let i = 0; i < n; i++) {
        for (const [o1, o2] of [[[1, 0], [-0.5, 0.87]], [[-0.5, 0.87], [-0.5, -0.87]], [[-0.5, -0.87], [1, 0]]]) {
          const off = (o) => new Vector3().addScaledVector(side, o[0] * rad).add(new Vector3(0, o[1] * rad, 0));
          const p0 = pts[i].clone().add(off(o1));
          this.quad('fine', a.x, a.z, p0, pts[i + 1].clone().sub(pts[i]), off(o2).sub(off(o1)), [0, 0, 1, 0.1], [LAYERS.rubber], t, [0.35, 0.35, 0.35, 0.35]);
        }
      }
      return pts;
    };
    const poles = { E: [], W: [] };
    for (const f of this.items) if (f.name === 'pole') poles[f.line].push(f);
    for (const line of Object.values(poles)) {
      line.sort((a, b) => b.z - a.z);
      for (let i = 0; i + 1 < line.length; i++) {
        const [a, b] = [line[i], line[i + 1]];
        for (const [y, w] of [[8.38, 0.95], [8.38, 0.3], [8.38, -0.4], [8.38, -0.95], [7.58, 0.7], [7.58, -0.7], [6.35, 0.4], [6.3, -0.3], [5.6, 0.1], [5.45, 0.2], [5.3, -0.1]]) {
          run(new Vector3(a.x + (a.x > 0 ? 0.17 : 0.17), y + r() * 0.05, a.z + w), new Vector3(b.x + 0.17, y + r() * 0.05, b.z + w), 0.5 + r() * 0.7, y < 6.4 ? 0.028 : 0.015);
        }
      }
    }
    for (const [za, zb, y] of [[76, 88, 7.2], [47, 45, 7.4], [18, 27, 7.1], [18, 2, 7.3], [-11, 2, 7.2], [-11, -21, 7.0], [47, 60.5, 7.2]]) {
      for (let k = 0; k < 3; k++) run(new Vector3(5.6, y + k * 0.16, za), new Vector3(-5.6, y + k * 0.16 - 0.2, zb), 0.7 + r() * 0.6, 0.016);
    }
    for (const [x0, z0, x1, z1, y, mod] of STRINGS) {
      const pts = run(new Vector3(x0, y, z0), new Vector3(x1, y, z1), 0.55, 0.012);
      pts.forEach((p, i) => { if (i % 2 === 1) this.place(mod, p.x, p.y - 0.05, p.z, 0); });
      const m = pts[4];
      this.light(m.x, m.y - 0.9, m.z, ...(mod === 'lantern' ? [16, 7.6, 2.2] : [15, 4.2, 1.8]), 10);
    }
  }

  async build(renderer, { dress = () => {}, tick = async () => {} } = {}) {
    this.buildGround();
    for (const [i, p] of this.plots.entries()) {
      this.buildPlot(p);
      if (i % 24 === 23) await tick(i / this.plots.length);
    }
    const r = random(31);
    const { inner, far } = towers();
    inner.forEach((t) => this.buildTower(t, true, r));
    far.forEach((t) => this.buildTower(t, false, r));
    this.items = furniture();
    for (const f of this.items) this.place(f.name, f.x, f.y ?? this.heightAt(f.x, f.z), f.z, f.yaw, { solid: f.name !== 'rail' });
    this.buildCables();
    for (const [id, x, z, yaw] of [['plate0', -7.4, 42, 0], ['plate0', 7.4, 28, Math.PI], ['plate1', 8.9, 39.6, Math.PI], ['plate1', -8.9, 30.4, 0], ['plate2', 40.4, 29.2, Math.PI / 2], ['plate3', -40.4, 29.2, -Math.PI / 2], ['plate4', 9.4, -21.8, Math.PI], ['plate4', -9.4, -42.2, 0], ['plate5', 9, 58.4, 0], ['plate6', 7.2, -61.6, 0], ['plate7', 55.4, -21.9, Math.PI]]) {
      this.sign(id, x, 3.15, z, 1.35, 0.61, yaw, { gain: 0.9, power: 0, depth: 0.05 });
    }
    dress(this);
    await tick(1);
    this.finish(renderer);
  }

  heightAt(x, z) {
    for (const g of GROUND) if (x >= g[0] && x <= g[1] && z >= g[2] && z <= g[3]) return g[4];
    return KERB;
  }

  finish(renderer) {
    const M = this.mat;
    for (const [k, b] of this.buckets) {
      const kind = k.split('|')[0];
      const material = { kit: M.kit, fine: M.kit, farkit: M.kit, wall: M.wall, far: M.wall, ground: M.ground, mark: M.mark }[kind];
      const m = b.mesh(material);
      if (kind !== 'ground' && kind !== 'mark' && kind !== 'fine') m.layers.enable(1);
      if (kind === 'fine') m.userData.fine = true;
      m.name = k;
      this.root.add(m);
    }
    this.buckets.clear();
    this.root.add(this.signMesh());
    this.props.build(this.root);
    const shops = this.plots.map((p) => ({ name: `shop_${p.shop}`, x: p.x, z: p.z, w: p.w, nx: p.nx, nz: p.nz }));
    this.cards = new Cards(renderer, this.props, [...new Set(shops.map((q) => q.name))]);
    this.root.add(this.cards.mesh(shops, SHOP_REACH, 0), this.cards.mesh(shops, SHOP_MIRROR, 1));
    this.solids = new Solids(this.boxes);
  }

  /** After the light is baked: close every gap between what is seen and what is solid. */
  harden() {
    const at = new Vector3();
    const slopes = this.boxes.filter((b) => b.slope);
    for (const [name, list] of this.props.kinds) {
      const m = this.modules[name];
      for (const p of list) {
        const [px, py, pz] = p.m.elements.slice(12);
        const low = py < 0.5;
        const under = slopes.filter((b) => px > b.x0 && px < b.x1 && pz > b.z0 && pz < b.z1);
        const buried = under.length ? (x, y, z) => {
          at.set(x, y, z).applyMatrix4(p.m);
          return under.some((b) => EDGE.some(([i, k]) => at.y < b.slope(at.x + i, at.z + k) + 0.06));
        } : null;
        for (const b of gaps(name, m, !p.solid, low, buried)) {
          const q = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity, z0: Infinity, z1: -Infinity, thin: true, fine: true };
          for (let i = 0; i < 8; i++) {
            at.set(b[i & 1], b[2 + ((i >> 1) & 1)], b[4 + (i >> 2)]).applyMatrix4(p.m);
            q.x0 = Math.min(q.x0, at.x); q.x1 = Math.max(q.x1, at.x);
            q.y0 = Math.min(q.y0, at.y); q.y1 = Math.max(q.y1, at.y);
            q.z0 = Math.min(q.z0, at.z); q.z1 = Math.max(q.z1, at.z);
          }
          const ground = SUNK.has(name) ? KERB : this.heightAt((q.x0 + q.x1) / 2, (q.z0 + q.z1) / 2);
          if (low && (q.y1 < ground + 0.14 || (q.y1 < ground + 0.34 && Math.min(q.x1 - q.x0, q.z1 - q.z0) > 0.25))) q.walk = true;
          this.solids.insert(q);
        }
      }
    }
    this.late.forEach((b) => this.solids.insert(b));
  }

  signMesh() {
    const n = this.signs.length;
    const P = new Float32Array(n * 12);
    const T = new Float32Array(n * 8);
    const G = new Float32Array(n * 8);
    const I = new Uint32Array(n * 6);
    this.signs.forEach((s, q) => {
      const rx = s.nz;
      const rz = -s.nx;
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([a, b], k) => {
        const i = q * 4 + k;
        P[i * 3] = s.x + rx * a * s.w / 2;
        P[i * 3 + 1] = s.y + b * s.h / 2;
        P[i * 3 + 2] = s.z + rz * a * s.w / 2;
        T[i * 2] = a < 0 ? s.uv[0] : s.uv[2];
        T[i * 2 + 1] = b < 0 ? s.uv[1] : s.uv[3];
        G[i * 2] = s.gain;
        G[i * 2 + 1] = s.flicker;
      });
      I.set([0, 1, 2, 0, 2, 3].map((k) => q * 4 + k), q * 6);
    });
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(P, 3));
    g.setAttribute('uv', new BufferAttribute(T, 2));
    g.setAttribute('glow', new BufferAttribute(G, 2));
    g.setIndex(new BufferAttribute(I, 1));
    const m = new Mesh(g, this.mat.sign);
    m.layers.enable(1);
    m.frustumCulled = false;
    return m;
  }
}

