import { Group, MeshStandardMaterial, Mesh, Vector3 } from '../../vendor/three/three.module.min.js';
import { clamp, damp } from '../core/mathx.js';
import { inhabit } from '../render/materials.js';
import { KNOT } from '../world/fabric.js';
import { kitGeometry } from '../world/props.js';
import { gaps } from '../world/solidify.js';
import { CALM } from '../world/wind.js';
import { Hull } from './hull.js';

const { PI } = Math;
export const DOCKED = { x: 68, y: -0.12, z: -30.3, yaw: -PI / 2 };
export const LANDED = { x: 20.5, y: 0.21, z: -76, yaw: -2.2 };
/** Beside the landed boat, with the tower in front. */
export const ASHORE = { x: 15.4, z: -73, yaw: -2.41 };
const n = new Vector3();
const air = new Vector3();
const IDLE = { gas: 0, fast: false, climb: 0, yaw: null, at: null };

/** The long-tail boat that learned to fly: what Hull works out, made of teak and brass. */
export class Ship {
  constructor(stage, things, fx, solids, wind = CALM) {
    this.wind = wind;
    this.fx = fx;
    this.solids = solids;
    this.root = new Group();
    this.frame = new Group();
    this.root.add(this.frame);
    stage.root.add(this.root);
    stage.mesh('ship', this.frame);
    this.ribbon = stage.mesh('ribbon', this.frame);
    this.ribbon.position.set(...KNOT);
    this.blow = { x: 0, z: 0, vx: 0, vz: 0 };
    this.fan = stage.mesh('ship_fan', this.frame);
    this.fan.position.set(...things.ship.marks.fan);
    const glass = inhabit(new MeshStandardMaterial({ color: 0x9fd0dc, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.28, depthWrite: false }), { rim: 0.8, key: 'glass' });
    this.glass = new Mesh(kitGeometry(things.ship_glass), glass);
    this.frame.add(this.glass);
    this.marks = things.ship.marks;
    this.seat = new Group();
    this.seat.position.set(0, this.marks.seat[1] - 0.47, this.marks.seat[2]);
    this.frame.add(this.seat);
    this.pos = this.root.position;
    this.hull = new Hull(this.pos);
    this.hull.vel = new Vector3();
    this.last = new Vector3();
    this.wheel = 0;
    this.t = 0;
    const shape = gaps('ship', things.ship, true, true);
    this.berths = [DOCKED, LANDED].map((spot) => {
      const c = Math.cos(spot.yaw);
      const s = Math.sin(spot.yaw);
      const boxes = shape.map((b) => {
        const X = [b[0] * c + b[4] * s, b[1] * c + b[5] * s];
        const Z = [-b[0] * s + b[4] * c, -b[1] * s + b[5] * c];
        return solids.insert({ x0: spot.x + Math.min(...X), x1: spot.x + Math.max(...X), y0: spot.y + b[2], y1: spot.y + b[3], z0: spot.z + Math.min(...Z), z1: spot.z + Math.max(...Z), thin: true, fine: true, off: true });
      });
      return { spot, boxes };
    });
    this.park(DOCKED);
  }

  get vel() { return this.hull.vel; }

  get yaw() { return this.hull.yaw; }

  get speed() { return this.hull.speed; }

  /** Tie up: the boat rests, and is as solid as it looks. */
  park(spot) {
    this.hull.set(spot.x, spot.y, spot.z, spot.yaw);
    this.last.copy(this.pos);
    this.manned = false;
    this.power = 0;
    this.home = spot;
    this.moor(spot);
  }

  man() {
    this.manned = true;
    this.moor(null);
  }

  moor(spot) {
    for (const b of this.berths) for (const q of b.boxes) q.off = b.spot !== spot;
  }

  /** wish: {gas, lift, fast} each -1..1; look: camera {yaw, pitch}; others: cabs in the way. Returns the contact of this step, or null. */
  fly(dt, wish, look, others) {
    this.last.copy(this.pos);
    const { hull } = this;
    const climb = clamp(wish.lift * 7.5 + Math.sin(clamp(look.pitch + 0.1, -0.7, 0.7)) * Math.max(0, hull.speed) * 0.85, -11, 11);
    const hit = hull.step(dt, { gas: wish.gas, fast: wish.fast, climb, yaw: look.yaw, at: null }, this.solids, others);
    this.power = damp(this.power, clamp(0.3 + Math.abs(hull.power) * (wish.fast ? 0.7 : 0.5) + Math.abs(wish.lift) * 0.12), 4, dt);
    return hit;
  }

  /** Ease to a landing spot; true when it is down. */
  settle(dt, spot) {
    this.last.copy(this.pos);
    const { hull } = this;
    const far = Math.hypot(spot.x - this.pos.x, spot.z - this.pos.z);
    const up = far > 6 ? Math.max(3.2, Math.min(this.pos.y, 6)) : spot.y + far * 0.5;
    hull.step(dt, { ...IDLE, yaw: far < 5 ? spot.yaw : Math.atan2(spot.x - this.pos.x, spot.z - this.pos.z), at: { x: spot.x, y: up, z: spot.z }, air: clamp((far - 0.4) / 3) }, this.solids);
    this.power = damp(this.power, 0.25, 1.5, dt);
    return far < 0.35 && this.pos.y - spot.y < 0.2 && Math.hypot(hull.vel.x, hull.vel.z) < 0.5;
  }

  /** The ribbons on the prow hang from their knot and trail in the air the boat moves through. */
  stream(dt) {
    const { blow, hull, ribbon } = this;
    this.wind.at(this.pos, air).sub(hull.vel);
    const s = Math.sin(hull.yaw);
    const c = Math.cos(hull.yaw);
    const along = air.x * s + air.z * c;
    const across = air.x * c - air.z * s;
    const fast = Math.min(1, Math.hypot(along, across) / 16);
    const flap = Math.sin(this.t * 17) * 0.1 + Math.sin(this.t * 26 + 1) * 0.06;
    const h = Math.min(dt, 1 / 30);
    blow.vx += (((clamp(-along * 0.075, -0.5, 1.15) + flap * fast) - hull.pitch - blow.x) * 46 - blow.vx * 5) * h;
    blow.vz += (((clamp(across * 0.07, -0.8, 0.8) + flap * 0.8 * fast) - hull.roll - blow.z) * 46 - blow.vz * 5) * h;
    blow.x += blow.vx * h;
    blow.z += blow.vz * h;
    ribbon.rotation.set(blow.x, 0, blow.z);
  }

  animate(dt, eye) {
    this.t += dt;
    const { hull, frame, root } = this;
    if (!this.manned) {
      this.pos.y = this.home.y + Math.sin(this.t * 1.1) * 0.045;
      hull.roll = damp(hull.roll, Math.sin(this.t * 0.9) * 0.02, 3, dt);
      hull.pitch = damp(hull.pitch, Math.sin(this.t * 1.3) * 0.01, 3, dt);
      this.power = damp(this.power, 0, 1.2, dt);
    }
    root.rotation.y = hull.yaw;
    const live = this.manned ? 1 : 0;
    frame.rotation.set(hull.pitch + Math.sin(this.t * 1.7) * 0.007 * live, 0, hull.roll + Math.sin(this.t * 1.2) * 0.012 * live);
    this.fan.rotation.z -= dt * (2 + this.power * 46);
    this.stream(dt);
    if (Math.hypot(this.pos.x - eye.x, this.pos.z - eye.z) > 90) return;
    root.updateMatrixWorld(true);
    const lamp = n.set(...this.marks.lamp).applyMatrix4(frame.matrixWorld);
    this.fx.glow(lamp.x, lamp.y, lamp.z, 0.9, 0xffb347, 0.55);
    if (this.power < 0.02) return;
    for (const k of ['jet_l', 'jet_r']) {
      const j = n.set(...this.marks[k]).applyMatrix4(frame.matrixWorld);
      this.fx.glow(j.x, j.y, j.z, 0.35 + this.power * 0.7, 0xff9a40, 0.5 + this.power * 1.5);
      if (Math.random() < this.power * dt * 60) {
        this.fx.emit(0, j.x, j.y, j.z, hull.vel.x * 0.5 - Math.sin(hull.yaw) * 4 + (Math.random() - 0.5), hull.vel.y * 0.5 - 1.2, hull.vel.z * 0.5 - Math.cos(hull.yaw) * 4 + (Math.random() - 0.5), 0.35, 0.2, { color: 0xff8a3a, gain: 1.5, drag: 2 });
      }
    }
  }
}
