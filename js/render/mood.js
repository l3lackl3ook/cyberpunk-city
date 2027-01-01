import { Color, Vector3 } from '../../vendor/three/three.module.min.js';
import { U } from './materials.js';

const c = (hex, k = 1) => new Color(hex).multiplyScalar(k);
const base = { fog: 0.0125, neon: 1, dawn: 0, dir: new Vector3(0.35, 0.86, 0.37).normalize(), exposure: 1.15, bloom: 0.55, haze: 1, vignette: 0.42 };

/** The four skies the story can stand under. */
const MOODS = {
  night: { ...base, low: c(0x2a4a6a), high: c(0x2b2458), sky: c(0x6f7fc4), ground: c(0x1c2036), key: c(0x8ea4e6) },
  chase: { ...base, low: c(0x24506e), high: c(0x3a2050), sky: c(0x6a78c0), ground: c(0x1c2036), key: c(0x93a0e0), fog: 0.0105 },
  first: { ...base, low: c(0xffc48c, 1.15), high: c(0x7ea6d4, 0.85), sky: c(0xa9bfe4, 1.05), ground: c(0x6a5a54, 0.8), key: c(0xffd9a8, 1.15), dir: new Vector3(0.16, 0.34, -1).normalize(), fog: 0.0095, neon: 0.06, dawn: 1, exposure: 1.02, bloom: 0.42, haze: 0.4, vignette: 0.26 },
  second: { ...base, low: c(0xff9a78, 1.15), high: c(0xa0709c, 0.85), sky: c(0xd8a8c8, 1.0), ground: c(0x74505a, 0.8), key: c(0xffb088, 1.2), dir: new Vector3(0.16, 0.34, -1).normalize(), fog: 0.0105, neon: 0.85, dawn: 0.9, exposure: 1.02, bloom: 0.55, haze: 0.65, vignette: 0.28 },
};
const HUES = [['uHazeLow', 'low'], ['uHazeHigh', 'high'], ['uSkyLight', 'sky'], ['uGroundLight', 'ground'], ['uKeyLight', 'key']];
const NUMS = [['uFogDensity', 'fog'], ['uNeon', 'neon'], ['uDawn', 'dawn']];
const LOOK = [['uExposure', 'exposure'], ['uBloom', 'bloom'], ['uHaze', 'haze'], ['uVignette', 'vignette']];

/** Carries the light of the whole city from one sky to another. */
export class Mood {
  constructor(look) {
    this.look = look;
    this.name = 'night';
    this.t = 1;
    this.span = 1;
    this.set('night');
  }

  read() {
    const m = { dir: U.uKeyDir.value.clone() };
    for (const [u, k] of HUES) m[k] = U[u].value.clone();
    for (const [u, k] of NUMS) m[k] = U[u].value;
    for (const [u, k] of LOOK) m[k] = this.look[u].value;
    return m;
  }

  go(name, seconds) {
    if (name === this.name && this.t >= 1) return;
    this.from = this.read();
    this.name = name;
    this.span = seconds;
    this.t = 0;
  }

  set(name) {
    this.name = name;
    this.from = this.read();
    this.t = 1;
    this.apply(1);
  }

  update(dt) {
    if (this.t >= 1) return;
    this.t = Math.min(1, this.t + dt / this.span);
    this.apply(this.t * this.t * (3 - 2 * this.t));
  }

  apply(k) {
    const a = this.from;
    const b = MOODS[this.name];
    for (const [u, n] of HUES) U[u].value.lerpColors(a[n], b[n], k);
    for (const [u, n] of NUMS) U[u].value = a[n] + (b[n] - a[n]) * k;
    for (const [u, n] of LOOK) this.look[u].value = a[n] + (b[n] - a[n]) * k;
    U.uKeyDir.value.lerpVectors(a.dir, b.dir, k).normalize();
  }
}
