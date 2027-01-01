import { BufferAttribute, Group, Matrix4, Mesh, Quaternion, Skeleton, SkinnedMesh, Vector3 } from '../../vendor/three/three.module.min.js';
import { cloneModel, skinOf } from '../core/clone.js';
import { Poser, boneKey } from '../core/motion.js';
import { clamp, damp, dampAngle } from '../core/mathx.js';
import { kitGeometry } from '../world/props.js';
import { CALM } from '../world/wind.js';

/** Size beside Kram, and what each one carries in the rain. */
export const LOOKS = {
  rin: { scale: 0.885, umbrella: 'umbrella_clear' }, tum: { scale: 0.93 }, bank: { scale: 0.95, umbrella: 'umbrella_pink' },
  lung: { scale: 0.905, umbrella: 'umbrella_black' }, ploy: { scale: 0.895, umbrella: 'umbrella_paper' }, chai: { scale: 0.925 }, nuan: { scale: 0.82 },
};
const RIGHT = /^(shoulder|upperarm|forearm|hand|grip|index|thumb)\d?R$/;
const FINGERS = /^(grip|index|thumb)\d?R$/;
const UP = new Vector3(0, 1, 0);
const v = new Vector3();
const air = new Vector3();
const q = new Quaternion();

const basis = (up, forward) => {
  const y = up.clone().normalize();
  const z = forward.clone().addScaledVector(y, -forward.dot(y)).normalize();
  const x = new Vector3().crossVectors(y, z);
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, z));
};

/** Bodies cut for Kram's joints, so everyone in the city can share his clips. */
export class People {
  constructor(modules, things, kram, clips, grip, material, wind = CALM) {
    this.wind = wind;
    this.material = material;
    this.clips = clips;
    this.source = cloneModel(kram);
    const skin = skinOf(this.source);
    skin.skeleton.pose();
    this.source.updateMatrixWorld(true);
    this.inverses = skin.skeleton.bones.map((b) => b.matrixWorld.clone().invert());
    skin.geometry = null;
    const index = new Map(skin.skeleton.bones.map((b, i) => [b.name, i]));
    this.right = [];
    this.shapes = {};
    for (const [name, m] of Object.entries(modules)) {
      const g = kitGeometry(m);
      const to = m.joints.map((j) => index.get(boneKey(j)));
      g.setAttribute('skinIndex', new BufferAttribute(Uint8Array.from(m.J, (j) => to[j]), 4));
      g.setAttribute('skinWeight', new BufferAttribute(Uint8Array.from(m.W), 4, true));
      this.shapes[name] = g;
    }
    this.umbrellas = Object.fromEntries(Object.keys(things).filter((n) => n.startsWith('umbrella_')).map((n) => [n, kitGeometry(things[n])]));
    this.grip = new Vector3(...grip.at);
    this.pose = this.solve(skin.skeleton.bones, index, grip);
  }

  /** Bend the right arm so the fist stands in front of the shoulder with the shaft upright. */
  solve(bones, index, grip) {
    const at = (n) => new Vector3().setFromMatrixPosition(bones[index.get(n)].matrixWorld);
    const rot = (n) => new Quaternion().setFromRotationMatrix(bones[index.get(n)].matrixWorld);
    const S = at('upperarmR');
    const E = at('forearmR');
    const W = at('handR');
    const T = new Vector3(-0.21, 1.2, 0.27);
    const a = S.distanceTo(E);
    const b = E.distanceTo(W);
    const d = Math.min(S.distanceTo(T), a + b - 0.002);
    const dir = T.clone().sub(S).normalize();
    const pole = new Vector3(-0.45, -1, -0.12);
    pole.addScaledVector(dir, -pole.dot(dir)).normalize();
    const along = (a * a - b * b + d * d) / (2 * d);
    const elbow = S.clone().addScaledVector(dir, along).addScaledVector(pole, Math.sqrt(Math.max(0, a * a - along * along)));
    const wrist = S.clone().addScaledVector(dir, d);
    const ru = new Quaternion().setFromUnitVectors(E.clone().sub(S).normalize(), elbow.clone().sub(S).normalize());
    const lower = wrist.clone().sub(elbow).normalize();
    const rf = new Quaternion().setFromUnitVectors(W.clone().sub(E).normalize().applyQuaternion(ru), lower).multiply(ru);
    const flat = lower.clone().setY(0).normalize();
    const rh = basis(UP, flat).multiply(basis(new Vector3(...grip.thumb), new Vector3(...grip.fingers)).invert());
    const world = { shoulderR: rot('shoulderR'), upperarmR: ru.multiply(rot('upperarmR')), forearmR: rf.multiply(rot('forearmR')), handR: rh.multiply(rot('handR')) };
    const out = [];
    for (const [n, w] of Object.entries(world)) {
      const above = world[bones[index.get(n)].parent.name] || rot(bones[index.get(n)].parent.name);
      out.push([index.get(n), above.clone().invert().multiply(w)]);
    }
    const fist = this.clips.clips.guard;
    bones.forEach((bone, i) => { if (FINGERS.test(bone.name)) out.push([i, new Quaternion().fromArray(fist.rot, i * 4)]); });
    return out;
  }

  make(kind) {
    return new Person(this, kind);
  }
}

export class Person {
  constructor(people, kind) {
    const look = LOOKS[kind];
    this.kind = kind;
    this.people = people;
    this.scale = look.scale;
    this.root = new Group();
    this.body = cloneModel(people.source);
    this.body.scale.setScalar(look.scale);
    const skin = skinOf(this.body);
    this.bones = skin.skeleton.bones;
    skin.removeFromParent();
    this.skin = new SkinnedMesh(people.shapes[kind], people.material);
    this.skin.frustumCulled = false;
    this.skin.bind(new Skeleton(this.bones, people.inverses), new Matrix4());
    this.body.add(this.skin);
    this.root.add(this.body);
    this.poser = new Poser(this.skin.skeleton, people.clips);
    this.right = people.clips.mask((n) => RIGHT.test(n));
    this.hand = this.bones.find((b) => b.name === 'handR');
    this.palm = this.palmOffset();
    this.named = Object.fromEntries(this.bones.map((b) => [b.name, b]));
    this.umbrella = null;
    this.hold = 0;
    if (look.umbrella) this.carry(look.umbrella);
    this.pos = this.root.position;
    this.yaw = 0;
    this.phase = Math.random();
    this.time = Math.random() * 10;
    this.speed = 0;
    this.mood = 'idle';
    this.moods = { idle: 1 };
    this.tilt = 0.1;
    this.lean = { x: 0, z: 0, vx: 0, vz: 0 };
  }

  palmOffset() {
    const i = this.bones.indexOf(this.hand);
    return this.people.grip.clone().applyMatrix4(this.people.inverses[i]);
  }

  carry(name) {
    this.umbrella?.removeFromParent();
    this.umbrella = new Mesh(this.people.umbrellas[name], this.people.material);
    this.umbrella.frustumCulled = false;
    this.root.add(this.umbrella);
    this.hold = 1;
    this.open = 1;
  }

  mirror(on) {
    for (const o of [this.skin, this.umbrella]) if (o) (on ? o.layers.enable(1) : o.layers.disable(1));
  }

  place(x, y, z, yaw) {
    this.pos.set(x, y, z);
    this.yaw = yaw;
    this.root.rotation.y = yaw;
  }

  face(yaw, dt, rate = 6) {
    this.yaw = dampAngle(this.yaw, yaw, rate, dt);
    this.root.rotation.y = this.yaw;
  }

  animate(dt) {
    const { clips } = this.people.clips;
    const P = this.poser;
    this.time += dt;
    const pace = this.speed / this.scale;
    const full = 1.55;
    const run = clamp((pace - 2) / 1.6);
    const walk = clamp(pace / 0.9) * (1 - run);
    const stride = full * clips.walk.dur * (1 - run) + 3.9 * clips.run.dur * run;
    this.phase = (this.phase + pace * dt / stride) % 1;
    for (const m of ['idle', 'talk', 'work', 'hurt']) this.moods[m] = damp(this.moods[m] || 0, this.mood === m ? 1 : 0, 6, dt);
    const still = 1 - walk - run;
    P.begin();
    P.add('walk', this.phase * clips.walk.dur, walk);
    P.add('run', this.phase * clips.run.dur, run);
    for (const [m, w] of Object.entries(this.moods)) P.add(m, this.time % clips[m].dur, w * still);
    P.end();
    if (this.hold > 0) for (const [i, r] of this.people.pose) this.bones[i].quaternion.slerp(r, this.hold);
    if (this.umbrella) {
      this.brace(dt);
      this.root.updateMatrixWorld(true);
      v.copy(this.palm).applyMatrix4(this.hand.matrixWorld);
      this.root.worldToLocal(v);
      this.umbrella.position.copy(v);
      const { lean } = this;
      const bob = Math.cos(this.phase * 12.566) * 0.014 * (walk + run * 2);
      this.umbrella.position.y += bob;
      this.umbrella.rotation.set(this.tilt + lean.x, 0, lean.z);
      this.umbrella.scale.set(this.open, 1, this.open);
    }
  }

  /** The canopy takes the wind, the arm gives a little and pulls it back. */
  brace(dt) {
    const { lean } = this;
    this.people.wind.at(this.pos, air);
    const s = Math.sin(this.yaw);
    const c = Math.cos(this.yaw);
    const along = air.x * s + air.z * c - this.speed;
    const across = air.x * c - air.z * s;
    const h = Math.min(dt, 1 / 30);
    lean.vx += ((clamp(along * 0.05, -0.42, 0.42) - lean.x) * 62 - lean.vx * 6.5) * h;
    lean.vz += ((clamp(-across * 0.05, -0.42, 0.42) - lean.z) * 62 - lean.vz * 6.5) * h;
    lean.x += lean.vx * h;
    lean.z += lean.vz * h;
  }

  /** Turn the head toward a point, as far as a neck goes. */
  watch(target, k) {
    const head = this.named.head;
    this.root.worldToLocal(v.copy(target));
    const yaw = clamp(Math.atan2(v.x, v.z), -0.9, 0.9) * k;
    head.quaternion.premultiply(q.setFromAxisAngle(UP, yaw));
  }
}
