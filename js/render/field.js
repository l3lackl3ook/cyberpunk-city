import { ClampToEdgeWrapping, Data3DTexture, DataUtils, HalfFloatType, LinearFilter, RGBAFormat, UnsignedByteType, Vector3 } from '../../vendor/three/three.module.min.js';

export const FIELD = { min: [-74, -3, -128], size: [160, 48, 232], cells: [80, 24, 116] };

const texture = (data, [nx, ny, nz], type) => {
  const t = new Data3DTexture(data, nx, ny, nz);
  t.format = RGBAFormat;
  t.type = type;
  t.minFilter = t.magFilter = LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = ClampToEdgeWrapping;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
};

/**
 * Every neon tube, bulb and shop window, gathered once into a grid of colour and direction.
 * A surface then reads all of them with two texture fetches.
 */
export class LightField {
  constructor(spec = FIELD) {
    this.spec = spec;
    const [nx, ny, nz] = spec.cells;
    this.n = nx * ny * nz;
    this.color = texture(new Uint16Array(this.n * 4), spec.cells, HalfFloatType);
    this.dir = texture(new Uint8Array(this.n * 4).fill(128), spec.cells, UnsignedByteType);
    this.min = new Vector3(...spec.min);
    this.inv = new Vector3(1 / spec.size[0], 1 / spec.size[1], 1 / spec.size[2]);
  }

  /** lights: {x,y,z,r,g,b,reach} and optional nx,nz for one-sided signs. */
  bake(lights, solids) {
    const { min, size, cells } = this.spec;
    const [nx, ny, nz] = cells;
    const step = size.map((s, i) => s / cells[i]);
    const rgb = new Float32Array(this.n * 3);
    const dir = new Float32Array(this.n * 3);
    const sum = new Float32Array(this.n);
    const solid = new Uint8Array(this.n);
    const at = (i, j, k) => (k * ny + j) * nx + i;
    const pos = (i, a) => min[a] + (i + 0.5) * step[a];
    for (let k = 0; k < nz; k++) {
      for (let j = 0; j < ny; j++) {
        for (let i = 0; i < nx; i++) solid[at(i, j, k)] = solids.inside(pos(i, 0), pos(j, 1), pos(k, 2)) ? 1 : 0;
      }
    }
    const o = { x: 0, y: 0, z: 0 };
    const d = { x: 0, y: 0, z: 0 };
    for (const l of lights) {
      const R = l.reach;
      const c = [l.x, l.y, l.z];
      const lo = c.map((v, a) => Math.max(0, Math.floor((v - R - min[a]) / step[a])));
      const hi = c.map((v, a) => Math.min(cells[a] - 1, Math.ceil((v + R - min[a]) / step[a])));
      const lum = l.r * 0.3 + l.g * 0.55 + l.b * 0.15;
      for (let k = lo[2]; k <= hi[2]; k++) {
        for (let j = lo[1]; j <= hi[1]; j++) {
          for (let i = lo[0]; i <= hi[0]; i++) {
            const q = at(i, j, k);
            if (solid[q]) continue;
            const dx = l.x - pos(i, 0);
            const dy = l.y - pos(j, 1);
            const dz = l.z - pos(k, 2);
            const r2 = dx * dx + dy * dy + dz * dz;
            if (r2 > R * R) continue;
            const r = Math.sqrt(r2) + 1e-4;
            let w = (1 - (r / R) ** 4) ** 2 / (1 + r2 * 0.32) * 0.30;
            if (l.nx !== undefined) w *= Math.max(0, 0.25 - (dx * l.nx + dz * l.nz) / r * 0.75);
            if (w < 0.002) continue;
            o.x = pos(i, 0); o.y = pos(j, 1); o.z = pos(k, 2);
            d.x = dx / r; d.y = dy / r; d.z = dz / r;
            if (r > 1.2 && solids.ray(o, d, r - 0.35) < r - 0.36) w *= 0.12;
            rgb[q * 3] += l.r * w;
            rgb[q * 3 + 1] += l.g * w;
            rgb[q * 3 + 2] += l.b * w;
            dir[q * 3] += d.x * w * lum;
            dir[q * 3 + 1] += d.y * w * lum;
            dir[q * 3 + 2] += d.z * w * lum;
            sum[q] += w * lum;
          }
        }
      }
    }
    for (let pass = 0; pass < 2; pass++) this.spread(solid, rgb, dir, sum, at);
    const half = this.color.image.data;
    const oct = this.dir.image.data;
    for (let q = 0; q < this.n; q++) {
      for (let a = 0; a < 3; a++) half[q * 4 + a] = DataUtils.toHalfFloat(Math.min(rgb[q * 3 + a], 60));
      half[q * 4 + 3] = DataUtils.toHalfFloat(1);
      const len = Math.hypot(dir[q * 3], dir[q * 3 + 1], dir[q * 3 + 2]) + 1e-6;
      for (let a = 0; a < 3; a++) oct[q * 4 + a] = Math.round((dir[q * 3 + a] / len) * 127 + 128);
      oct[q * 4 + 3] = Math.round(Math.min(1, len / (sum[q] + 1e-6)) * 255);
    }
    this.color.needsUpdate = true;
    this.dir.needsUpdate = true;
  }

  /** Fill cells inside walls from their open neighbours so wall surfaces are not darkened. */
  spread(solid, rgb, dir, sum, at) {
    const [nx, ny, nz] = this.spec.cells;
    const next = [];
    for (let k = 0; k < nz; k++) {
      for (let j = 0; j < ny; j++) {
        for (let i = 0; i < nx; i++) {
          const q = at(i, j, k);
          if (!solid[q]) continue;
          const v = [0, 0, 0, 0, 0, 0, 0];
          let n = 0;
          for (const [a, b, c] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
            const I = i + a;
            const J = j + b;
            const K = k + c;
            if (I < 0 || J < 0 || K < 0 || I >= nx || J >= ny || K >= nz) continue;
            const p = at(I, J, K);
            if (solid[p]) continue;
            n++;
            for (let e = 0; e < 3; e++) { v[e] += rgb[p * 3 + e]; v[3 + e] += dir[p * 3 + e]; }
            v[6] += sum[p];
          }
          if (n) next.push([q, n, v]);
        }
      }
    }
    for (const [q, n, v] of next) {
      for (let e = 0; e < 3; e++) { rgb[q * 3 + e] = v[e] / n; dir[q * 3 + e] = v[3 + e] / n; }
      sum[q] = v[6] / n;
      solid[q] = 0;
    }
  }
}
