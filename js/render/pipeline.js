import {
  AdditiveBlending, Color, DepthTexture, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh,
  NearestFilter, NoBlending, OrthographicCamera, PerspectiveCamera, Plane, PlaneGeometry, Scene, ShaderMaterial,
  UnsignedIntType, Vector2, Vector3, Vector4, WebGLRenderTarget,
} from '../../vendor/three/three.module.min.js';
import { GLSL_WORLD, U } from './materials.js';

const VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

const pass = (fragmentShader, uniforms, extra = {}) => new ShaderMaterial({
  vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, blending: NoBlending, ...extra,
});

const target = (w, h, o = {}) => new WebGLRenderTarget(Math.max(1, w), Math.max(1, h), {
  type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false, ...o,
});

const HAZE = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform highp sampler2D tDepth;
uniform mat4 uInvVP;
uniform vec3 uCam;
uniform float uSteps, uGain, uFar;
${GLSL_WORLD}
float hash(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main() {
  float z = texture2D(tDepth, vUv).x;
  vec4 h = uInvVP * vec4(vUv * 2.0 - 1.0, z * 2.0 - 1.0, 1.0);
  vec3 d = h.xyz / h.w - uCam;
  float dist = length(d);
  vec3 v = d / dist;
  float reach = min(dist, uFar);
  float jitter = hash(gl_FragCoord.xy);
  vec3 sum = vec3(0.0);
  float last = 0.0;
  for (float i = 0.0; i < uSteps; i++) {
    float t = pow((i + jitter) / uSteps, 1.6) * reach;
    vec3 p = uCam + v * t;
    float fade = exp(-t * uFogDensity * 0.9) * exp(-max(p.y, 0.0) * 0.055);
    sum += fieldAt(p) * fade * (t - last);
    last = t;
  }
  gl_FragColor = vec4(sum * uGain, 1.0);
}`;

const DOWN = /* glsl */`
varying vec2 vUv;
uniform sampler2D tMap;
uniform vec2 uTexel;
uniform float uCut;
vec3 tap(vec2 o) { return min(texture2D(tMap, vUv + o * uTexel).rgb, vec3(24.0)); }
void main() {
  vec3 s = tap(vec2(-1.0, -1.0)) + tap(vec2(1.0, -1.0)) + tap(vec2(-1.0, 1.0)) + tap(vec2(1.0, 1.0));
  vec3 c = s * 0.25;
  if (uCut > 0.0) {
    float l = max(c.r, max(c.g, c.b));
    c *= smoothstep(uCut * 0.55, uCut * 1.6, l);
  }
  gl_FragColor = vec4(c, 1.0);
}`;

const UP = /* glsl */`
varying vec2 vUv;
uniform sampler2D tMap;
uniform vec2 uTexel;
uniform float uGain;
void main() {
  vec3 c = texture2D(tMap, vUv).rgb * 4.0;
  c += (texture2D(tMap, vUv + vec2(uTexel.x, 0.0)).rgb + texture2D(tMap, vUv - vec2(uTexel.x, 0.0)).rgb
      + texture2D(tMap, vUv + vec2(0.0, uTexel.y)).rgb + texture2D(tMap, vUv - vec2(0.0, uTexel.y)).rgb) * 2.0;
  c += texture2D(tMap, vUv + uTexel).rgb + texture2D(tMap, vUv - uTexel).rgb
     + texture2D(tMap, vUv + vec2(uTexel.x, -uTexel.y)).rgb + texture2D(tMap, vUv + vec2(-uTexel.x, uTexel.y)).rgb;
  gl_FragColor = vec4(c / 16.0 * uGain, 1.0);
}`;

const FINAL = /* glsl */`
varying vec2 vUv;
uniform sampler2D tScene, tBloom, tHaze;
uniform float uTime, uBloom, uHaze, uExposure, uVignette, uHurt, uDawn, uFade, uAspect, uBlurEdge, uGrain;
uniform vec3 uFadeColor;
uniform vec2 uTexel;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
vec3 film(vec3 x) {
  x *= 0.72;
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}
void main() {
  vec2 q = vUv - 0.5;
  float r2 = dot(q * vec2(uAspect, 1.0), q * vec2(uAspect, 1.0));
  vec3 c = texture2D(tScene, vUv).rgb;
  vec3 sharp = c;
  sharp += texture2D(tScene, vUv + vec2(uTexel.x, 0.0)).rgb + texture2D(tScene, vUv - vec2(uTexel.x, 0.0)).rgb;
  sharp += texture2D(tScene, vUv + vec2(0.0, uTexel.y)).rgb + texture2D(tScene, vUv - vec2(0.0, uTexel.y)).rgb;
  c = max(c + (c - min(sharp / 5.0, vec3(8.0))) * 0.12, 0.0);
  c += texture2D(tHaze, vUv).rgb * uHaze;
  c += texture2D(tBloom, vUv).rgb * uBloom;
  c *= uExposure;
  c = film(c);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  vec3 night = mix(vec3(0.93, 0.98, 1.10), vec3(1.06, 1.0, 0.95), smoothstep(0.05, 0.75, l));
  c *= mix(night, vec3(1.04, 1.0, 0.95), uDawn);
  c = mix(vec3(l), c, 1.12);
  c *= 1.0 - uVignette * smoothstep(0.18, 0.95, r2);
  c = mix(c, vec3(0.75, 0.05, 0.10) * (0.3 + l), uHurt * smoothstep(0.08, 0.75, r2));
  c += (hash(vUv * 917.0 + fract(uTime)) - 0.5) * uGrain;
  c = mix(c, uFadeColor, uFade);
  gl_FragColor = vec4(mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)), 1.0);
}`;

export class Pipeline {
  constructor(renderer, quality) {
    this.renderer = renderer;
    this.q = quality;
    this.size = new Vector2(1, 1);
    this.css = new Vector2(innerWidth, innerHeight);
    this.k = 1;
    this.view = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new Mesh(new PlaneGeometry(2, 2), null);
    this.quad.frustumCulled = false;
    this.scene2 = new Scene();
    this.scene2.add(this.quad);
    this.mirrorCam = new PerspectiveCamera();
    this.mirrorCam.layers.set(1);
    this.black = target(1, 1);
    this.haze = pass(HAZE, {
      ...U, tDepth: { value: null }, uInvVP: { value: new Matrix4() }, uCam: { value: new Vector3() },
      uSteps: { value: 10 }, uGain: { value: 0.0105 }, uFar: { value: 70 },
    });
    this.down = pass(DOWN, { tMap: { value: null }, uTexel: { value: new Vector2() }, uCut: { value: 0 } });
    this.up = pass(UP, { tMap: { value: null }, uTexel: { value: new Vector2() }, uGain: { value: 1 } }, { blending: AdditiveBlending, transparent: true });
    this.final = pass(FINAL, {
      tScene: { value: null }, tBloom: { value: null }, tHaze: { value: null }, uTime: U.uTime, uDawn: U.uDawn,
      uBloom: { value: 0.55 }, uHaze: { value: 1 }, uExposure: { value: 1.15 }, uVignette: { value: 0.42 }, uHurt: { value: 0 },
      uFade: { value: 0 }, uFadeColor: { value: new Color(0, 0, 0) }, uAspect: { value: 1.7 }, uBlurEdge: { value: 0 },
      uTexel: { value: new Vector2() }, uGrain: { value: 0.022 },
    });
    this.look = this.final.uniforms;
    this.targets = [];
  }

  configure(quality) {
    this.q = quality;
    this.resize(this.css.x, this.css.y);
  }

  /** Render fewer pixels without changing the quality level. */
  squeeze(k) {
    this.k = k;
    this.resize(this.css.x, this.css.y);
  }

  resize(w, h) {
    this.css.set(w, h);
    const { q } = this;
    const ratio = Math.min(window.devicePixelRatio || 1, q.maxRatio) * q.scale * this.k;
    const W = Math.max(2, Math.round(w * ratio));
    const H = Math.max(2, Math.round(h * ratio));
    if (W === this.size.x && H === this.size.y && this.built === q) return;
    this.built = q;
    this.size.set(W, H);
    this.targets.forEach((t) => { t.depthTexture?.dispose(); t.dispose(); });
    this.main = target(W, H, { samples: q.samples, depthBuffer: true, depthTexture: new DepthTexture(W, H, UnsignedIntType) });
    this.main.depthTexture.minFilter = this.main.depthTexture.magFilter = NearestFilter;
    this.mirror = target(Math.round(W * q.mirror), Math.round(H * q.mirror), { depthBuffer: true, generateMipmaps: true, minFilter: LinearMipmapLinearFilter });
    this.fog = target(W >> 1, H >> 1);
    this.chain = [];
    for (let i = 1; i <= q.bloom; i++) this.chain.push(target(W >> i, H >> i));
    this.targets = [this.main, this.mirror, this.fog, ...this.chain];
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(W, H, false);
    this.look.uAspect.value = W / H;
    this.look.uTexel.value.set(1 / W, 1 / H);
    U.uScreen.value.set(W, H);
  }

  draw(material, to) {
    this.quad.material = material;
    this.renderer.setRenderTarget(to);
    this.renderer.render(this.scene2, this.view);
  }

  reflect(scene, camera) {
    const m = this.mirrorCam;
    const eye = new Vector3().setFromMatrixPosition(camera.matrixWorld);
    const look = new Vector3(0, 0, -1).transformDirection(camera.matrixWorld);
    const up = new Vector3(0, 1, 0).transformDirection(camera.matrixWorld);
    m.position.set(eye.x, -eye.y, eye.z);
    m.up.set(up.x, -up.y, up.z);
    m.lookAt(eye.x + look.x, -(eye.y + look.y), eye.z + look.z);
    m.near = camera.near;
    m.far = Math.min(camera.far, this.q.mirrorFar);
    m.fov = camera.fov;
    m.aspect = camera.aspect;
    m.updateProjectionMatrix();
    m.updateMatrixWorld();
    const plane = new Plane(new Vector3(0, 1, 0), 0.02).applyMatrix4(m.matrixWorldInverse);
    const clip = new Vector4(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const P = m.projectionMatrix.elements;
    const s = new Vector4((Math.sign(clip.x) + P[8]) / P[0], (Math.sign(clip.y) + P[9]) / P[5], -1, (1 + P[10]) / P[14]);
    U.uMirrorVP.value.multiplyMatrices(m.projectionMatrix, m.matrixWorldInverse);
    clip.multiplyScalar(2 / clip.dot(s));
    P[2] = clip.x;
    P[6] = clip.y;
    P[10] = clip.z + 1;
    P[14] = clip.w;
    m.projectionMatrixInverse.copy(m.projectionMatrix).invert();
    this.renderer.setRenderTarget(this.mirror);
    this.renderer.clear();
    this.renderer.render(scene, m);
    U.uMirror.value = this.mirror.texture;
  }

  render(scene, camera) {
    const { renderer, q } = this;
    U.uMirrorOn.value = q.mirror > 0 ? 1 : 0;
    if (q.mirror > 0) this.reflect(scene, camera);
    renderer.setRenderTarget(this.main);
    renderer.clear();
    renderer.render(scene, camera);

    const h = this.haze.uniforms;
    if (q.haze > 0) {
      h.tDepth.value = this.main.depthTexture;
      h.uCam.value.setFromMatrixPosition(camera.matrixWorld);
      h.uInvVP.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
      h.uSteps.value = q.haze;
      this.draw(this.haze, this.fog);
    }
    let from = this.main.texture;
    let w = this.size.x;
    let hgt = this.size.y;
    this.chain.forEach((t, i) => {
      this.down.uniforms.tMap.value = from;
      this.down.uniforms.uTexel.value.set(1 / w, 1 / hgt);
      this.down.uniforms.uCut.value = i === 0 ? 1.05 : 0;
      this.draw(this.down, t);
      from = t.texture;
      w = t.width;
      hgt = t.height;
    });
    const auto = renderer.autoClear;
    renderer.autoClear = false;
    for (let i = this.chain.length - 1; i > 0; i--) {
      this.up.uniforms.tMap.value = this.chain[i].texture;
      this.up.uniforms.uTexel.value.set(1 / this.chain[i].width, 1 / this.chain[i].height);
      this.up.uniforms.uGain.value = 0.85;
      this.draw(this.up, this.chain[i - 1]);
    }
    renderer.autoClear = auto;
    this.look.tScene.value = this.main.texture;
    this.look.tBloom.value = this.chain[0].texture;
    this.look.tHaze.value = q.haze > 0 ? this.fog.texture : this.black.texture;
    this.draw(this.final, null);
  }
}
