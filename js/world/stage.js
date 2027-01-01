import { Group, Mesh } from '../../vendor/three/three.module.min.js';
import { PLACES, RINGS } from '../story/missions.js';
import { damp } from '../core/mathx.js';
import { KERB, TOWER } from './layout.js';
import { kitGeometry } from './props.js';

const { PI } = Math;
export const CART = { x: -11.6, z: 36.4, yaw: PI / 2 };
export const NUAN = { x: -11.7, z: 34.1, yaw: 0.25 };
const FLAT = Math.cos(PI / 8);
const STEPS = [[11, 0.64], [11.8, 0.48], [12.6, 0.32], [13.4, 0.16]];

/** Height of the tower's eight-sided steps above the plaza. */
const stair = (x, z) => {
  const a = Math.abs(x - TOWER.x);
  const b = Math.abs(z - TOWER.z);
  const d = Math.max(a, b, (a + b) * Math.SQRT1_2);
  for (const [r, h] of STEPS) if (d <= r * FLAT) return KERB + h;
  return KERB;
};
export const DECK = KERB + STEPS[0][1];

/** Everything the story needs, set down before the light of the city is baked. */
export function dress(city) {
  city.place('cart', CART.x, KERB, CART.z, CART.yaw);
  city.sign('noodle', CART.x + 0.51, KERB + 0.76, CART.z + 0.05, 1.42, 0.2, PI / 2, { gain: 1.1, power: 0, depth: 0.02, box: false });
  city.light(CART.x + 0.4, 2.3, CART.z, 15, 8, 3, 7);
  for (const [x, z] of [[-13.6, 31.7], [-9.5, 39.1]]) {
    city.place('table', x, KERB, z, 0);
    for (const [u, v] of [[-0.75, 0.05], [0.75, -0.05], [0.25, 0.62], [-0.3, -0.62]]) city.place('stool', x + u, KERB, z + v, u * 3);
  }
  city.place('stool', -9.9, KERB, 37.4, 1.4);

  city.place('crates', PLACES.market.x - 0.3, KERB, PLACES.market.z, 0);
  city.place('crates', PLACES.alley.x - 0.35, KERB, PLACES.alley.z, 0.02);
  for (const p of ['market', 'shrine', 'alley']) city.light(PLACES[p].x, 1.9, PLACES[p].z, 1.6, 6.4, 6.8, 4.5);

  city.place('tower', TOWER.x, KERB, TOWER.z, 0);
  const R = 13.4 * FLAT;
  city.solid(TOWER.x - R, TOWER.x + R, -1, KERB + 0.64, TOWER.z - R, TOWER.z + R, { walk: true, slope: stair });
  for (const [name, p] of [['breaker', PLACES.breaker], ['altar', PLACES.altar]]) city.place(name, p.x, DECK, TOWER.z + 9.2, 0);
  city.light(-2.6, 2.6, TOWER.z + 10.6, 3, 11, 12, 6);
  city.light(2.6, 2.6, TOWER.z + 10.6, 13, 7, 2, 6);
  for (const x of [62.9, 73.1]) city.place('bollard', x, KERB, -27.7);
}

/** The parts of the stage that move: clock hands, gears, relay rings, the lever. */
export class Stage {
  constructor(city, things, fx) {
    this.root = new Group();
    this.fx = fx;
    const mat = city.mat.kit;
    const geo = {};
    const mesh = (name, parent = this.root) => {
      geo[name] ??= kitGeometry(things[name]);
      const m = new Mesh(geo[name], mat);
      m.layers.enable(1);
      parent.add(m);
      return m;
    };
    this.mesh = mesh;

    this.clock = (5 + 59 / 60) * 60;
    this.running = false;
    this.hands = [];
    for (let i = 0; i < 4; i++) {
      const face = new Group();
      face.position.set(TOWER.x, KERB, TOWER.z);
      face.rotation.y = i * PI / 2;
      const hour = mesh('hand_hour', face);
      const minute = mesh('hand_minute', face);
      hour.position.set(0, 29.05, 4.42);
      minute.position.set(0, 29.05, 4.46);
      this.root.add(face);
      this.hands.push([hour, minute]);
    }
    this.turnHands();

    this.gears = ['market', 'shrine', 'alley'].map((id) => {
      const m = mesh('memory');
      m.scale.setScalar(0.62);
      m.position.set(PLACES[id].x, PLACES[id].y, PLACES[id].z);
      m.visible = false;
      return { id, m, home: m.position.clone() };
    });
    this.slots = things.altar.marks;
    this.offered = 0;

    this.rings = RINGS.map((r) => {
      const m = mesh('relay');
      m.position.set(r.x, r.y, r.z);
      m.rotation.y = r.yaw;
      return m;
    });
    this.current = -1;

    this.arm = mesh('breaker_arm');
    this.arm.position.set(PLACES.breaker.x, DECK + 0.88, TOWER.z + 9.45);
    this.pull = 0;
    this.pulled = 0;
    this.t = 0;
  }

  turnHands() {
    const m = this.clock;
    for (const [hour, minute] of this.hands) {
      hour.rotation.z = -(m / 720) * 2 * PI;
      minute.rotation.z = -((m % 60) / 60) * 2 * PI;
    }
  }

  /** Gears wait at their hiding places, ride along unseen, then sit in the altar. */
  showGears(got, mode) {
    this.gears.forEach((g, i) => {
      if (mode === 'altar') {
        const s = this.slots[`slot${i}`];
        g.m.visible = true;
        g.m.position.set(PLACES.altar.x + s[0], DECK + s[1] + 0.1, TOWER.z + 9.2 + s[2]);
        g.m.rotation.set(PI / 2, 0, 0);
        g.m.scale.setScalar(0.5);
      } else {
        g.m.visible = mode === 'hidden' && !got.includes(g.id);
        g.m.position.copy(g.home);
        g.m.scale.setScalar(0.62);
        g.m.rotation.x = 0;
      }
    });
    this.gearMode = mode;
  }

  update(dt, eye) {
    this.t += dt;
    const { fx, t } = this;
    if (this.running) {
      this.clock += dt * 0.5;
      this.turnHands();
    }
    for (const g of this.gears) {
      if (!g.m.visible) continue;
      if (this.gearMode === 'hidden') {
        g.m.rotation.y = t * 0.9;
        g.m.position.y = g.home.y + Math.sin(t * 1.7) * 0.05;
        const pulse = 0.75 + 0.25 * Math.sin(t * 3);
        fx.glow(g.home.x, g.m.position.y, g.home.z, 0.9, 0x5fe3e8, 0.5 * pulse);
        fx.glow(g.home.x, g.m.position.y, g.home.z, 0.16, 0xc8ffff, 1.4 * pulse);
      } else fx.glow(g.m.position.x, g.m.position.y + 0.1, g.m.position.z, 0.5, 0x5fe3e8, 0.9);
    }
    this.pull = damp(this.pull, this.pulled, 7, dt);
    this.arm.rotation.x = this.pull * 1.35;
    RINGS.forEach((r, i) => {
      const far = Math.hypot(r.x - eye.x, r.z - eye.z);
      if (this.current < 0 && far > 60) return;
      const next = i === this.current;
      const done = this.current >= 0 && i < this.current;
      const color = next ? 0xffb347 : done ? 0x6bff9a : 0x5fe3e8;
      const n = next ? 16 : 8;
      const beat = next ? 0.8 + 0.4 * Math.sin(t * 6) : 0.4;
      const cx = Math.cos(r.yaw);
      const sx = Math.sin(r.yaw);
      for (let k = 0; k < n; k++) {
        const a = (k / n) * 2 * PI + (next ? t * 0.7 : 0);
        const u = Math.cos(a) * 5.75;
        fx.glow(r.x + u * cx, r.y + Math.sin(a) * 5.75, r.z - u * sx, next ? 0.8 : 0.42, color, beat);
      }
    });
  }
}
