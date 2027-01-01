const KEYS = {
  KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  ShiftLeft: 'sprint', ShiftRight: 'sprint', Space: 'dodge', KeyE: 'interact', Enter: 'interact', Digit1: 'gun', Digit2: 'sword', KeyQ: 'swap',
  KeyF: 'arm', KeyC: 'sink', ControlLeft: 'sink', KeyR: 'aimToggle', KeyM: 'map',
};

/**
 * One description of what the player wants, whatever they hold: keys, mouse or a phone.
 * `held` lasts while pressed, `tapped` is true for one step.
 */
export class Input {
  constructor(surface) {
    this.surface = surface;
    this.held = new Set();
    this.taps = new Set();
    this.look = { x: 0, y: 0 };
    this.stick = { x: 0, y: 0 };
    this.locked = false;
    this.refused = false;
    this.leaving = false;
    this.dragging = false;
    this.enabled = false;
    this.device = window.matchMedia?.('(pointer: coarse)').matches ? 'touch' : 'keys';
    this.onPause = () => {};
    this.onDevice = () => {};

    window.addEventListener('keydown', (e) => this.key(e, true));
    window.addEventListener('keyup', (e) => this.key(e, false));
    window.addEventListener('blur', () => this.clear());
    surface.addEventListener('contextmenu', (e) => e.preventDefault());
    surface.addEventListener('pointerdown', (e) => this.pointer(e, true));
    window.addEventListener('pointerup', (e) => this.pointer(e, false));
    window.addEventListener('pointermove', (e) => this.move(e));
    document.addEventListener('pointerlockchange', () => {
      const was = this.locked;
      this.locked = document.pointerLockElement === surface;
      if (was && !this.locked && !this.leaving) this.onPause();
      this.leaving = false;
    });
    document.addEventListener('pointerlockerror', () => { this.refused = true; });
  }

  use(device) {
    if (this.device === device) return;
    this.device = device;
    this.onDevice(device);
  }

  key(e, down) {
    if (e.code === 'Escape' || e.code === 'KeyP') {
      if (down && !e.repeat) this.onPause();
      return;
    }
    const name = KEYS[e.code];
    if (!name) return;
    if (this.enabled) e.preventDefault();
    if (down) {
      this.use('keys');
      if (!e.repeat) this.press(name);
    } else this.release(name);
  }

  press(name) {
    if (!this.enabled) return;
    this.held.add(name);
    this.taps.add(name);
  }

  release(name) {
    this.held.delete(name);
  }

  pointer(e, down) {
    if (e.pointerType === 'touch') return;
    if (!down) {
      this.dragging = false;
      this.release(e.button === 2 ? 'aim' : 'fire');
      return;
    }
    if (!this.enabled) return;
    this.use('keys');
    this.dragging = true;
    if (!this.locked && !this.refused) {
      this.lock();
      return;
    }
    if (e.button === 2) this.press('aim');
    else if (e.button === 0) this.press('fire');
  }

  move(e) {
    if (!this.enabled || e.pointerType === 'touch') return;
    if (this.locked || this.dragging) {
      this.look.x += e.movementX || 0;
      this.look.y += e.movementY || 0;
    }
  }

  lock() {
    try {
      const wait = this.surface.requestPointerLock?.();
      wait?.catch?.(() => { this.refused = true; });
      if (!this.surface.requestPointerLock) this.refused = true;
    } catch { this.refused = true; }
  }

  free() {
    if (!document.pointerLockElement) return;
    this.leaving = true;
    document.exitPointerLock?.();
  }

  clear() {
    this.held.clear();
    this.taps.clear();
    this.stick.x = this.stick.y = 0;
    this.look.x = this.look.y = 0;
    this.dragging = false;
  }

  enable(on) {
    this.enabled = on;
    if (!on) this.clear();
  }

  tapped(name) {
    return this.taps.has(name);
  }

  axis() {
    const h = this.held;
    let x = (h.has('right') ? 1 : 0) - (h.has('left') ? 1 : 0) + this.stick.x;
    let y = (h.has('up') ? 1 : 0) - (h.has('down') ? 1 : 0) + this.stick.y;
    const l = Math.hypot(x, y);
    if (l > 1) { x /= l; y /= l; }
    return { x, y, l: Math.min(1, l) };
  }

  takeLook() {
    const out = { x: this.look.x, y: this.look.y };
    this.look.x = this.look.y = 0;
    return out;
  }

  endStep() {
    this.taps.clear();
  }
}
