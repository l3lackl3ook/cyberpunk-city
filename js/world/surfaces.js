import { DataArrayTexture, LinearFilter, LinearMipmapLinearFilter, MeshStandardMaterial, NoColorSpace, RepeatWrapping, SRGBColorSpace, ShaderMaterial, UnsignedByteType, RGBAFormat } from '../../vendor/three/three.module.min.js';
import { GLSL_WORLD, U, inhabit } from '../render/materials.js';
import { BLOWN } from './fabric.js';

export const LAYERS = Object.fromEntries('paint chip steel brass iron wood tin concrete plaster brick tile cloth leather rubber roof asphalt pavers stone goods paper leaf grate canal shutter'.split(' ').map((n, i) => [n, i]));
export const METRES = { paint: 1.5, chip: 1.5, steel: 1, brass: 0.5, iron: 0.8, wood: 1.2, tin: 0.8, concrete: 2.5, plaster: 3, brick: 1, tile: 0.8, cloth: 0.5, leather: 0.5, rubber: 1, roof: 2.4, asphalt: 4, pavers: 0.9, stone: 2.4, goods: 1.6, paper: 1, leaf: 0.8, grate: 1, canal: 2.4, shutter: 1.3 };

/** Cut a contact sheet into the layers of one array texture. */
export function sheetToArray(image, cols, rows, size, { color = false, anisotropy = 4 } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  const n = cols * rows;
  const data = new Uint8Array(size * size * 4 * n);
  const w = image.width / cols;
  const h = image.height / rows;
  const line = size * 4;
  for (let i = 0; i < n; i++) {
    g.drawImage(image, (i % cols) * w, Math.floor(i / cols) * h, w, h, 0, 0, size, size);
    const px = g.getImageData(0, 0, size, size).data;
    for (let y = 0; y < size; y++) data.set(px.subarray(y * line, (y + 1) * line), i * size * line + (size - 1 - y) * line);
  }
  const t = new DataArrayTexture(data, size, size, n);
  t.format = RGBAFormat;
  t.type = UnsignedByteType;
  t.colorSpace = color ? SRGBColorSpace : NoColorSpace;
  t.wrapS = t.wrapT = RepeatWrapping;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = anisotropy;
  t.needsUpdate = true;
  return t;
}

const BEND = /* glsl */`
vec3 bend(vec3 n, vec2 uv, vec2 nm, float k) {
  vec3 q0 = dFdx(vWorld), q1 = dFdy(vWorld);
  vec2 s0 = dFdx(uv), s1 = dFdy(uv);
  vec3 q1p = cross(q1, n), q0p = cross(n, q0);
  vec3 T = q1p * s0.x + q0p * s1.x, B = q1p * s0.y + q0p * s1.y;
  float det = max(dot(T, T), dot(B, B));
  if (det == 0.0) return n;
  return normalize(n + (T * nm.x + B * nm.y) * inversesqrt(det) * k);
}
`;

const VERTEX = `
attribute vec4 tint; attribute vec4 meta; uniform vec4 uSway; uniform vec4 uWash; uniform float uTime;
varying vec4 vTint; varying vec2 vTile; varying vec3 vFace; varying vec4 vMeta;
//--
vTint = tint; vTile = uv; vMeta = meta;
#ifdef USE_INSTANCING
vFace = normalize(mat3(modelMatrix) * (mat3(instanceMatrix) * normal));
#else
vFace = normalize(mat3(modelMatrix) * objectNormal);
#endif
`;
const HEAD = `varying vec4 vTint; varying vec2 vTile; varying vec3 vFace; varying vec4 vMeta;
uniform highp sampler2DArray uKit; uniform highp sampler2DArray uKitN; uniform sampler2D uNoise;
${BEND}`;

/** Everything built from the street kit. meta = (layer, glow, softness in the wind, unused); tint.a = ambient occlusion. */
export function kitMaterial(kit, kitN, noise) {
  return inhabit(new MeshStandardMaterial({ roughness: 1, metalness: 0 }), {
    key: 'kit', ao: 'vTint.a', vertex: VERTEX, move: BLOWN, uniforms: { uKit: { value: kit }, uKitN: { value: kitN }, uNoise: { value: noise } },
    fragment: {
      head: `${HEAD}\nvec3 kitN_; float kitR_, kitM_;`,
      at: {
        map_fragment: /* glsl */`
          float layer = floor(vMeta.x + 0.5);
          vec3 kit_ = texture(uKit, vec3(vTile, layer)).rgb;
          vec3 kitS = texture(uKitN, vec3(vTile, layer)).rgb;
          kitN_ = kitS; kitR_ = kitS.b;
          kitM_ = layer == 2.0 ? 0.85 : layer == 3.0 ? 1.0 : layer == 4.0 ? 0.6 : layer == 6.0 ? 0.3 : 0.0;
          if (layer > 23.5) {
            kit_ = vec3(1.0); kitN_ = vec3(0.5, 0.5, 1.0);
            kitR_ = layer < 24.5 ? 0.52 : layer < 25.5 ? 0.42 : layer < 26.5 ? 0.10 : 0.24;
          }
          float keep = layer == 1.0 ? smoothstep(0.72, 0.52, kitS.b) : 1.0;
          float soak = layer > 23.5 && layer < 26.5 ? 0.0 : uWet * smoothstep(0.1, 0.9, vFace.y) * vTint.a;
          diffuseColor.rgb = kit_ * mix(vec3(1.0), vTint.rgb, keep) * (1.0 - 0.3 * soak);`,
        roughnessmap_fragment: 'float roughnessFactor = mix(kitR_, kitR_ * 0.42, uWet * smoothstep(0.1, 0.9, vFace.y) * vTint.a);',
        metalnessmap_fragment: 'float metalnessFactor = kitM_;',
        normal_fragment_maps: `
          vec3 nWk = bend(normalize(vFace) * faceDirection, vTile, kitN_.xy * 2.0 - 1.0, 1.0);
          normal = normalize((viewMatrix * vec4(nWk, 0.0)).xyz);`,
        emissivemap_fragment: 'totalEmissiveRadiance = diffuseColor.rgb * vMeta.y * 0.05 * (0.3 + 0.7 * vTint.a) * mix(0.25, 1.0, uNeon);',
      },
      light: `{
        vec3 nR = inverseTransformDirection(normal, viewMatrix);
        vec3 vR = normalize(cameraPosition - vWorld);
        vec3 rR = reflect(-vR, nR);
        float fr = 0.04 + 0.96 * pow(1.0 - saturate(dot(nR, vR)), 5.0);
        float shine = 1.0 - roughnessFactor;
        vec3 seen = fieldAt(vWorld + rR * 3.2) * 0.42 + hazeColor(rR) * 0.9;
        outgoingLight += seen * mix(vec3(fr), diffuseColor.rgb * 1.5, metalnessFactor) * shine * shine * vTint.a;
      }`,
    },
  });
}

/** Upper storeys. meta = (wall, seed, share of lit rooms, wear). */
export function wallMaterial(walls, wallsN) {
  return inhabit(new MeshStandardMaterial({ roughness: 1, metalness: 0 }), {
    key: 'wall', ao: 'vTint.a', vertex: VERTEX, uniforms: { uWalls: { value: walls }, uWallsN: { value: wallsN } },
    fragment: {
      head: `varying vec4 vTint; varying vec2 vTile; varying vec3 vFace; varying vec4 vMeta;
        uniform highp sampler2DArray uWalls; uniform highp sampler2DArray uWallsN;
        vec3 wallS_;
        float h1(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        ${BEND}`,
      at: {
        map_fragment: /* glsl */`
          float layer = floor(vMeta.x + 0.5);
          vec3 wall_ = texture(uWalls, vec3(vTile, layer)).rgb;
          wallS_ = texture(uWallsN, vec3(vTile, layer)).rgb;
          diffuseColor.rgb = wall_ * mix(vTint.rgb, vec3(1.0), wallS_.b);`,
        roughnessmap_fragment: 'float roughnessFactor = mix(0.72, 0.12, wallS_.b);',
        metalnessmap_fragment: 'float metalnessFactor = 0.0;',
        normal_fragment_maps: `
          vec3 nWk = bend(normalize(vFace), vTile, (wallS_.xy * 2.0 - 1.0) * (1.0 - wallS_.b), 1.0);
          normal = normalize((viewMatrix * vec4(nWk, 0.0)).xyz);`,
        emissivemap_fragment: /* glsl */`
          {
            vec4 g = layer == 0.0 ? vec4(2.0, 0.0, 1.0, 0.0) : layer == 1.0 ? vec4(2.0, 0.0, 2.0, 0.36) : layer == 2.0 ? vec4(6.25, -1.19, 2.0, 0.0)
              : layer == 3.0 ? vec4(3.06, 0.0, 1.92, -0.25) : layer == 4.0 ? vec4(1.0, 0.0, 2.2, 0.0) : vec4(2.0, 0.0, 2.0, 0.0);
            vec2 cell = vec2(vTile.x * g.x + g.y, vTile.y * g.z + g.w);
            vec2 id = floor(cell);
            vec2 f = fract(cell);
            float seed = floor(vMeta.y + 0.5);
            float r = h1(id + seed * 7.31);
            float r2 = h1(id * 1.7 + seed * 3.11 + 5.0);
            float on = step(r, vMeta.z * 0.01);
            vec3 lamp = r2 < 0.62 ? vec3(1.0, 0.56, 0.22) : r2 < 0.8 ? vec3(1.0, 0.80, 0.52) : r2 < 0.91 ? vec3(0.42, 0.78, 1.0) : vec3(1.0, 0.30, 0.52);
            float curtain = 0.62 + 0.38 * smoothstep(0.2, 0.8, sin(f.x * (18.0 + r2 * 30.0)) * 0.5 + 0.5);
            float blind = r2 > 0.4 ? 1.0 : 0.55 + 0.45 * step(0.35, fract(f.y * 9.0));
            float top = 0.45 + 0.75 * smoothstep(0.15, 0.8, f.y);
            float tv = r2 > 0.8 && r2 < 0.91 ? 0.75 + 0.25 * sin(uTime * 7.0 + r * 40.0) * sin(uTime * 2.3 + r * 9.0) : 1.0;
            totalEmissiveRadiance = lamp * wallS_.b * on * curtain * blind * top * tv * (0.7 + r2 * 1.5) * mix(0.4, 1.0, uNeon);
          }`,
      },
      light: `{
        vec3 nR = inverseTransformDirection(normal, viewMatrix);
        vec3 vR = normalize(cameraPosition - vWorld);
        vec3 rR = reflect(-vR, nR);
        float fr = 0.05 + 0.95 * pow(1.0 - saturate(dot(nR, vR)), 5.0);
        outgoingLight += (fieldAt(vWorld + rR * 4.0) * 0.5 + hazeColor(rR) * 1.4) * fr * wallS_.b;
      }`,
    },
  });
}

/** Streets, pavements and squares: worn stone under a film of rain that mirrors the city. */
export function groundMaterial(kit, kitN, noise, props = {}) {
  const metres = Object.keys(LAYERS).map((n) => (1 / METRES[n]).toFixed(4)).join(', ');
  return inhabit(new MeshStandardMaterial({ roughness: 1, metalness: 0, ...props }), {
    key: 'ground', ao: 'vTint.a', vertex: VERTEX,
    uniforms: { uKit: { value: kit }, uKitN: { value: kitN }, uNoise: { value: noise } },
    fragment: {
      head: /* glsl */`${HEAD}
        uniform sampler2D uMirror; uniform mat4 uMirrorVP; uniform float uMirrorOn;
        const float METRES[24] = float[24](${metres});
        vec3 kitN_; float kitR_, pool_; vec3 flatN_;
        float hh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        vec2 rings(vec2 p, float t) {
          vec2 cell = floor(p), sum = vec2(0.0);
          for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
            vec2 o = vec2(float(i), float(j));
            vec2 c = cell + o;
            float h = hh(c);
            float age = fract(t * (0.9 + h * 0.5) + h * 7.0);
            vec2 at = o + vec2(hh(c + 3.1 + floor(t * (0.9 + h * 0.5) + h * 7.0)), hh(c + 8.7 + floor(t * (0.9 + h * 0.5) + h * 7.0))) - fract(p);
            float d = length(at);
            float w = d - age * 1.1;
            sum += (at / max(d, 1e-3)) * sin(w * 26.0) * smoothstep(0.17, 0.0, abs(w)) * (1.0 - age) * (1.0 - age);
          }
          return sum;
        }`,
      at: {
        map_fragment: /* glsl */`
          float layer = floor(vMeta.x + 0.5);
          vec2 kuv = vWorld.xz * METRES[int(layer)];
          vec3 kit_ = texture(uKit, vec3(kuv, layer)).rgb;
          vec3 kitS = texture(uKitN, vec3(kuv, layer)).rgb;
          float far = length(cameraPosition - vWorld);
          vec3 broad = texture2D(uNoise, vWorld.xz * 0.043).rgb;
          vec3 fine = texture2D(uNoise, vWorld.xz * 0.31 + 0.37).rgb;
          float level = broad.r * 0.78 + fine.r * 0.16 + (1.0 - kitS.b) * 0.10 + vMeta.z * 0.01;
          pool_ = smoothstep(0.555, 0.60, level) * uWet * step(0.5, vFace.y);
          float film = uWet * step(0.5, vFace.y);
          kitN_ = kitS; kitR_ = mix(kitS.b * mix(1.0, 0.52, film), 0.05, pool_);
          diffuseColor.rgb = kit_ * vTint.rgb * mix(1.0, 0.62, film) * mix(1.0, 0.55, pool_) * (0.82 + 0.36 * broad.g);`,
        roughnessmap_fragment: 'float roughnessFactor = kitR_;',
        metalnessmap_fragment: 'float metalnessFactor = 0.0;',
        normal_fragment_maps: /* glsl */`
          vec3 nWk = normalize(vFace);
          vec2 slope = (kitN_.xy * 2.0 - 1.0) * (1.0 - pool_);
          if (vFace.y > 0.5) {
            nWk = normalize(vec3(slope.x * 0.8, 1.0, -slope.y * 0.8));
            float near = smoothstep(26.0, 6.0, far) * uWet;
            vec2 rip = near > 0.01 ? rings(vWorld.xz * 2.1, uTime) * near : vec2(0.0);
            flatN_ = normalize(vec3(rip.x * 0.16 + slope.x * 0.30, 1.0, rip.y * 0.16 - slope.y * 0.30));
            nWk = normalize(mix(nWk, flatN_, pool_));
          } else flatN_ = nWk;
          normal = normalize((viewMatrix * vec4(nWk, 0.0)).xyz);`,
      },
      light: /* glsl */`if (vFace.y > 0.5) {
        vec3 vR = normalize(cameraPosition - vWorld);
        float fr = 0.03 + 0.97 * pow(1.0 - saturate(vR.y), 4.0);
        float k = mix(0.16 + 0.62 * fr, 0.34 + 0.66 * fr, pool_) * uWet * mix(0.45, 1.0, vTint.a);
        vec3 seen;
        if (uMirrorOn > 0.5) {
          vec4 q = uMirrorVP * vec4(vWorld.x, 0.0, vWorld.z, 1.0);
          vec2 m = q.xy / q.w * 0.5 + 0.5;
          float close = clamp(7.0 / far, 0.12, 1.0);
          m += flatN_.xz * vec2(0.09, 0.14) * mix(1.6, 0.8, pool_) * close;
          float grain = texture2D(uNoise, vWorld.xz * 1.7).g - 0.5;
          float spread = mix(0.060, 0.010, pool_) * (0.35 + 0.65 * close);
          float lod = mix(2.6, 0.6, pool_);
          seen = textureLod(uMirror, m + vec2(grain * 0.012, spread * 0.4), lod).rgb * 0.4;
          seen += textureLod(uMirror, m + vec2(-grain * 0.010, spread * (1.0 + grain)), lod + 0.6).rgb * 0.26;
          seen += textureLod(uMirror, m - vec2(grain * 0.010, spread * (0.9 - grain)), lod + 0.6).rgb * 0.22;
          seen += textureLod(uMirror, m + vec2(0.0, spread * 2.2), lod + 1.2).rgb * 0.12;
        } else {
          vec3 rR = reflect(-vR, normalize(mix(vec3(0.0, 1.0, 0.0), flatN_, 0.7)));
          seen = fieldAt(vWorld + rR * 3.0) * 0.55 + fieldAt(vWorld + rR * 7.0) * 0.45 + hazeColor(rR);
        }
        outgoingLight = outgoingLight * (1.0 - k * 0.55) + min(seen, vec3(3.2)) * k;
      }`,
    },
  });
}

/** The canal, a little below the streets. */
export function waterMaterial(noise) {
  return new ShaderMaterial({
    uniforms: { ...U, uNoise: { value: noise } },
    vertexShader: 'varying vec3 vWorld; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: /* glsl */`
      varying vec3 vWorld;
      uniform sampler2D uNoise, uMirror; uniform mat4 uMirrorVP; uniform float uMirrorOn;
      ${GLSL_WORLD}
      void main() {
        vec3 toCam = cameraPosition - vWorld;
        float far = length(toCam);
        vec3 v = toCam / far;
        vec2 p = vWorld.xz;
        vec2 a = texture2D(uNoise, p * 0.055 + vec2(uTime * 0.010, uTime * 0.004)).rg - 0.5;
        vec2 b = texture2D(uNoise, p * 0.17 - vec2(uTime * 0.014, -uTime * 0.02)).gr - 0.5;
        vec2 c = texture2D(uNoise, p * 0.55 + vec2(-uTime * 0.03, uTime * 0.05)).rg - 0.5;
        vec2 s = (a * 1.0 + b * 0.7 + c * 0.55 * smoothstep(30.0, 5.0, far));
        vec3 n = normalize(vec3(s.x * 0.5, 1.0, s.y * 0.5));
        float fr = 0.04 + 0.96 * pow(1.0 - max(dot(n, v), 0.0), 4.0);
        vec3 deep = vec3(0.012, 0.040, 0.042) + fieldAt(vWorld + vec3(0.0, 1.4, 0.0)) * vec3(0.05, 0.09, 0.08);
        vec3 seen;
        vec3 r = reflect(-v, n);
        if (uMirrorOn > 0.5) {
          vec3 top = cameraPosition - v * (cameraPosition.y / max(v.y, 0.02));
          vec4 q = uMirrorVP * vec4(top.x, 0.0, top.z, 1.0);
          vec2 m = q.xy / q.w * 0.5 + 0.5 + n.xz * vec2(0.09, 0.16) * clamp(9.0 / far, 0.15, 1.0);
          seen = textureLod(uMirror, m, 1.2).rgb * 0.6 + textureLod(uMirror, m + vec2(0.0, 0.025), 2.4).rgb * 0.4;
        } else seen = fieldAt(vWorld + r * 5.0) * 0.8 + hazeColor(r);
        vec3 col = mix(deep, min(seen, vec3(12.0)), 0.22 + 0.74 * fr);
        gl_FragColor = vec4(haze(col, vWorld, cameraPosition), 1.0);
      }`,
  });
}

/** Lit faces of signs and screens. glow = (gain, flicker seed). */
export function signMaterial(sheet) {
  return new ShaderMaterial({
    uniforms: { ...U, uSheet: { value: sheet } },
    vertexShader: 'attribute vec2 glow; varying vec2 vUv; varying vec2 vGlow; varying vec3 vWorld; void main() { vUv = uv; vGlow = glow; vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: /* glsl */`
      varying vec2 vUv, vGlow; varying vec3 vWorld;
      uniform sampler2D uSheet;
      ${GLSL_WORLD}
      void main() {
        vec3 c = texture2D(uSheet, vUv).rgb;
        float k = vGlow.x * uNeon;
        if (vGlow.y > 0.0) {
          float t = uTime * 1.3 + vGlow.y * 37.0;
          float drop = step(0.93, fract(sin(floor(t * 9.0) * 91.7) * 4375.5)) * step(0.72, fract(t * 0.11));
          k *= 1.0 - 0.8 * drop;
        }
        vec3 col = c * c * k * 1.35 + c * (0.05 + 0.10 * uDawn);
        gl_FragColor = vec4(haze(col, vWorld, cameraPosition), 1.0);
      }`,
  });
}
