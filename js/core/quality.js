export const LEVELS = {
  high: { name: 'high', scale: 1, maxRatio: 1.25, samples: 4, mirror: 0.5, mirrorFar: 130, haze: 10, bloom: 6, rain: 5200, splash: 420, crowd: 14, traffic: 22, detail: 1 },
  medium: { name: 'medium', scale: 0.9, maxRatio: 1, samples: 2, mirror: 0.4, mirrorFar: 90, haze: 7, bloom: 5, rain: 3000, splash: 240, crowd: 10, traffic: 16, detail: 1 },
  low: { name: 'low', scale: 0.72, maxRatio: 1.25, samples: 0, mirror: 0.3, mirrorFar: 60, haze: 0, bloom: 4, rain: 1300, splash: 90, crowd: 6, traffic: 9, detail: 0 },
};

export const guess = () => (window.matchMedia?.('(pointer: coarse)').matches ? 'low' : 'high');

/** Lowers the render scale when frames run long and raises it again when there is room. */
export class Governor {
  constructor(apply) {
    this.apply = apply;
    this.k = 1;
    this.avg = 16;
    this.wait = 3;
    this.calm = 0;
    this.on = true;
  }

  frame(dt) {
    if (!this.on || dt > 0.25) return;
    this.avg += (dt * 1000 - this.avg) * 0.04;
    this.wait -= dt;
    if (this.wait > 0) return;
    if (this.avg > 19.5 && this.k > 0.62) this.set(this.k - 0.1);
    else if (this.avg < 16.9 && this.k < 1 && this.calm++ > 3) this.set(this.k + 0.05);
    else this.wait = 1;
  }

  set(k) {
    this.k = Math.min(1, Math.max(0.6, k));
    this.wait = 2.5;
    this.calm = 0;
    this.apply(this.k);
  }
}
