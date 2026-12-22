// Frame 3D: scan the customer's frame with a photo, cut the real lenses to it and show their thickness, also live on the face.
import * as THREE from 'three';
import { RoomEnvironment } from '../lib/RoomEnvironment.js';
import { makeCutLens, makeShadow, Turn } from '../lib/lens3d.js?v=8';
import { contour as ell, fitLenses } from './lensfit.js';
import { $, $$, state, camera, camError, detectFace, detectStill, irisInfo, videoToCanvas, fileToCanvas, loadImage, sizeCanvas, clamp, fmt, esc, toast, on, dialog, emit } from './core.js';

const IDX = [{ n: 1.50, tc: 2.0, rho: 1.32 }, { n: 1.56, tc: 1.8, rho: 1.28 }, { n: 1.60, tc: 1.5, rho: 1.30 }, { n: 1.67, tc: 1.3, rho: 1.35 }, { n: 1.74, tc: 1.2, rho: 1.46 }];
const N = 96, stage = $('#fStage'), panel = $('#fPanel'), labels = $('#fLabels'), cvP = $('#fPhoto'), cv3 = $('#f3d'), cvV = $('#fVid');
let step = 'scan', active = false, raf = 0, G = null, T = null, dirty = true, drag = null;
const O = { A: 52, idx: 3, cmp: true, rim: 2.2, kind: 'full', sym: true, showFrame: true, photo: null };
const rx = () => state.rx ||= { R: {}, L: {} };
const eyeRx = k => { const e = rx()[k] || {}; return { s: +e.sph || 0, c: +e.cyl || 0, a: +e.ax || 0 }; };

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
    return resample(sm.map((r, i) => { const a = i / 180 * Math.PI * 2; return [(q.cx + Math.cos(a) * r) / k, (q.cy + Math.sin(a) * r) / k]; })); };
  return { R: tr(best.a), L: tr(best.b) };
}
const box = p => { const x = p.map(q => q[0]), y = p.map(q => q[1]); return { l: Math.min(...x), r: Math.max(...x), t: Math.min(...y), b: Math.max(...y) }; };
async function setScan(cv, photo) {
  hint('Finding the frame…'); await new Promise(r => setTimeout(r, 30));
  let o = null, how = '', eyes = null;
  let face = photo?.lm ? photo : null;
  if (!face) { try { const r = await detectStill(cv); if (r) { const ir = irisInfo(r.lm, cv.width, cv.height), q = (ir.R.d + ir.L.d) / 2 / 11.7, m = (ir.R.c.x + ir.L.c.x) / 2, A = 50 * q, B = 38 * q, D = 18 * q;
    face = { lm: r.lm, R: { r: m - D / 2, l: m - D / 2 - A, t: ir.R.c.y - .45 * B, b: ir.R.c.y + .55 * B }, L: { l: m + D / 2, r: m + D / 2 + A, t: ir.L.c.y - .45 * B, b: ir.L.c.y + .55 * B }, pR: ir.R.c, pL: ir.L.c }; } } catch { } }
  if (face) { const f = fitLenses(cv, face), wr = f.R.aL + f.R.aR, wl = f.L.aL + f.L.aR, hr = f.R.bT + f.R.bB, hl = f.L.bT + f.L.bB;
    if (O.sym && (Math.abs(wr / wl - 1) > .08 || Math.abs(hr / hl - 1) > .08)) { // the two sides disagree: trust the clearer one and mirror it
      const c = (face.pR.x + face.pL.x) / 2, dy = face.pL.y - face.pR.y, mir = (q, s) => ({ ...q, cx: 2 * c - q.cx, cy: q.cy + s * dy, aL: q.aR, aR: q.aL }); const good = (q, e) => { const A = q.aL + q.aR, B = q.bT + q.bB, r = B / A, v = (e.y - q.cy + q.bT) / B; return q.score * (r > .55 && r < .88 ? 1 : .35) * (v > .28 && v < .55 ? 1 : .5); }; if (good(f.R, face.pR) >= good(f.L, face.pL)) f.L = mir(f.R, 1); else f.R = mir(f.L, -1); }
    o = { R: resample(ell(f.R, 180)), L: resample(ell(f.L, 180)) }; eyes = { R: face.pR, L: face.pL }; how = 'on the face'; }
  else { o = openings(cv); how = 'frame alone'; }
  const found = !!o;
  if (!o) { const w = cv.width * .2, h = w * .74, y = cv.height / 2, mk = x => resample(ell({ cx: x, cy: y, aL: w / 2, aR: w / 2, bT: h / 2, bB: h / 2, n: 3.2 }, 180)); o = { R: mk(cv.width / 2 - w * .68), L: mk(cv.width / 2 + w * .68) }; }
  G = { img: cv, ...o, eyes, how, color: rimColor(cv, o) }; dirty = true; show('scan');
  hint(found ? 'Outline placed. Check it and drag the dots where needed.' : 'Frame not found automatically. Drag the two outlines onto the lens openings.', found ? 'good' : 'warn'); setTimeout(() => hint(''), 4200);
}
function rimColor(cv, o) {
  const g = cv.getContext('2d', { willReadFrequently: true }), px = [];
  for (const k of ['R', 'L']) { const b = box(o[k]), cx = (b.l + b.r) / 2, cy = (b.t + b.b) / 2; o[k].forEach(([x, y], i) => { if (i % 3) return; for (const s of [1.035, 1.06]) { const X = Math.round(cx + (x - cx) * s), Y = Math.round(cy + (y - cy) * s); if (X >= 0 && Y >= 0 && X < cv.width && Y < cv.height) px.push([...g.getImageData(X, Y, 1, 1).data]); } }); }
  if (!px.length) return '#22202a'; px.sort((a, b) => a[0] + a[1] + a[2] - b[0] - b[1] - b[2]); const m = px[Math.floor(px.length * .3)]; return '#' + m.slice(0, 3).map(v => v.toString(16).padStart(2, '0')).join('');
}
function scanPanel() {
  panel.innerHTML = G ? `<p class="muted" style="margin-top:0">Drag the white dots onto the inner edge of the rim. Drag the middle dot to move the whole lens.</p>
    <label class="fld" style="flex-direction:row;align-items:center;gap:10px"><input type="checkbox" id="fSym" ${O.sym ? 'checked' : ''} style="width:20px;height:20px"> Keep both lenses symmetric</label>
    <h4>Real size</h4><label class="fld">Lens width printed on the temple (mm), e.g. 52□18<input type="number" id="fA" min="30" max="70" step="0.5" value="${O.A}"></label>
    <div class="kv" id="fSize"></div>
    <div class="row"><button class="btn" id="fGo">Build 3D frame →</button><button class="btn ghost" id="fRe">Detect again</button><button class="btn ghost" id="fNew">New photo</button></div>`
    : `<h4 style="margin-top:0">Two ways to scan a frame</h4><p class="muted"><b>On the face:</b> the customer wears the frame and looks straight into the camera.</p><p class="muted"><b>Frame alone:</b> hold it straight in front of the camera with a plain, light wall or white paper behind it, temples open or folded behind the lenses.</p><p class="muted">The outline is found automatically, and you can correct it by hand.</p><p class="muted small">Rimless and very transparent frames usually need manual correction.</p>`;
  if (!G) return;
  sizes(); $('#fSym').onchange = e => O.sym = e.target.checked; $('#fA').oninput = e => { const v = +e.target.value; if (v > 20) { O.A = v; dirty = true; sizes(); } };
  $('#fGo').onclick = () => { G.color = rimColor(G.img, G); show('3d'); }; $('#fNew').onclick = () => { G = null; show('scan'); }; $('#fRe').onclick = () => setScan(G.img, G.photo);
}
function sizes() { const m = model(); const e = $('#fSize'); if (e) e.innerHTML = `<span>Lens A × B</span><b>${fmt(m.A)} × ${fmt(m.B)} mm</b><span>Bridge (DBL)</span><b>${fmt(m.DBL)} mm</b><span>Scanned</span><b>${G.how}</b>`; }
const V = {};
function drawPhoto() {
  const { w, h, d } = sizeCanvas(cvP), g = cvP.getContext('2d'), bR = box(G.R), bL = box(G.L), fw = (bL.r - bR.l) * 1.5, s = Math.max(Math.min(w / G.img.width, h / G.img.height), Math.min(w / fw, h / (fw * .62)));
  const cx = (bR.l + bL.r) / 2, cy = (bR.t + bR.b + bL.t + bL.b) / 4; if (!drag) Object.assign(V, { s, x: w / 2 - cx * s, y: h / 2 - cy * s });
  g.fillStyle = '#120e26'; g.fillRect(0, 0, w, h); g.drawImage(G.img, V.x, V.y, G.img.width * V.s, G.img.height * V.s);
  for (const k of ['R', 'L']) { const p = G[k].map(([x, y]) => [V.x + x * V.s, V.y + y * V.s]); g.beginPath(); p.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath(); g.fillStyle = 'rgba(227,30,143,.14)'; g.fill(); g.lineWidth = 2.2 * d; g.strokeStyle = '#ff4fb0'; g.stroke();
    const dot = (x, y, r) => { g.beginPath(); g.arc(x, y, r * d, 0, 7); g.fillStyle = '#fff'; g.fill(); g.lineWidth = 1.5 * d; g.strokeStyle = '#952292'; g.stroke(); };
    for (let i = 0; i < N; i += 8) dot(p[i][0], p[i][1], 6); const b = box(p); dot((b.l + b.r) / 2, (b.t + b.b) / 2, 8); }
}
const toI = e => { const r = cvP.getBoundingClientRect(), d = devicePixelRatio || 1; return [((e.clientX - r.left) * d - V.x) / V.s, ((e.clientY - r.top) * d - V.y) / V.s]; };
cvP.addEventListener('pointerdown', e => { const [x, y] = toI(e), tol = 24 * (devicePixelRatio || 1) / V.s; let best = null, bd = tol;
  for (const k of ['R', 'L']) { for (let i = 0; i < N; i += 8) { const q = Math.hypot(G[k][i][0] - x, G[k][i][1] - y); if (q < bd) { bd = q; best = { k, i }; } } const b = box(G[k]), q = Math.hypot((b.l + b.r) / 2 - x, (b.t + b.b) / 2 - y); if (q < bd) { bd = q; best = { k, c: 1 }; } }
  if (best) { drag = { ...best, x, y }; cvP.setPointerCapture(e.pointerId); } });
cvP.addEventListener('pointermove', e => { if (!drag) return; const [x, y] = toI(e), dx = x - drag.x, dy = y - drag.y, ot = drag.k === 'R' ? 'L' : 'R'; drag.x = x; drag.y = y;
  if (drag.c) G[drag.k] = G[drag.k].map(p => [p[0] + dx, p[1] + dy]);
  else for (let i = 0; i < N; i++) { let q = Math.abs(i - drag.i); q = Math.min(q, N - q); const f = Math.exp(-q * q / 42); if (f < .01) continue; G[drag.k][i] = [G[drag.k][i][0] + dx * f, G[drag.k][i][1] + dy * f]; if (O.sym) { const j = (N / 2 - i + N) % N; G[ot][j] = [G[ot][j][0] - dx * f, G[ot][j][1] + dy * f]; } }
  dirty = true; sizes(); });
const up = () => { if (!drag) return; drag = null; for (const k of ['R', 'L']) G[k] = resample(G[k]); }; cvP.addEventListener('pointerup', up); cvP.addEventListener('pointercancel', up);
$('#fFile').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (f) setScan(await fileToCanvas(f, 1600)); };
$('#fUse').onclick = async () => { const p = state.photo; if (!p) return toast('No measured photo yet. Take one here or in Measure.'); const i = await loadImage(p.url), c = document.createElement('canvas'); c.width = i.width; c.height = i.height; c.getContext('2d').drawImage(i, 0, 0); setScan(c, p); };
$('#fSnap').onclick = async () => {
  const v = document.createElement('video'); v.muted = true; v.playsInline = true; try { await camera.attach(v); } catch (e) { return toast(camError(e)); }
  const close = dialog(`<h3>Scan the frame</h3><div id="fsB" style="position:relative;aspect-ratio:4/3;background:#000;border-radius:12px;overflow:hidden"><svg viewBox="0 0 400 300" style="position:absolute;inset:0;width:100%;z-index:1;fill:none;stroke:#fff;stroke-width:2;stroke-dasharray:7 6;opacity:.85"><rect x="62" y="110" width="120" height="84" rx="26"/><rect x="218" y="110" width="120" height="84" rx="26"/><path d="M182 136q18-10 36 0"/></svg></div><p class="muted small">Fit the frame to the guide. A light, plain background works best.</p><div class="row"><button class="btn" id="fsG">Capture</button><button class="btn ghost" id="fsN">Cancel</button></div>`, el => {
    v.style.cssText = 'width:100%;height:100%;object-fit:cover;transform:scaleX(-1)'; el.querySelector('#fsB').append(v); el.querySelector('#fsN').onclick = () => { close(); camera.stop(); }; el.querySelector('#fsG').onclick = () => { const c = videoToCanvas(v, 1600); close(); camera.stop(); setScan(c); }; });
};

/* ---------- 2. geometry and optics (mm) ---------- */
function model() {
  const bR = box(G.R), bL = box(G.L), roll = Math.atan2((bL.t + bL.b - bR.t - bR.b) / 2, (bL.l + bL.r - bR.l - bR.r) / 2), c = Math.cos(-roll), s = Math.sin(-roll), rot = p => [p[0] * c - p[1] * s, p[0] * s + p[1] * c];
  const R = G.R.map(rot), L = G.L.map(rot), r = box(R), l = box(L), k = O.A / ((r.r - r.l + l.r - l.l) / 2), mx = (r.r + l.l) / 2, my = (r.t + r.b + l.t + l.b) / 4, B = (r.b - r.t + l.b - l.t) / 2 * k;
  const conv = P => P.map(([x, y]) => [(x - mx) * k, -(y - my) * k]).reverse(); // y up, counter-clockwise
  const M = state.measurement, x = rx(), e = G.eyes && !M ? { R: rot([G.eyes.R.x, G.eyes.R.y]), L: rot([G.eyes.L.x, G.eyes.L.y]) } : null, pd = +x.pd || 0;
  const pdR = +x.pdR || (pd ? pd / 2 : M ? M.pdR : e ? (mx - e.R[0]) * k : 31.5), pdL = +x.pdL || (pd ? pd / 2 : M ? M.pdL : e ? (e.L[0] - mx) * k : 31.5);
  const hR = M ? M.hR : e ? (r.b - e.R[1]) * k : B / 2 + 2, hL = M ? M.hL : e ? (l.b - e.L[1]) * k : B / 2 + 2;
  return { A: O.A, B, DBL: (l.l - r.r) * k, R: conv(R), L: conv(L), ocR: [-pdR, -(r.b - my) * k + hR], ocL: [pdL, -(l.b - my) * k + hL], pdR, pdL };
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
  const r = new THREE.WebGLRenderer({ canvas: cv3, antialias: true, alpha: true }); r.setClearColor(0, 0); r.setPixelRatio(Math.min(2, devicePixelRatio));
  const mk = () => { const sc = new THREE.Scene(); sc.environment = env; const k = new THREE.DirectionalLight(0xffffff, 1.4); k.position.set(-60, 120, 160); sc.add(k, new THREE.HemisphereLight(0xffffff, 0x99a0b5, .5)); return sc; };
  const env = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), .04).texture;
  T = { r, a: mk(), b: mk(), cam: new THREE.PerspectiveCamera(22, 1, 1, 4000), ort: new THREE.OrthographicCamera(0, 1, 1, 0, -4000, 4000), hold: new THREE.Group(), face: new THREE.Group(), turn: new Turn(THREE, angBar), sh: makeShadow(THREE) };
  T.a.add(T.hold, T.sh); T.b.add(T.face); T.turn.bind(cv3);
  const occ = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 30), new THREE.MeshBasicMaterial({ colorWrite: false })); occ.scale.set(71, 108, 92); occ.position.set(0, -12, -100); occ.renderOrder = -5; T.occ = occ;
  T.turn.q.setFromEuler(new THREE.Euler(.16, -.55, 0)); T.turn.auto = false; T.turn.view = '';
}
function sweep(path, rx1, ry1) { // flat oval bar along a path
  const K = 14, pos = [], idx = []; path.forEach((p, i) => { const a = path[Math.max(0, i - 1)], b = path[Math.min(path.length - 1, i + 1)], t = b.clone().sub(a).normalize(), u = Math.abs(t.x) > .7 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0), v = new THREE.Vector3().crossVectors(t, u).normalize(), w = new THREE.Vector3().crossVectors(v, t).normalize();
    for (let j = 0; j < K; j++) { const c = j / K * 6.28318, q = p.clone().addScaledVector(w, Math.cos(c) * rx1).addScaledVector(v, Math.sin(c) * ry1); pos.push(q.x, q.y, q.z); if (i < path.length - 1) { const m = i * K + j, n = i * K + (j + 1) % K; idx.push(m, m + K, n, n, m + K, n + K); } } });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g; }
function glasses(I, uA) {
  const m = model(), g = new THREE.Group(), res = {}, mat = new THREE.MeshPhysicalMaterial({ color: G.color, roughness: .32, metalness: .05, clearcoat: .7, clearcoatRoughness: .2, side: THREE.DoubleSide }), D = 3.4, c = .0011, w = O.rim, frame = new THREE.Group();
  const anchor = {};
  for (const k of ['R', 'L']) {
    const P = m[k], b = box(P), cx = (b.l + b.r) / 2, cy = (b.t + b.b) / 2, loc = P.map(q => [q[0] - cx, q[1] - cy]), oc = k === 'R' ? m.ocR : m.ocL, L = cutLens(loc, [oc[0] - cx, oc[1] - cy], eyeRx(k), I), h = new THREE.Group();
    const mean = loc.reduce((a, q) => a + L.zf(q[0], q[1]), 0) / loc.length, off = D * .74 - mean;
    h.add(makeCutLens(THREE, loc, (x, y) => L.zf(x, y) + off, (x, y) => L.zf(x, y) + off - L.t(x, y), uA));
    if (O.kind !== 'rimless') { const out = loc.map((q, i) => { const a = loc[(i - 2 + N) % N], e = loc[(i + 2) % N], tx = e[0] - a[0], ty = e[1] - a[1], l = Math.hypot(tx, ty) || 1; const s = O.kind === 'half' && q[1] < (b.b - b.t) * .12 ? .01 : 1; return [q[0] + ty / l * w * s, q[1] - tx / l * w * s]; });
      if (O.kind === 'half') { const top = loc.map((q, i) => [i, q]).filter(([, q]) => q[1] > (b.b - b.t) * .1); const st = top.findIndex(([i], j) => j && i !== top[j - 1][0] + 1), ord = st > 0 ? [...top.slice(st), ...top.slice(0, st)] : top; const path = ord.map(([, q]) => new THREE.Vector3(q[0], q[1], D * .45)); frame.userData.h = 1; const me = new THREE.Mesh(sweep(path, 1.5, w * .75), mat); h.add(me); me.userData.fr = 1; }
      else { const sh = new THREE.Shape(out.map(q => new THREE.Vector2(...q))); sh.holes.push(new THREE.Path(loc.map(q => new THREE.Vector2(...q)).reverse())); const me = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: D - .8, bevelEnabled: true, bevelThickness: .4, bevelSize: .35, bevelOffset: -.35, bevelSegments: 3 }), mat); me.position.z = .4; me.userData.fr = 1; h.add(me); } }
    h.position.set(cx, cy, -c * cx * cx); h.rotation.y = Math.atan(2 * c * cx); h.updateMatrix(); g.add(h);
    const pick = (sx, fy) => { const Y = -(b.b - b.t) / 2 + (b.b - b.t) * fy; let best = null; loc.forEach(q => { if (q[0] * sx <= 0) return; const e = Math.abs(q[1] - Y); if (!best || e < best.e) best = { e, q }; }); return new THREE.Vector3(best.q[0] + sx * w * .6, best.q[1], D * .5).applyMatrix4(h.matrix); };
    const nas = k === 'R' ? 1 : -1; anchor[k] = { n: pick(nas, .66), t: pick(-nas, .74) }; const s = sector(loc, L.T, k === 'R'); res[k] = { ...L, ...s };
  }
  const a = anchor.R.n, b = anchor.L.n, mid = a.clone().add(b).multiplyScalar(.5); mid.y += 2.6; mid.z += 1.2;
  const br = new THREE.Mesh(sweep(new THREE.CatmullRomCurve3([a, mid, b]).getPoints(24), 1.5, Math.max(1.3, w * .75)), mat); frame.add(br);
  for (const k of ['R', 'L']) { const s = k === 'R' ? -1 : 1, p = anchor[k].t, V3 = (x, y, z) => new THREE.Vector3(p.x + s * x, p.y + y, p.z + z);
    const cu = new THREE.CatmullRomCurve3([V3(-.5, 0, 0), V3(3.2, .2, -.6), V3(5, .2, -5), V3(5.6, 0, -40), V3(4.5, -1, -92), V3(3, -12, -112), V3(1, -30, -128)], false, 'centripetal'); frame.add(new THREE.Mesh(sweep(cu.getPoints(60), 1.05, 2.1), mat)); }
  frame.traverse(o => o.userData.fr = 1); g.add(frame); g.userData = { m, res }; return g;
}
function clear(g) { g.traverse(o => { if (o === T.occ) return; o.geometry?.dispose?.(); }); g.clear(); }
function angBar() { const t = T?.turn; $$('#fAng button').forEach(b => b.classList.toggle('on', !!t && (b.dataset.v === 'auto' ? t.auto : !t.auto && t.view === b.dataset.v))); }
const ANG = { front: [0, 0, 0], q: [.16, -.55, 0], side: [0, -1.45, 0], top: [1.45, 0, 0], back: [.12, Math.PI - .5, 0] };
function rebuild() {
  clear(T.hold); T.sets = []; const list = O.cmp && O.idx !== 0 ? [0, O.idx] : [O.idx];
  for (const i of list) { const g = glasses(IDX[i], .62); g.userData.i = i; T.hold.add(g); T.sets.push(g); } dirty = false; T.lab = 0; stats();
}
function render3(t) {
  if (dirty) rebuild();
  const w = cv3.clientWidth, h = cv3.clientHeight; if (!w) return; if (T.w !== w || T.h !== h) { T.w = w; T.h = h; T.r.setSize(w, h, false); }
  const W = O.A * 2 + 34, n = T.sets.length, rows = n, half = Math.tan(11 * Math.PI / 180), asp = w / h, sy = Math.max(66, O.A * 1.25); T.cam.aspect = asp; T.cam.updateProjectionMatrix();
  T.cam.position.set(0, 0, Math.max(W * 1.12 / 2 / half / asp, (rows * sy + 16) / 2 / half) + 40); T.cam.lookAt(0, 0, 0); T.turn.step(t);
  T.sets.forEach((g, i) => { g.quaternion.copy(T.turn.q); g.position.set(0, ((rows - 1) / 2 - i) * sy, 0); const off = new THREE.Vector3(0, 0, -38 * Math.abs(Math.sin(new THREE.Euler().setFromQuaternion(T.turn.q).y))).applyQuaternion(T.turn.q); g.position.x -= off.x * .55; });
  T.sh.visible = false; T.r.render(T.a, T.cam);
  if (!T.lab || t - T.lab > 250) { T.lab = t; labels.innerHTML = T.sets.map(g => { const v = new THREE.Vector3(0, g.position.y + sy * .43, 0).project(T.cam), r = g.userData.res; return `<div class="tag" style="left:${w < 600 ? 50 : 11}%;top:${Math.max(4, (1 - v.y) / 2 * h + (w < 600 ? -36 : h * (rows > 1 ? .10 : .02)))}px">${IDX[g.userData.i].n.toFixed(2)}<small>max ${fmt(Math.max(r.R.max, r.L.max))} mm · ${fmt(r.R.g + r.L.g)} g</small></div>`; }).join(''); }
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
    <h4>Rim width <b id="fRimV">${fmt(O.rim)} mm</b></h4><input type="range" id="fRim" min="0.8" max="6" step="0.2" value="${O.rim}">
    <label class="fld">Frame colour<input type="color" id="fCol" value="${G.color}" style="width:100%;height:44px;border:1.5px solid var(--line);border-radius:10px;background:#fff"></label>
    <div class="row"><button class="btn" id="fFace">Show on the face →</button><button class="btn ghost" id="fBack">← Outline</button></div>
    <p class="muted small">Calculated from the prescription, PD, fitting height and the scanned lens shape. The lab's surfacing can differ by a few tenths of a millimetre.</p>`;
  bindRx(); angBar();
  $('#fCmp').onchange = e => { O.cmp = e.target.checked; dirty = true; }; $('#fRim').oninput = e => { O.rim = +e.target.value; $('#fRimV').textContent = fmt(O.rim) + ' mm'; dirty = true; }; $('#fCol').oninput = e => { G.color = e.target.value; dirty = true; };
  $('#fFace').onclick = () => show('face'); $('#fBack').onclick = () => show('scan');
  panel.onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.i && b.closest('#fIdx')) { O.idx = +b.dataset.i; dirty = true; $$('#fIdx button').forEach(x => x.classList.toggle('on', x === b)); } if (b.dataset.k) { O.kind = b.dataset.k; dirty = true; $$('#fKind button').forEach(x => x.classList.toggle('on', x === b)); }
    if (b.dataset.v && T) { const t = T.turn; if (b.dataset.v === 'auto') t.toggle(); else { t.auto = false; t.v = [0, 0]; t.view = b.dataset.v; t.to = new THREE.Quaternion().setFromEuler(new THREE.Euler(...ANG[b.dataset.v])); angBar(); } } };
}
function stats() {
  const e = $('#fStats'); if (!e || !T.sets?.length) return; const g = T.sets[T.sets.length - 1], r = g.userData.res, s = T.sets.length > 1 ? T.sets[0].userData.res : null, noRx = !['R', 'L'].some(k => eyeRx(k).s || eyeRx(k).c);
  const row = (l, f) => `<span class="k">${l}</span><span class="v">${fmt(r.R[f])}</span><span class="v">${fmt(r.L[f])}</span>`;
  const thin = s ? Math.round((1 - Math.max(r.R.max, r.L.max, r.R.tc, r.L.tc) / Math.max(s.R.max, s.L.max, s.R.tc, s.L.tc)) * 100) : 0;
  e.innerHTML = `<span class="h">mm</span><span class="h">Right (OD)</span><span class="h">Left (OS)</span>${row('Nose side', 'na')}${row('Temple side', 'te')}${row('Thickest edge', 'max')}${row('Centre', 'tc')}${noRx ? '<span class="w">Enter the prescription to see the real thickness.</span>' : ''}${thin > 0 ? `<span class="w" style="color:var(--teal);font-size:14px;font-weight:700">${thin}% thinner than 1.50 in this frame</span>` : ''}`;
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
  if (dirty) { clear(T.face); T.gl = glasses(IDX[O.idx], .10); T.face.add(T.gl); T.sets = [T.gl]; T.face.add(T.occ); dirty = false; stats(); }
  const W = cv3.clientWidth, H = cv3.clientHeight; if (T.w !== W || T.h !== H) { T.w = W; T.h = H; T.r.setSize(W, H, false); }
  Object.assign(T.ort, { left: 0, right: W, top: 0, bottom: -H }); T.ort.updateProjectionMatrix(); T.face.visible = !!(live?.lm && live.matrix);
  if (T.face.visible) {
    const L = live.lm, a = L[468], b = L[473], [r, l] = a.x < b.x ? [a, b] : [b, a], m = T.gl.userData.m, dist = Math.hypot((r.x - l.x) * iw, (r.y - l.y) * ih, (r.z - l.z) * iw) * k / d, sc = dist / (m.pdR + m.pdL);
    const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().fromArray(live.matrix)), pos = new THREE.Vector3((ox + (r.x + l.x) / 2 * iw * k) / d, -(oy + (r.y + l.y) / 2 * ih * k) / d, 0);
    if (!sm || O.photo) sm = { q, pos, sc }; else { sm.q.slerp(q, .45); sm.pos.lerp(pos, .55); sm.sc += (sc - sm.sc) * .3; }
    T.face.quaternion.copy(sm.q); T.face.position.copy(sm.pos); T.face.scale.setScalar(sm.sc); T.gl.position.set(-(m.pdL - m.pdR) / 2, -(m.ocR[1] + m.ocL[1]) / 2, 15);
    T.gl.traverse(o => { if (o.isMesh && (o.userData.fr || o.material.isMeshPhysicalMaterial)) o.visible = O.showFrame; });
  } else if (!O.photo) hint('Look at the camera', 'warn'); if (T.face.visible && !O.photo) hint('');
  T.r.render(T.b, T.ort);
}
on('rx', () => { dirty = true; });
