import { $, say, show } from './dom.js';

const SCREENS = ['title', 'pause', 'settings', 'choice', 'end'];

/** Every full-screen choice: which one is open, where the keyboard is, and the settings form. */
export class Menus {
  constructor(settings) {
    this.settings = settings;
    this.current = 'title';
    this.back = null;
    this.on = {};
    this.onSettings = () => {};
    this.onPress = () => {};
    $('ui').addEventListener('click', (e) => {
      const b = e.target.closest('[data-do]');
      if (!b) return;
      this.onPress();
      const act = b.dataset.do;
      if (act === 'settings') this.open('settings', this.current);
      else if (act === 'back') this.open(this.back);
      else this.on[act]?.();
    });
    window.addEventListener('keydown', (e) => this.key(e));
    const form = $('settings-form');
    form.addEventListener('submit', (e) => e.preventDefault());
    form.addEventListener('input', () => {
      const f = form.elements;
      Object.assign(this.settings, { master: +f.master.value, music: +f.music.value, effects: +f.effects.value, sens: +f.sens.value, quality: f.quality.value, calm: f.calm.checked });
      this.onSettings();
    });
    this.fill();
  }

  fill() {
    const f = $('settings-form').elements;
    for (const k of ['master', 'music', 'effects', 'sens', 'quality']) f[k].value = this.settings[k];
    f.calm.checked = this.settings.calm;
  }

  open(name, back = null) {
    for (const s of SCREENS) show($(s), s === name);
    this.current = name;
    if (name === 'settings') {
      this.back = back;
      this.fill();
    }
    if (name) this.list()[0]?.focus({ preventScroll: true });
  }

  list() {
    return this.current ? [...$(this.current).querySelectorAll('button, input')].filter((b) => b.offsetParent) : [];
  }

  key(e) {
    if (!this.current) return;
    const step = { ArrowDown: 1, ArrowUp: -1, KeyS: 1, KeyW: -1 }[e.code];
    if (step && !(e.target.type === 'radio')) {
      const all = this.list();
      const i = all.indexOf(document.activeElement);
      e.preventDefault();
      all[(i + step + all.length) % all.length]?.focus();
    }
  }

  /** Esc: step back out of settings, or say that nothing was handled. */
  escape() {
    if (this.current === 'settings') this.open(this.back);
    else if (this.current === 'choice') this.on.no?.();
    else return false;
    return true;
  }

  progress(k) {
    $('wind-hand').style.transform = `rotate(${(k * 354).toFixed(1)}deg)`;
    $('wind').setAttribute('aria-valuenow', String(Math.round(k * 100)));
  }

  ready(saved) {
    show($('wind'), false);
    show($('title-menu'), true);
    this.saved(saved);
  }

  saved(text) {
    show($('title-menu').querySelector('[data-do="continue"]'), Boolean(text));
    say($('saved'), text || '');
    if (this.current === 'title') this.list()[0]?.focus({ preventScroll: true });
  }

  fail(text) {
    show($('wind'), false);
    show($('fail'), true);
    say($('fail'), text);
  }

  choose(title, text, yes) {
    say($('choice-title'), title);
    say($('choice-text'), text);
    say($('choice-yes'), yes);
    this.open('choice');
    $('choice').querySelector('[data-do="no"]').focus({ preventScroll: true });
  }

  end(title, text) {
    say($('end-title'), title);
    say($('end-text'), text);
    $('end').classList.add('is-away');
    this.open('end');
    void $('end').offsetWidth;
    $('end').classList.remove('is-away');
  }
}
