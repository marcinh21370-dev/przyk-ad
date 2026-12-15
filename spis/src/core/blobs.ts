/** XR-4 suggestion: centre of one object, in 0…1 of the image; `merged` = probably touching objects. */
export interface Found { x: number; y: number; area: number; merged: boolean }

/**
 * XR-4: suggestions only — adaptive threshold (pixel against the local mean, Bradley), 8-connected
 * components, size filter. Components far larger than the median are likely stuck-together objects.
 */
export function detectBlobs(gray: ArrayLike<number>, w: number, h: number, dark = true, t = 0.15): Found[] {
  const W = w + 1, I = new Float64Array(W * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += gray[y * w + x];
      I[(y + 1) * W + x + 1] = I[y * W + x + 1] + row;
    }
  }
  const r = Math.max(4, Math.round(Math.max(w, h) / 16)); // window ≈ 1/8 of the image
  const fg = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h - 1, y + r);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w - 1, x + r);
      const sum = I[(y1 + 1) * W + x1 + 1] - I[y0 * W + x1 + 1] - I[(y1 + 1) * W + x0] + I[y0 * W + x0];
      // At least 12 grey levels from the local mean: sensor noise on a dark background is not an object.
      const m = sum / ((x1 - x0 + 1) * (y1 - y0 + 1)), d = Math.max(m * t, 12), v = gray[y * w + x];
      fg[y * w + x] = dark ? +(v < m - d) : +(v > m + d);
    }
  }
  const seen = new Uint8Array(w * h), stack = new Int32Array(w * h);
  const comps: { area: number; sx: number; sy: number }[] = [];
  for (let i = 0; i < w * h; i++) {
    if (!fg[i] || seen[i]) continue;
    let n = 0, area = 0, sx = 0, sy = 0;
    stack[n++] = i;
    seen[i] = 1;
    while (n) {
      const j = stack[--n], x = j % w, y = (j - x) / w;
      area++;
      sx += x;
      sy += y;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, yy = y + dy, k = yy * w + xx;
          if (xx >= 0 && yy >= 0 && xx < w && yy < h && fg[k] && !seen[k]) {
            seen[k] = 1;
            stack[n++] = k;
          }
        }
      }
    }
    comps.push({ area, sx, sy });
  }
  const minA = Math.max(4, w * h * 0.00002), maxA = w * h * 0.2;
  const sized = comps.filter((c) => c.area >= minA && c.area <= maxA);
  if (!sized.length) return [];
  const sorted = sized.map((c) => c.area).sort((a, b) => a - b), med = sorted[sorted.length >> 1];
  return sized.filter((c) => c.area >= med * 0.3).map((c) => ({ x: c.sx / c.area / w, y: c.sy / c.area / h, area: c.area, merged: c.area > med * 1.8 }));
}
