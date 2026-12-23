// Finds the inner edge of the customer's own frame around each eye.
// The lens opening is modelled as an asymmetric superellipse and fitted to the photo
// by maximising the "bright inside → dark rim outside" edge along its outline.
import { irisInfo } from './core.js';

export function contour(p, N = 96, inset = 0) {
  const pts = [], e = 2 / p.n;
  for (let i = 0; i < N; i++) {
    const t = i / N * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
    const ax = (c >= 0 ? p.aR : p.aL) - inset, by = (s >= 0 ? p.bB : p.bT) - inset;
    pts.push([p.cx + ax * Math.sign(c) * Math.abs(c) ** e, p.cy + by * Math.sign(s) * Math.abs(s) ** e]);
  }
  return pts;
}
// Lens shapes as smooth outlines in a -1..1 box (y down, +x = nose side). Every shape stays clean at any size.
const mk = (n, f) => { const e = 2 / n, p = []; for (let i = 0; i < 96; i++) { const t = i / 96 * Math.PI * 2, c = Math.cos(t), s = Math.sin(t); p.push(f(Math.sign(c) * Math.abs(c) ** e, Math.sign(s) * Math.abs(s) ** e)); }
  const X = p.map(q => q[0]), Y = p.map(q => q[1]), l = Math.min(...X), r = Math.max(...X), a = Math.min(...Y), b = Math.max(...Y); return p.map(([x, y]) => [(x - l) / (r - l) * 2 - 1, (y - a) / (b - a) * 2 - 1]); };
const up = y => Math.max(0, .5 - y / 2) ** 2, dn = y => Math.max(0, .5 + y / 2) ** 2;
export const SHAPES = {
  round: { n: 'Round', p: mk(2, (x, y) => [x, y]) },
  panto: { n: 'Panto', p: mk(2.4, (x, y) => [x * (1 - .09 * y), y]) },
  soft: { n: 'Soft square', p: mk(3, (x, y) => [x * (1 - .06 * y), y]) },
  rect: { n: 'Rectangle', p: mk(4.6, (x, y) => [x * (1 - .04 * y), y]) },
  way: { n: 'Wayfarer', p: mk(3.4, (x, y) => [x * (1 - .13 * y), y - .16 * -x * up(y)]) },
  cat: { n: 'Cat-eye', p: mk(2.9, (x, y) => [x * (1 - .10 * y) - .10 * Math.max(0, -x) * up(y), y - .34 * -x * up(y)]) },
  pilot: { n: 'Aviator', p: mk(2.7, (x, y) => [x * (1 - .05 * y) - .34 * Math.max(0, x) * dn(y), y + .16 * -x * dn(y)]) },
};
export const bbox = p => ({ l: p.cx - p.aL, r: p.cx + p.aR, t: p.cy - p.bT, b: p.cy + p.bB });
export const fromBox = b => ({ cx: (b.l + b.r) / 2, cy: (b.t + b.b) / 2, aL: (b.r - b.l) / 2, aR: (b.r - b.l) / 2, bT: (b.b - b.t) / 2, bB: (b.b - b.t) / 2, n: 3.2 });

export function fitLenses(img, photo) {
  const { R, L } = photo;
  const fw = L.r - R.l, fh = Math.max(R.b, L.b) - Math.min(R.t, L.t);
  const x0 = Math.max(0, R.l - fw * .3), x1 = Math.min(img.width, L.r + fw * .3);
  const y0 = Math.max(0, Math.min(R.t, L.t) - fh * .8), y1 = Math.min(img.height, Math.max(R.b, L.b) + fh * .8);
  const k = Math.min(1, 800 / (x1 - x0)), W = Math.max(2, Math.round((x1 - x0) * k)), H = Math.max(2, Math.round((y1 - y0) * k));
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true });
  try { g.filter = 'blur(1px)'; } catch { }
  g.drawImage(img, x0, y0, x1 - x0, y1 - y0, 0, 0, W, H);
  const d = g.getImageData(0, 0, W, H).data, lum = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) lum[i] = .299 * d[i * 4] + .587 * d[i * 4 + 1] + .114 * d[i * 4 + 2];
  const Lm = (x, y) => {           // bilinear luminance at image coords
    x = (x - x0) * k; y = (y - y0) * k;
    if (x < 0 || y < 0 || x >= W - 1 || y >= H - 1) return NaN;
    const xi = x | 0, yi = y | 0, fx = x - xi, fy = y - yi, i = yi * W + xi;
    return lum[i] * (1 - fx) * (1 - fy) + lum[i + 1] * fx * (1 - fy) + lum[i + W] * (1 - fx) * fy + lum[i + W + 1] * fx * fy;
  };
  let iris = null, eyes = null;
  if (photo.lm) {
    const ir = irisInfo(photo.lm, img.width, img.height); iris = ir;
    const P = i => ({ x: photo.lm[i].x * img.width, y: photo.lm[i].y * img.height });
    const e1 = [P(33), P(133)], e2 = [P(362), P(263)];
    eyes = (e1[0].x + e1[1].x) < (e2[0].x + e2[1].x) ? [e1, e2] : [e2, e1];
  }
  const step = 2 / k;
  const fit = (box, pupil, irisD, eye, seeds = []) => {
    const hw = eye ? Math.abs(eye[0].x - eye[1].x) / 2 : irisD * 1.3;
    const ok = p => p.n >= 1.7 && p.n <= 9 && p.aL > 0 && p.aR > 0 && p.bT > 0 && p.bB > 0 &&
      p.cx - p.aL < pupil.x - hw * 1.05 && p.cx + p.aR > pupil.x + hw * 1.05 &&
      p.cy - p.bT < pupil.y - irisD * .9 && p.cy + p.bB > pupil.y + irisD * .8 &&
      p.aL + p.aR < hw * 5.5 && p.bT + p.bB < hw * 4.5;
    const score = p => {
      const pts = contour(p, 72); let s = 0, n = 0;
      for (const [x, y] of pts) {
        let nx = x - p.cx, ny = y - p.cy; const m = Math.hypot(nx, ny) || 1; nx /= m; ny /= m;
        const a = Lm(x - nx * step, y - ny * step), b = Lm(x + nx * step, y + ny * step);
        if (isNaN(a) || isNaN(b)) continue;
        s += Math.max(0, a - b); n++;
      }
      return n > 40 ? s / n : 0;
    };
    let best = null, bestS = -1;
    const base = fromBox(box);
    const starts = seeds.length ? seeds : [.9, 1, 1.12].flatMap(sc => [2.4, 3.5, 5].map(n0 => ({ ...base, aL: base.aL * sc, aR: base.aR * sc, bT: base.bT * sc, bB: base.bB * sc, n: n0 })));
    for (let p of starts) {
      if (!ok(p)) continue;
      let s = score(p), st = (base.aL + base.bT) * .1;
      for (let round = 0; round < 8; round++, st *= .6) {
        for (const key of ['cx', 'cy', 'aL', 'aR', 'bT', 'bB', 'n']) {
          const dv = key === 'n' ? st / (base.aL + base.bT) * 10 : st;
          for (const sg of [1, -1]) {
            const q = { ...p, [key]: p[key] + sg * dv };
            if (!ok(q)) continue;
            const qs = score(q); if (qs > s) { p = q; s = qs; }
          }
        }
      }
      if (s > bestS) { bestS = s; best = p; }
    }
    return best ? { ...best, score: bestS } : { ...base, score: 0 };
  };
  const irisD = iris ? (iris.R.d + iris.L.d) / 2 : (R.r - R.l) / 4;
  const pR = photo.pR || iris?.R.c || { x: (R.l + R.r) / 2, y: (R.t + R.b) / 2 }, pL = photo.pL || iris?.L.c || { x: (L.l + L.r) / 2, y: (L.t + L.b) / 2 };
  let fr = fit(R, pR, irisD, eyes?.[0]), fl = fit(L, pL, irisD, eyes?.[1]);
  // Frames are symmetric: try each lens mirrored onto the other eye and keep whichever matches the photo better.
  const mirror = (q, from, to) => ({ cx: to.x + (from.x - q.cx), cy: q.cy + (to.y - from.y), aL: q.aR, aR: q.aL, bT: q.bT, bB: q.bB, n: q.n });
  const fl2 = fit(L, pL, irisD, eyes?.[1], [mirror(fr, pR, pL)]), fr2 = fit(R, pR, irisD, eyes?.[0], [mirror(fl, pL, pR)]);
  if (fl2.score > fl.score) fl = fl2;
  if (fr2.score > fr.score) fr = fr2;
  const edge = (pts, cx, cy) => { let s = 0, n = 0; for (const [x, y] of pts) { let nx = x - cx, ny = y - cy; const m = Math.hypot(nx, ny) || 1; nx /= m; ny /= m; const a = Lm(x - nx * step, y - ny * step), b = Lm(x + nx * step, y + ny * step); if (isNaN(a) || isNaN(b)) continue; s += Math.min(60, Math.max(0, a - b)); n++; } return n > 40 ? s / n : 0; };
  return { R: fr, L: fl, edge };
}
