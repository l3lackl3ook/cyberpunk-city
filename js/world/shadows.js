import { BufferAttribute, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, ShaderMaterial } from '../../vendor/three/three.module.min.js';

const MAX = 160;

/** Soft contact shadows: dark ovals on the ground, refilled every frame. */
export class Shadows {
  constructor() {
    const g = new InstancedBufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array([-1, 0, 1, 1, 0, 1, 1, 0, -1, -1, 0, -1]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.at = new InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(DynamicDrawUsage);
    this.shape = new InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(DynamicDrawUsage);
    g.setAttribute('at', this.at);
    g.setAttribute('shape', this.shape);
    g.instanceCount = 0;
    this.mesh = new Mesh(g, new ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
      vertexShader: `attribute vec4 at, shape; varying vec2 vP; varying float vA;
        void main() { vP = position.xz; float c = cos(shape.z), s = sin(shape.z); vec2 q = position.xz * shape.xy; vec3 p = at.xyz + vec3(q.x * c + q.y * s, 0.018, -q.x * s + q.y * c);
          vec4 v = viewMatrix * vec4(p, 1.0); vA = at.w * smoothstep(60.0, 25.0, -v.z); gl_Position = projectionMatrix * v; }`,
      fragmentShader: 'varying vec2 vP; varying float vA; void main() { float d = dot(vP, vP); gl_FragColor = vec4(0.012, 0.012, 0.03, vA * smoothstep(1.0, 0.0, d) * smoothstep(1.0, 0.25, d)); }',
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.n = 0;
  }

  begin() {
    this.n = 0;
  }

  add(x, y, z, rx, rz, yaw, alpha) {
    if (this.n >= MAX || alpha <= 0.01) return;
    this.at.array.set([x, y, z, alpha], this.n * 4);
    this.shape.array.set([rx, rz, yaw, 0], this.n * 4);
    this.n++;
  }

  end() {
    this.mesh.geometry.instanceCount = this.n;
    this.at.needsUpdate = this.shape.needsUpdate = true;
  }
}
