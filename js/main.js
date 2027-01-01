import { NoToneMapping, Scene, Vector3, WebGLRenderer } from '../vendor/three/three.module.min.js';
import { Assets } from './core/assets.js';
import { Sound } from './core/audio.js';
import { Input } from './core/input.js';
import { Governor, LEVELS, guess } from './core/quality.js';
import { SETTINGS, read, write } from './core/save.js';
import { LightField } from './render/field.js';
import { Fx } from './render/fx.js';
import { U } from './render/materials.js';
import { Mood } from './render/mood.js';
import { Pipeline } from './render/pipeline.js';
import { makeSky, neonEnvironment } from './render/sky.js';
import { City, readModules } from './world/city.js';
import { Crowd } from './world/crowd.js';
import { HOOKS, KERB, START } from './world/layout.js';
import { Shadows } from './world/shadows.js';
import { NUAN, Stage, dress } from './world/stage.js';
import { Traffic } from './world/traffic.js';
import { Weather } from './world/weather.js';
import { Wind } from './world/wind.js';
import { Hero } from './actors/hero.js';
import { Mekha } from './actors/mekha.js';
import { People } from './actors/people.js';
import { Ship } from './actors/ship.js';
import { Squad } from './actors/squad.js';
import { Weapons } from './actors/weapons.js';
import { Winch } from './actors/winch.js';
import { Rig } from './camera.js';
import { Game } from './game.js';
import { Hud } from './ui/hud.js';
import { Menus } from './ui/menus.js';
import { Minimap } from './ui/minimap.js';
import { Talk } from './ui/talk.js';
import { Touch } from './ui/touch.js';

const query = new URLSearchParams(location.search);
const settings = {
  master: 0.8, music: 0.7, effects: 0.85, sens: 1, quality: guess(), calm: Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches),
  ...read(SETTINGS, {}),
};
if (LEVELS[query.get('q')]) settings.quality = query.get('q');
if (!LEVELS[settings.quality]) settings.quality = guess();
const menus = new Menus(settings);
const pause = () => new Promise((done) => { setTimeout(done, 0); });

async function boot() {
  const canvas = document.getElementById('view');
  const quality = LEVELS[settings.quality];
  const renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.toneMapping = NoToneMapping;
  renderer.info.autoReset = false;
  const pipe = new Pipeline(renderer, quality);
  const scene = new Scene();
  const assets = new Assets((k) => menus.progress(k * 0.7));
  const [street, things, folk, kram, kramMeta, kitColor, kitSurface, wallsColor, wallsSurface, signs, noise] = await Promise.all([
    assets.model('street'), assets.model('things'), assets.model('people'), assets.model('kram'), assets.json('models/kram.json'),
    assets.image('textures/kit_color.webp'), assets.image('textures/kit_surface.webp'), assets.image('textures/walls_color.webp'), assets.image('textures/walls_surface.webp'),
    assets.texture('textures/signs.webp', { color: true, anisotropy: 8 }), assets.texture('textures/noise.webp', { repeat: true }),
  ]);
  const parts = readModules(things);
  const city = new City({ ...readModules(street), ...parts }, { kitColor, kitSurface, wallsColor, wallsSurface, signs, noise }, quality);
  await city.build(renderer, { dress, tick: async (k) => { menus.progress(0.7 + k * 0.12); await pause(); } });
  const field = new LightField();
  field.bake(city.lights, city.solids);
  city.harden();
  menus.progress(0.92);
  await pause();
  U.uField.value = field.color;
  U.uFieldDir.value = field.dir;
  U.uFieldMin.value.copy(field.min);
  U.uFieldInv.value.copy(field.inv);
  scene.add(city.root, makeSky());

  const { solids } = city;
  const fx = new Fx();
  const stage = new Stage(city, parts, fx);
  const wind = new Wind();
  const hero = new Hero(kram, kramMeta, solids, wind);
  const people = new People(readModules(folk), parts, kram.scene, hero.clips, kramMeta.grip, city.mat.kit, wind);
  hero.skin.material.envMap = neonEnvironment(renderer);
  hero.place(START.x, KERB, START.z, Math.PI + 0.2);
  const weapons = new Weapons(hero, stage, parts, kramMeta.grip, fx);
  const ship = new Ship(stage, parts, fx, solids, wind);
  const squad = new Squad(stage);
  const mekha = new Mekha(people, stage, fx);
  const nuan = people.make('nuan');
  nuan.place(NUAN.x, KERB, NUAN.z, NUAN.yaw);
  nuan.mood = 'work';
  const crowd = new Crowd(people, solids, scene, quality.crowd);
  const traffic = new Traffic(parts, city.mat.kit, scene, quality.traffic, solids);
  const weather = new Weather(noise, quality);
  const shadows = new Shadows();
  scene.add(stage.root, fx.root, hero.root, nuan.root, weather.root, shadows.mesh);
  const rig = new Rig(solids);
  const input = new Input(canvas);
  const sound = new Sound(settings);

  const winch = new Winch({ hero, solids, stage, fx, sound, hooks: HOOKS });

  const game = new Game({
    scene3d: scene, solids, fx, stage, hero, weapons, winch, ship, squad, mekha, nuan, crowd, traffic, weather, wind, shadows, rig, input, sound, settings,
    mood: new Mood(pipe.look), look: pipe.look, hud: new Hud(), map: new Minimap(), talk: new Talk(), touch: new Touch(input), menus,
  });

  const governor = new Governor((k) => pipe.squeeze(k));
  const fit = () => {
    pipe.resize(innerWidth, innerHeight);
    rig.aspect(innerWidth / innerHeight);
  };
  const apply = () => {
    const q = LEVELS[settings.quality];
    pipe.configure(q);
    weather.apply(q);
    crowd.limit = q.crowd;
    traffic.limit = q.traffic;
    city.props.far = q.detail ? 1 : 0.7;
    document.documentElement.classList.toggle('calm', settings.calm);
    fit();
  };
  addEventListener('resize', fit);
  let level = settings.quality;
  menus.onSettings = () => {
    write(SETTINGS, settings);
    sound.volumes();
    if (settings.quality !== level) governor.set(1);
    level = settings.quality;
    apply();
  };
  apply();

  const draw = () => {
    renderer.info.reset();
    city.props.update(rig.camera);
    pipe.render(scene, rig.camera);
  };

  mekha.appear(-3, KERB, 70, 0, 1);
  squad.wave(0, 1, hero.pos, 0);
  for (let i = 0; i < 3; i++) {
    game.step(0.016);
    draw();
    await pause();
  }
  game.home();
  menus.progress(1);
  menus.ready(game.savedLine());

  let last = performance.now();
  let held = false;
  let idle = 0;
  const frame = (now) => {
    requestAnimationFrame(frame);
    const real = (now - last) / 1000;
    if (real <= 0) return;
    last = now;
    if (held) return;
    if (game.mode === 'pause') {
      if (idle++ % 8 === 0) draw();
      return;
    }
    game.step(Math.min(0.05, real));
    draw();
    governor.frame(real);
  };
  requestAnimationFrame(frame);

  if (query.has('test')) {
    window.__krungmai = {
      game, hero, rig, city, pipe, scene, renderer, U, weather, input, settings, governor, draw, Vector3,
      hold: (v) => { held = v; last = performance.now(); },
      look(eye, at, fov = 58) {
        const cam = rig.camera;
        cam.position.set(...eye);
        cam.fov = fov;
        cam.updateProjectionMatrix();
        cam.lookAt(...at);
        cam.updateMatrixWorld();
        draw();
      },
    };
  }
  window.ready = true;
}

boot().catch((e) => {
  console.error(e);
  menus.fail('เปิดเมืองไม่สำเร็จ ลองโหลดหน้านี้ใหม่ หรือใช้เบราว์เซอร์ที่รองรับ WebGL 2');
});
