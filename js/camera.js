import { PerspectiveCamera, Vector3 } from '../vendor/three/three.module.min.js';
import { clamp, damp, dampAngle, lerp } from './core/mathx.js';

const PRESETS = {
  walk: { dist: 3.5, side: 0.5, rise: 1.62, fov: 58 },
  aim: { dist: 1.95, side: 0.58, rise: 1.66, fov: 46 },
  fight: { dist: 4.3, side: 0.35, rise: 1.7, fov: 62 },
  swing: { dist: 5.4, side: 0.2, rise: 1.75, fov: 67 },
  ship: { dist: 10.5, side: 0, rise: 2.6, fov: 64 },
};

/** Room around the eye, so that the near plane never cuts a surface open. */
const LENS = 0.2;
/** Nobody is followed into the canal. */
const LOWEST = -0.3;
/** Further aside than this the string gets shorter instead. */
const ASIDE = 0.42;

/** Third-person camera on a string: walls shorten the string, posts and counters nudge the eye aside, the street carries it when it looks up. */
export class Rig {
  constructor(solids) {
    this.camera = new PerspectiveCamera(58, 16 / 9, 0.12, 900);
    this.solids = solids;
    this.yaw = Math.PI;
    this.pitch = -0.06;
    this.focus = new Vector3();
    this.nudge = new Vector3();
    this.at = { ...PRESETS.walk };
    this.reach = PRESETS.walk.dist;
    this.shake = 0;
    this.mode = 'walk';
    this.shot = null;
    this.t = 0;
  }

  aspect(a) {
    this.camera.aspect = a;
    this.camera.updateProjectionMatrix();
  }

  dir(out = new Vector3()) {
    const c = Math.cos(this.pitch);
    return out.set(Math.sin(this.yaw) * c, Math.sin(this.pitch), Math.cos(this.yaw) * c);
  }

  turn(dx, dy, sensitivity) {
    this.yaw -= dx * 0.0022 * sensitivity;
    this.pitch = clamp(this.pitch - dy * 0.0019 * sensitivity, -1.15, 0.95);
  }

  snap(target) {
    this.focus.copy(target);
    this.reach = this.at.dist;
    this.nudge.set(0, 0, 0);
  }

  /** Hold a fixed framing: {eye, look, fov, ease, drift}. */
  play(shot) {
    this.shot = shot ? { ease: 2.4, fov: 50, drift: 0, ...shot, eye: shot.eye.clone(), look: shot.look.clone() } : null;
    if (shot?.cut) {
      this.camera.position.copy(shot.eye);
      this.seen = shot.look.clone();
    }
  }

  update(dt, target, mode, reduced) {
    this.t += dt;
    const cam = this.camera;
    const want = PRESETS[mode] || PRESETS.walk;
    const k = mode === 'aim' ? 13 : 7;
    for (const key of ['dist', 'side', 'rise', 'fov']) this.at[key] = damp(this.at[key], want[key], k, dt);
    if (this.shot) {
      const s = this.shot;
      this.seen ??= this.lookPoint();
      const e = 1 - Math.exp(-s.ease * dt);
      const sway = reduced ? 0 : s.drift;
      const eye = s.eye.clone();
      eye.x += Math.sin(this.t * 0.31) * sway;
      eye.y += Math.sin(this.t * 0.23) * sway * 0.5;
      cam.position.lerp(eye, e);
      this.seen.lerp(s.look, e);
      cam.lookAt(this.seen);
      this.fov(damp(cam.fov, s.fov, s.ease, dt));
      return;
    }
    this.seen = null;
    if (this.focus.distanceTo(target) > 4) this.snap(target);
    this.focus.x = damp(this.focus.x, target.x, 22, dt);
    this.focus.z = damp(this.focus.z, target.z, 22, dt);
    this.focus.y = damp(this.focus.y, Math.max(target.y, LOWEST), 9, dt);
    const d = this.dir();
    const head = this.focus.clone();
    head.y += this.at.rise;
    const right = new Vector3(-Math.cos(this.yaw), 0, Math.sin(this.yaw));
    const pad = mode === 'ship' ? 0.6 : 0.24;
    const side = this.solids.ray(head, { x: right.x, y: 0, z: right.z }, this.at.side + 0.05, pad, false);
    head.addScaledVector(right, Math.min(side, this.at.side));
    const way = head.clone().addScaledVector(d, -this.at.dist);
    way.y = Math.max(way.y, this.floorAt(way, head.y) + 0.3);
    way.sub(head);
    const long = way.length();
    way.divideScalar(long);
    const free = this.solids.ray(head, way, long, pad, false);
    this.reach = free < this.reach ? Math.max(free, 0.06) : damp(this.reach, free, 5, dt);
    this.stand(head, way, dt);
    if (this.shake > 0.001 && !reduced) {
      const a = this.shake * this.shake * 0.22;
      cam.position.x += Math.sin(this.t * 71) * a;
      cam.position.y += Math.sin(this.t * 83 + 2) * a;
    }
    this.shake = damp(this.shake, 0, 5, dt);
    cam.lookAt(d.multiplyScalar(30).add(cam.position));
    this.fov(lerp(cam.fov, this.at.fov, 1));
  }

  /** Put the eye at the end of the string, clear of everything that can be seen. */
  stand(head, way, dt) {
    const eye = this.camera.position;
    const end = new Vector3();
    this.nudge.multiplyScalar(Math.exp(-9 * dt));
    for (let i = 0; i < 16; i++) {
      end.copy(head).addScaledVector(way, this.reach);
      eye.copy(end).add(this.nudge);
      this.solids.pushSphere(eye, LENS);
      if (eye.distanceTo(end) > ASIDE) {
        eye.copy(end);
        this.solids.pushSphere(eye, LENS);
      }
      if (eye.distanceTo(end) <= ASIDE && !this.solids.inside(eye.x, eye.y, eye.z, 0.06)) break;
      this.reach *= 0.86;
      this.nudge.set(0, 0, 0);
    }
    this.nudge.copy(eye).sub(end);
  }

  floorAt(p, from) {
    const f = this.solids.floor(p.x, p.z, from, 0);
    return Number.isFinite(f) ? f : 0;
  }

  lookPoint() {
    return this.camera.position.clone().add(new Vector3(0, 0, -6).applyQuaternion(this.camera.quaternion));
  }

  fov(v) {
    const wide = this.camera.aspect < 1 ? 1.22 : 1;
    if (Math.abs(this.camera.fov - v * wide) < 0.01) return;
    this.camera.fov = v * wide;
    this.camera.updateProjectionMatrix();
  }

  followYaw(yaw, rate, dt) {
    this.yaw = dampAngle(this.yaw, yaw, rate, dt);
  }
}
