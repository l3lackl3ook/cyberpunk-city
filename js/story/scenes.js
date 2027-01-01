import { Vector3 } from '../../vendor/three/three.module.min.js';
import { DECK } from '../world/stage.js';
import { TOWER } from '../world/layout.js';
import { ENDINGS, TALKS, memory } from './script.js';

const { PI } = Math;
const at = (x, y, z) => new Vector3(x, y, z);
const shot = (eye, look, fov = 42, more = {}) => ({ eye: at(...eye), look: at(...look), fov, drift: 0.05, cut: true, ...more });

/** Where Kram stands when a scene needs him on his mark. */
const MARK = {
  cart: { x: -10.0, z: 34.9, yaw: -2.01 },
  tower: { x: 0, z: -80.6, yaw: PI },
  lever: { x: -2.6, z: -85.72, yaw: PI },
  altar: { x: 2.6, z: -85.72, yaw: PI },
  dawn: { x: -1.2, z: -76, yaw: PI },
};

const CARTSIDE = {
  nuan: shot([-8.87, 1.5, 34.5], [-11.87, 1.16, 34.4], 34),
  kram: shot([-11.45, 1.6, 33.3], [-9.95, 1.52, 34.9], 36),
  fueang: shot([-11.05, 1.36, 33.85], [-9.95, 1.34, 34.9], 32),
};
const WAKE = [
  shot([-3.1, 1.15, 86.6], [-3.2, 8.2, 40], 50, { drift: 0.16 }),
  shot([-4.55, 1.62, 77.75], [-6.35, 1.62, 80.5], 34),
  shot([-5.1, 1.18, 78.6], [-6.3, 1.4, 80.5], 32),
  shot([-4.55, 1.62, 77.75], [-6.35, 1.62, 80.5], 34),
];
const TOWERSIDE = {
  mekha: shot([2.1, 1.1, -74.6], [0, 6.6, -88], 54, { drift: 0.12 }),
  fueang: shot([-2.0, 1.5, -83.2], [0.05, 1.62, -80.6], 36),
  kram: shot([-2.0, 1.5, -83.2], [0.05, 1.62, -80.6], 36),
};

const speaker = (g, shots) => (who, i) => {
  const s = Array.isArray(shots) ? shots[i] : shots?.[who];
  if (s && s !== g.lastShot) g.rig.play(s);
  g.lastShot = s;
  g.nuan.mood = who === 'nuan' ? 'talk' : 'idle';
  if (who === 'kram') g.hero.play('talk');
  else g.hero.stop('talk');
};

const talk = async (g, f, lines, shots) => {
  g.lastShot = null;
  await f.say(lines, speaker(g, shots));
  g.hero.stop('talk');
  g.nuan.mood = 'work';
};

const stand = (g, mark) => {
  g.hero.place(mark.x, g.floorAt(mark.x, mark.z, mark.y ?? 1.2), mark.z, mark.yaw);
  g.hero.stop();
};

export const SCENES = {
  async wake(g, f) {
    g.fade(1, 0);
    stand(g, { x: -6.3, z: 80.5, yaw: PI + 0.25 });
    g.rig.play(WAKE[0]);
    g.fade(0, 1.4);
    await f.wait(1.8);
    await talk(g, f, TALKS.wake, WAKE);
  },

  async nuan1(g, f) {
    await f.cover(() => { stand(g, MARK.cart); g.rig.play(CARTSIDE.nuan); });
    await talk(g, f, TALKS.nuan1, CARTSIDE);
  },

  async nuan2(g, f) {
    await f.cover(() => { stand(g, MARK.cart); g.rig.play(CARTSIDE.nuan); });
    await talk(g, f, TALKS.nuan2, CARTSIDE);
  },

  async after(g, f) {
    await f.cover(() => { g.weapons.draw('none'); stand(g, MARK.cart); g.rig.play(CARTSIDE.nuan); });
    await talk(g, f, TALKS.after, CARTSIDE);
  },

  async chat(g, f, lines) {
    await f.cover(() => { stand(g, MARK.cart); g.rig.play(CARTSIDE.nuan); });
    await talk(g, f, lines, CARTSIDE);
  },

  /** A gear remembers: she stands in the rain where the street has room for her. */
  async memory(g, f, place, nth) {
    const { hero, mekha, fx, sound } = g;
    const gear = g.stage.gears.find((q) => q.id === place);
    hero.yaw = Math.atan2(gear.home.x - hero.pos.x, gear.home.z - hero.pos.z);
    hero.play('pickup');
    await f.wait(0.75);
    sound.play('gear', gear.home);
    fx.flash(gear.home, 1.2, 0x5fe3e8, 5, 0.5);
    fx.sparks(gear.home, 26, 0x9ff4ff, { speed: 3.4, life: 0.9 });
    fx.light(gear.home, 0x5fe3e8, 5, 9, 2.4);
    gear.m.visible = false;
    await f.wait(0.8);
    const way = g.clearWay(hero.pos, 4.2);
    const side = { x: -Math.cos(way), z: Math.sin(way) };
    const ghost = at(hero.pos.x + Math.sin(way) * 3.1, hero.pos.y, hero.pos.z + Math.cos(way) * 3.1);
    const behind = g.frame(at(ghost.x, hero.pos.y + 1.42, ghost.z), at(hero.pos.x - Math.sin(way) * 1.7 + side.x * 0.85, hero.pos.y + 1.8, hero.pos.z - Math.cos(way) * 1.7 + side.z * 0.85), 44);
    const facing = g.frame(at(hero.pos.x, hero.pos.y + 1.55, hero.pos.z), at(hero.pos.x + Math.sin(way) * 2.3 + side.x * 0.9, hero.pos.y + 1.6, hero.pos.z + Math.cos(way) * 2.3 + side.z * 0.9), 36);
    await f.cover(() => {
      hero.place(hero.pos.x, hero.pos.y, hero.pos.z, way);
      hero.stop();
      mekha.appear(ghost.x, ghost.y + 0.12, ghost.z, way + PI, 1);
      g.rig.play(behind);
    }, 0.18);
    await talk(g, f, memory(place, nth), { mekha: behind, kram: facing, fueang: facing });
    mekha.hide();
  },

  async watchers(g, f) {
    g.rig.play(shot([-4.6, 1.3, 41.5], [-3.4, 8.6, 32], 58, { ease: 2 }));
    g.startWave();
    await f.wait(2.4);
  },

  async tower(g, f) {
    await f.cover(() => {
      stand(g, MARK.tower);
      g.mekha.appear(0, 3.0, -87.4, 0, 3.3);
      g.rig.play(TOWERSIDE.mekha);
    });
    await f.wait(1.2);
    await talk(g, f, TALKS.tower, TOWERSIDE);
  },

  async endA(g, f) {
    const { hero, stage, fx, sound, mood, weather, mekha, crowd } = g;
    await f.cover(() => { stand(g, MARK.lever); g.rig.play(shot([-0.35, 2.35, -84.1], [-2.6, 1.75, -86.4], 44)); });
    hero.play('work');
    await f.wait(0.9);
    stage.pulled = 1;
    const p = at(-2.6, DECK + 1.1, TOWER.z + 9.8);
    sound.play('lever', p);
    fx.sparks(p, 40, 0x9ff4ff, { speed: 7 });
    fx.light(p, 0x9ff4ff, 8, 12, 3);
    await f.wait(1.1);
    hero.stop();
    g.rig.play(TOWERSIDE.mekha);
    weather.set(0);
    weather.amount = Math.min(weather.amount, 0.12);
    crowd.open = 0;
    sound.mood('dawnA');
    mood.go('first', 7);
    await f.wait(2.2);
    await talk(g, f, TALKS.endA.slice(0, 1), null);
    mekha.leave();
    await f.wait(2.6);
    await clock(g, f);
    await f.cover(() => { mekha.hide(); stand(g, MARK.dawn); g.rig.play(shot([-2.6, 1.55, -72.2], [-0.4, 5.2, -96], 52, { drift: 0.1 })); }, 0.3);
    await f.wait(2.2);
    await talk(g, f, TALKS.endA.slice(1, 2), null);
    await f.cover(() => { stand(g, MARK.cart); g.rig.play(CARTSIDE.nuan); }, 0.3);
    await talk(g, f, TALKS.endA.slice(2), CARTSIDE);
    await f.cover(() => { stand(g, MARK.dawn); g.rig.play(shot([4.4, 2.0, -66.5], [-2.2, 9.5, -96], 54, { drift: 0.18 })); }, 0.4);
    await f.wait(1.2);
    g.card(ENDINGS.a);
  },

  async endB(g, f) {
    const { hero, stage, fx, sound, mood, weather, mekha, crowd } = g;
    await f.cover(() => { stand(g, MARK.altar); g.rig.play(shot([0.35, 2.35, -84.1], [2.6, 1.7, -86.4], 44)); });
    hero.play('work');
    await f.wait(0.8);
    stage.showGears([], 'altar');
    const p = at(2.6, DECK + 1.3, TOWER.z + 9.2);
    sound.play('gear', p);
    fx.sparks(p, 40, 0xffd9a0, { speed: 5, life: 1 });
    fx.light(p, 0xffc070, 8, 12, 2);
    await f.wait(1.4);
    hero.stop();
    g.rig.play(TOWERSIDE.mekha);
    weather.set(0.75, 1);
    sound.mood('dawnB');
    mood.go('second', 7);
    g.warm(1, 6);
    await f.wait(2.4);
    await talk(g, f, TALKS.endB.slice(0, 1), null);
    await clock(g, f);
    crowd.open = 0;
    await f.cover(() => { stand(g, MARK.tower); g.rig.play(TOWERSIDE.kram); }, 0.3);
    await talk(g, f, TALKS.endB.slice(1, 2), null);
    await f.cover(() => { stand(g, MARK.cart); g.rig.play(CARTSIDE.nuan); }, 0.3);
    await talk(g, f, TALKS.endB.slice(2), CARTSIDE);
    await f.cover(() => { stand(g, MARK.dawn); g.rig.play(shot([4.4, 2.0, -66.5], [-1.6, 8.5, -96], 54, { drift: 0.18 })); }, 0.4);
    await f.wait(1.2);
    g.card(ENDINGS.b);
  },
};

async function clock(g, f) {
  await f.cover(() => { g.rig.play(shot([5.5, 25.5, -76.5], [0, 29.2, -91], 40, { drift: 0.12 })); g.stage.running = true; }, 0.3);
  await f.wait(2.1);
  g.sound.play('bell');
  await f.wait(2.0);
}

export const TITLE = { x: -0.2, z: -43.6, yaw: PI + 0.06 };
export const TITLE_SHOT = shot([-1.9, 1.35, -37.6], [-6.6, 8.0, -70], 52, { drift: 0.14 });
