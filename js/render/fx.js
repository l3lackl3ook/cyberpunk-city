import { BufferAttribute, Color, CustomBlending, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, OneFactor, OneMinusSrcAlphaFactor, ShaderMaterial } from '../../vendor/three/three.module.min.js';
import { GLSL_WORLD, U } from './materials.js';

const MAX = 720;
const GLOWS = 420;
export const KIND = { glow: 0, streak: 1, smoke: 2, wave: 3, beam: 4 };
const tint = new Color();

const quads = (n, attrs) => {
  const g = new InstancedBufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.instanceCount = n;
  for (const [name, a] of attrs) g.setAttribute(name, a);
  return g;
};
const lane = (n) => new InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(DynamicDrawUsage);
const blend = { transparent: true, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor };

/** Sparks, smoke, shock waves and shots that live on the graphics card, plus lamps redrawn every frame. */
export class Fx {
  constructor() {
    this.root = new Group();
    this.a = ['from', 'fly', 'look', 'tone'].map(() => lane(MAX));
    for (let i = 0; i < MAX; i++) this.a[0].array[i * 4 + 3] = -100;
    this.next = 0;
    this.dirty = false;
    const ephemeral = new Mesh(quads(MAX, [['from', this.a[0]], ['fly', this.a[1]], ['look', this.a[2]], ['tone', this.a[3]]]), new ShaderMaterial({
      ...blend, uniforms: { ...U },
      vertexShader: /* glsl */`
        attribute vec4 from, fly, look, tone; varying vec2 vP; varying vec4 vC; varying float vK, vT;
        ${GLSL_WORLD}
        void main() {
          float t = uTime - from.w;
          float life = fly.w;
          float k = t / max(life, 1e-3);
          vP = position.xy; vK = look.w; vT = clamp(k, 0.0, 1.0);
          if (t < 0.0 || k > 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          float drag = look.z;
          float s = drag > 0.0 ? (1.0 - exp(-drag * t)) / drag : t;
          vec3 v = fly.xyz;
          vec3 p = from.xyz;
          float size = look.x + look.y * t;
          vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
          vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
          vec3 q;
          float kind = floor(look.w + 0.5);
          if (kind == 4.0) {
            vec3 mid = p + v * (position.y * 0.5 + 0.5);
            q = mid + normalize(cross(v, cameraPosition - mid) + 1e-5) * position.x * size;
          } else if (kind == 3.0) {
            q = p + vec3(position.x, 0.0, position.y) * size;
          } else {
            p += v * s;
            if (kind == 1.0) {
              p.y -= 4.9 * t * t;
              vec3 now = v * exp(-drag * t) - vec3(0.0, 9.8 * t, 0.0);
              float sp = length(now);
              vec3 d = now / max(sp, 1e-3);
              q = p + d * position.y * (size + sp * 0.022) + normalize(cross(d, cameraPosition - p) + 1e-5) * position.x * size;
            } else {
              float a = look.x * 40.0 + t * 0.6;
              vec2 r = kind == 2.0 ? mat2(cos(a), -sin(a), sin(a), cos(a)) * position.xy : position.xy;
              q = p + (right * r.x + up * r.y) * size;
            }
          }
          float fade = kind == 2.0 ? smoothstep(0.0, 0.15, k) * (1.0 - k) : (1.0 - k) * (1.0 - k);
          vC = vec4(tone.rgb * fade, tone.a * fade);
          if (kind == 2.0) vC.rgb *= fieldAt(p) * 0.5 + uHazeLow * 0.9;
          gl_Position = projectionMatrix * viewMatrix * vec4(q, 1.0);
        }`,
      fragmentShader: /* glsl */`varying vec2 vP; varying vec4 vC; varying float vK, vT;
        void main() {
          float d = length(vP);
          float kind = floor(vK + 0.5);
          float a = kind == 4.0 ? pow(1.0 - abs(vP.x), 2.0) : kind == 3.0 ? smoothstep(0.7, 0.9, d) * smoothstep(1.0, 0.92, d) : kind == 1.0 ? (1.0 - abs(vP.x)) * (1.0 - abs(vP.y)) : kind == 2.0 ? pow(max(1.0 - d, 0.0), 1.3) : pow(max(1.0 - d, 0.0), 2.4);
          if (a <= 0.002) discard;
          gl_FragColor = vC * a;
        }`,
    }));
    ephemeral.frustumCulled = false;
    ephemeral.renderOrder = 24;

    this.at = lane(GLOWS);
    this.hue = lane(GLOWS);
    this.n = 0;
    this.lamps = new Mesh(quads(0, [['at', this.at], ['hue', this.hue]]), new ShaderMaterial({
      ...blend, uniforms: { ...U },
      vertexShader: /* glsl */`
        attribute vec4 at, hue; varying vec2 vP; varying vec4 vC;
        void main() {
          vP = position.xy; vC = hue;
          vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
          vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
          gl_Position = projectionMatrix * viewMatrix * vec4(at.xyz + (right * position.x + up * position.y) * at.w, 1.0);
        }`,
      fragmentShader: 'varying vec2 vP; varying vec4 vC; void main() { float a = max(1.0 - length(vP), 0.0); gl_FragColor = vec4(vC.rgb * (a * a * a + pow(a, 14.0) * 2.0), vC.a * a * a); }',
    }));
    this.lamps.frustumCulled = false;
    this.lamps.renderOrder = 23;
    this.lamps.layers.enable(1);
    this.root.add(ephemeral, this.lamps);
    this.flare = 0;
    this.flareColor = new Color();
  }

  /** One real light for muzzle flashes and explosions: the newest wins. */
  light(p, color, gain, radius, fade = 9) {
    U.uSpark.value.set(p.x, p.y, p.z, radius);
    this.flareColor.set(color).multiplyScalar(gain);
    this.flare = 1;
    this.fade = fade;
  }

  emit(kind, x, y, z, vx, vy, vz, life, size, { grow = 0, drag = 0, color = 0xffffff, gain = 1, solid = 0, delay = 0 } = {}) {
    const i = this.next * 4;
    this.next = (this.next + 1) % MAX;
    tint.set(color).multiplyScalar(gain);
    this.a[0].array.set([x, y, z, U.uTime.value + delay], i);
    this.a[1].array.set([vx, vy, vz, life], i);
    this.a[2].array.set([size, grow, drag, kind], i);
    this.a[3].array.set([tint.r, tint.g, tint.b, solid], i);
    this.dirty = true;
  }

  sparks(p, n, color, { speed = 6, dir = null, life = 0.55, gain = 5 } = {}) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283;
      const u = Math.random() * 2 - 1;
      const r = Math.sqrt(1 - u * u);
      const s = speed * (0.35 + Math.random() * 0.8);
      const d = dir || { x: 0, y: 0.35, z: 0 };
      this.emit(KIND.streak, p.x, p.y, p.z, (Math.cos(a) * r + d.x) * s, (u + d.y) * s, (Math.sin(a) * r + d.z) * s, life * (0.5 + Math.random() * 0.7), 0.012, { drag: 2.2, color, gain });
    }
  }

  smoke(p, n, { size = 0.3, grow = 0.9, life = 1.1, rise = 0.8, spread = 0.7, solid = 0.4, color = 0xffffff, dir = null, push = 0 } = {}) {
    for (let i = 0; i < n; i++) {
      const j = () => (Math.random() - 0.5) * spread;
      const d = dir || { x: 0, y: 0, z: 0 };
      this.emit(KIND.smoke, p.x + j() * 0.3, p.y + j() * 0.3, p.z + j() * 0.3, j() + d.x * push, rise * (0.6 + Math.random() * 0.8) + d.y * push, j() + d.z * push, life * (0.7 + Math.random() * 0.6), size * (0.7 + Math.random() * 0.6), { grow, drag: 1.6, color, solid });
    }
  }

  flash(p, size, color, gain = 6, life = 0.16) {
    this.emit(KIND.glow, p.x, p.y, p.z, 0, 0, 0, life, size, { grow: size * 1.5, color, gain });
  }

  wave(p, color, { size = 0.2, grow = 9, life = 0.45, gain = 2 } = {}) {
    this.emit(KIND.wave, p.x, p.y, p.z, 0, 0, 0, life, size, { grow, color, gain });
  }

  beam(a, b, size, color, { gain = 5, life = 0.09 } = {}) {
    this.emit(KIND.beam, a.x, a.y, a.z, b.x - a.x, b.y - a.y, b.z - a.z, life, size, { color, gain });
  }

  /** A lamp that shines for this frame only. */
  glow(x, y, z, size, color, gain = 1, solid = 0) {
    if (this.n >= GLOWS) return;
    tint.set(color).multiplyScalar(gain);
    this.at.array.set([x, y, z, size], this.n * 4);
    this.hue.array.set([tint.r, tint.g, tint.b, solid], this.n * 4);
    this.n++;
  }

  begin(dt) {
    this.n = 0;
    this.flare = this.flare > 0.01 ? this.flare * Math.exp(-this.fade * dt) : 0;
    U.uSparkColor.value.copy(this.flareColor).multiplyScalar(this.flare);
  }

  end() {
    this.lamps.geometry.instanceCount = this.n;
    this.at.needsUpdate = this.hue.needsUpdate = true;
    if (this.dirty) for (const a of this.a) a.needsUpdate = true;
    this.dirty = false;
  }
}
