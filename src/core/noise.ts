import { RNG } from './rng';

// Seeded 2D gradient (Perlin-style) noise with fractal sum.
export class Noise2D {
  private perm = new Uint8Array(512);
  private gx = new Float32Array(256);
  private gy = new Float32Array(256);
  constructor(seed: number) {
    const rng = new RNG(seed);
    const p = Array.from({ length: 256 }, (_, i) => i);
    rng.shuffle(p);
    for (let i = 0; i < 512; i++) this.perm[i] = p[i & 255];
    for (let i = 0; i < 256; i++) {
      const a = rng.next() * Math.PI * 2;
      this.gx[i] = Math.cos(a);
      this.gy[i] = Math.sin(a);
    }
  }
  private grad(ix: number, iy: number, x: number, y: number): number {
    const h = this.perm[(ix & 255) + this.perm[iy & 255]];
    return this.gx[h] * (x - ix) + this.gy[h] * (y - iy);
  }
  noise(x: number, y: number): number {
    const x0 = Math.floor(x), y0 = Math.floor(y);
    const sx = x - x0, sy = y - y0;
    const u = sx * sx * sx * (sx * (sx * 6 - 15) + 10);
    const v = sy * sy * sy * (sy * (sy * 6 - 15) + 10);
    const n00 = this.grad(x0, y0, x, y);
    const n10 = this.grad(x0 + 1, y0, x, y);
    const n01 = this.grad(x0, y0 + 1, x, y);
    const n11 = this.grad(x0 + 1, y0 + 1, x, y);
    const a = n00 + u * (n10 - n00);
    const b = n01 + u * (n11 - n01);
    return (a + v * (b - a)) * 1.414; // ~[-1,1]
  }
  fbm(x: number, y: number, octaves = 5, lac = 2, gain = 0.5): number {
    let amp = 1, freq = 1, sum = 0, norm = 0;
    for (let i = 0; i < octaves; i++) {
      sum += amp * this.noise(x * freq, y * freq);
      norm += amp;
      amp *= gain;
      freq *= lac;
    }
    return sum / norm;
  }
  ridged(x: number, y: number, octaves = 4): number {
    let amp = 0.5, freq = 1, sum = 0;
    for (let i = 0; i < octaves; i++) {
      const n = 1 - Math.abs(this.noise(x * freq, y * freq));
      sum += n * n * amp;
      amp *= 0.5;
      freq *= 2.1;
    }
    return sum;
  }
}
