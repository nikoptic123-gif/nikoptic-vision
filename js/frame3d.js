// Frame 3D: scan the customer's frame with a photo, cut the real lenses to it and show their thickness, also live on the face.
import * as THREE from 'three';
import { makeFrame, studioEnv, bend, STYLES } from '../lib/eyewear.js?v=10';
import { makeCutLens, makeShadow, Turn } from '../lib/lens3d.js?v=10';
import { contour as ell, fitLenses, bbox, SHAPES } from './lensfit.js?v=10';
import { scanFx } from './scanfx.js?v=10';
import { $, $$, state, camera, camError, detectFace, detectStill, irisInfo, videoToCanvas, fileToCanvas, loadImage, sizeCanvas, clamp, fmt, esc, toast, on, dialog, emit } from './core.js';

const IDX = [{ n: 1.50, tc: 2.0, rho: 1.32 }, { n: 1.56, tc: 1.8, rho: 1.28 }, { n: 1.60, tc: 1.5, rho: 1.30 }, { n: 1.67, tc: 1.3, rho: 1.35 }, { n: 1.74, tc: 1.2, rho: 1.46 }];
const N = 96, stage = $('#fStage'), panel = $('#fPanel'), labels = $('#fLabels'), cvP = $('#fPhoto'), cv3 = $('#f3d'), cvV = $('#fVid');
let step = 'scan', active = false, raf = 0, G = null, T = null, dirty = true, drag = null;
const O = { A: 52, idx: 3, cmp: false, rim: 2.6, style: 'black', kind: 'full', showFrame: true, photo: null };
const rx = () => state.rx ||= { R: {}, L: {} };
const noRx = () => !['R', 'L'].some(k => { const e = rx()[k] || {}; return e.sph != null || e.cyl != null; });
const eyeRx = k => { const e = rx()[k] || {}; if (noRx()) return { s: -4, c: 0, a: 0 }; return { s: +e.sph || 0, c: +e.cyl || 0, a: +e.ax || 0 }; };

export function enter() { active = true; if (state.measurement && !O.mA) { O.A = Math.round(state.measurement.A * 2) / 2; O.mA = 1; } show(step); }
export function leave() { active = false; stop(); }
function stop() { cancelAnimationFrame(raf); raf = 0; }
function loop(fn) { stop(); const f = t => { if (!active) return; fn(t); raf = requestAnimationFrame(f); }; raf = requestAnimationFrame(f); }
$$('#fTabs button').forEach(b => b.onclick = () => { if (b.dataset.t !== 'scan' && !G) return toast('Scan the frame first'); show(b.dataset.t); });
on('photo', () => { O.mA = 0; });

function show(t) {
  if (t !== 'face' && step === 'face') camera.stop();
  step = t; stop(); labels.innerHTML = ''; hint('');
  $$('#fTabs button').forEach(b => b.classList.toggle('on', b.dataset.t === t));
  $('#fEmpty').hidden = !(t === 'scan' && !G); cvP.hidden = !(t === 'scan' && G); cv3.hidden = t === 'scan'; cvV.hidden = t !== 'face'; stage.classList.toggle('mirror', t === 'face' && !O.photo); stage.classList.toggle('light', t === '3d');
  ({ scan: scanPanel, '3d': panel3d, face: facePanel })[t]();
  if (t === 'scan' && G) loop(drawPhoto);
  if (t === '3d') { init3(); loop(render3); }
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
/* The outline is never drawn point by point. Each lens is a clean shape in a box: centre, half width, half height.
   Both lenses share one shape and one size, so the frame stays symmetric. G.R / G.L are the resulting points in the photo. */
const rotP = (x, y, r) => [x * Math.cos(r) - y * Math.sin(r), x * Math.sin(r) + y * Math.cos(r)];
const shapeOf = () => G.sh === 'scan' ? G.scan : SHAPES[G.sh].p;
const outline = (z, k, q, roll) => z.map(([x, y]) => { const [u, v] = rotP((k === 'R' ? x : -x) * q.a, y * q.b, roll); return [q.cx + u, q.cy + v]; });
function derive() { for (const k of ['R', 'L']) G[k] = resample(outline(shapeOf(), k, G.box[k], G.roll)); dirty = true; }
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
  for (const [id, S] of Object.entries(SHAPES)) { let B = evenOut({ R: { ...q.R }, L: { ...q.L } }), v = val(S.p, B);
    for (let r = 0, st = pd * .05; r < 6; r++, st *= .55) for (const m of ['a', 'b', 'x', 'yR', 'yL', 'dR', 'dL']) for (const sg of [1, -1]) { const C = { R: { ...B.R }, L: { ...B.L } }, d = sg * st, mv = (k, u, w) => { const [x, y] = rotP(u, w, roll); C[k].cx += x; C[k].cy += y; };
      if (m === 'a' || m === 'b') { C.R[m] += d; C.L[m] += d; if (C.R.a < pd * .28 || C.R.b < pd * .16 || C.R.a > pd * .54 || C.R.b > pd * .52) continue; } else if (m === 'x') { mv('R', -d, 0); mv('L', d, 0); } else if (m[0] === 'y') mv(m[1], 0, d); else mv(m[1], d, 0);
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
function refit() { const f = fromFace(G.img, { ...G.face, pR: G.eyes.R, pL: G.eyes.L }); Object.assign(G, { box: f.box, roll: f.roll, sh: G.pick ? G.sh : f.sh }); derive(); scanPanel(); }
function rimColor(cv, o) {
  const g = cv.getContext('2d', { willReadFrequently: true }), px = [];
  for (const k of ['R', 'L']) { const b = box(o[k]), cx = (b.l + b.r) / 2, cy = (b.t + b.b) / 2; o[k].forEach(([x, y], i) => { if (i % 3) return; for (const s of [1.035, 1.06]) { const X = Math.round(cx + (x - cx) * s), Y = Math.round(cy + (y - cy) * s); if (X >= 0 && Y >= 0 && X < cv.width && Y < cv.height) px.push([...g.getImageData(X, Y, 1, 1).data]); } }); }
  if (!px.length) return '#22202a'; px.sort((a, b) => a[0] + a[1] + a[2] - b[0] - b[1] - b[2]); const m = px[Math.floor(px.length * .3)]; return '#' + m.slice(0, 3).map(v => v.toString(16).padStart(2, '0')).join('');
}
function scanPanel() {
  panel.innerHTML = G ? `<p class="muted" style="margin-top:0">${G.eyes ? 'Put the two crosses on the pupils. The frame is then placed automatically and always stays symmetric.' : 'The frame was traced automatically and is kept symmetric.'} If the size is off, drag the small squares on the edges.</p>
    <h4>Lens shape</h4><div class="shp" id="fShape">${Object.entries({ ...(G.scan ? { scan: { n: 'Scanned', p: G.scan } } : {}), ...SHAPES }).map(([k, x]) => `<button data-sh="${k}" class="${G.sh === k ? 'on' : ''}"><svg viewBox="-28 -22 56 44"><path d="M${x.p.map(([u, v]) => (u * 24).toFixed(1) + ' ' + (v * (k === 'round' ? 20 : k === 'rect' ? 14 : 18)).toFixed(1)).join('L')}Z"/></svg><span>${x.n}</span></button>`).join('')}</div>
    <h4>Real size</h4><label class="fld">Lens width printed on the temple (mm), e.g. 52□18<input type="number" id="fA" min="30" max="70" step="0.5" value="${O.A}"></label>
    <div class="kv" id="fSize"></div>
    <div class="row"><button class="btn" id="fGo">Build 3D frame →</button><button class="btn ghost" id="fRe">Detect again</button><button class="btn ghost" id="fNew">New photo</button></div>`
    : `<h4 style="margin-top:0">Two ways to scan a frame</h4><p class="muted"><b>On the face:</b> the customer wears the frame and looks straight into the camera.</p><p class="muted"><b>Frame alone:</b> hold it straight in front of the camera with a plain, light wall or white paper behind it, temples open or folded behind the lenses.</p><p class="muted">The lens shape and size are found automatically from the pupils.</p><p class="muted small">For rimless and very transparent frames, choose the lens shape yourself.</p>`;
  if (!G) return;
  sizes(); $('#fShape').onclick = e => { const b = e.target.closest('button'); if (!b) return; G.sh = b.dataset.sh; G.pick = 1; derive(); $$('#fShape button').forEach(x => x.classList.toggle('on', x === b)); sizes(); }; $('#fA').oninput = e => { const v = +e.target.value; if (v > 20) { O.A = v; dirty = true; sizes(); } };
  $('#fGo').onclick = () => { G.color = rimColor(G.img, G); show('3d'); }; $('#fNew').onclick = () => { G = null; show('scan'); }; $('#fRe').onclick = () => setScan(G.img);
}
function sizes() { const m = model(); const e = $('#fSize'); if (e) e.innerHTML = `<span>Lens A × B</span><b>${fmt(m.A)} × ${fmt(m.B)} mm</b><span>Bridge (DBL)</span><b>${fmt(m.DBL)} mm</b><span>Scanned</span><b>${G.how}</b>`; }
const V = {};
function drawPhoto() {
  const { w, h, d } = sizeCanvas(cvP), g = cvP.getContext('2d'), bR = box(G.R), bL = box(G.L), fw = (bL.r - bR.l) * 1.5, s = Math.max(Math.min(w / G.img.width, h / G.img.height), Math.min(w / fw, h / (fw * .62)));
  const cx = (bR.l + bL.r) / 2, cy = (bR.t + bR.b + bL.t + bL.b) / 4; if (!drag) Object.assign(V, { s, x: w / 2 - cx * s, y: h / 2 - cy * s });
  g.fillStyle = '#120e26'; g.fillRect(0, 0, w, h); g.drawImage(G.img, V.x, V.y, G.img.width * V.s, G.img.height * V.s);
  for (const k of ['R', 'L']) { const p = G[k].map(([x, y]) => [V.x + x * V.s, V.y + y * V.s]); g.beginPath(); p.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath(); g.fillStyle = 'rgba(227,30,143,.14)'; g.fill(); g.lineWidth = 2.2 * d; g.strokeStyle = '#ff4fb0'; g.stroke();
    for (const [x, y] of edges(k)) { const X = V.x + x * V.s, Y = V.y + y * V.s; g.beginPath(); g.rect(X - 6 * d, Y - 6 * d, 12 * d, 12 * d); g.fillStyle = '#fff'; g.fill(); g.lineWidth = 1.5 * d; g.strokeStyle = '#952292'; g.stroke(); }
    if (G.eyes) { const X = V.x + G.eyes[k].x * V.s, Y = V.y + G.eyes[k].y * V.s; for (const [c, l] of [['rgba(18,14,38,.75)', 4.5], ['#fff', 2]]) { g.beginPath(); g.arc(X, Y, 12 * d, 0, 7); g.moveTo(X - 19 * d, Y); g.lineTo(X - 4 * d, Y); g.moveTo(X + 4 * d, Y); g.lineTo(X + 19 * d, Y); g.moveTo(X, Y - 19 * d); g.lineTo(X, Y - 4 * d); g.moveTo(X, Y + 4 * d); g.lineTo(X, Y + 19 * d); g.lineWidth = l * d; g.strokeStyle = c; g.stroke(); } }
  }
}
const edges = k => { const q = G.box[k]; return [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([u, v]) => { const [x, y] = rotP(u * q.a, v * q.b, G.roll); return [q.cx + x, q.cy + y]; }); };
const toI = e => { const r = cvP.getBoundingClientRect(), d = devicePixelRatio || 1; return [((e.clientX - r.left) * d - V.x) / V.s, ((e.clientY - r.top) * d - V.y) / V.s]; };
cvP.addEventListener('pointerdown', e => { if (!G) return; const [x, y] = toI(e), u = (devicePixelRatio || 1) / V.s; let best = null, bd = 1;
  for (const k of ['R', 'L']) { if (G.eyes) { const q = Math.hypot(G.eyes[k].x - x, G.eyes[k].y - y) / (30 * u); if (q < bd) { bd = q; best = { k, eye: 1 }; } } edges(k).forEach(([a, b], i) => { const q = Math.hypot(a - x, b - y) / (26 * u); if (q < bd) { bd = q; best = { k, i }; } }); }
  if (!best) for (const k of ['R', 'L']) { const b = box(G[k]); if (x > b.l && x < b.r && y > b.t && y < b.b) best = { k, all: 1 }; }
  if (best) { drag = { ...best, x, y }; cvP.setPointerCapture(e.pointerId); } });
cvP.addEventListener('pointermove', e => { if (!drag) return; const [x, y] = toI(e), dx = x - drag.x, dy = y - drag.y, k = drag.k, ot = k === 'R' ? 'L' : 'R', q = G.box[k], o = G.box[ot]; drag.x = x; drag.y = y; drag.moved = 1;
  if (drag.eye) { G.eyes[k] = { x: G.eyes[k].x + dx, y: G.eyes[k].y + dy }; q.cx += dx; q.cy += dy; }
  else if (drag.all) { for (const w of [q, o]) { w.cx += dx; w.cy += dy; } }
  else { const [u, v] = rotP(dx, dy, -G.roll), h = drag.i < 2, f = h ? 'a' : 'b', sg = drag.i % 2 ? -1 : 1, lim = (q.a + q.b) * .2, dv = Math.max((h ? u : v) * sg, 2 * (lim - Math.min(q[f], o[f]))), sh = dv / 2 * sg; q[f] += dv / 2; o[f] += dv / 2; const m = (w, s) => { const [X, Y] = h ? rotP(s, 0, G.roll) : rotP(0, s, G.roll); w.cx += X; w.cy += Y; }; m(q, sh); m(o, h ? -sh : sh); G.sized = 1; }
  derive(); sizes(); });
const up = () => { if (!drag) return; const d = drag; drag = null; if (d.eye && d.moved) { if (G.sized) { G.roll = Math.atan2(G.eyes.L.y - G.eyes.R.y, G.eyes.L.x - G.eyes.R.x); derive(); } else refit(); } }; cvP.addEventListener('pointerup', up); cvP.addEventListener('pointercancel', up);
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
  const z = resample(shapeOf().map(([x, y]) => [x * A / 2, y * B / 2])), left = z.map((p, i) => { const q = z[(N / 2 - i + N) % N]; return [-q[0], q[1]]; }), conv = (P, c) => P.map(([x, y]) => [c + x, -y]).reverse(); // y up, counter-clockwise
  const M = state.measurement, x = rx(), eR = G.eyes && !M ? un(G.eyes.R.x, G.eyes.R.y) : null, eL = eR && un(G.eyes.L.x, G.eyes.L.y), pd = +x.pd || 0, mid = (cR[0] + cL[0]) / 2;
  const pdR = +x.pdR || (pd ? pd / 2 : M ? M.pdR : eR ? (mid - eR[0]) * k : 31.5), pdL = +x.pdL || (pd ? pd / 2 : M ? M.pdL : eL ? (eL[0] - mid) * k : 31.5);
  const hR = M ? M.hR : eR ? (cR[1] - eR[1]) * k + B / 2 : B / 2 + 2, hL = M ? M.hL : eL ? (cL[1] - eL[1]) * k + B / 2 : B / 2 + 2;
  return { A, B, DBL, R: conv(z, -X), L: conv(left, X), ocR: [-pdR, -B / 2 + hR], ocL: [pdL, -B / 2 + hL], pdR, pdL };
}
const sag = (F, r, n) => { if (Math.abs(F) < 1e-6) return 0; const R = (n - 1) * 1000 / Math.abs(F); r = Math.min(r, R * .999); return Math.sign(F) * (R - Math.sqrt(R * R - r * r)); };
export function cutLens(pts, oc, p, I) { // thickness of a sphero-cylindrical lens at every point of the cut shape
  const n = I.n, se = p.s + p.c / 2, F1 = clamp(se > 0 ? se + 6 : se / 2 + 6, .5, 10) * (n - 1) / .53, ax = p.a * Math.PI / 180;
  const ed = (x, y) => { const dx = x - oc[0], dy = y - oc[1], r = Math.hypot(dx, dy), P = p.s + p.c * Math.sin(Math.atan2(dy, dx) - ax) ** 2; return -sag(F1, r, n) - sag(P - F1, r, n); };
  const tc = Math.max(p.s + Math.min(0, p.c) < 0 ? I.tc : 1.2, 1.1 - Math.min(...pts.map(q => ed(q[0], q[1])))), t = (x, y) => Math.max(.6, tc + ed(x, y));
  const zf = (x, y) => -sag(F1, Math.hypot(x - oc[0], y - oc[1]), n), T = pts.map(q => t(q[0], q[1]));
  let area = 0, vol = 0; const cx = pts.reduce((a, q) => a + q[0], 0) / pts.length, cy = pts.reduce((a, q) => a + q[1], 0) / pts.length;
  pts.forEach((q, i) => { const u = pts[(i + 1) % pts.length], a = Math.abs((q[0] - cx) * (u[1] - cy) - (u[0] - cx) * (q[1] - cy)) / 2; area += a; for (const [r, w] of [[.2, .1], [.5, .3], [.8, .6]]) vol += a * w * t(cx + (q[0] - cx) * r, cy + (q[1] - cy) * r); });
  return { t, zf, tc, T, max: Math.max(...T), min: Math.min(...T), g: vol / 1000 * I.rho, n };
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
  T.turn.q.setFromEuler(new THREE.Euler(.20, -.62, 0)); T.turn.auto = false; T.turn.view = '';
}
function glasses(I, real = 1) {
  const m = model(), g = new THREE.Group(), res = {}, fr = makeFrame(THREE, m, { style: O.style, colour: G.color, rim: O.rim, kind: O.kind }), D = fr.userData.D;
  for (const k of ['R', 'L']) {
    const P = m[k], b = box(P), cx = (b.l + b.r) / 2, cy = (b.t + b.b) / 2, gr = O.kind === 'rimless' ? 0 : .35, loc = P.map(q => { const x = q[0] - cx, y = q[1] - cy, l = Math.hypot(x, y); return [x * (1 + gr / l), y * (1 + gr / l)]; }), oc = k === 'R' ? m.ocR : m.ocL, L = cutLens(loc, [oc[0] - cx, oc[1] - cy], eyeRx(k), I), h = new THREE.Group(), th = Math.atan(2 * .0013 * cx);
    const mean = loc.reduce((a, q) => a + L.zf(q[0], q[1]), 0) / loc.length, off = D * .66 - mean;
    h.add(makeCutLens(THREE, loc, (x, y) => L.zf(x, y) + off, (x, y) => L.zf(x, y) + off - L.t(x, y), real));
    h.position.set(cx, cy, bend(cx)); h.rotation.y = th; g.add(h); res[k] = { ...L, ...sector(loc, L.T, k === 'R') };
  }
  g.add(fr); g.userData = { m, res, ext: fr.userData.ext }; return g;
}
function clear(g) { g.traverse(o => { if (o === T.occ) return; o.geometry?.dispose?.(); }); g.clear(); }
function angBar() { const t = T?.turn; $$('#fAng button').forEach(b => b.classList.toggle('on', !!t && (b.dataset.v === 'auto' ? t.auto : !t.auto && t.view === b.dataset.v))); }
const ANG = { front: [0, 0, 0], q: [.20, -.62, 0], side: [0, -1.45, 0], top: [1.45, 0, 0], back: [.12, Math.PI - .5, 0] };
function rebuild() {
  clear(T.hold); T.sets = []; const list = O.cmp && O.idx !== 0 ? [0, O.idx] : [O.idx];
  for (const i of list) { const g = glasses(IDX[i]); g.userData.i = i; T.hold.add(g); T.sets.push(g); } dirty = false; T.lab = 0; stats();
}
function render3(t) {
  if (dirty) rebuild();
  const w = cv3.clientWidth, h = cv3.clientHeight; if (!w) return; if (T.w !== w || T.h !== h) { T.w = w; T.h = h; T.r.setSize(w, h, false); }
  const n = T.sets.length, half = Math.tan(10 * Math.PI / 180), asp = w / h, cols = n > 1 && asp > 1.5 ? 2 : 1, rows = Math.ceil(n / cols); T.cam.aspect = asp; T.turn.step(t);
  const [xl, xr, yb, yt] = T.sets[0].userData.ext, v = new THREE.Vector3(), lo = new THREE.Vector3(1e9, 1e9, 1e9), hi = lo.clone().negate();
  for (const p of [[xl, yb, 4], [xr, yb, 4], [xl, yt, 4], [xr, yt, 4], [xl, yt - 6, -100], [xr, yt - 6, -100], [xl + 6, yb + 4, -140], [xr - 6, yb + 4, -140]]) { v.set(...p).applyQuaternion(T.turn.q); lo.min(v); hi.max(v); }
  const cw = (hi.x - lo.x) * 1.06 + 4, ch = (hi.y - lo.y) * 1.1 + 24, need = Math.max(cw * cols / 2 / half / asp, ch * rows / 2 / half) + hi.z * .55; T.z = T.z ? T.z + (need - T.z) * .12 : need;
  T.cam.near = Math.max(1, T.z - 400); T.cam.position.set(0, 0, T.z); T.cam.lookAt(0, 0, 0); T.cam.updateProjectionMatrix();
  T.sets.forEach((g, i) => { g.quaternion.copy(T.turn.q); const c = i % cols, r = Math.floor(i / cols); g.userData.c = [(c - (cols - 1) / 2) * cw, ((rows - 1) / 2 - r) * ch]; g.position.set(g.userData.c[0] - (lo.x + hi.x) / 2, g.userData.c[1] - (lo.y + hi.y) / 2, 0); });
  T.sh.visible = n === 1; T.sh.position.set(0, (lo.y - hi.y) / 2 - 7, lo.z * .4); T.sh.scale.set((hi.x - lo.x) * .62, 7, 1); T.r.render(T.a, T.cam);
  if (!T.lab || t - T.lab > 250) { T.lab = t; labels.innerHTML = T.sets.map(g => { const u = new THREE.Vector3(g.userData.c[0], g.userData.c[1] + ch / 2, 0).project(T.cam), r = g.userData.res; return `<div class="tag" style="left:${(u.x + 1) * 50}%;top:${Math.max(8, (1 - u.y) / 2 * h - (rows > 1 ? 6 : 40))}px">${IDX[g.userData.i].n.toFixed(2)}${noRx() ? ' · example −4.00' : ''}<small>thickest ${fmt(Math.max(r.R.max, r.L.max, r.R.tc, r.L.tc))} mm · ${fmt(r.R.g + r.L.g)} g</small></div>`; }).join(''); }
}
function rxTable() { const x = rx(), c = (k, f, st, ph) => `<input type="number" step="${st}" data-e="${k}" data-f="${f}" value="${x[k]?.[f] ?? ''}" placeholder="${ph}">`; return `<div class="rxs"><span></span><i>SPH</i><i>CYL</i><i>AX</i>${['R', 'L'].map(k => `<b>${k}</b>${c(k, 'sph', .25, '0.00')}${c(k, 'cyl', .25, '0.00')}${c(k, 'ax', 1, '–')}`).join('')}</div>`; }
function bindRx() { $$('.rxs input', panel).forEach(i => i.oninput = () => { const x = rx(); x[i.dataset.e] ||= {}; x[i.dataset.e][i.dataset.f] = i.value === '' ? null : +i.value; dirty = true; emit('rx'); }); }
function panel3d() {
  panel.innerHTML = `<h4 style="margin-top:0">Prescription</h4>${rxTable()}
    <h4>Lens index</h4><div class="seg" id="fIdx">${IDX.map((x, i) => `<button data-i="${i}" class="${i === O.idx ? 'on' : ''}">${x.n.toFixed(2)}</button>`).join('')}</div>
    <label class="fld" style="flex-direction:row;align-items:center;gap:10px"><input type="checkbox" id="fCmp" ${O.cmp ? 'checked' : ''} style="width:20px;height:20px"> Compare with standard 1.50</label>
    <h4>Thickness in this frame</h4><div class="results" id="fStats" style="grid-template-columns:auto 1fr 1fr"></div>
    <h4>Angle</h4><div class="seg" id="fAng">${[['auto', 'Auto'], ['q', '3D'], ['front', 'Front'], ['side', 'Side'], ['top', 'Top'], ['back', 'Back']].map(([v, l]) => `<button data-v="${v}" style="padding:10px 4px">${l}</button>`).join('')}</div><p class="muted small" style="margin:6px 0 0">Drag the glasses to turn them to any angle.</p>
    <h4>Frame type</h4><div class="seg" id="fKind">${[['full', 'Full rim'], ['half', 'Half rim'], ['rimless', 'Rimless']].map(([v, l]) => `<button data-k="${v}" class="${O.kind === v ? 'on' : ''}">${l}</button>`).join('')}</div>
    <h4>Rim width <b id="fRimV">${fmt(O.rim)} mm</b></h4><input type="range" id="fRim" min="1" max="6" step="0.2" value="${O.rim}">
    <h4>Material</h4><div class="opts" id="fSty">${Object.entries(STYLES).map(([k, x]) => `<button class="opt ${O.style === k ? 'on' : ''}" data-y="${k}" style="min-height:0;flex-direction:row;align-items:center;gap:10px"><i style="width:24px;height:24px;border-radius:50%;flex:none;border:1px solid #0002;background:${x.tex ? 'radial-gradient(circle at 35% 35%,#d9973f,#7a3f12 55%,#1d0b04)' : x.kind === 'metal' ? `linear-gradient(135deg,#fff,${x.c} 45%,#8b7a5c)` : x.c || G.color}"></i><b>${x.n}</b></button>`).join('')}</div>
    <div class="row"><button class="btn" id="fFace">Show on the face →</button><button class="btn ghost" id="fBack">← Outline</button></div>
    <p class="muted small">Calculated from the prescription, PD, fitting height and the scanned lens shape. The lab's surfacing can differ by a few tenths of a millimetre.</p>`;
  bindRx(); angBar();
  $('#fCmp').onchange = e => { O.cmp = e.target.checked; dirty = true; }; $('#fRim').oninput = e => { O.rim = +e.target.value; $('#fRimV').textContent = fmt(O.rim) + ' mm'; dirty = true; }; 
  $('#fFace').onclick = () => show('face'); $('#fBack').onclick = () => show('scan');
  panel.onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.i && b.closest('#fIdx')) { O.idx = +b.dataset.i; dirty = true; $$('#fIdx button').forEach(x => x.classList.toggle('on', x === b)); } if (b.dataset.y) { O.style = b.dataset.y; dirty = true; $$('#fSty button').forEach(x => x.classList.toggle('on', x === b)); } if (b.dataset.k) { O.kind = b.dataset.k; dirty = true; $$('#fKind button').forEach(x => x.classList.toggle('on', x === b)); }
    if (b.dataset.v && T) { const t = T.turn; if (b.dataset.v === 'auto') t.toggle(); else { t.auto = false; t.v = [0, 0]; t.view = b.dataset.v; t.to = new THREE.Quaternion().setFromEuler(new THREE.Euler(...ANG[b.dataset.v])); angBar(); } } };
}
function stats() {
  const e = $('#fStats'); if (!e || !T.sets?.length) return; const g = T.sets[T.sets.length - 1], r = g.userData.res, s = T.sets.length > 1 ? T.sets[0].userData.res : null, none = noRx();
  const row = (l, f) => `<span class="k">${l}</span><span class="v">${fmt(r.R[f])}</span><span class="v">${fmt(r.L[f])}</span>`;
  const thin = s ? Math.round((1 - Math.max(r.R.max, r.L.max, r.R.tc, r.L.tc) / Math.max(s.R.max, s.L.max, s.R.tc, s.L.tc)) * 100) : 0;
  e.innerHTML = `<span class="h">mm</span><span class="h">Right (OD)</span><span class="h">Left (OS)</span>${row('Nose side', 'na')}${row('Temple side', 'te')}${row('Thickest edge', 'max')}${row('Centre', 'tc')}${none ? '<span class="w">Example with −4.00. Enter the prescription to see the real thickness.</span>' : ''}${thin > 0 ? `<span class="w" style="color:var(--teal);font-size:14px;font-weight:700">${thin}% thinner than 1.50 in this frame</span>` : ''}`;
}

/* ---------- 4. live on the face ---------- */
const vEl = document.createElement('video'); vEl.muted = true; vEl.playsInline = true; let busy = false, live = null, sm = null;
function facePanel() {
  panel.innerHTML = `<p class="muted" style="margin-top:0">The scanned frame with its real lenses follows the customer's face. Turn the head to see the lens edge from the side.</p>
    <h4>Lens index</h4><div class="seg" id="fIdx">${IDX.map((x, i) => `<button data-i="${i}" class="${i === O.idx ? 'on' : ''}">${x.n.toFixed(2)}</button>`).join('')}</div>
    <h4>Show</h4><div class="seg" id="fSh"><button data-s="1" class="${O.showFrame ? 'on' : ''}">Frame + lenses</button><button data-s="0" class="${O.showFrame ? '' : 'on'}">Lenses only</button></div><p class="muted small" style="margin:6px 0 0">Use “Lenses only” when the customer is already wearing the frame.</p>
    <div class="results" id="fStats" style="margin-top:14px"></div>
    <div class="row"><button class="btn" id="fLive">Live camera</button><label class="btn ghost file">Use a photo<input type="file" id="fPh" accept="image/*"></label><button class="btn ghost" id="fShot">Save picture</button></div>`;
  $('#fLive').onclick = () => { O.photo = null; show('face'); }; $('#fPh').onchange = async e => { const f = e.target.files[0]; if (f) { O.photo = await fileToCanvas(f, 1400); show('face'); } };
  $('#fShot').onclick = () => { const c = document.createElement('canvas'); c.width = cvV.width; c.height = cvV.height; const g = c.getContext('2d'); if (stage.classList.contains('mirror')) { g.translate(c.width, 0); g.scale(-1, 1); } drawFace(performance.now()); g.drawImage(cvV, 0, 0); g.drawImage(cv3, 0, 0, c.width, c.height); const a = document.createElement('a'); a.download = 'emaar-frame-3d.jpg'; a.href = c.toDataURL('image/jpeg', .92); a.click(); };
  panel.onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.i && b.closest('#fIdx')) { O.idx = +b.dataset.i; dirty = true; $$('#fIdx button').forEach(x => x.classList.toggle('on', x === b)); } if (b.dataset.s) { O.showFrame = b.dataset.s === '1'; $$('#fSh button').forEach(x => x.classList.toggle('on', x === b)); } };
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
  if (dirty) { clear(T.face); T.gl = glasses(IDX[O.idx], 2); T.face.add(T.gl); T.sets = [T.gl]; T.face.add(T.occ); dirty = false; stats(); }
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
on('rx', () => { dirty = true; });
