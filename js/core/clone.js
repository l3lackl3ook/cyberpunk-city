import { Skeleton } from '../../vendor/three/three.module.min.js';

/** Copy a skinned model so each copy owns its bones and shares geometry and materials. */
export function cloneModel(source) {
  const copy = source.clone(true);
  const pairs = new Map();
  const walk = (a, b) => {
    pairs.set(a, b);
    a.children.forEach((c, i) => walk(c, b.children[i]));
  };
  walk(source, copy);
  copy.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    let from = null;
    pairs.forEach((b, a) => { if (b === o) from = a; });
    o.skeleton = new Skeleton(from.skeleton.bones.map((b) => pairs.get(b)), from.skeleton.boneInverses);
    o.bindMatrix.copy(from.bindMatrix);
    o.bindMatrixInverse.copy(from.bindMatrixInverse);
  });
  return copy;
}

export function skinOf(model) {
  let found = null;
  model.traverse((o) => { if (o.isSkinnedMesh && !found) found = o; });
  return found;
}
