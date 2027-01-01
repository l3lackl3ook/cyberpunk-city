import { $, show } from './dom.js';

const REACH = 52;

/** Two thumbs: the left half walks, the right half looks, and only the buttons that matter now are drawn. */
export class Touch {
  constructor(input) {
    this.input = input;
    this.root = $('touch');
    this.pads = $('pads');
    this.stick = $('stick');
    this.knob = this.stick.firstElementChild;
    this.move = null;
    this.look = null;
    const field = $('field');
    field.addEventListener('pointerdown', (e) => this.down(e));
    field.addEventListener('pointermove', (e) => this.drag(e));
    for (const n of ['pointerup', 'pointercancel']) field.addEventListener(n, (e) => this.up(e));
    for (const b of this.pads.querySelectorAll('button')) {
      const key = b.dataset.key;
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        b.setPointerCapture(e.pointerId);
        b.classList.add('on');
        input.press(key);
      });
      for (const n of ['pointerup', 'pointercancel']) b.addEventListener(n, () => { b.classList.remove('on'); input.release(key); });
      b.addEventListener('contextmenu', (e) => e.preventDefault());
    }
    addEventListener('resize', () => this.home());
    this.home();
  }

  home() {
    this.place(Math.max(92, innerWidth * 0.13), innerHeight - Math.max(92, innerHeight * 0.2));
    this.knob.style.transform = '';
    this.stick.classList.remove('on');
  }

  place(x, y) {
    this.cx = x;
    this.cy = y;
    this.stick.style.transform = `translate(${x}px, ${y}px)`;
  }

  down(e) {
    if (e.pointerType === 'mouse') return;
    this.input.use('touch');
    $('field').setPointerCapture(e.pointerId);
    if (e.clientX < innerWidth * 0.45 && this.move === null) {
      this.move = e.pointerId;
      this.stick.classList.add('on');
      this.place(e.clientX, e.clientY);
      this.steer(e);
    } else if (this.look === null) {
      this.look = { id: e.pointerId, x: e.clientX, y: e.clientY };
    }
  }

  drag(e) {
    if (e.pointerId === this.move) this.steer(e);
    else if (this.look?.id === e.pointerId) {
      this.input.look.x += (e.clientX - this.look.x) * 2.4;
      this.input.look.y += (e.clientY - this.look.y) * 2.1;
      this.look.x = e.clientX;
      this.look.y = e.clientY;
    }
  }

  steer(e) {
    let dx = e.clientX - this.cx;
    let dy = e.clientY - this.cy;
    const l = Math.hypot(dx, dy);
    const k = Math.min(1, l / REACH);
    if (l > REACH) { dx *= REACH / l; dy *= REACH / l; }
    this.knob.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
    const { stick } = this.input;
    stick.x = k < 0.14 ? 0 : dx / REACH;
    stick.y = k < 0.14 ? 0 : -dy / REACH;
    if (l > REACH * 1.45) this.input.press('sprint');
    else this.input.release('sprint');
  }

  up(e) {
    if (e.pointerId === this.move) {
      this.move = null;
      this.input.stick.x = this.input.stick.y = 0;
      this.input.release('sprint');
      this.home();
    } else if (this.look?.id === e.pointerId) this.look = null;
  }

  drop() {
    this.move = this.look = null;
    this.home();
    for (const b of this.pads.children) b.classList.remove('on');
  }

  /** mode: calm (nothing to fight), walk (weapons), ship; arm: can the clockwork arm do something here */
  update(on, mode, arm) {
    show(this.root, on);
    if (this.pads.dataset.mode !== mode) this.pads.dataset.mode = mode;
    const word = arm ? 'on' : 'off';
    if (this.pads.dataset.arm !== word) this.pads.dataset.arm = word;
  }
}
