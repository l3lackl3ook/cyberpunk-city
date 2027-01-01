import {
  BufferAttribute, BufferGeometry, DynamicDrawUsage, Frustum, HalfFloatType, InstancedMesh, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, OrthographicCamera,
  Quaternion, Scene, ShaderMaterial, Sphere, Vector3, WebGLRenderTarget,
} from '../../vendor/three/three.module.min.js';
import { GLSL_WORLD, U } from '../render/materials.js';

const UP = new Vector3(0, 1, 0);
/** How far away each kind of thing is still worth drawing, in metres. */
const REACH = {
  shop: 32, awning: 62, ac: 38, cage: 34, balcony: 46, laundry: 44, pipes: 40, shed: 70, dish: 40, tank: 120, vent: 60, antenna: 90, hut: 160, gable: 170, cornice: 80, parapet: 120,
  lamp: 120, pole: 95, vending: 48, bin: 30, bags: 28, stool: 30, table: 36, crates: 32, plants: 34, bench: 40, bollard: 45, shrine: 60, stall: 62, parasol: 70, lantern: 75, board: 34,
  rail: 60, pier: 90, sampan: 90, bridge: 160, viaduct: 170, pillar: 110, gate: 130, kiosk: 55, barrels: 34, cart: 80, tower: 900, breaker: 60, altar: 60,
};
/** Pieces with a light stand-in, and where it takes over. */
const SWAP = { lamp: 24, tank: 20, pole: 26, lantern: 17, lantern_red: 17, balcony: 20, ac: 13 };
/** What the wet ground shows, and how far. Shops become cards beyond their reach. */
const MIRROR = { shop: 13, awning: 34, lamp: 90, stall: 34, parasol: 34, lantern: 46, gate: 110, kiosk: 34, vending: 26, viaduct: 130, bridge: 110, pier: 70, sampan: 50, pillar: 60, cart: 30, tower: 130 };
const first = (name) => name.split('_')[0];

export const kitGeometry = (m) => {
  const g = new BufferGeometry();
  const meta = new Uint8Array(m.n * 4);
  const tint = new Uint8Array(m.n * 4);
  for (let i = 0; i < m.n; i++) {
    meta[i * 4] = m.L[i * 2];
    meta[i * 4 + 1] = m.L[i * 2 + 1];
    meta[i * 4 + 2] = m.S[i];
    tint.set(m.C.subarray(i * 4, i * 4 + 4), i * 4);
  }
  g.setAttribute('position', new BufferAttribute(m.P, 3));
  g.setAttribute('normal', new BufferAttribute(Int8Array.from({ length: m.n * 4 }, (_, i) => (i % 4 < 3 ? m.N[Math.floor(i / 4) * 3 + (i % 4)] : 0)), 4, true));
  g.setAttribute('uv', new BufferAttribute(m.T, 2));
  g.setAttribute('meta', new BufferAttribute(meta, 4));
  g.setAttribute('tint', new BufferAttribute(tint, 4, true));
  g.setIndex(new BufferAttribute(m.I, 1));
  g.computeBoundingSphere();
  return g;
};

/** Repeated pieces drawn as instances, refilled as the camera moves. */
export class Props {
  constructor(modules, material) {
    this.modules = modules;
    this.material = material;
    this.kinds = new Map();
    this.frustum = new Frustum();
    this.vp = new Matrix4();
    this.sphere = new Sphere();
    this.far = 1;
  }

  add(name, x, y, z, yaw, sx, sy, sz, solid) {
    if (!this.kinds.has(name)) this.kinds.set(name, []);
    const m = new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromAxisAngle(UP, yaw), new Vector3(sx, sy, sz));
    this.kinds.get(name).push({ m, scale: Math.max(sx, sy, sz), solid });
  }

  build(root) {
    this.sets = [];
    for (const [name, list] of this.kinds) {
      const near = kitGeometry(this.modules[name]);
      const light = this.modules[`${name}_far`] ? kitGeometry(this.modules[`${name}_far`]) : null;
      for (const p of list) {
        p.c = near.boundingSphere.center.clone().applyMatrix4(p.m);
        p.r = near.boundingSphere.radius * p.scale + 1.5;
      }
      const reach = REACH[first(name)] ?? 60;
      const swap = light ? SWAP[name] : reach;
      this.set(root, near, list, 0, swap, 0);
      if (light) this.set(root, light, list, swap, reach, 0);
      const seen = MIRROR[first(name)];
      if (seen) this.set(root, light || near, list, 0, seen, 1);
    }
  }

  set(root, geometry, list, from, to, layer) {
    const mesh = new InstancedMesh(geometry, this.material, list.length);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.layers.set(layer);
    root.add(mesh);
    this.sets.push({ mesh, list, from, to });
  }

  update(camera) {
    this.vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.vp);
    const eye = camera.position;
    for (const list of this.kinds.values()) {
      for (const p of list) {
        p.d = Math.hypot(p.c.x - eye.x, p.c.y - eye.y, p.c.z - eye.z) / this.far;
        this.sphere.center.copy(p.c);
        this.sphere.radius = p.r;
        p.seen = this.frustum.intersectsSphere(this.sphere);
      }
    }
    for (const { mesh, list, from, to } of this.sets) {
      let n = 0;
      for (const p of list) {
        if (!p.seen || p.d < from || p.d >= to) continue;
        p.m.toArray(mesh.instanceMatrix.array, n * 16);
        n++;
      }
      mesh.count = n;
      mesh.visible = n > 0;
      if (n) {
        mesh.instanceMatrix.clearUpdateRanges();
        mesh.instanceMatrix.addUpdateRange(0, n * 16);
        mesh.instanceMatrix.needsUpdate = true;
      }
    }
  }
}

/** Far shopfronts: each kind photographed once at load, then shown as a flat card. */
export class Cards {
  constructor(renderer, props, names) {
    const cols = 4;
    const rows = Math.ceil(names.length / cols);
    const w = 384;
    const h = 244;
    this.target = new WebGLRenderTarget(cols * w, rows * h, { type: HalfFloatType, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, generateMipmaps: true });
    this.tiles = new Map();
    const scene = new Scene();
    const cam = new OrthographicCamera(-3, 3, 3.8, 0, 0.1, 12);
    cam.position.set(0, 0, 6);
    cam.updateMatrixWorld();
    const fog = U.uFogDensity.value;
    U.uFogDensity.value = 0;
    renderer.setRenderTarget(this.target);
    renderer.clear();
    names.forEach((n, i) => {
      const mesh = new Mesh(kitGeometry(props.modules[n]), props.material);
      scene.add(mesh);
      const x = i % cols;
      const y = Math.floor(i / cols);
      this.target.viewport.set(x * w, y * h, w, h);
      this.target.scissor.set(x * w, y * h, w, h);
      this.target.scissorTest = true;
      renderer.setRenderTarget(this.target);
      renderer.render(scene, cam);
      scene.remove(mesh);
      mesh.geometry.dispose();
      const e = 1.5;
      this.tiles.set(n, [(x * w + e) / (cols * w), (y * h + e) / (rows * h), ((x + 1) * w - e) / (cols * w), ((y + 1) * h - e) / (rows * h)]);
    });
    renderer.setRenderTarget(null);
    U.uFogDensity.value = fog;
  }

  mesh(list, reach, layer) {
    const n = list.length;
    const P = new Float32Array(n * 12);
    const T = new Float32Array(n * 8);
    const C = new Float32Array(n * 12);
    const I = new Uint16Array(n * 6);
    list.forEach(({ name, x, z, w, nx, nz }, q) => {
      const uv = this.tiles.get(name);
      const cx = x - nx * 0.05;
      const cz = z - nz * 0.05;
      [[-1, 0], [1, 0], [1, 1], [-1, 1]].forEach(([a, b], k) => {
        const i = q * 4 + k;
        P.set([cx + nz * a * w / 2, b * 3.8, cz - nx * a * w / 2], i * 3);
        T.set([a < 0 ? uv[0] : uv[2], b ? uv[3] : uv[1]], i * 2);
        C.set([x - nx, 1.9, z - nz], i * 3);
      });
      I.set([0, 1, 2, 0, 2, 3].map((k) => q * 4 + k), q * 6);
    });
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(P, 3));
    g.setAttribute('uv', new BufferAttribute(T, 2));
    g.setAttribute('middle', new BufferAttribute(C, 3));
    g.setIndex(new BufferAttribute(I, 1));
    const m = new Mesh(g, new ShaderMaterial({
      uniforms: { ...U, uCards: { value: this.target.texture }, uReach: { value: reach } },
      vertexShader: `attribute vec3 middle; varying vec2 vUv; varying vec3 vWorld; uniform float uReach;
        void main() { vUv = uv; vWorld = position; vec3 e = vec3(cameraPosition.x, abs(cameraPosition.y), cameraPosition.z);
          gl_Position = distance(e, middle) < uReach - 3.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `varying vec2 vUv; varying vec3 vWorld; uniform sampler2D uCards; ${GLSL_WORLD}
        void main() { vec3 c = texture2D(uCards, vUv).rgb * mix(0.35, 1.0, uNeon); gl_FragColor = vec4(haze(c + fieldAt(vWorld) * 0.03, vWorld, cameraPosition), 1.0); }`,
    }));
    m.layers.set(layer);
    m.frustumCulled = false;
    return m;
  }
}

export const SHOP_REACH = REACH.shop;
export const SHOP_MIRROR = MIRROR.shop;
