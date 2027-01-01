import { PropertyBinding, Quaternion } from '../../vendor/three/three.module.min.js';

const FPS = 30;
const q = new Quaternion();

export const boneKey = (name) => PropertyBinding.sanitizeNodeName(name);

/** Every clip of a model, resampled to flat arrays so many bodies can share them. */
export class ClipSet {
  constructor(gltf) {
    let skinned = null;
    gltf.scene.traverse((o) => { if (o.isSkinnedMesh && !skinned) skinned = o; });
    this.names = skinned.skeleton.bones.map((b) => b.name);
    this.index = new Map(this.names.map((n, i) => [n, i]));
    this.root = this.index.get('hips');
    this.clips = {};
    for (const a of gltf.animations) this.clips[a.name] = this.bake(a, skinned.skeleton.bones);
  }

  bake(anim, bones) {
    const n = Math.max(2, Math.round(anim.duration * FPS) + 1);
    const rot = new Float32Array(n * bones.length * 4);
    const pos = new Float32Array(n * 3);
    for (let f = 0; f < n; f++) {
      bones.forEach((b, i) => b.quaternion.toArray(rot, (f * bones.length + i) * 4));
      bones[this.root].position.toArray(pos, f * 3);
    }
    for (const track of anim.tracks) {
      const dot = track.name.lastIndexOf('.');
      const bone = this.index.get(track.name.slice(0, dot));
      const prop = track.name.slice(dot + 1);
      if (bone === undefined) continue;
      const read = track.createInterpolant();
      for (let f = 0; f < n; f++) {
        const v = read.evaluate(Math.min(f / FPS, anim.duration));
        if (prop === 'quaternion') rot.set(v, (f * bones.length + bone) * 4);
        else if (prop === 'position' && bone === this.root) pos.set(v, f * 3);
      }
    }
    const row = bones.length * 4;
    for (let o = row; o < rot.length; o += 4) {
      const p = o - row;
      if (rot[o] * rot[p] + rot[o + 1] * rot[p + 1] + rot[o + 2] * rot[p + 2] + rot[o + 3] * rot[p + 3] < 0) for (let j = 0; j < 4; j++) rot[o + j] *= -1;
    }
    return { name: anim.name, dur: (n - 1) / FPS, n, rot, pos };
  }

  mask(test) {
    return Float32Array.from(this.names, (n) => (test(n) ? 1 : 0));
  }
}

/** Blends any number of clips onto one skeleton, each with its own weight per bone. */
export class Poser {
  constructor(skeleton, set) {
    this.bones = skeleton.bones;
    this.set = set;
    this.rot = new Float32Array(this.bones.length * 4);
    this.weight = new Float32Array(this.bones.length);
    this.pos = new Float32Array(4);
    this.rest = this.bones[set.root].position.clone();
  }

  begin() {
    this.rot.fill(0);
    this.weight.fill(0);
    this.pos.fill(0);
  }

  add(name, time, w, mask) {
    if (w <= 1e-3) return;
    const c = this.set.clips[name];
    const count = this.bones.length;
    const x = Math.max(0, Math.min(time, c.dur)) * FPS;
    const f0 = Math.min(Math.floor(x), c.n - 1);
    const f1 = Math.min(f0 + 1, c.n - 1);
    const k = x - f0;
    const { rot } = this;
    for (let i = 0; i < count; i++) {
      const m = mask ? w * mask[i] : w;
      if (m <= 1e-4) continue;
      const a = (f0 * count + i) * 4;
      const b = (f1 * count + i) * 4;
      const o = i * 4;
      const X = c.rot[a] + (c.rot[b] - c.rot[a]) * k;
      const Y = c.rot[a + 1] + (c.rot[b + 1] - c.rot[a + 1]) * k;
      const Z = c.rot[a + 2] + (c.rot[b + 2] - c.rot[a + 2]) * k;
      const W = c.rot[a + 3] + (c.rot[b + 3] - c.rot[a + 3]) * k;
      const s = rot[o] * X + rot[o + 1] * Y + rot[o + 2] * Z + rot[o + 3] * W < 0 ? -m : m;
      rot[o] += X * s;
      rot[o + 1] += Y * s;
      rot[o + 2] += Z * s;
      rot[o + 3] += W * s;
      this.weight[i] += m;
    }
    const r = mask ? w * mask[this.set.root] : w;
    if (r > 0) {
      for (let j = 0; j < 3; j++) this.pos[j] += (c.pos[f0 * 3 + j] + (c.pos[f1 * 3 + j] - c.pos[f0 * 3 + j]) * k) * r;
      this.pos[3] += r;
    }
  }

  end() {
    const { rot, weight, bones, pos } = this;
    for (let i = 0; i < bones.length; i++) {
      if (weight[i] < 1e-4) continue;
      bones[i].quaternion.copy(q.set(rot[i * 4], rot[i * 4 + 1], rot[i * 4 + 2], rot[i * 4 + 3]).normalize());
    }
    if (pos[3] > 1e-4) bones[this.set.root].position.set(pos[0] / pos[3], pos[1] / pos[3], pos[2] / pos[3]);
  }
}
