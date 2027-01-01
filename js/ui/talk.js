import { WHO } from '../story/script.js';
import { $, say, show } from './dom.js';

const FACES = { kram: 0, nuan: 1, mekha: 2, fueang: 3 };
const PER_SECOND = 46;
const letters = (text) => {
  if (Intl.Segmenter) return Array.from(new Intl.Segmenter('th', { granularity: 'grapheme' }).segment(text), (s) => s.segment);
  return text.match(/[\s\S][\u0E31\u0E34-\u0E3A\u0E47-\u0E4E]*/gu) || [];
};

/** The enamel plate where people speak. One line at a time; the player sets the pace. */
export class Talk {
  constructor() {
    this.box = $('talk');
    this.lines = [];
    this.open = false;
    this.onLetter = () => {};
    $('talk-next').addEventListener('click', () => this.next());
    $('talk-skip').addEventListener('click', () => this.finish());
    this.box.addEventListener('pointerdown', (e) => { if (!e.target.closest('button')) this.next(); });
  }

  play(lines, onLine = () => {}) {
    this.close();
    this.lines = lines;
    this.onLine = onLine;
    this.i = -1;
    this.open = true;
    show(this.box, true);
    return new Promise((done) => {
      this.done = done;
      this.step();
    });
  }

  step() {
    this.i++;
    if (this.i >= this.lines.length) {
      this.finish();
      return;
    }
    const [who, text] = this.lines[this.i];
    this.who = who;
    this.box.dataset.who = who;
    $('talk-face').style.backgroundPosition = `${FACES[who] / 3 * 100}% 0`;
    say($('talk-name'), WHO[who].name);
    say($('talk-role'), WHO[who].role);
    say($('talk-live'), `${WHO[who].name}: ${text}`);
    this.letters = letters(text);
    this.shown = 0;
    this.t = 0;
    this.draw();
    this.onLine(who, this.i);
  }

  draw() {
    say($('talk-said'), this.letters.slice(0, this.shown).join(''));
    say($('talk-rest'), this.letters.slice(this.shown).join(''));
  }

  get typing() {
    return this.open && this.shown < this.letters.length;
  }

  next() {
    if (!this.open) return;
    if (this.typing) {
      this.shown = this.letters.length;
      this.draw();
    } else this.step();
  }

  finish() {
    if (!this.open) return;
    const { done } = this;
    this.close();
    done();
  }

  close() {
    this.open = false;
    this.done = null;
    show(this.box, false);
  }

  update(dt) {
    if (!this.typing) return;
    this.t += dt * PER_SECOND;
    const n = Math.min(this.letters.length, Math.floor(this.t));
    if (n === this.shown) return;
    if (Math.floor(n / 3) !== Math.floor(this.shown / 3)) this.onLetter(this.who);
    this.shown = n;
    this.draw();
  }
}
