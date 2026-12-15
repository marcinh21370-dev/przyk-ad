import { describe, expect, it } from 'vitest';
import { detectBlobs } from '../../src/core/blobs';

/** Synthetic photo: uneven light, noise, discs of known count (stand-in for AK-17, which needs real photos). */
function scene(w: number, h: number, discs: [number, number, number][], dark = true, seed = 1) {
  let s = seed;
  const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const g = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = dark ? 150 + (80 * x) / w : 40 + (40 * x) / w; // light falls off across the picture
      for (const [cx, cy, r] of discs) if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) v = dark ? 60 + (60 * x) / w : 200;
      g[y * w + x] = Math.max(0, Math.min(255, v + (rnd() - 0.5) * 20));
    }
  }
  return g;
}

function grid(n: number, w: number, h: number, r: number): [number, number, number][] {
  const cols = Math.ceil(Math.sqrt((n * w) / h)), dx = w / (cols + 1), rows = Math.ceil(n / cols), dy = h / (rows + 1);
  return Array.from({ length: n }, (_, i) => [dx * ((i % cols) + 1), dy * (Math.floor(i / cols) + 1), r]);
}

describe('XR-4 detection suggestions', () => {
  it('counts separated dark objects under uneven light', () => {
    for (const n of [12, 37, 60]) {
      const found = detectBlobs(scene(480, 360, grid(n, 480, 360, 7)), 480, 360);
      expect(found).toHaveLength(n);
      expect(found.some((f) => f.merged)).toBe(false);
    }
  });
  it('light objects on a dark background', () => {
    expect(detectBlobs(scene(400, 300, grid(20, 400, 300, 6), false), 400, 300, false)).toHaveLength(20);
  });
  it('touching objects are one component marked as merged', () => {
    const discs = grid(10, 400, 300, 7);
    discs.push([30, 280, 7], [42, 280, 7]); // two touching objects in a corner
    const found = detectBlobs(scene(400, 300, discs), 400, 300);
    expect(found).toHaveLength(11);
    expect(found.filter((f) => f.merged)).toHaveLength(1);
  });
});
