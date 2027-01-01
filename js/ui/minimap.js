import { CANAL, GAP, GROUND, TOWER, plots } from '../world/layout.js';
import { SPRING } from '../actors/winch.js';
import { $ } from './dom.js';

const X0 = -90;
const Z0 = -140;
const W = 190;
const H = 260;
const PX = 4;
const TAU = Math.PI * 2;

/** The pocket watch: streets around the player, north, the goal, his health as the rim and the arm's spring as three marks. */
export class Minimap {
  constructor() {
    this.canvas = $('map');
    this.g = this.canvas.getContext('2d');
    this.wait = 0;
    this.sheet = document.createElement('canvas');
    this.sheet.width = W * PX;
    this.sheet.height = H * PX;
    const g = this.sheet.getContext('2d');
    g.scale(PX, PX);
    g.translate(-X0, -Z0);
    g.fillStyle = '#1d2440';
    g.fillRect(X0, Z0, W, H);
    g.fillStyle = '#2f7f8c';
    for (const q of [CANAL, GAP]) g.fillRect(q.x0, q.z0, q.x1 - q.x0, q.z1 - q.z0);
    for (const [x0, x1, z0, z1, , m] of GROUND) {
      g.fillStyle = m === 'asphalt' ? '#8f8a86' : m === 'pavers' ? '#c4b594' : '#b3a88f';
      g.fillRect(x0, z0, x1 - x0, z1 - z0);
    }
    g.fillStyle = '#8f8a86';
    g.fillRect(-8, -39.5, 16, 15);
    g.fillStyle = '#4a4668';
    g.strokeStyle = '#1d2440';
    g.lineWidth = 0.4;
    for (const p of plots()) {
      const alongX = p.nx === 0;
      const w = alongX ? p.w : p.d;
      const d = alongX ? p.d : p.w;
      g.fillRect(p.cx - w / 2, p.cz - d / 2, w, d);
      g.strokeRect(p.cx - w / 2, p.cz - d / 2, w, d);
    }
    g.fillStyle = '#b98a3a';
    g.beginPath();
    for (let i = 0; i < 8; i++) g.lineTo(TOWER.x + Math.cos((i + 0.5) * TAU / 8) * 13, TOWER.z + Math.sin((i + 0.5) * TAU / 8) * 13);
    g.fill();
  }

  /** marks: [{x, z, color, shape}] */
  /** spring: how many turns the arm has left, with the turn being wound as a fraction */
  update(dt, { at, yaw, body, health, marks, metres, spring }) {
    this.wait -= dt;
    if (this.wait > 0) return;
    this.wait = 0.05;
    const { g } = this;
    const S = this.canvas.width;
    const c = S / 2;
    const R = c - 20;
    const k = R / metres;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, S, S);
    g.save();
    g.beginPath();
    g.arc(c, c, R, 0, TAU);
    g.fillStyle = '#1d2440';
    g.fill();
    g.clip();
    g.translate(c, c);
    g.rotate(yaw - Math.PI);
    g.scale(k, k);
    g.drawImage(this.sheet, X0 - at.x, Z0 - at.z, W, H);
    g.restore();

    const spot = (x, z) => {
      const a = yaw - Math.PI;
      const dx = (x - at.x) * k;
      const dz = (z - at.z) * k;
      let px = dx * Math.cos(a) - dz * Math.sin(a);
      let pz = dx * Math.sin(a) + dz * Math.cos(a);
      const l = Math.hypot(px, pz);
      const out = l > R - 12;
      if (out) { px *= (R - 12) / l; pz *= (R - 12) / l; }
      return [c + px, c + pz, out];
    };
    for (const m of marks) {
      const [x, z, out] = spot(m.x, m.z);
      if (out && m.shape === 'dot') continue;
      g.save();
      g.translate(x, z);
      g.fillStyle = m.color;
      g.strokeStyle = '#1b1206';
      g.lineWidth = 4;
      g.beginPath();
      if (m.shape === 'dot') g.arc(0, 0, 8, 0, TAU);
      else { g.rotate(Math.PI / 4); g.rect(-11, -11, 22, 22); }
      g.stroke();
      g.fill();
      g.restore();
    }

    g.save();
    g.translate(c, c);
    g.rotate(yaw - body);
    g.beginPath();
    g.moveTo(0, -17);
    g.lineTo(12, 13);
    g.lineTo(0, 6);
    g.lineTo(-12, 13);
    g.closePath();
    g.fillStyle = '#fff6e0';
    g.strokeStyle = '#1b1206';
    g.lineWidth = 4;
    g.stroke();
    g.fill();
    g.restore();

    g.lineWidth = 14;
    g.strokeStyle = '#160f06';
    g.beginPath();
    g.arc(c, c, R + 9, 0, TAU);
    g.stroke();
    g.lineWidth = 9;
    g.strokeStyle = health > 0.35 ? '#ffb347' : '#ff5a3c';
    g.beginPath();
    g.arc(c, c, R + 9, -Math.PI / 2, -Math.PI / 2 + TAU * Math.max(0, health));
    g.stroke();

    for (let i = 0; i < SPRING; i++) {
      const a = Math.PI / 2 + (1 - i) * 0.62;
      const arc = (k, color, width) => {
        g.lineWidth = width;
        g.strokeStyle = color;
        g.beginPath();
        g.arc(c, c, R - 9, a + 0.25, a + 0.25 - 0.5 * k, true);
        g.stroke();
      };
      arc(1, '#160f06', 13);
      const k = Math.max(0, Math.min(1, spring - i));
      if (k > 0) arc(k, k === 1 ? '#5fe3e8' : '#2f8f96', 7);
    }

    const n = yaw - Math.PI;
    const nx = c + Math.sin(n) * (R - 18);
    const nz = c - Math.cos(n) * (R - 18);
    g.fillStyle = '#b5332e';
    g.beginPath();
    g.arc(nx, nz, 15, 0, TAU);
    g.fill();
    g.fillStyle = '#fff6e0';
    g.font = '700 22px "Chakra Petch", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('น', nx, nz + 1);
  }
}
