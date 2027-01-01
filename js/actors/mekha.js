import { AdditiveBlending, Color, ShaderMaterial, Vector3 } from '../../vendor/three/three.module.min.js';
import { damp } from '../core/mathx.js';
import { U } from '../render/materials.js';

const RAIN = new Color(0x5fe3e8);
const SUN = new Color(0xffc99a);
const v = new Vector3();

/** A tall woman drawn by falling rain, hair like a bank of cloud, no feet. */
export class Mekha {
  constructor(people, stage, fx) {
    this.fx = fx;
    this.person = people.make('ploy');
    this.person.umbrella.removeFromParent();
    this.person.umbrella = null;
    this.person.hold = 0;
    this.uniforms = { uTime: U.uTime, uShow: { value: 0 }, uTint: { value: RAIN.clone() }, uLift: { value: 0 } };
    this.person.skin.material = new ShaderMaterial({
      transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: this.uniforms,
      vertexShader: /* glsl */`
        #include <common>
        #include <skinning_pars_vertex>
        varying vec3 vN, vW; varying vec3 vL;
        void main() {
          #include <beginnormal_vertex>
          #include <skinbase_vertex>
          #include <skinnormal_vertex>
          #include <begin_vertex>
          #include <skinning_vertex>
          vec4 w = modelMatrix * vec4(transformed, 1.0);
          vN = normalize(mat3(modelMatrix) * objectNormal); vW = w.xyz; vL = position;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: /* glsl */`
        varying vec3 vN, vW, vL; uniform float uTime, uShow, uLift; uniform vec3 uTint;
        float h(float n) { return fract(sin(n) * 43758.5453); }
        void main() {
          vec3 V = normalize(cameraPosition - vW);
          float rim = pow(1.0 - abs(dot(normalize(vN), V)), 1.6);
          float a = atan(vL.x, vL.z) * 26.0 + vL.x * 90.0;
          float id = floor(a);
          float speed = 0.9 + h(id) * 1.1;
          float y = fract(vL.y * (0.9 + h(id + 3.0)) + uTime * speed + h(id + 7.0));
          float drop = smoothstep(0.0, 0.75, y) * smoothstep(1.0, 0.86, y);
          float line = smoothstep(0.5, 0.12, abs(fract(a) - 0.5));
          float feet = smoothstep(0.12, 0.95, vL.y);
          float gone = smoothstep(uLift * 2.2 - 0.25, uLift * 2.2 + 0.05, 2.0 - vL.y + h(id) * 0.2);
          float k = (rim * 0.85 + drop * line * 0.95 + 0.05) * feet * gone * uShow;
          gl_FragColor = vec4(uTint * k * 1.25, 1.0);
        }`,
    });
    this.person.skin.renderOrder = 18;
    this.root = this.person.root;
    this.root.visible = false;
    stage.root.add(this.root);
    this.show = 0;
    this.want = 0;
    this.warm = 0;
    this.lift = 0;
    this.t = 0;
  }

  appear(x, y, z, yaw, size = 1) {
    this.person.place(x, y, z, yaw);
    this.root.scale.setScalar(size);
    this.size = size;
    this.want = 1;
    this.lift = this.uniforms.uLift.value = 0;
    this.leaving = false;
    this.root.visible = true;
  }

  hide() {
    this.want = 0;
  }

  /** Ending: she is taken up and thins out from the feet. */
  leave() {
    this.leaving = true;
  }

  update(dt) {
    if (!this.root.visible) return;
    this.t += dt;
    this.show = damp(this.show, this.want, 2.6, dt);
    if (this.leaving) this.lift = Math.min(1, this.lift + dt * 0.16);
    this.uniforms.uShow.value = this.show;
    this.uniforms.uLift.value = this.lift;
    this.uniforms.uTint.value.lerpColors(RAIN, SUN, this.warm);
    if (this.show < 0.01 && this.want === 0) {
      this.root.visible = false;
      return;
    }
    this.person.mood = 'talk';
    this.person.animate(dt * 0.6);
    this.root.updateMatrixWorld(true);
    const head = v.setFromMatrixPosition(this.person.named.head.matrixWorld);
    const s = this.size;
    const sx = Math.sin(this.person.yaw);
    const cx = Math.cos(this.person.yaw);
    const k = this.show * (1 - this.lift);
    for (let i = 0; i < 16; i++) {
      const a = i * 2.4;
      const back = 0.10 + (i % 5) * 0.085;
      const wide = Math.cos(a + this.t * 0.25) * (0.16 + (i % 4) * 0.06);
      const up = 0.13 + Math.sin(a * 1.3 + this.t * 0.4) * 0.12 - (i % 5) * 0.05;
      this.fx.glow(head.x - sx * back * s + cx * wide * s, head.y + up * s, head.z - cx * back * s - sx * wide * s, (0.26 + (i % 3) * 0.05) * s, this.warm > 0.5 ? 0xffd9b8 : 0x9fe8f0, 0.16 * k, 0.1 * k);
    }
  }
}
