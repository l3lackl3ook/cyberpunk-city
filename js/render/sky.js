import { BackSide, Mesh, PMREMGenerator, Scene, ShaderMaterial, SphereGeometry, BoxGeometry, MeshBasicMaterial, Color } from '../../vendor/three/three.module.min.js';
import { GLSL_WORLD, U } from './materials.js';

export function makeSky() {
  const mat = new ShaderMaterial({
    side: BackSide, depthWrite: false, uniforms: { ...U, uFlash: { value: 0 } },
    vertexShader: 'varying vec3 vDir; void main() { vDir = position; vec4 p = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.0); gl_Position = p.xyww; }',
    fragmentShader: /* glsl */`
    varying vec3 vDir;
    uniform float uFlash;
    ${GLSL_WORLD}
    float h21(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 45758.5453); }
    float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
    float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * vn(p); p = p * 2.03 + 17.0; a *= 0.5; } return s; }
    void main() {
      vec3 v = normalize(vDir);
      vec2 p = v.xz / (abs(v.y) + 0.16);
      float t = uTime * 0.012;
      float c = fbm(p * 1.3 + vec2(t, -t * 0.6));
      float e = fbm(p * 2.7 - vec2(t * 1.4, t) + c * 1.6);
      float cloud = smoothstep(0.32, 0.78, c * 0.62 + e * 0.5);
      vec3 base = hazeColor(v);
      vec3 high = mix(base, uHazeHigh * 0.55, smoothstep(0.12, 0.8, v.y));
      vec3 belly = mix(uHazeHigh * 1.7, uHazeLow * 1.5, smoothstep(0.5, 0.05, v.y));
      vec3 night = mix(high, belly, cloud * smoothstep(-0.02, 0.22, v.y));
      vec3 sun = normalize(vec3(0.16, 0.05, -1.0));
      float s = max(dot(v, sun), 0.0);
      night += uDawn * (vec3(1.0, 0.48, 0.22) * pow(s, 10.0) * 0.9 + vec3(1.0, 0.72, 0.42) * pow(s, 220.0) * 3.0) * (0.55 + 0.45 * cloud);
      night += uFlash * vec3(0.55, 0.62, 1.0) * (0.25 + cloud * 1.3) * smoothstep(-0.1, 0.4, v.y);
      gl_FragColor = vec4(night, 1.0);
    }`,
  });
  const sky = new Mesh(new SphereGeometry(400, 32, 20), mat);
  sky.frustumCulled = false;
  sky.renderOrder = 10;
  sky.layers.enable(1);
  return sky;
}

/** A little room of neon signs, blurred into the reflections that metal shows. */
export function neonEnvironment(renderer) {
  const s = new Scene();
  s.background = new Color(0x0b1024);
  const panel = (x, y, z, w, h, d, color, k) => {
    const m = new Mesh(new BoxGeometry(w, h, d), new MeshBasicMaterial({ color: new Color(color).multiplyScalar(k) }));
    m.position.set(x, y, z);
    s.add(m);
  };
  panel(0, 9, 0, 22, 0.2, 22, 0x4a58a8, 0.9);
  panel(0, -6, 0, 22, 0.2, 22, 0x1b1a2e, 0.8);
  for (const [x, z, c, k] of [[-9, -4, 0xffa040, 7], [-9, 4, 0xff3d7f, 5], [9, -5, 0x5fe3e8, 5], [9, 3, 0xffb347, 7], [-3, -9, 0x8c5bff, 4], [5, -9, 0xffb347, 5], [2, 9, 0x5fe3e8, 4], [-5, 9, 0xffa040, 5]]) {
    panel(x, 0.5, z, Math.abs(x) === 9 ? 0.2 : 2.4, 3.4, Math.abs(z) === 9 ? 0.2 : 2.4, c, k);
  }
  const g = new PMREMGenerator(renderer);
  const env = g.fromScene(s, 0.035).texture;
  g.dispose();
  s.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
  return env;
}
