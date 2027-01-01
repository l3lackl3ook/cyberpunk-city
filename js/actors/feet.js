import { Matrix4, Quaternion, Vector3 } from '../../vendor/three/three.module.min.js';
import { clamp, damp, smooth } from '../core/mathx.js';

const FAR = 0.3;
const SHUFFLE = 0.24;
/** A sole nearer the ground than the first carries weight, further than the second it has left. */
const DOWN = 0.022;
const AWAY = 0.034;
const q0 = new Quaternion();
const q1 = new Quaternion();
const q2 = new Quaternion();
const level = new Quaternion();
const m4 = new Matrix4();
const a0 = new Vector3();
const a1 = new Vector3();
const side = new Vector3();

const spot = (bone, out) => out.setFromMatrixPosition(bone.matrixWorld);
const facing = (bone, out) => out.setFromRotationMatrix(m4.extractRotation(bone.matrixWorld));

/** Turn a bone so that what pointed along `from` points along `to`; both in the world. Returns its new heading. */
const aim = (bone, above, from, to, out) => {
  out.copy(above).multiply(bone.quaternion);
  q0.setFromUnitVectors(a0.copy(from).normalize(), a1.copy(to).normalize());
  out.premultiply(q0);
  bone.quaternion.copy(q1.copy(above).invert()).multiply(out);
  return out;
};

/** Boots on the real street: each foot finds its own kerb or step, holds its spot while it carries weight, and steps to move it. */
export class Feet {
  constructor(hero) {
    this.hero = hero;
    const { bones, skin } = hero;
    const rest = (b) => new Vector3().setFromMatrixPosition(m4.copy(skin.skeleton.boneInverses[skin.skeleton.bones.indexOf(b)]).invert());
    this.legs = ['L', 'R'].map((s) => {
      const leg = { s, thigh: bones[`thigh${s}`], shin: bones[`shin${s}`], foot: bones[`foot${s}`], toe: bones[`toe${s}`] };
      const [h, k, a, b] = [leg.thigh, leg.shin, leg.foot, leg.toe].map(rest);
      return Object.assign(leg, {
        l1: h.distanceTo(k), l2: k.distanceTo(a), ankle: a.y, ball: b.y, sole: Math.hypot(b.x - a.x, b.z - a.z),
        lock: new Vector3(), from: new Vector3(), hold: 0, off: 0, tilt: 0, touch: 0, down: true, walk: 1, high: 0, rise: 0, lay: 0, over: 0,
        H: new Vector3(), K: new Vector3(), A: new Vector3(), B: new Vector3(), T: new Vector3(), world: new Quaternion(),
      });
    });
    this.reach = Math.min(...this.legs.map((l) => l.l1 + l.l2)) * 0.998;
    this.drop = 0;
    this.weight = 1;
    this.onTouch = () => {};
  }

  reset() {
    for (const l of this.legs) Object.assign(l, { hold: 0, off: 0, tilt: 0, down: true, walk: 1, lay: 0, over: 0 });
    this.drop = 0;
  }

  /** squash: metres the hips sink. sliding: boots drag along. still: nothing but standing. */
  solve(dt, { grounded, sliding, still, squash }) {
    const { hero } = this;
    const { solids, pos, model, root } = hero;
    this.weight = damp(this.weight, grounded ? 1 : 0, grounded ? 16 : 22, dt);
    if (!grounded) for (const l of this.legs) Object.assign(l, { hold: 0, down: false, walk: 1 });
    if (this.weight < 0.01) return;
    level.copy(root.quaternion).multiply(model.quaternion).multiply(q0.copy(root.quaternion).invert()).invert();
    for (const l of this.legs) {
      spot(l.thigh, l.H); spot(l.shin, l.K); spot(l.foot, l.A); spot(l.toe, l.B);
      l.high = model.worldToLocal(a0.copy(l.A)).y;
      l.rise = Math.min(l.high - l.ankle, model.worldToLocal(a0.copy(l.B)).y - l.ball);
      facing(l.foot, l.world).premultiply(level);
      l.touch = grounded ? 1 - smooth(0.014, 0.05, l.rise) : 0;
    }
    const [L, R] = this.legs;
    const { x: vx, z: vz } = hero.vel;
    const give = 0.42 - 0.37 * smooth(0.6, 3.4, hero.pace);
    let drop = 0;
    for (const l of this.legs) {
      const other = l === L ? R : L;
      if (grounded && l.rise < DOWN * hero.step && !l.down) {
        l.down = true;
        l.lock.copy(l.B);
        l.hold = 1;
        if (!sliding) this.onTouch(l.B, l.s);
      } else if (l.rise > AWAY * hero.step) l.down = false;
      let lift = 0;
      if (sliding || !l.down) {
        l.hold = damp(l.hold, 0, 20, dt);
        l.walk = 1;
      } else {
        const away = Math.hypot(l.lock.x - l.B.x, l.lock.z - l.B.z);
        if (l.walk < 1) {
          l.walk = Math.min(1, l.walk + dt / SHUFFLE);
          const k = smooth(0, 1, l.walk);
          l.lock.x = l.from.x + (l.B.x - l.from.x) * k;
          l.lock.z = l.from.z + (l.B.z - l.from.z) * k;
          lift = Math.sin(Math.PI * l.walk) * Math.min(0.1, 0.03 + Math.hypot(l.B.x - l.from.x, l.B.z - l.from.z) * 0.24);
          if (l.walk === 1) this.onTouch(l.B, l.s);
        } else if (still && away > 0.075 && other.walk === 1) {
          l.walk = 0;
          l.from.copy(l.lock);
        } else if (away > FAR || l.over > give + 0.05) l.hold = damp(l.hold, 0, 14, dt);
      }
      l.T.copy(l.A);
      l.T.x += (l.lock.x - l.B.x) * l.hold;
      l.T.z += (l.lock.z - l.B.z) * l.hold;
      const bx = l.T.x + l.B.x - l.A.x;
      const bz = l.T.z + l.B.z - l.A.z;
      const heel = solids.floor(l.T.x, l.T.z, pos.y, 0.5, 0.05, true);
      const ball = solids.floor(bx, bz, pos.y, 0.5, 0.05, true);
      const next = l.down ? -Infinity : solids.floor(bx + vx * 0.13, bz + vz * 0.13, pos.y, 0.5, 0.05, true);
      let floor = Math.max(heel, ball, next);
      let tilt = 0;
      if (!Number.isFinite(floor) || floor < pos.y - 0.5) floor = pos.y;
      else if (l.down && Math.abs(ball - heel) < 0.075) {
        tilt = Math.atan2(ball - heel, l.sole);
        floor = heel;
      }
      l.off = damp(l.off, floor - pos.y, floor > pos.y + l.off ? 64 : l.down ? 38 : 16, dt);
      l.tilt = damp(l.tilt, tilt * l.touch, 18, dt);
      l.lay = Math.min(l.rise < 0 ? l.rise : 1, damp(l.lay, sliding && l.rise < 0.14 ? l.rise : Math.min(0, l.rise), 30, dt));
      l.T.y = pos.y + l.high - l.lay + l.off + lift;
      const flat = Math.min(Math.hypot(l.T.x - l.H.x, l.T.z - l.H.z), this.reach * 0.92);
      l.over = l.H.y - l.T.y - Math.sqrt(this.reach ** 2 - flat ** 2);
      drop = Math.max(drop, l.over);
    }
    this.drop = damp(this.drop, clamp(drop, 0, give), 20, dt);
    const sink = (this.drop + squash) * this.weight;
    hero.bones.hips.position.y -= sink;
    const above = facing(hero.bones.hips, q2);
    for (const l of this.legs) {
      l.H.y -= sink; l.K.y -= sink; l.A.y -= sink;
      l.T.lerpVectors(l.A, l.T, this.weight);
      this.bend(l, above);
    }
  }

  bend(l, above) {
    const { H, K, A, T } = l;
    const way = new Vector3().subVectors(T, H);
    const d = clamp(way.length(), (l.l1 + l.l2) * 0.32, (l.l1 + l.l2) * 0.9985);
    way.normalize();
    const thigh = new Vector3().subVectors(K, H);
    const shin = new Vector3().subVectors(A, K);
    side.copy(thigh).addScaledVector(way, -thigh.dot(way));
    if (side.lengthSq() < 1e-5) side.set(Math.sin(this.hero.yaw), 0, Math.cos(this.hero.yaw));
    side.normalize();
    const c = clamp((l.l1 * l.l1 + d * d - l.l2 * l.l2) / (2 * l.l1 * d), -1, 1);
    const knee = new Vector3().copy(H).addScaledVector(way, l.l1 * c).addScaledVector(side, l.l1 * Math.sqrt(1 - c * c));
    const end = new Vector3().copy(H).addScaledVector(way, d);
    const turn = new Quaternion().setFromUnitVectors(a0.copy(thigh).normalize(), a1.subVectors(knee, H).normalize());
    const t = aim(l.thigh, above, thigh, new Vector3().subVectors(knee, H), new Quaternion());
    const s = aim(l.shin, t, shin.applyQuaternion(turn), new Vector3().subVectors(end, knee), new Quaternion());
    if (Math.abs(l.tilt) > 1e-3) {
      const { yaw } = this.hero;
      l.world.premultiply(q0.setFromAxisAngle(a0.set(Math.cos(yaw), 0, -Math.sin(yaw)), -l.tilt));
    }
    l.foot.quaternion.copy(s.invert()).multiply(l.world);
  }
}
