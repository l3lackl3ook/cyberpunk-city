import { Vector3 } from '../../vendor/three/three.module.min.js';
import { clamp } from '../core/mathx.js';
import { $, say, show } from './dom.js';

const v = new Vector3();

/** What stays on screen while playing: the job ticket, the way there and what is in the hand. */
export class Hud {
  constructor() {
    this.root = $('hud');
    this.ticketBox = $('ticket');
    this.beaconBox = $('beacon');
    this.way = this.beaconBox.querySelector('b');
    this.kitBox = $('kit');
    this.hookBox = $('hook');
    this.toastBox = $('toast');
    this.cells = '';
    this.waitToast = 0;
    this.waitHint = 0;
    $('prompt').addEventListener('click', () => this.onPrompt());
    $('stop').addEventListener('click', () => this.onStop());
    this.onPrompt = this.onStop = () => {};
  }

  visible(on) {
    show(this.root, on);
  }

  ticket(no, title, goal) {
    this.ticketBox.classList.add('is-new');
    say($('ticket-no'), `ใบงานที่ ${no}`);
    say($('ticket-title'), title);
    say($('ticket-goal'), goal);
    this.count(null);
    this.bar(null);
    void this.ticketBox.offsetWidth;
    this.ticketBox.classList.remove('is-new');
  }

  count(text) {
    show($('ticket-count'), Boolean(text));
    if (text) say($('ticket-count'), text);
  }

  bar(k) {
    const box = $('ticket-bar');
    show(box, k !== null);
    if (k !== null) box.firstElementChild.style.transform = `scaleX(${Math.max(0, k).toFixed(3)})`;
  }

  prompt(text) {
    show($('prompt'), Boolean(text));
    if (text) say($('prompt').lastElementChild, text);
  }

  toast(text, seconds = 2.6) {
    say(this.toastBox, text);
    show(this.toastBox, true);
    this.toastBox.classList.add('is-away');
    void this.toastBox.offsetWidth;
    this.toastBox.classList.remove('is-away');
    this.waitToast = seconds;
  }

  hint(text, seconds = 9) {
    show($('hint'), Boolean(text));
    say($('hint'), text || '');
    this.waitHint = seconds;
  }

  kit(name, tank, size) {
    show(this.kitBox, Boolean(name));
    if (!name) return;
    say(this.kitBox.firstElementChild, name);
    const full = size ? Math.floor(tank) : 0;
    const state = `${size}:${full}`;
    if (state === this.cells) return;
    this.cells = state;
    this.kitBox.lastElementChild.innerHTML = Array.from({ length: size }, (_, i) => `<i${i < full ? ' class="on"' : ''}></i>`).join('');
  }

  reticle(mode) {
    show($('reticle'), Boolean(mode));
    $('reticle').classList.toggle('on', mode === 'on');
  }

  /** The amber mark over the goal, held at the edge of the screen when the goal is outside it. */
  beacon(goal, camera, from) {
    show(this.beaconBox, Boolean(goal));
    if (!goal) return;
    v.set(goal.x, goal.y, goal.z);
    const far = Math.hypot(goal.x - from.x, goal.y - from.y - 1, goal.z - from.z);
    v.applyMatrix4(camera.matrixWorldInverse);
    const behind = v.z > -0.1;
    v.applyMatrix4(camera.projectionMatrix);
    let { x, y } = v;
    if (behind) { x = -x; y = -1; }
    const W = innerWidth;
    const H = innerHeight;
    const mx = 1 - 70 / W;
    const my = 1 - 64 / H;
    const k = Math.max(Math.abs(x) / mx, Math.abs(y) / my, behind ? 1 : 0);
    if (k > 1 || behind) { x /= k || 1; y /= k || 1; }
    this.beaconBox.style.transform = `translate(${((x * 0.5 + 0.5) * W).toFixed(1)}px, ${((0.5 - y * 0.5) * H).toFixed(1)}px)`;
    say(this.way, `${Math.round(far)} ม.`);
  }

  /** A bracket round the brass ring the arm would catch. */
  hook(p, camera) {
    show(this.hookBox, Boolean(p));
    if (!p) return;
    v.set(p.x, p.y, p.z).applyMatrix4(camera.matrixWorldInverse).applyMatrix4(camera.projectionMatrix);
    const x = clamp((v.x * 0.5 + 0.5) * innerWidth, 40, innerWidth - 40);
    const y = clamp((0.5 - v.y * 0.5) * innerHeight, 40, innerHeight - 40);
    this.hookBox.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
  }

  update(dt) {
    if (this.waitToast > 0 && (this.waitToast -= dt) <= 0) this.toastBox.classList.add('is-away');
    if (this.waitHint > 0 && (this.waitHint -= dt) <= 0) this.hint(null);
  }
}
