import { AdditiveBlending, BufferAttribute, BufferGeometry, DoubleSide, Group, Matrix4, Mesh, ShaderMaterial, Vector3 } from '../../vendor/three/three.module.min.js';

export const TANK = 6;
const GAP = 0.21;
const REFILL = 3.4;
const TRAIL = 12;
const v = (a) => new Vector3(...a);

const frame = (at, up, forward) => {
  const y = v(up).normalize();
  const z = v(forward).addScaledVector(y, -v(forward).dot(y)).normalize();
  return new Matrix4().makeBasis(new Vector3().crossVectors(y, z), y, z).setPosition(v(at));
};

/** The steam pistol and the short blade: in the fist when drawn, on hip and back when not. */
export class Weapons {
  constructor(hero, stage, things, grip, fx) {
    this.hero = hero;
    this.fx = fx;
    const skeleton = hero.skin.skeleton;
    const socket = (bone, bind) => {
      const g = new Group();
      g.matrixAutoUpdate = false;
      g.matrix.copy(skeleton.boneInverses[skeleton.bones.indexOf(hero.bones[bone])]).multiply(bind);
      hero.bones[bone].add(g);
      return g;
    };
    this.hand = socket('handR', frame(grip.at, grip.thumb, grip.fingers));
    this.hip = socket('hips', frame([-0.232, 1.0, 0.01], [0.05, 0.12, -1], [-0.12, -1, -0.12]));
    this.back = socket('chest', frame([-0.17, 1.53, -0.225], [0.44, -0.9, -0.02], [0.9, 0.44, 0]));
    this.gun = stage.mesh('gun', this.hip);
    this.sword = stage.mesh('sword', this.back);
    this.muzzle = v(things.gun.marks.muzzle);
    this.base = v(things.sword.marks.base);
    this.tip = v(things.sword.marks.tip);
    this.held = 'none';
    this.tank = TANK;
    this.wait = 0;
    this.rest = 0;

    const g = new BufferGeometry();
    this.trail = { P: new Float32Array(TRAIL * 6), A: new Float32Array(TRAIL * 2), on: 0 };
    g.setAttribute('position', new BufferAttribute(this.trail.P, 3));
    g.setAttribute('age', new BufferAttribute(this.trail.A, 1));
    const I = [];
    for (let i = 0; i + 1 < TRAIL; i++) I.push(i * 2, i * 2 + 1, i * 2 + 3, i * 2, i * 2 + 3, i * 2 + 2);
    g.setIndex(I);
    this.ribbon = new Mesh(g, new ShaderMaterial({
      transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending,
      vertexShader: 'attribute float age; varying float vA; void main() { vA = age; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying float vA; void main() { gl_FragColor = vec4(vec3(1.5, 1.05, 0.55) * vA * vA * 0.9, 1.0); }',
    }));
    this.ribbon.frustumCulled = false;
    this.ribbon.renderOrder = 22;
    stage.root.add(this.ribbon);
  }

  draw(name) {
    if (this.held === name) return false;
    this.held = this.hero.weapon = name;
    (name === 'gun' ? this.hand : this.hip).add(this.gun);
    (name === 'sword' ? this.hand : this.back).add(this.sword);
    return true;
  }

  muzzleAt() {
    this.gun.updateWorldMatrix(true, false);
    return this.muzzle.clone().applyMatrix4(this.gun.matrixWorld);
  }

  /** Shoot along the camera; the shot leaves the barrel and ends where the camera ray does. */
  fire(eye, dir, solids, squad, assist) {
    if (this.wait > 0 || this.tank < 1) return null;
    this.wait = GAP;
    this.rest = 0.7;
    this.tank -= 1;
    const wall = solids.ray(eye, dir, 70);
    const seen = squad.pick(eye, dir, assist, wall);
    const from = this.muzzleAt();
    const end = seen ? seen.point : new Vector3().copy(eye).addScaledVector(dir, wall);
    const aim = end.clone().sub(from).normalize();
    this.fx.beam(from, end, 0.03, 0xffc070, { gain: 7, life: 0.1 });
    this.fx.beam(from, end, 0.09, 0xff8a3a, { gain: 1.2, life: 0.14 });
    this.fx.flash(from, 0.16, 0xffb060, 8, 0.09);
    this.fx.smoke(from, 4, { size: 0.09, grow: 0.7, life: 0.55, rise: 0.5, spread: 0.4, solid: 0.3, dir: aim, push: 2.2 });
    this.fx.light(from, 0xff9a40, 5, 7, 16);
    if (!seen && wall < 70) this.fx.sparks(end, 6, 0xffb060, { speed: 3.4, life: 0.35 });
    return { drone: seen?.drone, point: end, dir: aim };
  }

  update(dt) {
    this.wait -= dt;
    this.rest -= dt;
    if (this.rest <= 0) this.tank = Math.min(TANK, this.tank + REFILL * dt);
  }

  /** Call after the body has its pose: the ribbon follows base and tip of the blade. */
  follow(swinging) {
    const { P, A } = this.trail;
    P.copyWithin(6, 0, (TRAIL - 1) * 6);
    for (let i = TRAIL - 1; i > 0; i--) A[i * 2] = A[i * 2 + 1] = Math.max(0, A[(i - 1) * 2 + 1] - 0.09);
    this.sword.updateWorldMatrix(true, false);
    const a = this.base.clone().applyMatrix4(this.sword.matrixWorld);
    const b = this.tip.clone().applyMatrix4(this.sword.matrixWorld);
    P.set([a.x, a.y, a.z, b.x, b.y, b.z], 0);
    A[0] = 0;
    A[1] = swinging ? 1 : 0;
    this.ribbon.visible = A.some((k) => k > 0);
    this.ribbon.geometry.attributes.position.needsUpdate = this.ribbon.geometry.attributes.age.needsUpdate = true;
  }
}
