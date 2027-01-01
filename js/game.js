import { Vector3 } from '../vendor/three/three.module.min.js';
import { clamp, damp, wrapAngle } from './core/mathx.js';
import { SAVE, read, write } from './core/save.js';
import { U } from './render/materials.js';
import { FRESH, MISSIONS, PLACES, RINGS, STEPS, advance, revive } from './story/missions.js';
import { SCENES, TITLE, TITLE_SHOT } from './story/scenes.js';
import { NUAN } from './world/stage.js';
import { CHAT } from './story/script.js';
import { ASHORE, DOCKED, LANDED } from './actors/ship.js';
import { TANK } from './actors/weapons.js';
import { KERB, START, WATER, overWater } from './world/layout.js';

const { PI } = Math;
const at = (kind) => STEPS.findIndex((s) => s.kind === kind);
const COLLECT = at('collect');
const DEFEAT = at('defeat');
const BOARD = at('board');
const RINGWAY = at('rings');
const LAND = at('land');
const CHOICE = at('choice');
const SIGNAL = 17;
const NAMES = { gun: 'ปืนไอน้ำ', sword: 'ดาบช่างซ่อม' };
const COMBO = ['slash1', 'slash2', 'slash3'];
const AROUND = [[0.9, 0], [-0.9, 0], [0, 0.9], [0, -0.9]];
const HANDS_OFF = { down: false, held: false, jump: false };
const DOORS = {
  a: { title: 'ดึงคันโยกตัดไฟ', text: 'ฝนจะหยุดทันที เมืองได้หกโมงเช้าคืน แต่เมฆาจะหายไป', yes: 'ดึงคันโยก' },
  b: { title: 'วางเฟืองคืนความจำ', text: 'เมฆาจะเลือกเองว่าจะตกหรือจะหยุด แต่บริษัทจะรู้ว่าเธออยู่ที่นี่', yes: 'วางเฟืองทั้งสาม' },
};
const v = new Vector3();
const chest = new Vector3();

/** Runs the evening: reads the step the story is on, lets the player act, and tells the story what happened. */
export class Game {
  constructor(world) {
    Object.assign(this, world);
    this.mode = 'title';
    this.story = FRESH;
    this.t = 0;
    this.token = 0;
    this.timers = [];
    this.hp = 100;
    this.calmFor = 99;
    this.safe = 0;
    this.freeze = 0;
    this.aimFor = 0;
    this.aimLock = false;
    this.aboard = false;
    this.landing = false;
    this.cover = { v: 1, to: 0, rate: 1 };
    this.blood = 0;
    this.warmth = null;
    this.chat = 0;
    this.lastArm = 'gun';
    this.dry = { ...START, y: KERB };
    this.taught = new Set();
    this.winch.missed = () => this.hud.toast('ไม่มีห่วงทองเหลืองใกล้พอ', 1.6);
    this.arena = {
      hero: this.hero, solids: this.solids, fx: this.fx, sound: this.sound, squad: this.squad, wind: this.wind, parry: false, afoot: true,
      splash: (x, y, z, n) => { this.weather.ripple(x, y, z, 0.3 + n * 0.03); this.splash(x, y, z, n, 1.6, this.hero.vel, 0); },
      hurt: (d, dir) => this.hurt(d, dir),
      parried: () => { this.freeze = 0.07; },
    };
    this.hero.feet.onTouch = (p) => this.foot(p);
    this.hud.onPrompt = () => this.input.press('interact');
    this.hud.onStop = () => this.pause();
    this.talk.onLetter = (who) => this.sound.play('letter', null, who);
    this.input.onPause = () => this.escape();
    this.input.onDevice = (d) => this.device(d);
    this.device(this.input.device);
    Object.assign(this.menus.on, {
      continue: () => this.resume(revive(read(SAVE)?.story), read(SAVE)?.at),
      new: () => this.resume(FRESH, null),
      resume: () => this.unpause(),
      retry: () => { this.unpause(); this.resume(this.story, null); },
      home: () => this.home(),
      yes: () => this.decide(),
      no: () => { this.menus.open(null); this.setMode('play'); },
      rewind: () => { this.story = advance(this.story, { type: 'rewind' }); this.save(); this.resume(this.story, null); },
    });
    this.menus.onPress = () => { this.sound.unlock(); this.sound.play('ui'); };
    this.input.surface.addEventListener('pointerdown', () => this.talk.next());
    window.addEventListener('keydown', (e) => {
      if (e.repeat || !this.talk.open || this.mode === 'pause') return;
      if (e.code === 'KeyE' || e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        this.talk.next();
      }
    });
    document.addEventListener('visibilitychange', () => { if (document.hidden) { this.save(); this.pause(); } });
  }

  get now() {
    return STEPS[this.story.step];
  }

  get spot() {
    return this.aboard ? this.ship.pos : this.hero.pos;
  }

  /* Modes */

  setMode(mode) {
    this.mode = mode;
    const live = mode === 'play';
    this.input.enable(live);
    this.touch.drop();
    this.hud.visible(live);
    if (live) {
      this.rig.play(null);
      this.rig.at.dist = Math.min(this.rig.at.dist, 3);
    } else {
      this.hud.prompt(null);
      this.near = null;
    }
    if (mode === 'title' || mode === 'choice' || mode === 'ending' || mode === 'pause') this.input.free();
  }

  device(name) {
    document.documentElement.dataset.device = name;
  }

  escape() {
    if (this.menus.escape()) return;
    if (this.mode === 'pause') this.unpause();
    else this.pause();
  }

  pause() {
    if (this.mode === 'pause' || this.mode === 'title' || this.mode === 'ending' || this.mode === 'choice' || this.mode === 'load') return;
    this.before = this.mode;
    this.save();
    this.setMode('pause');
    this.menus.open('pause');
    this.sound.hold(true);
  }

  unpause() {
    if (this.mode !== 'pause') return;
    this.menus.open(null);
    this.sound.hold(false);
    if (this.before === 'play') this.setMode('play');
    else this.mode = this.before;
    if (this.input.device === 'keys' && this.before === 'play') this.input.lock();
  }

  home() {
    this.sound.hold(false);
    this.save();
    this.token++;
    this.timers = [];
    this.talk.close();
    this.squad.clear();
    this.hud.toast('', 0.01);
    this.leaveShip();
    this.dressFor(FRESH);
    this.hero.place(TITLE.x, this.floorAt(TITLE.x, TITLE.z, 2), TITLE.z, TITLE.yaw);
    this.hero.stop();
    this.weapons.draw('none');
    this.setMode('title');
    this.menus.open('title');
    this.menus.saved(this.savedLine());
    this.rig.play(TITLE_SHOT);
    this.crowd.fill(this.hero.pos);
    this.sound.mood('calm');
    this.fade(1, 0);
    this.fade(0, 0.8);
  }

  savedLine() {
    const s = revive(read(SAVE)?.story);
    return s && s.step > 0 ? MISSIONS[STEPS[s.step].mission].title : '';
  }

  save() {
    if (this.mode === 'title') return;
    write(SAVE, { story: this.story, at: this.aboard ? null : this.dry });
  }

  /* Time and scenes */

  /** Scenes read like a script; starting another one, or going home, drops the rest of the old one. */
  flow(run) {
    const token = ++this.token;
    this.timers = [];
    this.talk.close();
    const held = (p) => new Promise((done) => { p.then((x) => { if (this.token === token) done(x); }); });
    const wait = (s) => held(new Promise((done) => { this.timers.push({ at: this.t + s, done }); }));
    const kit = {
      wait,
      say: (lines, onLine) => held(this.talk.play(lines, onLine)),
      cover: async (change, s = 0.24) => {
        this.fade(1, s);
        await wait(s + 0.03);
        change();
        this.fade(0, s * 1.4);
      },
    };
    return run(kit);
  }

  scene(name, after, ...more) {
    this.setMode('scene');
    this.weapons.draw('none');
    this.hero.stop();
    return this.flow(async (f) => {
      await SCENES[name](this, f, ...more);
      after?.();
    });
  }

  fade(to, seconds) {
    this.cover.to = to;
    if (seconds <= 0) this.cover.v = to;
    this.cover.rate = 1 / Math.max(seconds, 1e-3);
  }

  warm(to, seconds) {
    this.warmth = { from: this.mekha.warm, to, t: 0, s: seconds };
  }

  card(ending) {
    this.setMode('ending');
    this.menus.end(ending.title, ending.text);
  }

  /* Story */

  send(event) {
    const before = this.story;
    this.story = advance(before, event);
    if (this.story === before) return;
    this.save();
    if (this.story.step !== before.step) this.enter();
    else this.progress();
  }

  /** Put the city in the state a step expects, for loading, retrying and rewinding. */
  dressFor(story) {
    const { step } = story;
    this.stage.showGears(story.got, step === COLLECT ? 'hidden' : 'carried');
    this.stage.pulled = this.stage.pull = 0;
    this.stage.running = false;
    this.stage.clock = 359;
    this.stage.turnHands();
    this.mood.set('night');
    this.weather.set(1);
    this.weather.amount = 1;
    this.crowd.open = 1;
    this.mekha.root.visible = false;
    this.mekha.show = this.mekha.want = this.mekha.warm = 0;
    this.warmth = null;
    this.landing = false;
    this.squad.clear();
    this.squad.scrap.clear();
    this.ship.park(step > LAND ? LANDED : DOCKED);
  }

  resume(story, spot) {
    if (!story) return;
    this.sound.unlock();
    this.menus.open(null);
    this.story = story;
    this.leaveShip();
    this.dressFor(story);
    this.hp = 100;
    this.hero.stop();
    this.weapons.draw('none');
    this.weapons.tank = TANK;
    this.winch.reset();
    const { step } = story;
    if (step === RINGWAY || step === LAND) {
      const i = step === LAND ? RINGS.length - 1 : story.ring - 1;
      const r = RINGS[i];
      this.takeHelm(r ? { x: r.x, y: r.y - 1, z: r.z, yaw: r.yaw } : DOCKED);
    } else {
      const home = step <= 1 ? START : step < BOARD ? { x: -8.6, z: 38.2, yaw: PI } : step === BOARD ? { x: -8.4, z: 34, yaw: -PI / 2 } : step === CHOICE ? { x: 0, z: -82.4, yaw: PI } : ASHORE;
      const ok = spot && step !== CHOICE && step !== DEFEAT && this.standable(spot);
      const p = ok ? spot : { ...home, y: 1 };
      this.hero.place(p.x, this.floorAt(p.x, p.z, (p.y ?? 1) + 0.2), p.z, p.yaw);
      this.dry = this.stand();
      this.rig.yaw = p.yaw;
      this.rig.pitch = -0.05;
      this.rig.snap(this.hero.pos);
    }
    if (step === CHOICE) this.mekha.appear(0, 3.0, -87.4, 0, 3.3);
    this.crowd.fill(this.spot);
    this.sound.mood('calm');
    this.fade(1, 0);
    this.fade(0, 0.5);
    this.enter(true);
  }

  standable(p) {
    const y = this.solids.floor(p.x, p.z, p.y);
    return Number.isFinite(y) && Math.abs(y - p.y) < 1 && !this.solids.inside(p.x, y + 0.9, p.z, 0.25);
  }

  floorAt(x, z, y = 1.2) {
    const f = this.solids.floor(x, z, y);
    return Number.isFinite(f) ? f : KERB;
  }

  enter(loaded = false) {
    const step = this.now;
    if (step.objective) {
      this.hud.ticket(step.mission + 1, MISSIONS[step.mission].title, step.objective);
      this.sound.play('ticket');
    }
    this.stage.current = -1;
    this.signal = null;
    this.progress();
    if (step.kind === 'talk') this.scene(step.talk, () => this.send({ type: 'talked', id: step.talk }));
    else if (step.kind === 'defeat') this.scene('watchers', () => { this.setMode('play'); this.arm('gun'); this.sound.mood('fight'); this.teach('fight'); });
    else if (step.kind === 'ending') this.scene(this.story.ending === 'a' ? 'endA' : 'endB');
    else this.setMode('play');
    if (!['defeat', 'ending'].includes(step.kind)) this.sound.mood(this.aboard ? 'ship' : 'calm');
    if (step.kind === 'collect') this.stage.showGears(this.story.got, 'hidden');
    if (step.kind === 'rings') this.stage.current = this.story.ring;
    if (this.story.step === 1 && !loaded) this.teach('walk');
    if (step.kind === 'rings') this.teach('ship');
  }

  /** The small line under the goal. */
  progress() {
    const s = this.story;
    const step = this.now;
    if (step.kind === 'collect') this.hud.count(`ได้แล้ว ${s.got.length} จาก ${step.items.length} ตัว`);
    if (step.kind === 'rings') {
      this.hud.count(`ผ่านแล้ว ${s.ring} จาก ${RINGS.length} วง`);
      this.stage.current = s.ring;
    }
    if (step.kind === 'defeat' && this.squad.active === false && this.mode === 'play') {
      this.flowWave();
    }
  }

  teach(what) {
    const keys = this.input.device === 'keys';
    const lines = {
      walk: keys ? 'W A S D เดิน เมาส์หันกล้อง Shift วิ่ง' : 'นิ้วซ้ายเดิน นิ้วขวาหันกล้อง ลากสุดเพื่อวิ่ง',
      fight: keys ? 'คลิกซ้ายยิง คลิกขวาเล็ง กด 2 ใช้ดาบ Space หลบ' : 'ปุ่มใหญ่ยิงหรือฟัน ปุ่มข้างๆ หลบและสลับอาวุธ',
      ship: keys ? 'W เร่ง เมาส์หรือ A D เลี้ยว Space ขึ้น C ลง' : 'นิ้วซ้ายเร่งและเลี้ยว ปุ่มขวาขึ้นลง',
      arm: keys ? 'กด F ยิงสายเกี่ยวห่วงทองเหลือง กดอีกครั้งเพื่อปล่อยตัว' : 'แตะปุ่มแขนกลเพื่อเกี่ยวห่วง แตะอีกครั้งเพื่อปล่อยตัว',
      wind: keys ? 'ลานแขนหมด ยืนนิ่งแล้วกด F ค้างเพื่อไขลาน' : 'ลานแขนหมด ยืนนิ่งแล้วกดปุ่มแขนกลค้างเพื่อไขลาน',
    };
    this.taught.add(what);
    this.hud.hint(lines[what]);
  }

  startWave() {
    const step = this.now;
    const n = step.waves[this.story.wave];
    const p = this.hero.pos;
    this.squad.wave(this.story.wave, n, p, p.y);
    this.waveEnd = 0;
    this.hud.toast(`โดรนระลอกที่ ${this.story.wave + 1} จาก ${step.waves.length}`);
    this.sound.play('wave');
  }

  flowWave() {
    this.flow(async (f) => {
      await f.wait(1.6);
      this.startWave();
    });
  }

  decide() {
    this.menus.open(null);
    this.send({ type: 'chose', ending: this.pending });
  }

  /* What can be used here */

  options() {
    if (this.aboard) {
      const far = Math.hypot(this.ship.pos.x - PLACES.pad.x, this.ship.pos.z - PLACES.pad.z);
      return this.now.kind === 'land' && far < 15 && this.ship.pos.y < 16 ? { text: 'ลงจอด', act: () => { this.landing = true; this.hud.prompt(null); } } : null;
    }
    const p = this.hero.pos;
    const near = (q) => Math.hypot(p.x - q.x, p.z - q.z) < q.r;
    const step = this.now;
    if (step.kind === 'collect') {
      for (const id of step.items) {
        if (this.story.got.includes(id) || !near(PLACES[id])) continue;
        return { text: 'เก็บเฟือง', act: () => this.scene('memory', () => { this.setMode('play'); this.send({ type: 'collected', id }); }, id, this.story.got.length) };
      }
    }
    if (near(PLACES.cart) && step.kind !== 'defeat') {
      if (step.kind === 'meet' && step.place === 'cart') return { text: 'คุยกับป้านวล', act: () => this.meet(step) };
      return { text: 'คุยกับป้านวล', act: () => this.scene('chat', () => this.setMode('play'), CHAT[this.chat++ % CHAT.length]) };
    }
    if (near(PLACES.dock) && this.story.step <= BOARD) {
      if (step.kind !== 'board') return { text: 'เรือครูเฟือง ยังสตาร์ตไม่ติด', act: () => this.hud.toast('เครื่องยังเงียบอยู่ ไปทำใบงานก่อน') };
      return { text: 'ขึ้นเรือ', act: () => this.boardShip() };
    }
    if (step.kind === 'choice') {
      for (const [id, place] of [['a', PLACES.breaker], ['b', PLACES.altar]]) {
        if (!near(place)) continue;
        return { text: DOORS[id].title, act: () => { this.pending = id; this.setMode('choice'); this.menus.choose(DOORS[id].title, DOORS[id].text, DOORS[id].yes); } };
      }
    }
    return null;
  }

  meet(step) {
    this.scene(step.talk, () => this.send({ type: 'talked', id: step.talk }));
  }

  /** Where the amber mark should point. */
  goal() {
    const step = this.now;
    const p = this.spot;
    if (step.kind === 'collect') {
      const left = step.items.filter((i) => !this.story.got.includes(i)).map((i) => PLACES[i]);
      const q = left.sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
      return q && { x: q.x, y: q.y + 0.75, z: q.z };
    }
    if (step.kind === 'rings') return RINGS[this.story.ring];
    if (step.kind === 'choice' || step.kind === 'defeat' || !step.place) return null;
    const q = PLACES[step.place];
    return { x: q.x, y: step.place === 'cart' ? 3.1 : 2.4, z: q.z };
  }

  /* On foot */

  arm(name) {
    if (!this.weapons.draw(name)) return;
    if (name !== 'none') this.lastArm = name;
    this.aimLock = false;
    this.hero.stop();
    this.queued = false;
    this.sound.play('draw', null, name);
  }

  walk(dt) {
    const { input, rig, hero, winch, squad } = this;
    const look = input.takeLook();
    const slow = this.aiming ? 0.6 : 1;
    rig.turn(look.x * slow, look.y * slow, this.settings.sens);
    const a = input.axis();
    const s = Math.sin(rig.yaw);
    const c = Math.cos(rig.yaw);
    const wish = { x: s * a.y - c * a.x, z: c * a.y + s * a.x, l: a.l };

    const hung = winch.hanging;
    winch.update(dt, { eye: rig.camera.position, dir: rig.dir() }, { down: input.tapped('arm'), held: input.held.has('arm'), jump: input.tapped('dodge') }, !hero.rooted);
    if (hung || winch.hanging) this.aiming = this.aimLock = this.queued = false;
    else this.wield(dt, wish);

    hero.move(dt, wish, { sprint: input.held.has('sprint') && !this.aiming, aim: this.aiming, look: rig.yaw, pitch: rig.pitch });
    const knock = this.crowd.jostle(hero.motor, [this.nuan]);
    if (knock) this.sound.play('thud', hero.pos, clamp(knock / 12));
    const act = hero.action;
    const slashing = act && COMBO.includes(act.name);
    if (slashing) this.cut(act);
    this.arena.parry = Boolean(slashing && act.t > act.spec.hit[0] - 0.08 && act.t < act.spec.hit[1]);

    this.near = squad.active || winch.hanging ? null : this.options();
    this.hud.prompt(this.near?.text);
    if (this.near && input.tapped('interact')) {
      const { act: go } = this.near;
      this.hud.prompt(null);
      go();
    }
    const step = this.now;
    if (this.mode === 'play' && step.place === 'steps' && Math.hypot(hero.pos.x - PLACES.steps.x, hero.pos.z - PLACES.steps.z) < PLACES.steps.r) this.meet(step);
    if (this.mode !== 'play') return;
    if (winch.target && !this.taught.has('arm')) this.teach('arm');
    if (winch.charge === 0 && winch.state === 'rest' && !this.taught.has('wind')) this.teach('wind');
    this.mark(dt);
    this.plunge();
  }

  /** Gun, sword and the quick step aside. */
  wield(dt, wish) {
    const { input, rig, hero, weapons } = this;
    if (input.tapped('gun')) this.arm(weapons.held === 'gun' ? 'none' : 'gun');
    if (input.tapped('sword')) this.arm(weapons.held === 'sword' ? 'none' : 'sword');
    if (input.tapped('swap')) this.arm(weapons.held === 'gun' ? 'sword' : 'gun');
    if (input.tapped('aim') && weapons.held !== 'gun') this.arm('gun');
    else if (input.tapped('fire') && weapons.held === 'none') this.arm(this.lastArm);
    else if (weapons.held === 'gun' && input.held.has('fire')) this.shoot();
    else if (weapons.held === 'sword' && input.tapped('fire')) this.queued = true;
    if (input.tapped('aimToggle')) this.aimLock = !this.aimLock;
    this.aimFor -= dt;
    this.aiming = weapons.held === 'gun' && !hero.busy && (input.held.has('aim') || this.aimLock || this.aimFor > 0);

    const act = hero.action;
    const slashing = act && COMBO.includes(act.name);
    if (this.queued && (!act || (slashing && act.t > act.dur * 0.6))) this.swing(slashing ? COMBO.indexOf(act.name) + 1 : 0, wish);
    if (input.tapped('dodge') && hero.motor.grounded && (!act || act.name === 'hurt' || (slashing && act.t > 0.2))) {
      hero.dodge(wish.x, wish.z);
      this.safe = 0.42;
      this.queued = false;
      this.sound.play('dodge');
    }
  }

  stand() {
    const { x, y, z } = this.hero.pos;
    return { x, y, z, yaw: this.hero.yaw };
  }

  /** Remember the last place with firm ground all round, for falls and for saving. */
  mark(dt) {
    this.firm = (this.firm || 0) + dt;
    if (this.firm < 0.3 || !this.hero.motor.grounded) return;
    this.firm = 0;
    const { x, y, z } = this.hero.pos;
    if (AROUND.every(([dx, dz]) => this.solids.floor(x + dx, z + dz, y) > y - 0.3)) this.dry = this.stand();
  }

  /** Into the canal: a splash, cold water, and back to the last dry stones. */
  plunge() {
    const { hero, weather, rig, fx } = this;
    const { x, y, z } = hero.pos;
    if (y > WATER - 0.15 || !(overWater(x, z) || y < -5)) return;
    this.setMode('scene');
    this.sound.play('plunge', hero.pos);
    rig.shake = 0.6;
    for (let i = 0; i < 6; i++) weather.ripple(x + (Math.random() - 0.5) * 0.7, WATER, z + (Math.random() - 0.5) * 0.7, 0.9 + i * 0.5, i * 0.11);
    this.splash(x, WATER, z, 70, 3.8, hero.vel, 0.3);
    fx.smoke({ x, y: WATER + 0.2, z }, 9, { size: 0.35, grow: 1.6, life: 0.8, rise: 1.2, spread: 2, solid: 0.14 });
    this.flow(async (f) => {
      await f.wait(0.3);
      await f.cover(() => {
        const p = this.dry;
        hero.stop();
        hero.layers.length = 0;
        hero.place(p.x, p.y, p.z, p.yaw);
        rig.yaw = p.yaw;
        rig.snap(hero.pos);
      }, 0.22);
      this.setMode('play');
      this.hud.toast('น้ำคลองเย็นจัด ลองใหม่อีกที');
      this.progress();
    });
  }

  assist(dt) {
    const { rig, squad } = this;
    const goal = squad.pick(rig.camera.position, rig.dir(), 0.42, 40);
    if (!goal) return;
    v.copy(goal.point).sub(rig.camera.position).normalize();
    rig.followYaw(Math.atan2(v.x, v.z), 9, dt);
    rig.pitch = damp(rig.pitch, Math.asin(clamp(v.y, -0.9, 0.9)), 9, dt);
  }

  shoot() {
    const { rig, hero, weapons } = this;
    this.aimFor = 0.9;
    if (this.input.device === 'touch') this.assist(this.dt);
    if (hero.busy || hero.aiming < 0.6) return;
    if (weapons.tank < 1) {
      if (this.input.tapped('fire')) this.sound.play('empty');
      return;
    }
    const dir = rig.dir();
    const eye = rig.camera.position.clone().addScaledVector(dir, rig.reach * 0.9);
    const shot = weapons.fire(eye, dir, this.solids, this.squad, this.input.device === 'touch' ? 0.075 : 0.022);
    if (!shot) return;
    this.sound.play('shot');
    this.rig.shake = Math.max(this.rig.shake, 0.3);
    rig.pitch += 0.008;
    if (shot.drone) this.tell(shot.drone.hit(1, shot.dir, 'shot', this.arena));
  }

  swing(i, wish) {
    const { hero, squad, rig } = this;
    this.queued = false;
    const prey = squad.near(hero.pos, 7);
    const act = hero.play(COMBO[i % 3]);
    act.hits = new Set();
    if (prey) {
      const dx = prey.pos.x - hero.pos.x;
      const dz = prey.pos.z - hero.pos.z;
      hero.yaw = Math.atan2(dx, dz);
      act.push = clamp((Math.hypot(dx, dz) - 1.3) / 0.22, act.spec.push, 15);
    } else hero.yaw = wish.l > 0.2 ? Math.atan2(wish.x, wish.z) : rig.yaw;
    this.sound.play('swing', null, i % 3);
  }

  cut(act) {
    const { hero, squad } = this;
    if (act.t < act.spec.hit[0] || act.t > act.spec.hit[1]) return;
    chest.set(hero.pos.x, hero.pos.y + 1.4, hero.pos.z);
    for (const q of squad.living) {
      if (act.hits.has(q)) continue;
      v.copy(q.pos).sub(chest);
      if (v.length() > 2.9 || Math.abs(wrapAngle(Math.atan2(v.x, v.z) - hero.yaw)) > 1.4) continue;
      act.hits.add(q);
      this.tell(q.hit(act.name === 'slash3' ? 3 : 2, v.clone().setY(0.2).normalize(), 'blade', this.arena));
      this.freeze = 0.06;
    }
  }

  tell(result) {
    if (result === 'down') this.freeze = 0.05;
    if (result === 'block') this.hud.toast('ร่มกันกระสุนไว้ ใช้ดาบ', 1.6);
  }

  /** Damage from a bolt or a dive. False when it did not land. */
  hurt(amount, dir) {
    if (this.safe > 0 || this.mode !== 'play' || this.aboard) return false;
    this.hp -= amount;
    this.safe = 0.6;
    this.calmFor = 0;
    this.blood = 1;
    this.rig.shake = 0.9;
    this.hero.vel.addScaledVector(dir, 5);
    this.sound.play('hurt');
    if (this.hp > 0) {
      this.hero.play('hurt');
      return true;
    }
    this.hp = 0;
    this.setMode('scene');
    this.hero.play('down');
    this.sound.play('down');
    this.flow(async (f) => {
      await f.wait(1.5);
      await f.cover(() => {
        this.squad.clear();
        this.hero.stop();
        this.hero.layers.length = 0;
        const p = this.floorAt(-5.8, 37.2);
        this.hero.place(-5.8, p, 37.2, 2.2);
        this.rig.yaw = 2.2;
        this.rig.snap(this.hero.pos);
        this.hp = 100;
        this.weapons.tank = TANK;
      }, 0.5);
      this.setMode('play');
      this.arm('gun');
      this.hud.toast('ไขลานใหม่ ลองอีกครั้ง');
      await f.wait(1.6);
      this.startWave();
    });
    return true;
  }

  /** A boot meets the street at p. */
  foot(p) {
    const { hero, weather } = this;
    const k = clamp(hero.pace / hero.speeds.sprint, 0.12);
    this.sound.play('step', hero.pos, k);
    if (weather.amount < 0.2) return;
    const y = this.floorAt(p.x, p.z, hero.pos.y + 0.1);
    weather.ripple(p.x, y, p.z, 0.16 + k * 0.3);
    this.splash(p.x, y, p.z, 2 + k * 7, 0.7 + k * 1.3, hero.vel, 0.25);
  }

  /** Drops thrown up from wet ground, some of them carried along. */
  splash(x, y, z, n, up, vel, carry) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 2 * PI;
      const s = (0.5 + Math.random()) * up * 0.7;
      this.fx.emit(1, x + Math.cos(a) * 0.08, y + 0.02, z + Math.sin(a) * 0.08, Math.cos(a) * s + vel.x * carry, up * (0.6 + Math.random() * 1.1), Math.sin(a) * s + vel.z * carry, 0.26 + up * 0.08, 0.0055, { color: 0xa8c0e0, gain: 0.6 });
    }
  }

  /** What the body went through this step, seen and heard. */
  feel(dt) {
    const { hero, sound, rig, fx, weather } = this;
    for (const e of hero.felt()) {
      if (e.type === 'skid') sound.play('skid', hero.pos, clamp(e.speed / 7));
      else if (e.type === 'land') {
        const k = clamp(e.speed / 11);
        sound.play('thud', hero.pos, k);
        rig.shake = Math.max(rig.shake, k * 0.7);
        weather.ripple(hero.pos.x, hero.pos.y, hero.pos.z, 0.5 + k * 0.9);
        this.splash(hero.pos.x, hero.pos.y, hero.pos.z, 8 + k * 22, 1.2 + k * 2, hero.vel, 0.3);
        fx.smoke(hero.pos, 3 + k * 6, { size: 0.16, grow: 1.1, life: 0.6, rise: 0.3, spread: 1.6, solid: 0.16 });
      } else if (e.type === 'bump') {
        sound.play('thud', hero.pos, clamp(e.speed / 9));
        rig.shake = Math.max(rig.shake, clamp(e.speed / 9) * 0.5);
      }
    }
    if (hero.motor.mode === 'skid' && weather.amount > 0.2) {
      const v0 = hero.motor.speed;
      this.spray = (this.spray || 0) + dt * v0 * 26;
      while (this.spray > 1) {
        this.spray -= 1;
        const f = hero.feet.legs[Math.random() < 0.7 ? 0 : 1].B;
        const s = Math.random() < 0.5 ? -1 : 1;
        const nx = hero.vel.x / v0;
        const nz = hero.vel.z / v0;
        const out = (0.7 + Math.random() * 1.6) * s;
        fx.emit(1, f.x + nx * 0.1, hero.pos.y + 0.02, f.z + nz * 0.1, hero.vel.x * (0.5 + Math.random() * 0.6) + nz * out, 0.7 + Math.random() * 1.9 * clamp(v0 / 5), hero.vel.z * (0.5 + Math.random() * 0.6) - nx * out, 0.42, 0.007, { color: 0xb4cbe8, gain: 0.8 });
        if (Math.random() < 0.16) weather.ripple(f.x, hero.pos.y, f.z, 0.2 + Math.random() * 0.22);
      }
    }
  }

  /* In the boat */

  boardShip() {
    this.setMode('scene');
    this.weapons.draw('none');
    this.flow(async (f) => {
      await f.cover(() => this.takeHelm(DOCKED), 0.3);
      this.sound.play('board');
      this.send({ type: 'boarded' });
    });
  }

  takeHelm(spot) {
    const { hero, ship, rig } = this;
    this.aboard = true;
    this.landing = false;
    ship.park(spot);
    ship.man();
    ship.seat.add(hero.root);
    hero.place(0, 0, 0, 0);
    hero.weapon = 'none';
    hero.layers.length = 0;
    hero.gait = hero.stance = hero.aiming = 0;
    hero.seated = true;
    hero.play('pilot');
    rig.yaw = spot.yaw;
    rig.pitch = -0.14;
    rig.snap(ship.pos);
  }

  leaveShip() {
    if (!this.aboard) return;
    this.aboard = false;
    this.scene3d.add(this.hero.root);
    this.hero.seated = false;
    this.hero.stop();
    this.hero.layers.length = 0;
  }

  fly(dt) {
    const { input, rig, ship, fx } = this;
    const look = input.takeLook();
    rig.turn(look.x, look.y, this.settings.sens);
    if (this.landing) {
      if (ship.settle(dt, LANDED)) this.stepOff();
      return;
    }
    const a = input.axis();
    rig.yaw -= a.x * 1.5 * dt;
    const lift = (input.held.has('dodge') ? 1 : 0) - (input.held.has('sink') ? 1 : 0);
    this.scuff(dt, ship.fly(dt, { gas: a.y, lift, fast: input.held.has('sprint') }, rig, this.traffic.near(ship.pos, 9)));
    if (ship.hull.out && !(this.warned > this.t)) {
      this.warned = this.t + 5;
      this.hud.toast('พายุแรงเกินไป หันเรือกลับ');
    }
    this.near = this.options();
    this.hud.prompt(this.near?.text);
    if (this.near && input.tapped('interact')) this.near.act();
    if (this.now.kind === 'rings') this.thread(dt);
  }

  /** The hull meets a wall or a cab: a blow, or a long scrape with sparks. */
  scuff(dt, hit) {
    if (!hit) return;
    const { rig, ship, fx, sound } = this;
    if (hit.knock > 2) {
      rig.shake = Math.min(1.2, Math.max(rig.shake, hit.knock * 0.1));
      sound.play('knock', ship.pos, clamp(hit.knock / 14));
      fx.sparks(hit, 10 + Math.min(30, hit.knock * 3), 0xffc070, { speed: 3 + hit.knock * 0.5 });
      fx.light(hit, 0xff9a40, Math.min(7, hit.knock), 9, 7);
    }
    if (hit.scrape < 1.5) return;
    if (!(this.scraped > this.t)) {
      this.scraped = this.t + 0.16;
      sound.play('scrape', ship.pos, clamp(hit.scrape / 14));
    }
    this.grit = (this.grit || 0) + dt * Math.min(140, hit.scrape * 11);
    while (this.grit > 1) {
      this.grit -= 1;
      const s = 0.25 + Math.random() * 0.5;
      fx.emit(1, hit.x, hit.y + (Math.random() - 0.5) * 0.4, hit.z, ship.vel.x * s + hit.nx * 2 * Math.random() + (Math.random() - 0.5) * 2, ship.vel.y * s + (Math.random() - 0.2) * 2.4, ship.vel.z * s + hit.nz * 2 * Math.random() + (Math.random() - 0.5) * 2, 0.5, 0.012, { color: 0xffa850, gain: 4 });
    }
  }

  /** The air under the boat: rings on the wet, spray off the canal, drops flung outwards. */
  blow(dt) {
    const { ship, weather, fx, wind } = this;
    if (wind.wash.power < 0.08) return;
    const { x, y, z } = ship.pos;
    const under = Math.max(WATER, this.solids.floor(x, z, y + 0.6, 0));
    const up = y - under;
    if (up > 8.5) return;
    const k = wind.wash.power * (1 - up / 8.5);
    this.gale = (this.gale || 0) + dt * k * 90;
    while (this.gale > 1) {
      this.gale -= 1;
      const a = Math.random() * 2 * PI;
      const r = 0.6 + Math.random() * (1.6 + up * 0.35);
      const s = (2.4 + Math.random() * 4) * k;
      const px = x + Math.cos(a) * r;
      const pz = z + Math.sin(a) * r;
      if (Math.random() < 0.16) weather.ripple(px, under, pz, 0.5 + Math.random() * 1.1);
      fx.emit(1, px, under + 0.03, pz, Math.cos(a) * s, (0.4 + Math.random() * 1.7) * k, Math.sin(a) * s, 0.5, 0.0075, { color: 0xb4cbe8, gain: 0.7 });
      if (Math.random() < 0.07) fx.emit(2, px, under + 0.2, pz, Math.cos(a) * s * 0.7, 0.3, Math.sin(a) * s * 0.7, 0.9, 0.5, { color: 0x9fb0cc, gain: 0.12, drag: 1.4, grow: 1.6 });
    }
  }

  /** Through a ring or not: the boat crosses its plane inside the hole. */
  thread(dt) {
    const { ship, story, fx } = this;
    const r = RINGS[story.ring];
    const nx = Math.sin(r.yaw);
    const nz = Math.cos(r.yaw);
    const side = (p) => (p.x - r.x) * nx + (p.z - r.z) * nz;
    const a = side(ship.last);
    const b = side(ship.pos);
    if (a * b <= 0 && a !== b) {
      const k = a / (a - b);
      const x = ship.last.x + (ship.pos.x - ship.last.x) * k - r.x;
      const y = ship.last.y + (ship.pos.y - ship.last.y) * k + 0.9 - r.y;
      const z = ship.last.z + (ship.pos.z - ship.last.z) * k - r.z;
      if (Math.hypot(x, y, z) < 5.8) {
        for (let i = 0; i < 26; i++) {
          const t = (i / 26) * 2 * PI;
          const u = Math.cos(t) * 5.7;
          fx.emit(1, r.x + u * nz, r.y + Math.sin(t) * 5.7, r.z - u * nx, u * nz * 0.8 + ship.vel.x * 0.3, Math.sin(t) * 5 + 2, -u * nx * 0.8 + ship.vel.z * 0.3, 0.9, 0.03, { color: 0xffb347, gain: 4 });
        }
        fx.light(r, 0xffb347, 5, 16, 2.5);
        this.sound.play('ring', null, story.ring);
        this.signal = SIGNAL;
        this.send({ type: 'ring', index: story.ring });
        if (this.now.kind === 'land') this.hud.toast('ประตูหอเปิดแล้ว ลงจอดได้');
        return;
      }
    }
    if (this.signal === null || this.signal === undefined) return;
    this.signal -= dt;
    this.hud.bar(this.signal / SIGNAL);
    if (this.signal > 0) return;
    this.signal = null;
    this.hud.bar(null);
    this.sound.play('lost');
    this.hud.toast('สัญญาณขาด กลับไปลอดวงก่อนหน้า');
    this.send({ type: 'lost' });
  }

  stepOff() {
    this.setMode('scene');
    this.flow(async (f) => {
      await f.cover(() => {
        this.leaveShip();
        this.ship.park(LANDED);
        this.hero.place(ASHORE.x, this.floorAt(ASHORE.x, ASHORE.z), ASHORE.z, ASHORE.yaw);
        this.dry = this.stand();
        this.rig.yaw = ASHORE.yaw;
        this.rig.pitch = 0.12;
        this.rig.snap(this.hero.pos);
      }, 0.3);
      this.sound.play('land');
      this.send({ type: 'landed' });
    });
  }

  /* Cameras for scenes */

  /** Pull a camera toward its subject until nothing stands between them. */
  frame(look, eye, fov) {
    const d = eye.clone().sub(look);
    const l = d.length();
    d.divideScalar(l);
    const free = this.solids.ray(look, d, l, 0.18, false);
    return { eye: look.clone().addScaledVector(d, Math.max(0.9, Math.min(l, free))), look, fov, drift: 0.05, cut: true };
  }

  /** The direction with the most open street, kept near where the hero already faces away from the wall. */
  clearWay(p, want) {
    const o = { x: p.x, y: p.y + 1.1, z: p.z };
    let best = { score: -1, a: this.hero.yaw + PI };
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * 2 * PI;
      const free = Math.min(want + 2, this.solids.ray(o, { x: Math.sin(a), y: 0, z: Math.cos(a) }, want + 2, 0.3));
      const back = Math.min(3, this.solids.ray(o, { x: -Math.sin(a), y: 0, z: -Math.cos(a) }, 3, 0.3));
      const score = free + back * 0.8;
      if (score > best.score + 0.05) best = { score, a };
    }
    return best.a;
  }

  /* One step of the world */

  step(real) {
    if (this.mode === 'pause') return;
    this.freeze -= real;
    const dt = this.freeze > 0 ? real * 0.08 : real;
    this.dt = dt;
    this.t += dt;
    U.uTime.value += dt;
    const { hero, rig, ship, fx, squad, input } = this;
    fx.begin(dt);
    this.timers = this.timers.filter((q) => (q.at <= this.t ? (q.done(), false) : true));
    this.talk.update(dt);
    this.mood.update(dt);
    this.safe -= dt;
    this.calmFor += dt;
    if (this.calmFor > 5 && this.hp < 100) this.hp = Math.min(100, this.hp + dt * 9);

    if (this.mode === 'play') {
      if (this.aboard) this.fly(dt);
      else this.walk(dt);
    } else {
      this.aiming = false;
      this.winch.update(dt, null, HANDS_OFF, false);
      if (!this.aboard) hero.move(dt, { x: 0, z: 0, l: 0 });
      else if (!this.landing) ship.fly(dt, { gas: 0, lift: 0, fast: false }, { yaw: ship.yaw, pitch: -0.1 }, []);
    }

    const view = rig.camera.position;
    this.wind.update(dt, ship);
    this.weapons.update(dt);
    ship.animate(dt, view);
    hero.animate(dt);
    this.winch.draw();
    if (this.aboard) ship.root.updateMatrixWorld(true);
    else this.feel(dt);
    this.blow(dt);
    const act = hero.action;
    this.weapons.follow(Boolean(act?.spec.hit && act.t > act.spec.hit[0] - 0.06 && act.t < act.spec.hit[1] + 0.03));
    this.arena.afoot = !this.aboard;
    squad.update(dt, this.arena);
    if (squad.active && this.mode === 'play') {
      const left = squad.living.length;
      this.hud.count(`ระลอก ${this.story.wave + 1} จาก ${this.now.waves?.length ?? 3} เหลือ ${left} ตัว`);
      if (left === 0 && (this.waveEnd += dt) > 1.5) {
        squad.active = false;
        this.send({ type: 'cleared' });
      }
    }

    const { shadows } = this;
    shadows.begin();
    if (!this.aboard) hero.shade(shadows);
    const under = this.solids.floor(ship.pos.x, ship.pos.z, ship.pos.y + 0.4, 0.4);
    if (Number.isFinite(under)) {
      const k = clamp(1 - (ship.pos.y - under) / 12);
      shadows.add(ship.pos.x, under, ship.pos.z, 1.7, 4.6, ship.yaw, 0.7 * k);
    }
    for (const q of squad.living) {
      const y = this.solids.floor(q.pos.x, q.pos.z, q.pos.y);
      if (Number.isFinite(y)) shadows.add(q.pos.x, y, q.pos.z, 0.6, 0.6, 0, 0.5 * clamp(1 - (q.pos.y - y) / 8));
    }

    squad.scrap.shade(shadows, this.solids);

    const nuanFar = Math.hypot(this.nuan.pos.x - view.x, this.nuan.pos.z - view.z);
    this.nuan.root.visible = nuanFar < 60;
    if (this.nuan.root.visible) {
      const p = this.nuan.pos;
      const talking = this.mode === 'scene' && Math.hypot(hero.pos.x - p.x, hero.pos.z - p.z) < 4;
      this.nuan.face(talking ? Math.atan2(hero.pos.x - p.x, hero.pos.z - p.z) : NUAN.yaw, dt, 5);
      this.nuan.animate(dt);
      shadows.add(this.nuan.pos.x, this.nuan.pos.y, this.nuan.pos.z, 0.46, 0.4, 0, 0.6);
    }
    const flying = hero.motor.mode === 'swing' || (hero.motor.mode === 'air' && this.view === 'swing');
    this.view = this.aboard ? 'ship' : flying ? 'swing' : this.aiming ? 'aim' : squad.active ? 'fight' : 'walk';
    rig.update(dt, this.spot, this.view, this.settings.calm);
    hero.model.visible = this.aboard || Boolean(rig.shot) || rig.reach > 0.55;
    this.crowd.update(dt, this.spot, rig.camera, shadows, squad.active && squad.living.length > 0);
    shadows.end();
    if (this.warmth) {
      const w = this.warmth;
      w.t = Math.min(1, w.t + dt / w.s);
      this.mekha.warm = w.from + (w.to - w.from) * w.t;
    }
    this.mekha.update(dt);
    this.traffic.update(dt, view, ship, fx);
    this.stage.update(dt, view);
    this.weather.update(dt, view, this.solids, rig.yaw);
    fx.end();

    this.cover.v += clamp(this.cover.to - this.cover.v, -this.cover.rate * dt, this.cover.rate * dt);
    this.blood = damp(this.blood, 0, 3, dt);
    this.look.uFade.value = this.cover.v;
    this.look.uHurt.value = Math.max(this.blood, this.mode === 'play' && this.hp < 35 && squad.active ? 0.35 + 0.15 * Math.sin(this.t * 6) : 0);
    this.sound.update(dt, rig.camera, this);

    if (this.mode === 'play') this.showHud(dt);
    this.hud.update(dt);
    if (input.enabled) this.keep = (this.keep || 0) + dt;
    if (this.keep > 6 && !this.aboard) { this.keep = 0; this.save(); }
    this.touch.update(this.mode === 'play' && input.device === 'touch', this.aboard ? 'ship' : this.weapons.held !== 'none' ? 'walk' : 'calm', !this.aboard && this.winch.useful);
    input.endStep();
  }

  showHud(dt) {
    const { hud, rig, squad, weapons, winch } = this;
    const goal = this.goal();
    const spot = this.spot;
    const close = goal && Math.hypot(goal.x - spot.x, goal.z - spot.z) < 3.4 && !this.aboard;
    rig.camera.updateMatrixWorld();
    hud.beacon(close ? null : goal, rig.camera, spot);
    hud.kit(weapons.held === 'none' || this.aboard ? null : NAMES[weapons.held], weapons.held === 'gun' ? weapons.tank : TANK, weapons.held === 'gun' ? TANK : 0);
    hud.hook(winch.state === 'rest' && winch.charge > 0 && !this.aboard ? winch.target : null, rig.camera);
    const dir = rig.dir();
    hud.reticle(this.aiming ? (squad.pick(rig.camera.position, dir, 0.022, 60) ? 'on' : 'off') : null);
    const marks = [];
    if (this.now.kind === 'collect') for (const i of this.now.items) if (!this.story.got.includes(i)) marks.push({ ...PLACES[i], color: '#ffb347' });
    if (this.now.kind === 'rings') for (const r of RINGS.slice(this.story.ring + 1)) marks.push({ ...r, color: '#5fe3e8', shape: 'dot' });
    if (this.now.kind === 'choice') marks.push({ ...PLACES.breaker, color: '#5fe3e8', shape: 'dot' }, { ...PLACES.altar, color: '#ffb347', shape: 'dot' });
    for (const q of squad.living) marks.push({ x: q.pos.x, z: q.pos.z, color: '#ff5a3c', shape: 'dot' });
    if (goal && this.now.kind !== 'collect') marks.push({ ...goal, color: '#ffb347' });
    this.map.update(dt, { at: spot, yaw: rig.yaw, body: this.aboard ? this.ship.yaw : this.hero.yaw, health: this.hp / 100, marks, metres: this.aboard ? 62 : 34, spring: winch.charge + (winch.state === 'wind' ? winch.notch : 0) });
  }
}
