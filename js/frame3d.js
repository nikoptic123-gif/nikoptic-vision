// Frame 3D: scan the customer's frame with a photo, cut the real lenses to it and show their thickness, also live on the face.
import * as THREE from 'three';
import { makeFrame, studioEnv, bend, STYLES } from '../lib/eyewear.js?v=21';
import { makeCutLens, makeShadow, Turn, BEV } from '../lib/lens3d.js?v=21';
import { contour as ell, fitLenses, bbox, SHAPES } from './lensfit.js?v=21';
import { scanFx } from './scanfx.js?v=21';
import { openWheel, show as rxShow } from './wheel.js?v=21';
import { $, $$, state, camera, camError, detectFace, detectStill, irisInfo, videoToCanvas, fileToCanvas, loadImage, sizeCanvas, clamp, fmt, esc, toast, on, dialog, emit } from './core.js';

const IDX = [{ n: 1.50, tc: 2.0, rho: 1.32 }, { n: 1.56, tc: 1.8, rho: 1.28 }, { n: 1.60, tc: 1.5, rho: 1.30 }, { n: 1.67, tc: 1.3, rho: 1.35 }, { n: 1.74, tc: 1.2, rho: 1.46 }];
const N = 96, stage = $('#fStage'), panel = $('#fPanel'), labels = $('#fLabels'), cvP = $('#fPhoto'), cv3 = $('#f3d'), cvV = $('#fVid');
let step = 'scan', active = false, raf = 0, G = null, T = null, dirty = true, drag = null;
const defG = () => { const b = { a: 100, b: 76, cy: 0 }; G = { demo: 1, face: null, eyes: null, how: 'sample shape', roll: 0, sh: 'panto', color: '#1b1b22', box: { R: { ...b, cx: -134 }, L: { ...b, cx: 134 } } }; derive(); };
const O = { A: 52, idx: 3, cmp: false, rim: 2.6, style: 'black', kind: 'full', showFrame: true, photo: null, ix: { R: 3, L: 3 }, fr: false, cut: null, light: false, one: false, ui: true, zoom: 1, ev: 'B' };
const pxmm = () => { try { return +localStorage.nikPxmm || 96 / 25.4; } catch { return 96 / 25.4; } };
const rx = () => state.rx ||= { R: {}, L: {} };
const noRx = () => !['R', 'L'].some(k => { const e = rx()[k] || {}; return e.sph != null || e.cyl != null; });
const eyeRx = k => { const e = rx()[k] || {}; if (noRx()) return { s: -4, c: 0, a: 0 }; return { s: +e.sph || 0, c: +e.cyl || 0, a: +e.ax || 0 }; };

export function enter() { active = true; if (state.measurement && !O.mA) { O.A = Math.round(state.measurement.A * 2) / 2; O.mA = 1; } show(step); }
export function leave() { active = false; stop(); }
function stop() { cancelAnimationFrame(raf); raf = 0; }
function loop(fn) { stop(); const f = t => { if (!active) return; fn(t); raf = requestAnimationFrame(f); }; raf = requestAnimationFrame(f); }
$$('#fTabs button').forEach(b => b.onclick = () => { if (b.dataset.t === 'face' && (!G || G.demo)) return toast('Scan the frame first'); show(b.dataset.t); });
on('photo', () => { O.mA = 0; });

function show(t) {
  if (t === 'scan' && G?.demo) G = null; if (t === '3d' && !G) defG();
  if (t !== 'face' && step === 'face') camera.stop();
  step = t; stop(); labels.innerHTML = ''; hint('');
  $$('#fTabs button').forEach(b => b.classList.toggle('on', b.dataset.t === t));
  $('#fEmpty').hidden = !(t === 'scan' && !G); cvP.hidden = !(t === 'scan' && G); cv3.hidden = t === 'scan'; cvV.hidden = t !== 'face'; stage.classList.toggle('mirror', t === 'face' && !O.photo); stage.classList.toggle('lab', t === '3d'); stage.classList.toggle('light', t === '3d' && O.light); $('#v-frame').classList.toggle('labv', t === '3d'); $('#fLab').hidden = t !== '3d';
  ({ scan: scanPanel, '3d': panel3d, face: facePanel })[t]();
  if (t === 'scan' && G) loop(drawPhoto);
  if (t === '3d') { init3(); dirty = true; T.z = 0; buildLab(); tools(); loop(render3); }
  if (t === 'face') { init3(); startFace(); }
}
function hint(m, c = '') { const h = $('#fHint'); h.hidden = !m; h.textContent = m; h.className = 'hint ' + c; }

/* ---------- 1. scan: find the lens openings ---------- */
const resample = pts => { // equal angles around the centre, index 0 = image right, going down (clockwise on screen)
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]), cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2, out = [];
  const pol = pts.map(([x, y]) => [Math.atan2(y - cy, x - cx), Math.hypot(x - cx, y - cy)]).sort((a, b) => a[0] - b[0]);
  for (let i = 0; i < N; i++) { let a = i / N * Math.PI * 2; if (a > Math.PI) a -= Math.PI * 2; let k = pol.findIndex(p => p[0] >= a); if (k < 0) k = 0; const q = pol[k], p = pol[(k - 1 + pol.length) % pol.length]; let d = q[0] - p[0]; if (d <= 0) d += Math.PI * 2; let f = a - p[0]; if (f < 0) f += Math.PI * 2; const r = p[1] + (q[1] - p[1]) * clamp(f / d, 0, 1); out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
  return out; };
// Frame alone on a plain background: the lens openings are the two large background regions closed in by the rim.
function openings(cv) {
  const k = Math.min(1, 560 / cv.width), w = Math.round(cv.width * k), h = Math.round(cv.height * k), c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(cv, 0, 0, w, h); const d = g.getImageData(0, 0, w, h).data, L = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) L[i] = .3 * d[i * 4] + .59 * d[i * 4 + 1] + .11 * d[i * 4 + 2];
  // local brightness from an integral image, so shadows and uneven light do not matter
  const I = new Float64Array((w + 1) * (h + 1)); for (let y = 0; y < h; y++) { let s = 0; for (let x = 0; x < w; x++) { s += L[y * w + x]; I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + s; } }
  const R = Math.round(w / 9), mean = (x, y) => { const a = Math.max(0, x - R), b = Math.min(w, x + R + 1), e = Math.max(0, y - R), f = Math.min(h, y + R + 1); return (I[f * (w + 1) + b] - I[e * (w + 1) + b] - I[f * (w + 1) + a] + I[e * (w + 1) + a]) / ((b - a) * (f - e)); };
  const D = new Float32Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) D[y * w + x] = mean(x, y) - L[y * w + x];
  let best = null;
  for (const th of [6, 10, 15, 22, 32, 45, 60]) for (const dil of [0, 1, 2]) {
    let m = new Uint8Array(w * h); for (let i = 0; i < w * h; i++) m[i] = D[i] > th ? 1 : 0;
    for (let q = 0; q < dil; q++) { const n = m.slice(); for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; if (m[i - 1] || m[i + 1] || m[i - w] || m[i + w]) n[i] = 1; } m = n; }
    const lab = new Int32Array(w * h), cs = [], st = [];
    for (let s = 0; s < w * h; s++) { if (m[s] || lab[s]) continue; const id = cs.length + 1; let n = 0, x0 = w, x1 = 0, y0 = h, y1 = 0, sx = 0, sy = 0; st.push(s); lab[s] = id;
      while (st.length) { const i = st.pop(), x = i % w, y = (i / w) | 0; n++; sx += x; sy += y; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
        if (x > 0 && !m[i - 1] && !lab[i - 1]) { lab[i - 1] = id; st.push(i - 1); } if (x < w - 1 && !m[i + 1] && !lab[i + 1]) { lab[i + 1] = id; st.push(i + 1); } if (y > 0 && !m[i - w] && !lab[i - w]) { lab[i - w] = id; st.push(i - w); } if (y < h - 1 && !m[i + w] && !lab[i + w]) { lab[i + w] = id; st.push(i + w); } }
      cs.push({ id, n, x0, x1, y0, y1, cx: sx / n, cy: sy / n }); }
    const ok = cs.filter(q => q.x0 > 1 && q.y0 > 1 && q.x1 < w - 2 && q.y1 < h - 2 && q.n > w * h * .006 && q.n / ((q.x1 - q.x0 + 1) * (q.y1 - q.y0 + 1)) > .6);
    for (let i = 0; i < ok.length; i++) for (let j = 0; j < ok.length; j++) { const a = ok[i], b = ok[j]; if (a.cx >= b.cx) continue; const wa = a.x1 - a.x0, wb = b.x1 - b.x0, gap = b.x0 - a.x1, W = (wa + wb) / 2;
      const sim = Math.min(a.n, b.n) / Math.max(a.n, b.n); if (sim < .7 || gap < W * .12 || gap > W * .75 || Math.abs(a.cy - b.cy) > W * .35) continue;
      const sc = (a.n + b.n) * sim * (1 - dil * .02); if (!best || sc > best.sc) best = { sc, a, b, lab: lab, dil }; } }
  if (!best) return null;
  const tr = q => { const pts = []; for (let i = 0; i < 180; i++) { const a = i / 180 * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); let r = 0; for (let t = 0; t < w; t += .5) { const x = Math.round(q.cx + c * t), y = Math.round(q.cy + s * t); if (x < 0 || y < 0 || x >= w || y >= h) break; if (best.lab[y * w + x] === q.id) r = t; } pts.push(r + best.dil * .9); }
    const sm = pts.map((_, i) => { let s = 0, n = 0; for (let k = -3; k <= 3; k++) { s += pts[(i + k + 180) % 180]; n++; } return s / n; });
    const F = 9, M = sm.length, fr = sm.map(() => 0); for (let h = 0; h <= F; h++) { let A = 0, B = 0; sm.forEach((r, i) => { const a = i / M * 6.2831853 * h; A += r * Math.cos(a); B += r * Math.sin(a); }); const g = (h ? 2 : 1) / M * (h > 6 ? .6 : 1); fr.forEach((_, i) => { const a = i / M * 6.2831853 * h; fr[i] += g * (A * Math.cos(a) + B * Math.sin(a)); }); }  // smooth lens outline
    return resample(fr.map((r, i) => { const a = i / 180 * Math.PI * 2; return [(q.cx + Math.cos(a) * r) / k, (q.cy + Math.sin(a) * r) / k]; })); };
  return { R: tr(best.a), L: tr(best.b) };
}
const box = p => { const x = p.map(q => q[0]), y = p.map(q => q[1]); return { l: Math.min(...x), r: Math.max(...x), t: Math.min(...y), b: Math.max(...y) }; };
/* Each lens starts as a clean shape in a box: centre, half width, half height. After that the two lenses are independent.
   G.E.R / G.E.L are the outlines in the photo (96 points, every 8th one is a handle), G.z.R / G.z.L the same as own shapes once edited. */
const HN = 12, HS = N / HN, KS = ['R', 'L'];
const rotP = (x, y, r) => [x * Math.cos(r) - y * Math.sin(r), x * Math.sin(r) + y * Math.cos(r)];
const shapeOf = () => G.sh === 'scan' ? G.scan : SHAPES[G.sh].p, shapeK = k => G.z?.[k] || shapeOf();
const outline = (z, k, q, roll) => z.map(([x, y]) => { const [u, v] = rotP((k === 'R' ? x : -x) * q.a, y * q.b, roll); return [q.cx + u, q.cy + v]; });
function derive() { G.E = {}; for (const k of KS) { G.E[k] = resample(outline(shapeK(k), k, G.box[k], G.roll)); G[k] = G.E[k]; } dirty = true; }
function sync(k) { // an edited outline becomes that lens's own shape and box; the other lens is not touched
  const p = G.E[k].map(([x, y]) => rotP(x, y, -G.roll)), b = box(p), a = (b.r - b.l) / 2, h = (b.b - b.t) / 2, x0 = (b.l + b.r) / 2, y0 = (b.t + b.b) / 2, [cx, cy] = rotP(x0, y0, G.roll);
  G.box[k] = { ...G.box[k], cx, cy, a, b: h }; (G.z ||= {})[k] = p.map(([x, y]) => [(x - x0) / a * (k === 'R' ? 1 : -1), (y - y0) / h]); G[k] = G.E[k]; dirty = true; }
function hull(p) { // convex outline seen from its own centre: every sample keeps its place, dents are filled
  const q = [...p].sort((a, b) => a[0] - b[0] || a[1] - b[1]), x = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), half = r => { const h = []; for (const c of r) { while (h.length > 1 && x(h[h.length - 2], h[h.length - 1], c) <= 0) h.pop(); h.push(c); } h.pop(); return h; }, H = [...half(q), ...half(q.reverse())], b = box(p), cx = (b.l + b.r) / 2, cy = (b.t + b.b) / 2;
  return p.map(([X, Y]) => { const u = X - cx, v = Y - cy; let s = 1; for (let i = 0; i < H.length; i++) { const a = H[i], c = H[(i + 1) % H.length], ex = c[0] - a[0], ey = c[1] - a[1], d = u * ey - v * ex; if (Math.abs(d) < 1e-9) continue; const ax = a[0] - cx, ay = a[1] - cy, t = (ax * ey - ay * ex) / d, w = (ax * v - ay * u) / d; if (t > 0 && w >= -1e-6 && w <= 1 + 1e-6) { s = t; break; } } return [cx + u * s, cy + v * s]; });
}
function pull(E, i, dx, dy) { // move one dot: the rim bends there as one soft curve, never a spike or a dent; the far side is not touched
  const c = i * HS, D = j => { const q = Math.abs(j - c); return Math.min(q, N - q); }, T = [E[c][0] + dx, E[c][1] + dy], W = E.map((_, j) => { const q = D(j) / (HS * 2.5); return q < 1 ? (1 - q * q) ** 2 : 0; });
  let Q = E.map(([a, b], j) => { const q = D(j) / (HS * 1.5), f = q < 1 ? (.5 + .5 * Math.cos(q * Math.PI)) : 0; return [a + dx * f, b + dy * f]; });
  for (let r = 0; r < 3; r++) { Q = hull(Q); for (let t = 0; t < 14; t++) Q = Q.map((q, j) => { const w = W[j] * .5; if (!w) return q; const a = Q[(j + N - 1) % N], b = Q[(j + 1) % N]; return [q[0] + ((a[0] + b[0]) / 2 - q[0]) * w, q[1] + ((a[1] + b[1]) / 2 - q[1]) * w]; }); if (r < 2) { const ex = T[0] - Q[c][0], ey = T[1] - Q[c][1]; Q = Q.map((q, j) => { const f = W[j] ** 2; return [q[0] + ex * f, q[1] + ey * f]; }); } }
  return hull(Q).map((q, j) => D(j) < HS * 2.5 ? q : E[j]);
}
const snap = () => JSON.stringify({ E: G.E, box: G.box, z: G.z || {}, eyes: G.eyes, sh: G.sh, roll: G.roll });
const mark = () => { (G.log ||= []).push(snap()); if (G.log.length > 40) G.log.shift(); };
function undo() { const s = G.log?.pop(); if (!s) return; Object.assign(G, JSON.parse(s)); for (const k of KS) G[k] = G.E[k]; dirty = true; scanPanel(); }
const eyesOn = () => O.ev === 'B' ? KS : [O.ev];
const evenOut = B => { const a = (B.R.a + B.L.a) / 2, b = (B.R.b + B.L.b) / 2; for (const k of ['R', 'L']) { B[k].a = clamp(B[k].a, a * .93, a * 1.07); B[k].b = clamp(B[k].b, b * .96, b * 1.04); } return B; };
function fromFace(cv, face) { // pupils -> boxes and the shape that matches the photo best
  const f = fitLenses(cv, face), roll = Math.atan2(face.pL.y - face.pR.y, face.pL.x - face.pR.x), pd = Math.hypot(face.pL.x - face.pR.x, face.pL.y - face.pR.y), P = { R: face.pR, L: face.pL };
  const std = k => { const [u, v] = rotP((k === 'R' ? -1 : 1) * pd * .045, pd * .05, roll); return { cx: P[k].x + u, cy: P[k].y + v, a: pd * .41, b: pd * .32 }; };
  let q = {}; for (const k of ['R', 'L']) { const b = bbox(f[k]), a = (b.r - b.l) / 2, h = (b.b - b.t) / 2, sane = f[k].score > 5 && a > pd * .3 && a < pd * .52 && h > pd * .17 && h < pd * .5; q[k] = sane ? { cx: (b.l + b.r) / 2, cy: (b.t + b.b) / 2, a, b: h, s: f[k].score } : null; }
  const mir = (o, from, to) => { const [u, v] = rotP(o.cx - P[from].x, o.cy - P[from].y, -roll), [x, y] = rotP(-u, v, roll); return { ...o, cx: P[to].x + x, cy: P[to].y + y }; };
  if (q.R && q.L && (Math.abs(q.R.a / q.L.a - 1) > .12 || Math.abs(q.R.b / q.L.b - 1) > .12)) q[q.R.s >= q.L.s ? 'L' : 'R'] = null;
  const clear = !!(q.R || q.L); if (!q.R) q.R = q.L ? mir(q.L, 'L', 'R') : std('R'); if (!q.L) q.L = mir(q.R, 'R', 'L');
  if (!clear) return { box: evenOut(q), roll, sh: 'panto', clear };
  let best = null; const val = (z, B) => { let t = 0; for (const k of ['R', 'L']) t += f.edge(outline(z, k, B[k], roll), B[k].cx, B[k].cy); return t; };
  for (const [id, S] of Object.entries(SHAPES)) { let B = evenOut({ R: { ...q.R }, L: { ...q.L } }); for (const k of ['R', 'L']) if (B[k].b > B[k].a) { B[k].a = Math.min(pd * .46, Math.max(B[k].a, B[k].b)); B[k].b = Math.min(B[k].b, B[k].a); } let v = val(S.p, B); // a lens opening is never taller than wide
    for (let r = 0, st = pd * .05; r < 6; r++, st *= .55) for (const m of ['a', 'b', 'x', 'yR', 'yL', 'dR', 'dL']) for (const sg of [1, -1]) { const C = { R: { ...B.R }, L: { ...B.L } }, d = sg * st, mv = (k, u, w) => { const [x, y] = rotP(u, w, roll); C[k].cx += x; C[k].cy += y; };
      if (m === 'a' || m === 'b') { C.R[m] += d; C.L[m] += d; if (C.R.a < pd * .28 || C.R.b < pd * .16 || C.R.a > pd * .54 || C.R.b > pd * .52 || C.R.b > C.R.a * 1.02) continue; } else if (m === 'x') { mv('R', -d, 0); mv('L', d, 0); } else if (m[0] === 'y') mv(m[1], 0, d); else mv(m[1], d, 0);
      const w = val(S.p, C); if (w > v) { v = w; B = C; } }
    if (!best || v > best.v) best = { v, sh: id, box: B }; }
  return { box: evenOut(best.box), roll, sh: best.sh, clear };
}
function fromTrace(o) { // frame alone: average both traced openings into one smooth, symmetric shape
  const c = k => { const b = box(o[k]); return [(b.l + b.r) / 2, (b.t + b.b) / 2]; }, R = c('R'), L = c('L'), roll = Math.atan2(L[1] - R[1], L[0] - R[0]), B = {}, Z = {};
  for (const k of ['R', 'L']) { const p = o[k].map(([x, y]) => { const q = rotP(x - (R[0] + L[0]) / 2, y - (R[1] + L[1]) / 2, -roll); return k === 'L' ? [-q[0], q[1]] : q; }), b = box(p), cx = (b.l + b.r) / 2, cy = (b.t + b.b) / 2, a = (b.r - b.l) / 2, h = (b.b - b.t) / 2, [x, y] = rotP(k === 'L' ? -cx : cx, cy, roll); B[k] = { cx: x + (R[0] + L[0]) / 2, cy: y + (R[1] + L[1]) / 2, a, b: h }; Z[k] = resample(p.map(q => [(q[0] - cx) / a, (q[1] - cy) / h])); }
  let z = Z.R.map((p, i) => [(p[0] + Z.L[i][0]) / 2, (p[1] + Z.L[i][1]) / 2]); for (let q = 0; q < 3; q++) z = z.map((p, i) => { const a = z[(i + N - 1) % N], b = z[(i + 1) % N]; return [p[0] * .5 + (a[0] + b[0]) * .25, p[1] * .5 + (a[1] + b[1]) * .25]; });
  const b = box(z); z = z.map(([x, y]) => [(x - b.l) / (b.r - b.l) * 2 - 1, (y - b.t) / (b.b - b.t) * 2 - 1]); return { box: evenOut(B), roll, sh: 'scan', scan: z };
}
const faceOf = (lm, cv) => { const ir = irisInfo(lm, cv.width, cv.height), q = (ir.R.d + ir.L.d) / 2 / 11.7, m = (ir.R.c.x + ir.L.c.x) / 2, A = 50 * q, B = 38 * q, D = 18 * q;
  return { lm, R: { r: m - D / 2, l: m - D / 2 - A, t: ir.R.c.y - .45 * B, b: ir.R.c.y + .55 * B }, L: { l: m + D / 2, r: m + D / 2 + A, t: ir.L.c.y - .45 * B, b: ir.L.c.y + .55 * B }, pR: ir.R.c, pL: ir.L.c }; };
let scanning = false;
async function setScan(cv, photo) {
  if (scanning) return; scanning = true; let o = null, face = photo?.lm ? photo : null, how = '', found = true;
  try {
    await scanFx(stage, cv, async fx => { if (!face) { const r = await detectStill(cv).catch(() => null); if (r) face = faceOf(r.lm, cv); } fx.points(face?.lm); await fx.beat();
      if (face) { face = { ...face, pR: { x: face.pR.x, y: face.pR.y }, pL: { x: face.pL.x, y: face.pL.y } }; o = fromFace(cv, face); how = 'on the face'; found = o.clear; } else { const t = openings(cv); how = 'frame alone'; if (t) o = fromTrace(t); } }, { title: 'Scanning…' });
    if (!o) { found = false; const w = cv.width * .1; o = { roll: 0, sh: 'soft', box: { R: { cx: cv.width / 2 - w * 1.36, cy: cv.height / 2, a: w, b: w * .76 }, L: { cx: cv.width / 2 + w * 1.36, cy: cv.height / 2, a: w, b: w * .76 } } }; }
    G = { img: cv, ...o, face, eyes: face ? { R: face.pR, L: face.pL } : null, how }; derive(); G.color = rimColor(cv, G); const q = parseInt(G.color.slice(1), 16), lum = .3 * (q >> 16) + .59 * (q >> 8 & 255) + .11 * (q & 255); O.style = lum < 70 ? 'black' : 'scan'; show('scan');
    hint(!found ? (face ? 'The rim is hard to see. Pick the shape and set the size.' : 'Frame not found automatically. Set the position and size.') : face ? 'Check that the two crosses are on the pupils' : 'Frame found', found ? 'good' : 'warn'); setTimeout(() => hint(''), 4200);
  } finally { scanning = false; }
}
function refit() { const f = fromFace(G.img, { ...G.face, pR: G.eyes.R, pL: G.eyes.L }); mark(); Object.assign(G, { box: f.box, roll: f.roll, sh: G.pick ? G.sh : f.sh, z: {} }); derive(); scanPanel(); }
function rimColor(cv, o) {
  const g = cv.getContext('2d', { willReadFrequently: true }), px = [];
  for (const k of ['R', 'L']) { const b = box(o[k]), cx = (b.l + b.r) / 2, cy = (b.t + b.b) / 2; o[k].forEach(([x, y], i) => { if (i % 3) return; for (const s of [1.035, 1.06]) { const X = Math.round(cx + (x - cx) * s), Y = Math.round(cy + (y - cy) * s); if (X >= 0 && Y >= 0 && X < cv.width && Y < cv.height) px.push([...g.getImageData(X, Y, 1, 1).data]); } }); }
  if (!px.length) return '#22202a'; px.sort((a, b) => a[0] + a[1] + a[2] - b[0] - b[1] - b[2]); const m = px[Math.floor(px.length * .3)]; return '#' + m.slice(0, 3).map(v => v.toString(16).padStart(2, '0')).join('');
}
function scanPanel() {
  panel.innerHTML = G ? `<div class="seg" id="fEv" role="group" aria-label="Which eye to adjust">${[['B', 'Both'], ['R', 'Right eye'], ['L', 'Left eye']].map(([k, n]) => `<button data-e="${k}" class="${O.ev === k ? 'on' : ''}" aria-pressed="${O.ev === k}">${n}</button>`).join('')}</div>
    <p class="muted fhelp">Drag a dot to shape the rim there; the curve stays smooth. Drag inside the lens to move that lens.${G.eyes ? ' Each cross moves on its own: put it on the pupil.' : ''}</p>
    <div class="fedit"><button class="chip" data-q="-">Smaller</button><button class="chip" data-q="+">Larger</button>${O.ev === 'B' ? '' : `<button class="chip" data-q="m">Copy to ${O.ev === 'R' ? 'left' : 'right'}</button>`}<button class="chip" data-q="u" ${G.log?.length ? '' : 'disabled'}>Undo</button></div>
    <h4>Lens shape</h4><div class="shp" id="fShape">${Object.entries({ ...(G.scan ? { scan: { n: 'Scanned', p: G.scan } } : {}), ...SHAPES }).map(([k, x]) => `<button data-sh="${k}" class="${eyesOn().every(q => !G.z?.[q]) && G.sh === k ? 'on' : ''}"><svg viewBox="-28 -22 56 44"><path d="M${x.p.map(([u, v]) => (u * 24).toFixed(1) + ' ' + (v * (k === 'round' ? 20 : k === 'rect' ? 14 : 18)).toFixed(1)).join('L')}Z"/></svg><span>${x.n}</span></button>`).join('')}</div>
    <h4>Real size</h4><label class="fld">Lens width printed on the temple (mm), e.g. 52□18<input type="number" id="fA" min="30" max="70" step="0.5" value="${O.A}"></label>
    <div class="kv" id="fSize"></div>
    <div class="row"><button class="btn" id="fGo">Build 3D frame →</button><button class="btn ghost" id="fRe">Detect again</button><button class="btn ghost" id="fNew">New photo</button></div>`
    : `<h4 style="margin-top:0">Two ways to scan a frame</h4><p class="muted"><b>On the face:</b> the customer wears the frame and looks straight into the camera.</p><p class="muted"><b>Frame alone:</b> hold it straight in front of the camera with a plain, light wall or white paper behind it, temples open or folded behind the lenses.</p><p class="muted">The lens shape and size are found automatically from the pupils.</p><p class="muted small">For rimless and very transparent frames, choose the lens shape yourself.</p>`;
  if (!G) return;
  sizes(); $('#fShape').onclick = e => { const b = e.target.closest('button'); if (!b) return; mark(); const id = b.dataset.sh; if (O.ev === 'B') { G.sh = id; G.z = {}; G.pick = 1; derive(); } else { const k = O.ev, z = id === 'scan' ? G.scan : SHAPES[id].p; G.E[k] = resample(outline(z, k, G.box[k], G.roll)); sync(k); } scanPanel(); $$('#fShape button').forEach(x => x.classList.toggle('on', x.dataset.sh === id)); };
  $('#fEv').onclick = e => { const b = e.target.closest('button'); if (b) { O.ev = b.dataset.e; scanPanel(); } };
  panel.querySelector('.fedit').onclick = e => { const q = e.target.closest('button')?.dataset.q; if (!q) return; if (q === 'u') return undo(); mark();
    if (q === 'm') { const k = O.ev, o = k === 'R' ? 'L' : 'R', c = G.box[k], d = G.box[o]; G.E[o] = resample(G.E[k].map(([x, y]) => { const [u, v] = rotP(x - c.cx, y - c.cy, -G.roll), [X, Y] = rotP(-u, v, G.roll); return [d.cx + X, d.cy + Y]; })); sync(o); toast('Copied to the ' + (o === 'R' ? 'right' : 'left') + ' lens'); }
    else for (const k of eyesOn()) { const c = { ...G.box[k] }, f = q === '+' ? 1.02 : 1 / 1.02; G.E[k] = G.E[k].map(([x, y]) => [c.cx + (x - c.cx) * f, c.cy + (y - c.cy) * f]); sync(k); }
    scanPanel(); }; $('#fA').oninput = e => { const v = +e.target.value; if (v > 20) { O.A = v; dirty = true; sizes(); } };
  $('#fGo').onclick = () => { G.color = rimColor(G.img, G); show('3d'); }; $('#fNew').onclick = () => { G = null; show('scan'); }; $('#fRe').onclick = () => G.eyes ? refit() : setScan(G.img);
}
function sizes() { const m = model(); const e = $('#fSize'); if (e) e.innerHTML = `<span>Lens A × B</span><b>${Math.abs(m.BR - m.BL) > .25 ? `${fmt(m.A)} × R ${fmt(m.BR)}, L ${fmt(m.BL)}` : `${fmt(m.A)} × ${fmt(m.B)}`} mm</b><span>Bridge (DBL)</span><b>${fmt(m.DBL)} mm</b><span>Scanned</span><b>${G.how}</b>`; }
const V = {};
function drawPhoto() {
  const { w, h, d } = sizeCanvas(cvP), g = cvP.getContext('2d'), one = O.ev !== 'B', bR = box(G.R), bL = box(G.L); let s, cx, cy;
  if (one) { const b = box(G[O.ev]); s = Math.min(w / ((b.r - b.l) * 1.5), h / ((b.b - b.t) * 1.62)); cx = (b.l + b.r) / 2; cy = (b.t + b.b) / 2; }
  else { const fw = (bL.r - bR.l) * 1.32; s = Math.max(Math.min(w / G.img.width, h / G.img.height), Math.min(w / fw, h / (fw * .62))); cx = (bR.l + bL.r) / 2; cy = (bR.t + bR.b + bL.t + bL.b) / 4; }
  if (!drag) { const to = { s, x: w / 2 - cx * s, y: h / 2 - cy * s }, key = w + '|' + h, f = V.img === G.img && V.key === key ? .22 : 1; if (f === 1) Object.assign(V, to); else { const C = [(w / 2 - V.x) / V.s, (h / 2 - V.y) / V.s]; V.s *= (s / V.s) ** f; C[0] += (cx - C[0]) * f; C[1] += (cy - C[1]) * f; V.x = w / 2 - C[0] * V.s; V.y = h / 2 - C[1] * V.s; } V.img = G.img; V.key = key; }
  const at = ([x, y]) => [V.x + x * V.s, V.y + y * V.s];
  g.fillStyle = '#120e26'; g.fillRect(0, 0, w, h); g.drawImage(G.img, V.x, V.y, G.img.width * V.s, G.img.height * V.s);
  const path = (k, f) => { g.beginPath(); G.E[k].forEach((q, i) => { const [x, y] = f(q); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.closePath(); };
  for (const k of KS) { const act = eyesOn().includes(k); g.globalAlpha = act ? 1 : .4; path(k, at); g.fillStyle = 'rgba(227,30,143,.10)'; g.fill(); g.lineWidth = 2 * d; g.strokeStyle = '#ff4fb0'; g.stroke();
    if (act) handles(k).forEach((q, i) => { const [X, Y] = at(q), on = drag?.k === k && drag.i === i; g.beginPath(); g.arc(X, Y, (on ? 8 : 5.5) * d, 0, 7); g.fillStyle = on ? '#ff4fb0' : '#fff'; g.fill(); g.lineWidth = 1.75 * d; g.strokeStyle = on ? '#fff' : '#952292'; g.stroke(); });
    if (G.eyes) cross(g, ...at([G.eyes[k].x, G.eyes[k].y]), d, drag?.eye && drag.k === k); g.globalAlpha = 1; }
  if (drag && !drag.all) { // loupe: the finger covers the spot, so it is shown enlarged in the free corner
    const q = drag.eye ? [G.eyes[drag.k].x, G.eyes[drag.k].y] : handles(drag.k)[drag.i], [X] = at(q), R = Math.min(62 * d, h * .24), M = V.s * 2.4, lx = X > w / 2 ? R + 12 * d : w - R - 12 * d, ly = R + 12 * d, f = ([x, y]) => [lx + (x - q[0]) * M, ly + (y - q[1]) * M];
    g.save(); g.beginPath(); g.arc(lx, ly, R, 0, 7); g.clip(); g.fillStyle = '#120e26'; g.fillRect(lx - R, ly - R, 2 * R, 2 * R); g.drawImage(G.img, lx - q[0] * M, ly - q[1] * M, G.img.width * M, G.img.height * M); for (const k of KS) { path(k, f); g.lineWidth = 2 * d; g.strokeStyle = '#ff4fb0'; g.stroke(); }
    if (drag.eye) cross(g, lx, ly, d, 1); else { g.beginPath(); g.arc(lx, ly, 4 * d, 0, 7); g.fillStyle = '#fff'; g.fill(); } g.restore(); g.beginPath(); g.arc(lx, ly, R, 0, 7); g.lineWidth = 3 * d; g.strokeStyle = '#fff'; g.stroke(); }
}
function cross(g, X, Y, d, on) { for (const [c, l] of [['rgba(18,14,38,.75)', 4.5], [on ? '#ffd34d' : '#fff', 2]]) { g.beginPath(); g.arc(X, Y, 11 * d, 0, 7); for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { g.moveTo(X + a * 4 * d, Y + b * 4 * d); g.lineTo(X + a * 17 * d, Y + b * 17 * d); } g.lineWidth = l * d; g.strokeStyle = c; g.stroke(); } }
const handles = k => Array.from({ length: HN }, (_, i) => G.E[k][i * HS]);
const toI = e => { const r = cvP.getBoundingClientRect(), d = devicePixelRatio || 1; return [((e.clientX - r.left) * d - V.x) / V.s, ((e.clientY - r.top) * d - V.y) / V.s]; };
cvP.addEventListener('pointerdown', e => { if (!G || drag) return; const [x, y] = toI(e), u = (devicePixelRatio || 1) / V.s; let best = null, bd = 1;
  for (const k of eyesOn()) { if (G.eyes) { const q = Math.hypot(G.eyes[k].x - x, G.eyes[k].y - y) / (24 * u); if (q < bd) { bd = q; best = { k, eye: 1 }; } } handles(k).forEach(([a, b], i) => { const q = Math.hypot(a - x, b - y) / (24 * u); if (q < bd) { bd = q; best = { k, i }; } }); }
  if (!best) for (const k of eyesOn()) { const b = box(G[k]); if (x > b.l && x < b.r && y > b.t && y < b.b) best = { k, all: 1 }; }
  if (best) { hint(''); drag = { ...best, x, y, id: e.pointerId, was: snap(), E: G.E[best.k].map(q => [...q]), eye0: G.eyes && { ...G.eyes[best.k] } }; cvP.setPointerCapture(e.pointerId); } });
cvP.addEventListener('pointermove', e => { if (!drag || e.pointerId !== drag.id) return; const [x, y] = toI(e), dx = x - drag.x, dy = y - drag.y, k = drag.k; if (!drag.moved && Math.hypot(dx, dy) * V.s < 2) return; drag.moved = 1;
  if (drag.eye) { G.eyes[k] = { x: drag.eye0.x + dx, y: drag.eye0.y + dy }; dirty = true; }
  else { if (drag.all) G.E[k] = drag.E.map(([a, b]) => [a + dx, b + dy]); // this lens only
    else G.E[k] = pull(drag.E, drag.i, dx, dy);
    sync(k); }
  sizes(); });
const up = e => { if (!drag || e.pointerId !== drag.id) return; const d = drag; drag = null; if (!d.moved) return; (G.log ||= []).push(d.was); scanPanel(); }; cvP.addEventListener('pointerup', up); cvP.addEventListener('pointercancel', up);
$('#fFile').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (f) setScan(await fileToCanvas(f, 1600)); };
$('#fUse').onclick = async () => { const p = state.photo; if (!p) return toast('No measured photo yet. Take one here or in Measure.'); const i = await loadImage(p.url), c = document.createElement('canvas'); c.width = i.width; c.height = i.height; c.getContext('2d').drawImage(i, 0, 0); setScan(c, p); };
$('#fSnap').onclick = async () => {
  const v = document.createElement('video'); v.muted = true; v.playsInline = true; try { await camera.attach(v); } catch (e) { return toast(camError(e)); }
  const close = dialog(`<h3>Scan the frame</h3><div id="fsB" style="position:relative;aspect-ratio:4/3;background:#000;border-radius:12px;overflow:hidden"><svg viewBox="0 0 400 300" style="position:absolute;inset:0;width:100%;z-index:1;fill:none;stroke:#fff;stroke-width:2;stroke-dasharray:7 6;opacity:.85"><rect x="62" y="110" width="120" height="84" rx="26"/><rect x="218" y="110" width="120" height="84" rx="26"/><path d="M182 136q18-10 36 0"/></svg></div><p class="muted small">Fit the frame to the guide. A light, plain background works best.</p><div class="row"><button class="btn" id="fsG">Capture</button><button class="btn ghost" id="fsN">Cancel</button></div>`, el => {
    v.style.cssText = 'width:100%;height:100%;object-fit:cover;transform:scaleX(-1)'; el.querySelector('#fsB').append(v); el.querySelector('#fsN').onclick = () => { close(); camera.stop(); }; el.querySelector('#fsG').onclick = () => { const c = videoToCanvas(v, 1600); close(); camera.stop(); setScan(c); }; });
};

/* ---------- 2. geometry and optics (mm) ---------- */
function model() {
  const { R, L } = G.box, a = (R.a + L.a) / 2, b = (R.b + L.b) / 2, k = O.A / (2 * a), A = O.A, B = 2 * b * k, un = (x, y) => rotP(x - (R.cx + L.cx) / 2, y - (R.cy + L.cy) / 2, -G.roll), cR = un(R.cx, R.cy), cL = un(L.cx, L.cy), DBL = clamp((cL[0] - cR[0]) * k - A, 8, 32), X = (DBL + A) / 2;
  const BR = 2 * R.b * k, BL = 2 * L.b * k, z = resample(shapeK('R').map(([x, y]) => [x * A / 2, y * BR / 2])), zl = resample(shapeK('L').map(([x, y]) => [x * A / 2, y * BL / 2])), left = zl.map((p, i) => { const q = zl[(N / 2 - i + N) % N]; return [-q[0], q[1]]; }), conv = (P, c) => P.map(([x, y]) => [c + x, -y]).reverse(); // y up, counter-clockwise
  const M = state.measurement, x = rx(), eR = G.eyes && !M ? un(G.eyes.R.x, G.eyes.R.y) : null, eL = eR && un(G.eyes.L.x, G.eyes.L.y), pd = +x.pd || 0, mid = (cR[0] + cL[0]) / 2;
  const pdR = +x.pdR || (pd ? pd / 2 : M ? M.pdR : eR ? (mid - eR[0]) * k : 31.5), pdL = +x.pdL || (pd ? pd / 2 : M ? M.pdL : eL ? (eL[0] - mid) * k : 31.5);
  const hR = O.fo?.R ? O.fo.R : M ? M.hR : eR ? (cR[1] - eR[1]) * k + BR / 2 : BR / 2 + 2, hL = O.fo?.L ? O.fo.L : M ? M.hL : eL ? (cL[1] - eL[1]) * k + BL / 2 : BL / 2 + 2;
  return { A, B, BR, BL, DBL, R: conv(z, -X), L: conv(left, X), ocR: [-pdR, -BR / 2 + hR], ocL: [pdL, -BL / 2 + hL], pdR, pdL };
}
const sag = (F, r, n) => { if (Math.abs(F) < 1e-6) return 0; const R = (n - 1) * 1000 / Math.abs(F); r = Math.min(r, R * .999); return Math.sign(F) * (R - Math.sqrt(R * R - r * r)); };
export function cutLens(pts, oc, p, I) { // thickness of a sphero-cylindrical lens at every point of the cut shape
  const n = I.n, se = p.s + p.c / 2, F1 = clamp(se > 0 ? se + 6 : se / 2 + 6, .5, 10) * (n - 1) / .53, ax = p.a * Math.PI / 180;
  let F1v = F1; /* front power seen through the lens thickness, so the back surface gives the exact prescription */
  const ed = (x, y) => { const dx = x - oc[0], dy = y - oc[1], r = Math.hypot(dx, dy), P = p.s + p.c * Math.sin(Math.atan2(dy, dx) - ax) ** 2; return -sag(F1, r, n) - sag(P - F1v, r, n); };
  const need = () => Math.max(p.s + Math.min(0, p.c) < 0 ? I.tc : 1.2, 1.1 - Math.min(...pts.map(q => ed(q[0], q[1])))); for (let i = 0; i < 4; i++) F1v = F1 / (1 - need() / 1000 / n * F1);
  const tc = need(), _tc = Math.max(p.s + Math.min(0, p.c) < 0 ? I.tc : 1.2, 1.1 - Math.min(...pts.map(q => ed(q[0], q[1])))), t = (x, y) => Math.max(.6, tc + ed(x, y));
  const zf = (x, y) => -sag(F1, Math.hypot(x - oc[0], y - oc[1]), n), T = pts.map(q => t(q[0], q[1]));
  let area = 0, vol = 0; const cx = pts.reduce((a, q) => a + q[0], 0) / pts.length, cy = pts.reduce((a, q) => a + q[1], 0) / pts.length;
  pts.forEach((q, i) => { const u = pts[(i + 1) % pts.length], a = Math.abs((q[0] - cx) * (u[1] - cy) - (u[0] - cx) * (q[1] - cy)) / 2; area += a; for (const [r, w] of [[.2, .1], [.5, .3], [.8, .6]]) vol += a * w * t(cx + (q[0] - cx) * r, cy + (q[1] - cy) * r); });
  // a surface this steep cannot reach the edge of the shape: such powers are made as lenticular lenses
  const reach = F => Math.abs(F) < 1e-6 ? 1e9 : (n - 1) * 1000 / Math.abs(F) * .97, far = Math.max(...pts.map(q => Math.hypot(q[0] - oc[0], q[1] - oc[1]))), over = far > Math.min(reach(F1), reach(p.s - F1v), reach(p.s + p.c - F1v));
  return { over, t, zf, tc, T, max: Math.max(...T), min: Math.min(...T), g: vol / 1000 * I.rho, n };
}
const sector = (pts, T, nasalRight) => { const b = box(pts), cx = (b.l + b.r) / 2; let na = 0, te = 0; pts.forEach((q, i) => { const right = q[0] > cx + (b.r - b.l) * .32, left = q[0] < cx - (b.r - b.l) * .32; if (nasalRight ? right : left) na = Math.max(na, T[i]); if (nasalRight ? left : right) te = Math.max(te, T[i]); }); return { na, te }; };

/* ---------- 3. three.js scene ---------- */
function init3() {
  if (T) return; THREE.ColorManagement.enabled = true;
  const r = new THREE.WebGLRenderer({ canvas: cv3, antialias: true, alpha: true }); r.setClearColor(0, 0); r.setPixelRatio(Math.min(2, Math.max(1.5, devicePixelRatio)));
  const mk = () => { const sc = new THREE.Scene(); sc.environment = env; const k = new THREE.DirectionalLight(0xffffff, .9); k.position.set(-60, 140, 120); sc.add(k); return sc; };
  r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1; const env = studioEnv(THREE, r);
  T = { r, a: mk(), b: mk(), cam: new THREE.PerspectiveCamera(20, 1, 1, 4000), ort: new THREE.OrthographicCamera(0, 1, 1, 0, -4000, 4000), hold: new THREE.Group(), face: new THREE.Group(), turn: new Turn(THREE, angBar), sh: makeShadow(THREE) };
  T.a.add(T.hold, T.sh); T.b.add(T.face); T.turn.bind(cv3);
  const occ = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 30), new THREE.MeshBasicMaterial({ colorWrite: false })); occ.scale.set(71, 108, 92); occ.position.set(0, -12, -100); occ.renderOrder = -5; T.occ = occ;
  T.turn.q.setFromEuler(new THREE.Euler(...ANG.top)); T.turn.auto = false; T.turn.view = 'top';
}
function glasses(Q, real = 1) {
  const by = k => Q || IDX[O.ix[k]];
  const m = model(), g = new THREE.Group(), res = {}, fr = makeFrame(THREE, m, { style: O.style, colour: G.color, rim: O.rim, kind: O.kind }), D = fr.userData.D;
  for (const k of ['R', 'L']) {
    const P = m[k], b = box(P), cx = (b.l + b.r) / 2, cy = (b.t + b.b) / 2, gr = O.kind === 'rimless' ? 0 : .35, loc = P.map(q => { const x = q[0] - cx, y = q[1] - cy, l = Math.hypot(x, y); return [x * (1 + gr / l), y * (1 + gr / l)]; }), oc = k === 'R' ? m.ocR : m.ocL, L = cutLens(loc, [oc[0] - cx, oc[1] - cy], eyeRx(k), by(k)), h = new THREE.Group(), th = Math.atan(2 * .0013 * cx);
    const off = Math.min(...loc.map(q => D * .74 - .0013 * q[0] * q[0] - L.zf(q[0], q[1]))); // the front edge stays behind the rim all the way round
    h.add(makeCutLens(THREE, loc, (x, y) => L.zf(x, y) + off, (x, y) => L.zf(x, y) + off - L.t(x, y), real));
    h.position.set(cx, cy, bend(cx)); h.rotation.y = th; g.add(h); res[k] = { ...L, ...sector(loc, L.T, k === 'R'), loc, h, off, oc: [oc[0] - cx, oc[1] - cy] };
  }
  g.add(fr); g.userData = { m, res, ext: fr.userData.ext }; return g;
}
function clear(g) { g.traverse(o => { if (o === T.occ) return; o.geometry?.dispose?.(); }); g.clear(); }
function angBar() { const t = T?.turn; $$('#fAng button').forEach(b => b.classList.toggle('on', !!t && (b.dataset.v === 'auto' ? t.auto : !t.auto && t.view === b.dataset.v))); }
const ANG = { front: [0, 0, 0], q: [.20, -.62, 0], side: [0, -1.45, 0], top: [1.42, 0, 0], back: [.12, Math.PI - .5, 0] };
function rebuild() {
  clear(T.hold); T.sets = []; const list = O.cmp ? [0, -1] : [-1];
  for (const i of list) { const g = glasses(i < 0 ? null : IDX[i], 3); g.userData.i = i; g.traverse(o => { if (o.isMesh && o.userData.fr) o.visible = O.fr; }); T.hold.add(g); T.sets.push(g); } dirty = false; T.lab = 0; T.mk = null; marker(); stats(); lab(); }
function render3(t) {
  if (dirty) rebuild();
  const w = cv3.clientWidth, h = cv3.clientHeight; if (!w) return; if (T.w !== w || T.h !== h) { T.w = w; T.h = h; T.r.setSize(w, h, false); }
  const n = T.sets.length, half = Math.tan(10 * Math.PI / 180), asp = w / h, cols = n > 1 && asp > 1.05 ? 2 : 1, rows = Math.ceil(n / cols); T.cam.aspect = asp; T.turn.step(t);
  const [xl, xr, yb, yt] = T.sets[0].userData.ext, v = new THREE.Vector3(), lo = new THREE.Vector3(1e9, 1e9, 1e9), hi = lo.clone().negate();
  for (const p of [[xl, yb, 4], [xr, yb, 4], [xl, yt, 4], [xr, yt, 4], ...(O.fr ? [[xl, yt - 6, -70], [xr, yt - 6, -70]] : [[xl, yt - 6, -14], [xr, yt - 6, -14]])]) { v.set(...p).applyQuaternion(T.turn.q); lo.min(v); hi.max(v); }
  const cw = (hi.x - lo.x) * 1.08 + 6, ch = (hi.y - lo.y) * 1.1 + (h < 520 ? 70 : 52), need = Math.max(cw * cols / 2 / half / asp, ch * rows / 2 / half * h / Math.max(h * .55, h - 210)) + hi.z * .55; const tz = O.one ? h / (2 * half * pxmm()) + 8 : need / O.zoom / (O.cut != null && O.ui && w > 700 ? .78 : 1); T.z = T.z ? T.z + (tz - T.z) * .12 : tz;
  T.cam.near = Math.max(1, T.z - 400); T.cam.position.set(0, 0, T.z); T.cam.lookAt(0, 0, 0); { const op = O.cut != null && O.ui, sx = op ? (w > 700 ? .2 : 0) : 0, sy = op && w <= 700 ? .2 : 0; T.sx = (T.sx || 0) + (sx - (T.sx || 0)) * .14; T.sy = (T.sy || 0) + (sy - (T.sy || 0)) * .14; T.cam.setViewOffset(w, h, T.sx * w, T.sy * h, w, h); } T.cam.updateProjectionMatrix();
  T.sets.forEach((g, i) => { g.quaternion.copy(T.turn.q); const c = i % cols, r = Math.floor(i / cols); g.userData.c = [(c - (cols - 1) / 2) * cw, ((rows - 1) / 2 - r) * ch]; g.position.set(g.userData.c[0] - (lo.x + hi.x) / 2, g.userData.c[1] - (lo.y + hi.y) / 2, 0); });
  T.sh.visible = n === 1 && O.light; T.sh.position.set(0, (lo.y - hi.y) / 2 - 7, lo.z * .4); T.sh.scale.set((hi.x - lo.x) * .62, 7, 1); T.r.render(T.a, T.cam);
  if (!T.lab || t - T.lab > 250) { T.lab = t; labels.innerHTML = n < 2 ? '' : T.sets.map(g => { const u = new THREE.Vector3(g.userData.c[0], g.userData.c[1] + ch / 2, 0).project(T.cam), r = g.userData.res; return `<div class="tag" style="left:${(u.x + 1) * 50}%;top:${Math.max(8, (1 - u.y) / 2 * h - (rows > 1 ? 6 : 40))}px">${g.userData.i < 0 ? 'Selected ' + [...new Set(['R', 'L'].map(k => IDX[O.ix[k]].n.toFixed(2)))].join(' / ') : IDX[g.userData.i].n.toFixed(2)}<small>thickest ${fmt(Math.max(r.R.max, r.L.max, r.R.tc, r.L.tc))} mm · ${fmt(r.R.g + r.L.g)} g</small></div>`; }).join(''); }
}
function panel3d() {
  panel.innerHTML = `<h4 style="margin-top:0">Thickness in this frame</h4><div class="results" id="fStats" style="grid-template-columns:auto 1fr 1fr"></div>
    <h4>Angle</h4><div class="seg" id="fAng">${[['auto', 'Auto'], ['q', '3D'], ['front', 'Front'], ['side', 'Side'], ['top', 'Top'], ['back', 'Back']].map(([v, l]) => `<button data-v="${v}" style="padding:10px 4px">${l}</button>`).join('')}</div><p class="muted small" style="margin:6px 0 0">Drag the glasses to turn them to any angle.</p>
    ${G.demo ? '<p class="muted small" style="margin:10px 0 0">This is a sample frame. Scan a frame in step 1 to use its real shape.</p>' : ''}<h4>Frame type</h4><div class="seg" id="fKind">${[['full', 'Full rim'], ['half', 'Half rim'], ['rimless', 'Rimless']].map(([v, l]) => `<button data-k="${v}" class="${O.kind === v ? 'on' : ''}">${l}</button>`).join('')}</div>
    <h4>Rim width <b id="fRimV">${fmt(O.rim)} mm</b></h4><input type="range" id="fRim" min="1" max="6" step="0.2" value="${O.rim}">
    <h4>Material</h4><div class="opts" id="fSty">${Object.entries(STYLES).map(([k, x]) => `<button class="opt ${O.style === k ? 'on' : ''}" data-y="${k}" style="min-height:0;flex-direction:row;align-items:center;gap:10px"><i style="width:24px;height:24px;border-radius:50%;flex:none;border:1px solid #0002;background:${x.tex ? 'radial-gradient(circle at 35% 35%,#d9973f,#7a3f12 55%,#1d0b04)' : x.kind === 'metal' ? `linear-gradient(135deg,#fff,${x.c} 45%,#8b7a5c)` : x.c || G.color}"></i><b>${x.n}</b></button>`).join('')}</div>
    <div class="row"><button class="btn" id="fFace">Show on the face →</button><button class="btn ghost" id="fBack">← Outline</button></div>
    <p class="muted small">Drawn at true scale from the prescription, index, PD, fitting height and lens shape. The lab's own base curve and centre thickness can change the result by a few tenths of a millimetre.</p>`;
  angBar(); $('#fRim').oninput = e => { O.rim = +e.target.value; $('#fRimV').textContent = fmt(O.rim) + ' mm'; dirty = true; }; 
  $('#fFace').onclick = () => show('face'); $('#fBack').onclick = () => show('scan');
  panel.onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.i && b.closest('#fIdx')) { O.ix = { R: +b.dataset.i, L: +b.dataset.i }; dirty = true; $$('#fIdx button').forEach(x => x.classList.toggle('on', x === b)); } if (b.dataset.y) { O.style = b.dataset.y; O.fr = true; dirty = true; $$('#fSty button').forEach(x => x.classList.toggle('on', x === b)); } if (b.dataset.k) { O.kind = b.dataset.k; O.fr = true; dirty = true; $$('#fKind button').forEach(x => x.classList.toggle('on', x === b)); }
    if (b.dataset.v && T) { const t = T.turn; if (b.dataset.v === 'auto') t.toggle(); else { t.auto = false; t.v = [0, 0]; t.view = b.dataset.v; t.to = new THREE.Quaternion().setFromEuler(new THREE.Euler(...ANG[b.dataset.v])); angBar(); } } };
}
function stats() {
  const e = $('#fStats'); if (!e || !T.sets?.length) return; const g = T.sets[T.sets.length - 1], r = g.userData.res, s = T.sets.length > 1 ? T.sets[0].userData.res : null, none = noRx();
  const row = (l, f) => `<span class="k">${l}</span><span class="v">${fmt(r.R[f])}</span><span class="v">${fmt(r.L[f])}</span>`;
  const thin = s ? Math.round((1 - Math.max(r.R.max, r.L.max, r.R.tc, r.L.tc) / Math.max(s.R.max, s.L.max, s.R.tc, s.L.tc)) * 100) : 0;
  e.innerHTML = `<span class="h">mm</span><span class="h">Right (OD)</span><span class="h">Left (OS)</span>${row('Nose side', 'na')}${row('Temple side', 'te')}${row('Thickest edge', 'max')}${row('Centre', 'tc')}${none ? '<span class="w">Example with −4.00. Enter the prescription above the lenses to see the real thickness.</span>' : ''}${thin > 0 ? `<span class="w" style="color:var(--teal);font-size:14px;font-weight:700">${thin}% thinner than 1.50 in this frame</span>` : ''}`;
}

/* ---------- 4. live on the face ---------- */
const vEl = document.createElement('video'); vEl.muted = true; vEl.playsInline = true; let busy = false, live = null, sm = null;
function facePanel() {
  panel.innerHTML = `<p class="muted" style="margin-top:0">The scanned frame with its real lenses follows the customer's face. Turn the head to see the lens edge from the side.</p>
    <h4>Lens index</h4><div class="seg" id="fIdx">${IDX.map((x, i) => `<button data-i="${i}" class="${i === O.ix.R && i === O.ix.L ? 'on' : ''}">${x.n.toFixed(2)}</button>`).join('')}</div>
    <h4>Show</h4><div class="seg" id="fSh"><button data-s="1" class="${O.showFrame ? 'on' : ''}">Frame + lenses</button><button data-s="0" class="${O.showFrame ? '' : 'on'}">Lenses only</button></div><p class="muted small" style="margin:6px 0 0">Use “Lenses only” when the customer is already wearing the frame.</p>
    <div class="results" id="fStats" style="margin-top:14px"></div>
    <div class="row"><button class="btn" id="fLive">Live camera</button><label class="btn ghost file">Use a photo<input type="file" id="fPh" accept="image/*"></label><button class="btn ghost" id="fShot">Save picture</button></div>`;
  $('#fLive').onclick = () => { O.photo = null; show('face'); }; $('#fPh').onchange = async e => { const f = e.target.files[0]; if (f) { O.photo = await fileToCanvas(f, 1400); show('face'); } };
  $('#fShot').onclick = () => { const c = document.createElement('canvas'); c.width = cvV.width; c.height = cvV.height; const g = c.getContext('2d'); if (stage.classList.contains('mirror')) { g.translate(c.width, 0); g.scale(-1, 1); } drawFace(performance.now()); g.drawImage(cvV, 0, 0); g.drawImage(cv3, 0, 0, c.width, c.height); const a = document.createElement('a'); a.download = 'emaar-frame-3d.jpg'; a.href = c.toDataURL('image/jpeg', .92); a.click(); };
  panel.onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.i && b.closest('#fIdx')) { O.ix = { R: +b.dataset.i, L: +b.dataset.i }; dirty = true; $$('#fIdx button').forEach(x => x.classList.toggle('on', x === b)); } if (b.dataset.s) { O.showFrame = b.dataset.s === '1'; $$('#fSh button').forEach(x => x.classList.toggle('on', x === b)); } };
}
async function startFace() {
  dirty = true; live = sm = null; hint('Loading face tracking…');
  if (O.photo) { live = await detectStill(O.photo).catch(() => null); hint(live ? '' : 'No face found in that photo', 'warn'); }
  else { try { await camera.attach(vEl); await detectFace(vEl); hint(''); } catch (e) { hint(camError(e), 'warn'); } }
  if (step === 'face' && active) loop(drawFace);
}
function drawFace() {
  const { w, h, d } = sizeCanvas(cvV), g = cvV.getContext('2d'), s = O.photo || vEl, iw = O.photo ? s.width : s.videoWidth, ih = O.photo ? s.height : s.videoHeight; g.fillStyle = '#120e26'; g.fillRect(0, 0, w, h); if (!iw) return;
  const k = (O.photo ? Math.min : Math.max)(w / iw, h / ih), ox = (w - iw * k) / 2, oy = (h - ih * k) / 2; g.drawImage(s, ox, oy, iw * k, ih * k);
  if (!O.photo && !busy) { busy = true; detectFace(vEl).then(r => live = r).catch(() => { }).finally(() => busy = false); }
  if (dirty) { clear(T.face); T.gl = glasses(null, 2); T.face.add(T.gl); T.sets = [T.gl]; T.face.add(T.occ); dirty = false; stats(); }
  const W = cv3.clientWidth, H = cv3.clientHeight; if (T.w !== W || T.h !== H) { T.w = W; T.h = H; T.r.setSize(W, H, false); }
  Object.assign(T.ort, { left: 0, right: W, top: 0, bottom: -H }); T.ort.updateProjectionMatrix(); T.face.visible = !!(live?.lm && live.matrix);
  if (T.face.visible) {
    const L = live.lm, a = L[468], b = L[473], [r, l] = a.x < b.x ? [a, b] : [b, a], m = T.gl.userData.m, dist = Math.hypot((r.x - l.x) * iw, (r.y - l.y) * ih, (r.z - l.z) * iw) * k / d, sc = dist / (m.pdR + m.pdL);
    const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().fromArray(live.matrix)), pos = new THREE.Vector3((ox + (r.x + l.x) / 2 * iw * k) / d, -(oy + (r.y + l.y) / 2 * ih * k) / d, 0);
    if (!sm || O.photo) sm = { q, pos, sc }; else { sm.q.slerp(q, .45); sm.pos.lerp(pos, .55); sm.sc += (sc - sm.sc) * .3; }
    T.face.quaternion.copy(sm.q); T.face.position.copy(sm.pos); T.face.scale.setScalar(sm.sc); T.gl.position.set(-(m.pdL - m.pdR) / 2, -(m.ocR[1] + m.ocL[1]) / 2, 15);
    T.gl.traverse(o => { if (o.isMesh && o.userData.fr) o.visible = O.showFrame; });
  } else if (!O.photo) hint('Look at the camera', 'warn'); if (T.face.visible && !O.photo) hint('');
  T.r.render(T.b, T.ort);
}
on('rx', () => { dirty = true; if (step === '3d') rxVals(); });

/* ---------- 5. showroom overlay: prescription strip, tools, live numbers, index cards, 360° section ---------- */
const labEl = $('#fLab'), ic = d => `<svg viewBox="0 0 24 24">${d}</svg>`;
const TOOLS = [['fr', 'Frame', ic('<circle cx="6.5" cy="13" r="3.8"/><circle cx="17.5" cy="13" r="3.8"/><path d="M10.3 12.4q1.7-1.2 3.4 0M2.7 12l1-4M21.3 12l-1-4"/>')], ['cut', 'Cut 360°', ic('<path d="M4 8V4h4M20 8V4h-4M4 16v4h4M20 16v4h-4M4 12h16"/>')], ['cmp', 'Compare 1.50', ic('<path d="M12 3v18M8 7H4v10h4M16 7h4v10h-4"/>')], ['one', 'Real size 1:1', ic('<path d="M3 8h18v8H3zM7 8v3M11 8v4M15 8v3M19 8v4"/>')], ['cal', 'Calibrate', ic('<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M3 10h18"/>')], ['light', 'Light', ic('<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4"/>')], ['shot', 'Picture', ic('<path d="M4 8h3l1.6-2h6.8L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.3"/>')], ['full', 'Full screen', ic('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>')], ['reset', 'Reset view', ic('<path d="M5 12a7 7 0 1 1 2 5M5 12V7M5 12h5"/>')], ['ui', 'Hide panels', ic('<path d="M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6z"/><circle cx="12" cy="12" r="2.6"/>')]];
const OPT = k => ({ fr: O.fr, cut: O.cut != null, cmp: O.cmp, one: O.one, light: O.light, ui: !O.ui })[k];
function buildLab() {
  const x = rx(), f = (k, n, l, st, ph) => `<label><span>${l}</span><button type="button" class="rxv" data-e="${k}" data-f="${n}" aria-label="${k === 'R' ? 'OD' : 'OS'} ${l}"></button></label>`;
  labEl.innerHTML = `<div class="lrx">${['R', 'L'].map(k => `<div><b>${k === 'R' ? 'OD' : 'OS'}<i>${k === 'R' ? 'Right' : 'Left'}</i></b>${f(k, 'sph', 'Sphere', .25, noRx() ? '−4.00' : '0.00')}${f(k, 'cyl', 'Cylinder', .25, '0.00')}${f(k, 'ax', 'Axis', 1, '0')}<label><span>Index</span><select data-ix="${k}">${IDX.map((q, i) => `<option value="${i}" ${O.ix[k] === i ? 'selected' : ''}>${q.n.toFixed(2)}</option>`).join('')}</select></label></div>`).join('')}</div>
    <div class="ltool">${TOOLS.map(([k, n, i]) => `<button data-t="${k}" class="${OPT(k) ? 'on' : ''}" title="${n}">${i}<span>${n}</span></button>`).join('')}</div>
    <div class="lcut" id="lCut" hidden></div>
    <div class="lnum"><div data-n="R"></div><div class="mid" data-n="P"></div><div data-n="L"></div></div>
    <div class="lidx" id="lIdx"></div>`; rxVals();
}
function rxVals() { const x = rx(), none = noRx(); $$('.rxv', labEl).forEach(b => { const f = b.dataset.f, v = x[b.dataset.e]?.[f], ph = f === 'sph' ? none ? '−4.00' : '0.00' : f === 'cyl' ? '0.00' : '–'; b.classList.toggle('ph', v == null); b.textContent = v == null ? ph : f === 'ax' ? v + '°' : rxShow(f, v); }); }
const shown = {}; let numRaf = 0;
function tween(el, v, dec) { const k = el.dataset.k, a = shown[k] ?? v, t0 = performance.now(); clearInterval(el._t); const go = () => { const q = Math.min(1, (performance.now() - t0) / 350), e = 1 - (1 - q) ** 3, u = a + (v - a) * e; shown[k] = u; el.textContent = u.toFixed(dec); if (q >= 1) clearInterval(el._t); }; el._t = setInterval(go, 30); go(); }
function lab() {
  if (step !== '3d' || !T.sets.length) return; const r = T.sets[T.sets.length - 1].userData.res, mx = k => Math.max(r[k].max, r[k].tc);
  for (const k of ['R', 'L']) { const d = $(`[data-n=${k}]`, labEl); if (!d.firstChild) d.innerHTML = `<em>${k === 'R' ? 'OD' : 'OS'}</em><p><span>Thickest edge</span><b><i data-k="t${k}"></i><small>mm</small></b></p><p><span>Weight</span><b class="s"><i data-k="g${k}"></i><small>g</small></b></p>`; const te = $(`[data-k=t${k}]`, d), ge = $(`[data-k=g${k}]`, d); d.classList.toggle('over', r[k].over); $('p span', d).textContent = r[k].over ? 'Lenticular lens needed' : 'Thickest edge'; if (r[k].over) for (const q of [te, ge]) { clearInterval(q._t); q.textContent = '–'; } else { tween(te, mx(k), 2); tween(ge, r[k].g, 2); } }
  const p = $('[data-n=P]', labEl); if (!p.firstChild) p.innerHTML = '<p><span>Pair weight</span><b class="s"><i data-k="gp"></i><small>g</small></b></p>'; if (r.R.over || r.L.over) { const q = $('[data-k=gp]', p); clearInterval(q._t); q.textContent = '–'; } else tween($('[data-k=gp]', p), r.R.g + r.L.g, 2);
  // every index, same prescription and shape
  const all = IDX.map(I => Math.max(...['R', 'L'].map(k => { const c = cutLens(r[k].loc, r[k].oc, eyeRx(k), I); return c.over ? NaN : Math.max(c.max, c.tc); })));
  $('#lIdx').innerHTML = IDX.map((q, i) => { const on = O.ix.R === i && O.ix.L === i, half = !on && (O.ix.R === i || O.ix.L === i), pc = Math.round((1 - all[i] / all[0]) * 100); return `<button data-i="${i}" class="${on ? 'on' : half ? 'half' : ''}"><b>${q.n.toFixed(2)}</b><span>${isNaN(all[i]) ? 'Lenticular' : all[i].toFixed(1) + ' mm'}${pc > 0 ? ` · ${pc}% thinner` : ''}</span></button>`; }).join('');
  if (O.cut != null) cutCard();
}
function rayAt(k, deg) { // where the section plane meets the lens edge
  const L = T.sets[T.sets.length - 1].userData.res[k], P = L.loc, a = deg * Math.PI / 180, d = [Math.cos(a), Math.sin(a)]; let best = [0, 0];
  for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length], ex = q[0] - p[0], ey = q[1] - p[1], D = d[0] * ey - d[1] * ex; if (Math.abs(D) < 1e-9) continue; const t = (p[0] * ey - p[1] * ex) / D, u = (p[0] * d[1] - p[1] * d[0]) / D; if (t > 0 && u >= -1e-6 && u <= 1.000001) best = [d[0] * t, d[1] * t]; } return { L, x: best[0], y: best[1], d, r: Math.hypot(...best) };
}
O.eye = 'R';
function marker() {
  if (T.mk) { T.mk.parent?.remove(T.mk); T.mk = null; } if (O.cut == null || !T.sets.length) return;
  const { L, x, y, d } = rayAt(O.eye, O.cut), g = new THREE.Group(), m = new THREE.MeshBasicMaterial({ color: 0xff3fa8, toneMapped: false, depthTest: false }), z = L.zf(x, y) + L.off - BEV.at(L.t(x, y)); g.renderOrder = 9;
  const s = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), m); s.position.set(x + d[0] * .6, y + d[1] * .6, z); const l = new THREE.Mesh(new THREE.CylinderGeometry(.16, .16, 9, 8), m); l.position.set(x + d[0] * 5, y + d[1] * 5, z); l.rotation.z = Math.atan2(d[1], d[0]) - Math.PI / 2; s.renderOrder = l.renderOrder = 9; g.add(s, l); L.h.add(g); T.mk = g;
}
function cutCard() {
  const c = $('#lCut'); c.hidden = O.cut == null || !O.ui; if (O.cut == null) return; const { L, x, y, d, r } = rayAt(O.eye, O.cut), n = 60, F = [], B = [];
  for (let i = 0; i <= n; i++) { const q = r * i / n, z = L.zf(d[0] * q, d[1] * q); F.push([q, z]); B.push([q, z - L.t(d[0] * q, d[1] * q)]); }
  const t = L.t(x, y), at = BEV.at(t), w = Math.min(BEV.w, at * .9, (t - at) * .9), zE = F[n][1], zc = zE - at, all = [...F, ...B].map(p => p[1]), hi = Math.max(...all) + 1.5, lo = Math.min(...all) - 1.5, S = Math.min(300 / (r + 5), 150 / (hi - lo)), X = q => (12 + q * S).toFixed(1), Y = z => ((hi - z) * S).toFixed(1), H = (hi - lo) * S;
  const path = 'M' + F.map(p => X(p[0]) + ' ' + Y(p[1])).join('L') + `L${X(r)} ${Y(zc + w)}L${X(r + BEV.h)} ${Y(zc)}L${X(r)} ${Y(zc - w)}L` + B.slice().reverse().map(p => X(p[0]) + ' ' + Y(p[1])).join('L') + 'Z', rim = O.kind === 'rimless' ? '' : `<path d="M${X(r + .15)} ${Y(zc + 1.5)}L${X(r + 2.9)} ${Y(zc + 1.5)}L${X(r + 2.9)} ${Y(zc - 1.5)}L${X(r + .15)} ${Y(zc - 1.5)}L${X(r + .8)} ${Y(zc)}Z" fill="#1d1640" opacity=".82"/>`;
  const row = (a, b) => `<div><span>${a}</span><b>${b}</b></div>`, keep = $('#lDeg');
  const svg = `<svg viewBox="0 0 330 ${H.toFixed(0)}" style="max-height:170px"><path d="${path}" fill="#cfe8f7" stroke="#2b7fb0" stroke-width="1.6" stroke-linejoin="round"/>${rim}<path d="M${X(r) - 9} ${Y(zE)}V${Y(zE - t)}" stroke="#e31e8f" stroke-width="1.6"/><path d="M${X(r) - 13} ${Y(zE)}h8M${X(r) - 13} ${Y(zE - t)}h8" stroke="#e31e8f" stroke-width="1.6"/><text x="${X(r) - 16}" y="${(+Y(zE - t / 2) + 4).toFixed(1)}" text-anchor="end" font-size="13" font-weight="800" fill="#c0127a">${t.toFixed(2)}</text><text x="12" y="11" font-size="10" fill="#6b6683">FRONT</text><text x="12" y="${(H - 3).toFixed(0)}" font-size="10" fill="#6b6683">BACK</text></svg>`;
  const vals = row('Edge', t.toFixed(2) + ' mm') + row('In front of the bevel', at.toFixed(2) + ' mm') + row('Behind the bevel', (t - at).toFixed(2) + ' mm') + row('Behind the rim', Math.max(0, t - at - 1.5).toFixed(2) + ' mm') + row('Centre', L.tc.toFixed(2) + ' mm') + row('From optical centre', Math.hypot(x - L.oc[0], y - L.oc[1]).toFixed(1) + ' mm');
  if (!keep) { c.innerHTML = `<div class="lh"><b>Cut 360°</b><output id="lDv"></output><button data-c="x" aria-label="Close">×</button></div><div class="seg" id="lEye"><button data-c="R">OD</button><button data-c="L">OS</button></div><div id="lSvg"></div><div class="lv" id="lV"></div><input type="range" id="lDeg" min="0" max="359" step="1" aria-label="Section angle"><button class="lmax" data-c="max">Go to the thickest point</button>`; $('#lDeg').oninput = e => { O.cut = +e.target.value; marker(); cutCard(); }; c.onclick = e => { const b = e.target.closest('[data-c]'); if (!b) return; const v = b.dataset.c; if (v === 'x') O.cut = null; else { if (v !== 'max') O.eye = v; const q = T.sets[T.sets.length - 1].userData.res[O.eye], i = q.T.indexOf(q.max); O.cut = Math.round((Math.atan2(q.loc[i][1], q.loc[i][0]) * 180 / Math.PI + 360) % 360); } marker(); cutCard(); c.hidden = O.cut == null; tools(); }; }
  $('#lSvg').innerHTML = svg; $('#lV').innerHTML = vals; $('#lDeg').value = O.cut; $('#lDv').textContent = O.cut + '°'; $$('#lEye button').forEach(b => b.classList.toggle('on', b.dataset.c === O.eye));
}
const tools = () => { $$('.ltool button', labEl).forEach(b => b.classList.toggle('on', !!OPT(b.dataset.t))); stage.classList.toggle('light', O.light); labEl.classList.toggle('noui', !O.ui); };
labEl.addEventListener('change', e => { const s = e.target.closest('[data-ix]'); if (s) { O.ix[s.dataset.ix] = +s.value; dirty = true; } });
function setRx(k, f, v) { const x = rx(); if (noRx() && v != null) for (const q of ['R', 'L']) x[q] ||= {}; (x[k] ||= {})[f] = v; dirty = true; emit('rx'); rxVals(); }
const wheel = (b, key) => openWheel({ eye: b.dataset.e, focus: b.dataset.f, from: b, key, get: (k, f) => rx()[k]?.[f], set: setRx });
labEl.addEventListener('keydown', e => { const b = e.target.closest?.('.rxv'); if (b && /^[0-9+\-]$/.test(e.key)) { e.preventDefault(); wheel(b, e.key); } });
labEl.addEventListener('click', e => { const q = e.target.closest('.rxv'); if (q) return wheel(q); const c = e.target.closest('#lIdx [data-i]'); if (c) { O.ix = { R: +c.dataset.i, L: +c.dataset.i }; $$('[data-ix]', labEl).forEach(s => s.value = c.dataset.i); dirty = true; return; }
  const b = e.target.closest('.ltool [data-t]'); if (!b) return; const k = b.dataset.t;
  if (k === 'fr' || k === 'cmp' || k === 'light') { O[k] = !O[k]; if (k !== 'light') dirty = true; if (k === 'cmp') O.one = false; }
  if (k === 'cut') { O.cut = O.cut == null ? 0 : null; if (O.cut != null) { const q = T.sets[T.sets.length - 1].userData.res[O.eye], i = q.T.indexOf(q.max); O.cut = Math.round((Math.atan2(q.loc[i][1], q.loc[i][0]) * 180 / Math.PI + 360) % 360); } marker(); cutCard(); $('#lCut').hidden = O.cut == null; }
  if (k === 'one') { O.one = !O.one; if (O.one) { let ok; try { ok = localStorage.nikPxmm; } catch { } if (!ok) calib(); } }
  if (k === 'cal') calib(); if (k === 'ui') { O.ui = !O.ui; if (O.cut != null) cutCard(); }
  if (k === 'reset') { O.zoom = 1; O.one = false; const t = T.turn; t.auto = false; t.v = [0, 0]; t.view = 'top'; t.to = new THREE.Quaternion().setFromEuler(new THREE.Euler(...ANG.top)); angBar(); }
  if (k === 'full') { const el = $('#v-frame'); document.fullscreenElement ? document.exitFullscreen() : el.requestFullscreen ? el.requestFullscreen().catch(() => { }) : toast('Full screen is not available in this browser.'); }
  if (k === 'shot') { T.r.render(T.a, T.cam); const c2 = document.createElement('canvas'); c2.width = cv3.width; c2.height = cv3.height; const g = c2.getContext('2d'), gr = g.createRadialGradient(c2.width / 2, c2.height * .38, 0, c2.width / 2, c2.height * .38, c2.width * .7); (O.light ? ['#ffffff', '#e6e8f0', '#cfd3e0'] : ['#2f8fae', '#124f86', '#081c4c']).forEach((q, i) => gr.addColorStop([0, .45, 1][i], q)); g.fillStyle = gr; g.fillRect(0, 0, c2.width, c2.height); g.drawImage(cv3, 0, 0); const r = T.sets[T.sets.length - 1].userData.res, u = c2.width / 60; g.fillStyle = O.light ? '#1d1640' : '#fff'; g.font = `700 ${u * 1.5}px Manrope,sans-serif`; g.fillText(`OD ${Math.max(r.R.max, r.R.tc).toFixed(2)} mm · ${r.R.g.toFixed(1)} g`, u * 2, c2.height - u * 2); g.textAlign = 'right'; g.fillText(`OS ${Math.max(r.L.max, r.L.tc).toFixed(2)} mm · ${r.L.g.toFixed(1)} g`, c2.width - u * 2, c2.height - u * 2); const a = document.createElement('a'); a.download = 'emaar-thickness.jpg'; a.href = c2.toDataURL('image/jpeg', .93); a.click(); }
  tools(); });
function calib() { let v = pxmm(); const close = dialog(`<h3>Match the screen to real size</h3><p class="muted">Hold a bank card on the screen and move the slider until the drawing has exactly the same width.</p><div style="overflow:hidden;padding:6px 0"><div id="cbC" style="height:0;border-radius:12px;background:linear-gradient(120deg,#343994,#952292 55%,#e31e8f);color:#fff;display:flex;align-items:end;padding:10px;font-weight:700">85.6 mm</div></div><input type="range" id="cbR" min="2.4" max="9" step="0.01" value="${v}" style="width:100%" aria-label="Size"><div class="row"><button class="btn" id="cbO">Save</button><button class="btn ghost" id="cbN">Cancel</button></div>`, el => { const c = el.querySelector('#cbC'), d = () => { c.style.width = v * 85.6 + 'px'; c.style.height = v * 53.98 + 'px'; }; d(); el.querySelector('#cbR').oninput = e => { v = +e.target.value; d(); }; el.querySelector('#cbN').onclick = () => close(); el.querySelector('#cbO').onclick = () => { try { localStorage.nikPxmm = v; } catch { } close(); O.one = true; tools(); }; }); }
cv3.addEventListener('wheel', e => { if (step !== '3d') return; e.preventDefault(); O.one = false; O.zoom = clamp(O.zoom * Math.exp(-e.deltaY * .0012), .5, 4); tools(); }, { passive: false });
const pin = new Map(); let pd0 = 0, z0 = 1; for (const n of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) cv3.addEventListener(n, e => { if (step !== '3d') return; if (n === 'pointerup' || n === 'pointercancel') pin.delete(e.pointerId); else if (n === 'pointerdown' || pin.has(e.pointerId)) pin.set(e.pointerId, [e.clientX, e.clientY]); if (pin.size === 2) { const [a, b] = [...pin.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (n === 'pointerdown') { pd0 = d; z0 = O.zoom; } else { O.one = false; O.zoom = clamp(z0 * d / pd0, .5, 4); } } });

/* ---------- 6. picture and numbers for the order sheet ---------- */
export async function snapshot(o, photo, w, h, tint) {
  const keep = { G, A: O.A, ix: O.ix, kind: O.kind, rim: O.rim, rx: state.rx, m: state.measurement };
  try {
    if ((!G || G.demo) && photo?.lm) { const i = await loadImage(photo.url), c = document.createElement('canvas'); c.width = photo.w; c.height = photo.h; c.getContext('2d').drawImage(i, 0, 0, c.width, c.height); const face = { ...photo, pR: { ...photo.pR }, pL: { ...photo.pL } }; G = { img: c, ...fromFace(c, face), face, eyes: { R: face.pR, L: face.pL }, how: 'on the face' }; derive(); G.color = rimColor(c, G); }
    if (!G) defG();
    if (o.frame.hbox) O.A = +o.frame.hbox; else if (state.measurement) O.A = state.measurement.A;
    if (o.lens.index === '1.57') IDX.push({ n: 1.57, tc: 1.8, rho: NaN, tmp: 1 }); const i = Math.max(0, IDX.findIndex(q => q.n.toFixed(2) === o.lens.index)); O.ix = { R: i, L: i }; if (O.rim === 2.6) O.rim = 1.7; O.kind = { 'Half rim': 'half', Rimless: 'rimless' }[o.frame.type] || 'full';
    state.rx = { R: { ...o.R }, L: { ...o.L }, pdR: o.R.pd, pdL: o.L.pd }; O.fo = { R: o.R.fit, L: o.L.fit };
    { const even = z => { const M = z.length, u = Math.max(4, Math.round((M / 96) ** 2 * 14)); for (let t = 0; t < u; t++) z = z.map((q, i) => { const a = z[(i + M - 1) % M], b = z[(i + 1) % M]; return [q[0] * .5 + (a[0] + b[0]) * .25, q[1] * .5 + (a[1] + b[1]) * .25]; }); const X = z.map(q => q[0]), Y = z.map(q => q[1]), x0 = Math.min(...X), x1 = Math.max(...X), y0 = Math.min(...Y), y1 = Math.max(...Y); return z.map(q => [(q[0] - x0) / (x1 - x0) * 2 - 1, (q[1] - y0) / (y1 - y0) * 2 - 1]); }; G = { ...G, z: { R: even(shapeK('R')), L: even(shapeK('L')) } }; } // an even outline for the drawing
    init3(); const g = glasses(null, 3), r = g.userData.res, m = g.userData.m, sc = new THREE.Scene(); sc.environment = T.a.environment; const k = new THREE.DirectionalLight(0xffffff, .9); k.position.set(-60, 140, 120); sc.add(k, g); if (tint) for (const [x, y, z, i] of [[160, -60, 60, 5], [-170, 30, -40, 4], [40, 160, -120, 4]]) { const q = new THREE.DirectionalLight(tint, i); q.position.set(x, y, z); sc.add(q); } g.rotation.set(.34, -.42, 0);
    const cam = new THREE.PerspectiveCamera(16, w / h, 1, 4000), e = g.userData.ext, need = Math.max((e[1] - e[0]) * 1.02 / 2 / Math.tan(8 * Math.PI / 180) / (w / h), 1); cam.position.set(0, 0, need + 60); cam.lookAt(0, -4, -20);
    const pr = T.r.getPixelRatio(); T.r.setPixelRatio(1); T.r.setSize(w, h, false); T.r.setClearColor(0, 0); T.r.render(sc, cam); const img = document.createElement('canvas'); img.width = w; img.height = h; img.getContext('2d').drawImage(cv3, 0, 0); T.r.setPixelRatio(pr); T.w = T.h = 0; sc.remove(g); g.rotation.set(0, 0, 0); const kG = O.A / (G.box.R.a + G.box.L.a), eg = G.eyes && !G.demo ? G.eyes : null; let off = [0, 2.5], pd = m.pdR + m.pdL; if (eg) { const c = [(G.box.R.cx + G.box.L.cx) / 2, (G.box.R.cy + G.box.L.cy) / 2], q = rotP((eg.R.x + eg.L.x) / 2 - c[0], (eg.R.y + eg.L.y) / 2 - c[1], -G.roll); off = [q[0] * kG, -q[1] * kG]; pd = Math.hypot(eg.R.x - eg.L.x, eg.R.y - eg.L.y) * kG; }
    const eye = q => ({ pts: m[q], oc: q === 'R' ? m.ocR : m.ocL, max: r[q].max, tc: r[q].tc, g: r[q].g, over: r[q].over });
    return { R: eye('R'), L: eye('L'), A: m.A, B: m.B, DBL: m.DBL, pdR: m.pdR, pdL: m.pdL, img, glasses: { group: g, off, pd }, demo: !!G.demo, sized: !!(o.frame.hbox || keep.m || O.mA || keep.A !== 52) };
  } finally { if (IDX.at(-1).tmp) IDX.pop(); O.fo = null; G = keep.G; O.A = keep.A; O.ix = keep.ix; O.kind = keep.kind; O.rim = keep.rim; state.rx = keep.rx; state.measurement = keep.m; dirty = true; }
}
