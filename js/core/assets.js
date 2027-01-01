import { RepeatWrapping, SRGBColorSpace, Texture, TextureLoader } from '../../vendor/three/three.module.min.js';
import { GLTFLoader } from '../../vendor/three/addons/loaders/GLTFLoader.js';

const base = new URL('../../assets/', import.meta.url);

/** Loads everything once and reports how much has arrived. */
export class Assets {
  constructor(onProgress = () => {}) {
    this.gltf = new GLTFLoader();
    this.tex = new TextureLoader();
    this.done = 0;
    this.total = 0;
    this.onProgress = onProgress;
  }

  async track(promise) {
    this.total++;
    const v = await promise;
    this.done++;
    this.onProgress(this.done / this.total);
    return v;
  }

  model(name) {
    return this.track(this.gltf.loadAsync(new URL(`models/${name}.glb`, base).href));
  }

  json(path) {
    return this.track(fetch(new URL(path, base)).then((r) => {
      if (!r.ok) throw new Error(`${path}: ${r.status}`);
      return r.json();
    }));
  }

  async texture(path, { color = false, repeat = false, anisotropy = 4 } = {}) {
    const t = await this.track(this.tex.loadAsync(new URL(path, base).href));
    if (color) t.colorSpace = SRGBColorSpace;
    if (repeat) t.wrapS = t.wrapT = RepeatWrapping;
    t.anisotropy = anisotropy;
    return t;
  }

  async image(path) {
    return this.track(new Promise((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = () => reject(new Error(path));
      im.src = new URL(path, base).href;
    }));
  }
}

export const blankTexture = () => new Texture();
