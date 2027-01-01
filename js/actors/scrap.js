import { Quaternion, Vector3 } from '../../vendor/three/three.module.min.js';
import { WATER } from '../world/layout.js';
import { Wreck } from './wreck.js';

const PAIRS = 12;
const SMOULDER = 6;
const q = new Quaternion();
const p = new Vector3();
const s = new Vector3();
const air = new Vector3();

/** What is left of broken drones: a body and an umbrella each, lying where they came to rest until twelve newer ones need the room. */
export class Scrap {
  constructor(stage) {
    this.stage = stage;
    this.pairs = [];
    this.next = 0;
  }

  piece(name, shape, how) {
    const mesh = this.stage.mesh(name);
    mesh.visible = false;
    return { mesh, wreck: new Wreck(shape, how), wet: false, size: 1 };
  }

  /** A drone comes apart: where its two halves were, how fast they flew, and which way the blow went. */
  drop(drone, dir, force) {
    if (this.pairs.length < PAIRS) {
      this.pairs.push({
        body: this.piece('drone', 'body', { bounce: 0.46, grip: 0.45 }),
        canopy: this.piece('drone_canopy', 'canopy', { bounce: 0.2, grip: 0.6, sail: 1.5 }),
      });
    }
    const pair = this.pairs[this.next % this.pairs.length];
    this.next = (this.next + 1) % PAIRS;
    const vel = drone.vel.clone().multiplyScalar(0.5).addScaledVector(dir, force);
    vel.y += 2.2;
    const spin = new Vector3(dir.z, (Math.random() - 0.5) * 0.8, -dir.x).multiplyScalar(2.2 + force * 0.75);
    spin.x += (Math.random() - 0.5) * 2;
    spin.z += (Math.random() - 0.5) * 2;
    drone.root.updateMatrixWorld(true);
    drone.body.matrixWorld.decompose(p, q, s);
    this.let(pair.body, vel, spin);
    drone.canopy.matrixWorld.decompose(p, q, s);
    vel.multiplyScalar(0.55).y += 2.6;
    this.let(pair.canopy, vel, spin.multiplyScalar(-0.4));
    pair.canopy.size = Math.min(s.x, 1);
  }

  let(part, vel, spin) {
    part.wreck.drop(p, q, vel, spin);
    part.wet = false;
    part.size = 1;
    part.mesh.visible = true;
  }

  clear() {
    for (const { body, canopy } of this.pairs) for (const part of [body, canopy]) { part.wreck.live = false; part.mesh.visible = false; }
  }

  update(dt, w) {
    const { hero } = w;
    const shove = w.afoot === false ? null : { x: hero.pos.x, y: hero.pos.y, z: hero.pos.z, r: 0.3, h: 1.85 };
    for (const { body, canopy } of this.pairs) {
      this.run(dt, body, shove, w, 1);
      this.run(dt, canopy, shove, w, 0.35);
      if (body.wreck.live && body.wreck.age < SMOULDER) this.smoulder(dt, body.wreck, w.fx);
    }
  }

  run(dt, part, shove, w, weight) {
    const { wreck, mesh } = part;
    if (!wreck.live) return;
    const knock = wreck.step(dt, w.solids, shove, wreck.sail && w.wind ? w.wind.at(wreck.pos, air) : null);
    part.size = Math.min(1, part.size + dt * 6);
    mesh.position.copy(wreck.pos);
    mesh.quaternion.copy(wreck.quat);
    mesh.scale.set(part.size, 1, part.size);
    if (knock > 1.1) {
      w.sound.play('wreck', wreck.pos, Math.min(1, knock / 8) * weight);
      if (weight === 1) w.fx.sparks(wreck.pos, 4 + Math.min(20, knock * 3), 0xffb060, { speed: 1.6 + knock * 0.5 });
      if (knock > 2) w.splash?.(wreck.pos.x, wreck.pos.y - 0.25, wreck.pos.z, knock * 2 * weight);
    }
    if (wreck.pos.y > WATER) return;
    if (!part.wet) {
      part.wet = true;
      w.sound.play('plunge', wreck.pos);
      w.splash?.(wreck.pos.x, WATER, wreck.pos.z, 26 * weight);
    }
    for (const n of wreck.nodes) n.q.lerp(n.p, 1 - Math.exp(-3 * dt));
    if (wreck.pos.y < WATER - 1.4) { wreck.live = false; mesh.visible = false; }
  }

  smoulder(dt, wreck, fx) {
    const left = 1 - wreck.age / SMOULDER;
    const { x, y, z } = wreck.pos;
    if (Math.random() < dt * 9 * left) fx.smoke(wreck.pos, 1, { size: 0.14, grow: 0.7, life: 1.4, rise: 1, solid: 0.45 * left, color: 0x8a869a });
    if (Math.random() < dt * 3 * left) fx.sparks(wreck.pos, 5, 0x9fd8ff, { speed: 2.4, life: 0.4 });
    if (wreck.age < 2.6 && Math.sin(wreck.age * 47) + Math.sin(wreck.age * 31) > wreck.age - 0.6) fx.glow(x, y, z, 0.34, 0xff3b20, 0.9 * left);
  }

  shade(shadows, solids) {
    for (const { body, canopy } of this.pairs) {
      for (const [part, r] of [[body, 0.42], [canopy, 0.85]]) {
        if (!part.wreck.live || part.wet) continue;
        const { x, y, z } = part.wreck.pos;
        const floor = solids.floor(x, z, y + 0.2, 0.2);
        if (Number.isFinite(floor)) shadows.add(x, floor, z, r, r, 0, 0.62 * Math.max(0, 1 - (y - floor) / 5));
      }
    }
  }
}
