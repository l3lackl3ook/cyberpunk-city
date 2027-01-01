import { AdditiveBlending, BufferAttribute, Color, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, NormalBlending, ShaderMaterial } from '../../vendor/three/three.module.min.js';
import { random } from '../core/mathx.js';
import { GLSL_WORLD, U } from '../render/materials.js';

const quadGeometry = (count, attrs) => {
  const g = new InstancedBufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.instanceCount = count;
  for (const [n, a, w] of attrs) g.setAttribute(n, new InstancedBufferAttribute(a, w));
  return g;
};

/** Rain that takes its colour from the neon it falls through, and rings where it lands. */
export class Weather {
  constructor(noise, quality) {
    this.root = new Group();
    this.amount = 1;
    this.target = 1;
    const r = random(3);
    const n = 5200;
    this.max = n;
    const seed = new Float32Array(n * 4).map(() => r());
    this.rain = new Mesh(quadGeometry(n, [['seed', seed, 4]]), new ShaderMaterial({
      transparent: true, depthWrite: false, blending: AdditiveBlending,
      uniforms: { ...U, uSlow: { value: 0 }, uWarm: { value: new Color(0, 0, 0) } },
      vertexShader: /* glsl */`
        attribute vec4 seed; varying vec2 vP; varying vec3 vC;
        ${GLSL_WORLD}
        uniform float uSlow; uniform vec3 uWarm;
        void main() {
          vec3 box = vec3(26.0, 15.0, 26.0);
          float speed = mix(17.0 + seed.w * 6.0, 1.1 + seed.w, uSlow);
          vec3 vel = vec3(-1.5, -speed, 0.9);
          vec3 p = seed.xyz * box + vel * uTime * vec3(1.0 - uSlow * 0.6, 1.0, 1.0);
          p = mod(p - cameraPosition + box * 0.5, box) - box * 0.5 + cameraPosition;
          vec3 dir = normalize(vel);
          vec3 toCam = normalize(cameraPosition - p);
          vec3 side = normalize(cross(dir, toCam));
          float far = length(cameraPosition - p);
          float len = mix(0.26 + seed.w * 0.22, 0.02, uSlow);
          float w = mix(0.0042, 0.012, uSlow) * (0.7 + far * 0.10);
          vec3 q = p + side * position.x * w + dir * position.y * len;
          vP = position.xy;
          vC = (fieldAt(p) * 0.30 + vec3(0.10, 0.12, 0.19) + uWarm) * smoothstep(0.5, 2.2, far) * step(-1.4, p.y);
          gl_Position = projectionMatrix * viewMatrix * vec4(q, 1.0);
        }`,
      fragmentShader: 'varying vec2 vP; varying vec3 vC; void main() { float a = (1.0 - vP.x * vP.x) * (1.0 - vP.y * vP.y); gl_FragColor = vec4(vC * a, 1.0); }',
    }));
    this.rain.frustumCulled = false;
    this.rain.renderOrder = 20;
    this.root.add(this.rain);

    const m = 420;
    this.rings = { n: m, at: new Float32Array(m * 4), next: 0 };
    for (let i = 0; i < m; i++) this.rings.at.set([0, -50, 0, -10], i * 4);
    const g = quadGeometry(m, [['drop', this.rings.at, 4]]);
    this.waves = { n: 48, at: new Float32Array(48 * 4), size: new Float32Array(48), next: 0 };
    for (let i = 0; i < 48; i++) this.waves.at.set([0, -50, 0, -10], i * 4);
    this.splash = new Mesh(g, new ShaderMaterial({
      transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: { ...U },
      vertexShader: /* glsl */`
        attribute vec4 drop; varying vec2 vP; varying vec3 vC; varying float vA;
        ${GLSL_WORLD}
        void main() {
          float age = clamp((uTime - drop.w) / 0.26, 0.0, 1.0);
          float s = 0.012 + age * 0.085;
          vec3 p = drop.xyz + vec3(position.x * s, 0.006, position.y * s);
          vP = position.xy; vA = 1.0 - age;
          vC = fieldAt(drop.xyz + vec3(0.0, 0.5, 0.0)) * 0.45 + vec3(0.12, 0.14, 0.2);
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: 'varying vec2 vP; varying vec3 vC; varying float vA; void main() { float d = length(vP); float ring = smoothstep(0.62, 0.86, d) * smoothstep(1.0, 0.88, d) + smoothstep(0.35, 0.0, d) * step(0.6, vA); gl_FragColor = vec4(vC * ring * vA * vA * 1.3, 1.0); }',
    }));
    this.splash.frustumCulled = false;
    this.splash.renderOrder = 21;
    this.root.add(this.splash);

    this.ripples = this.makeRipples();
    this.root.add(this.ripples);

    this.steam = this.makeSteam(noise);
    this.root.add(this.steam);
    this.apply(quality);
  }

  /** Broad rings that boots, landings and the boat's wash send across wet ground. */
  makeRipples() {
    const W = this.waves;
    const mesh = new Mesh(quadGeometry(W.n, [['drop', W.at, 4], ['size', W.size, 1]]), new ShaderMaterial({
      transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: { ...U },
      vertexShader: /* glsl */`
        attribute vec4 drop; attribute float size; varying vec2 vP; varying vec3 vC; varying float vA;
        ${GLSL_WORLD}
        void main() {
          float age = clamp((uTime - drop.w) / (0.45 + size * 0.5), 0.0, 1.0);
          float s = size * (0.18 + 0.82 * sqrt(age));
          vP = position.xy; vA = (1.0 - age) * (1.0 - age) * step(drop.w, uTime);
          vC = fieldAt(drop.xyz + vec3(0.0, 0.6, 0.0)) * 0.30 + vec3(0.07, 0.085, 0.13);
          gl_Position = projectionMatrix * viewMatrix * vec4(drop.xyz + vec3(position.x * s, 0.008, position.y * s), 1.0);
        }`,
      fragmentShader: 'varying vec2 vP; varying vec3 vC; varying float vA; void main() { float d = length(vP); float r = smoothstep(0.74, 0.92, d) * smoothstep(1.0, 0.94, d) + 0.55 * smoothstep(0.40, 0.55, d) * smoothstep(0.66, 0.58, d); if (r < 0.01) discard; gl_FragColor = vec4(vC * r * vA, 1.0); }',
    }));
    mesh.frustumCulled = false;
    mesh.renderOrder = 21;
    return mesh;
  }

  ripple(x, y, z, size, delay = 0) {
    const W = this.waves;
    W.at.set([x, y + 0.004, z, U.uTime.value + delay], W.next * 4);
    W.size[W.next] = size;
    W.next = (W.next + 1) % W.n;
    this.ripples.geometry.attributes.drop.needsUpdate = this.ripples.geometry.attributes.size.needsUpdate = true;
  }

  makeSteam(noise) {
    const spots = [[-11.67, 1.65, 35.73, 0.8], [4.8, 0, 73, 1.6], [-4.8, 0, 44, 1.5], [4.8, 0, 11, 1.7], [-4.8, 0, -17, 1.6], [4.8, 0, -47, 1.8], [-22, 1.2, 34.2, 1], [28, 1.2, 34, 1], [41, 1.8, 6, 1.4], [-9.4, 1.4, 14, 1.0], [30, 1.0, 61, 1.3]];
    const per = 7;
    const a = new Float32Array(spots.length * per * 4);
    spots.forEach(([x, y, z, s], i) => { for (let k = 0; k < per; k++) a.set([x, y, z, s + k * 10], (i * per + k) * 4); });
    const m = new Mesh(quadGeometry(spots.length * per, [['spot', a, 4]]), new ShaderMaterial({
      transparent: true, depthWrite: false, blending: NormalBlending, uniforms: { ...U, uNoise: { value: noise } },
      vertexShader: /* glsl */`
        attribute vec4 spot; varying vec2 vP; varying vec3 vC; varying float vA, vK;
        ${GLSL_WORLD}
        void main() {
          float k = floor(spot.w / 10.0);
          float s = spot.w - k * 10.0;
          float age = fract(uTime * 0.16 + k / 7.0 + spot.x * 0.37);
          vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
          vec3 c = spot.xyz + vec3(sin(age * 4.0 + spot.z) * 0.25 + age * 0.5, age * 2.4 * s, cos(age * 3.0 + spot.x) * 0.2);
          float r = (0.25 + age * 0.95) * s;
          float a = age * 2.0 + k;
          vec2 q = mat2(cos(a), -sin(a), sin(a), cos(a)) * position.xy;
          vec3 p = c + right * q.x * r + vec3(0.0, q.y * r, 0.0);
          vP = position.xy; vK = k; vA = smoothstep(0.0, 0.15, age) * (1.0 - age);
          vC = fieldAt(c + vec3(0.0, 0.4, 0.0)) * 0.42 + uHazeLow * 0.7;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */`varying vec2 vP; varying vec3 vC; varying float vA, vK; uniform sampler2D uNoise;
        void main() { float n = texture2D(uNoise, vP * 0.16 + vK * 0.31).r; float a = smoothstep(1.0, 0.1, length(vP)) * smoothstep(0.30, 0.75, n) * vA * 0.34; gl_FragColor = vec4(vC, a); }`,
    }));
    m.frustumCulled = false;
    m.renderOrder = 19;
    return m;
  }

  apply(q) {
    this.q = q;
    this.splash.geometry.instanceCount = q.splash;
  }

  /** drizzle: 0 pouring, 1 slow glowing motes. */
  set(target, slow = 0) {
    this.target = target;
    this.slow = slow;
  }

  update(dt, eye, solids, heading) {
    this.amount += (this.target - this.amount) * Math.min(1, dt * 0.7);
    const u = this.rain.material.uniforms;
    u.uSlow.value += ((this.slow || 0) - u.uSlow.value) * Math.min(1, dt * 0.5);
    this.rain.geometry.instanceCount = Math.round(this.q.rain * this.amount);
    this.rain.visible = this.amount > 0.01;
    U.uWet.value = 0.25 + 0.75 * Math.min(1, this.amount * 1.4 + 0.2);
    const R = this.rings;
    const count = Math.min(this.q.splash, Math.floor(this.q.splash * dt * 4.2 * this.amount + Math.random()));
    for (let i = 0; i < count; i++) {
      const a = heading + (Math.random() - 0.5) * 2.0;
      const d = 1.2 + Math.random() ** 0.7 * 11;
      const x = eye.x + Math.sin(a) * d;
      const z = eye.z + Math.cos(a) * d;
      const y = solids.floor(x, z, eye.y, 0.2);
      if (!Number.isFinite(y)) continue;
      R.at.set([x, y + 0.005, z, U.uTime.value - Math.random() * 0.02], R.next * 4);
      R.next = (R.next + 1) % this.q.splash;
    }
    this.splash.geometry.attributes.drop.needsUpdate = true;
  }
}
