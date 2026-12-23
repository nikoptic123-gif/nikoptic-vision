// Centration measurement: capture → adjust points → report.
import { scanFx } from './scanfx.js?v=10';
import { $, $$, state, camera, camError, detectFace, detectStill, headPose, irisInfo, videoToCanvas, fileToCanvas, fitRect, sizeCanvas, clamp, fmt, esc, toast, saveToCustomer, emit, on } from './core.js';

const IRIS_MM = 11.7;           // average horizontal visible iris diameter
const video = $('#mVideo'), cv = $('#mCanvas'), ctx = cv.getContext('2d');
let mode = 'capture', loop = 0, busy = false, live = null;
let P = null;                   // { img, w, h, lm, irisD, pR, pL, R:{l,r,t,b}, L:{...}, roll }
let zoom = 1, pan = { x: 0, y: 0 }, drag = null;
const opts = { cal: 'iris' };

/* ---------- measuring clip (orange markers) ---------- */
// front clip: bar markers A–B = 150 mm, centre marker C at 75 mm, hook markers 25 mm straight behind A and B
const CLIP = { AB: 150, HOOK: 25 };
function orangeMask(img, maxW) {
  const sc = Math.min(1, maxW / img.width), w = Math.round(img.width * sc), h = Math.round(img.height * sc);
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, w, h); const d = g.getImageData(0, 0, w, h).data, m = new Uint8Array(w * h);
  for (let i = 0, j = 0; j < m.length; i += 4, j++) { const r = d[i], gg = d[i + 1], b = d[i + 2], mx = Math.max(r, gg, b), mn = Math.min(r, gg, b);
    if (mx < 110 || mx - mn < .5 * mx || mx !== r) continue; const hue = 60 * (gg - b) / (mx - mn); if (hue > 6 && hue < 38) m[j] = 1; }
  return { m, w, h, sc };
}
function isOrange(r, g, b) { const mx = Math.max(r, g, b), mn = Math.min(r, g, b); if (mx < 100 || mx - mn < .45 * mx || mx !== r) return 0; const hue = 60 * (g - b) / (mx - mn); return hue > 4 && hue < 40 ? 1 : 0; }
function findMarkers(img) {
  const { m, w, h, sc } = orangeMask(img, 1000);
  // dilate once so the two orange quadrants of a marker join
  const dm = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; if (m[i] || m[i - 1] || m[i + 1] || m[i - w] || m[i + w]) dm[i] = 1; }
  const lab = new Int32Array(w * h), comps = [], st = [];
  for (let s = 0; s < w * h; s++) { if (!dm[s] || lab[s]) continue; const id = comps.length + 1; let n = 0, x0 = w, x1 = 0, y0 = h, y1 = 0; st.push(s); lab[s] = id;
    while (st.length) { const i = st.pop(), x = i % w, y = (i / w) | 0; n++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (const k of [i - 1, i + 1, i - w, i + w, i - w - 1, i - w + 1, i + w - 1, i + w + 1]) if (k >= 0 && k < w * h && dm[k] && !lab[k]) { lab[k] = id; st.push(k); } }
    comps.push({ n, x0, x1, y0, y1 }); }
  let cand = comps.filter(c => { const bw = c.x1 - c.x0 + 1, bh = c.y1 - c.y0 + 1, ar = bw / bh; return c.n > 12 && ar > .45 && ar < 2.2 && c.n / (bw * bh) > .2 && c.n / (bw * bh) < .85; });
  if (!cand.length) return [];
  cand.sort((a, b) => b.n - a.n); const ref = cand[Math.min(2, cand.length - 1)].n;
  cand = cand.filter(c => c.n > ref * .25 && c.n < ref * 4).slice(0, 8);
  // refine each centre at full resolution: centroid of orange pixels (the two opposite quadrants are symmetric about the centre)
  const C = document.createElement('canvas'); C.width = img.width; C.height = img.height; const G = C.getContext('2d', { willReadFrequently: true }); G.drawImage(img, 0, 0);
  return cand.map(c => { const pad = 3, X0 = Math.max(0, Math.floor((c.x0 - pad) / sc)), Y0 = Math.max(0, Math.floor((c.y0 - pad) / sc)), X1 = Math.min(img.width, Math.ceil((c.x1 + pad + 1) / sc)), Y1 = Math.min(img.height, Math.ceil((c.y1 + pad + 1) / sc));
    const d = G.getImageData(X0, Y0, X1 - X0, Y1 - Y0).data; let sx = 0, sy = 0, n = 0;
    for (let y = 0; y < Y1 - Y0; y++) for (let x = 0; x < X1 - X0; x++) { const i = (y * (X1 - X0) + x) * 4; if (isOrange(d[i], d[i + 1], d[i + 2])) { sx += x; sy += y; n++; } }
    if (!n) return null;
    const cx = X0 + sx / n + .5, cy = Y0 + sy / n + .5, r = Math.max(c.x1 - c.x0, c.y1 - c.y0) / sc / 2;
    // the marker must look like a target: orange and black quarters alternating around the centre
    let o = 0, k = 0, tr = 0, prev = -1, first = -1;
    for (let a = 0; a < 16; a++) { const t = a * Math.PI / 8, px = Math.round(cx + Math.cos(t) * r * .55), py = Math.round(cy + Math.sin(t) * r * .55);
      if (px < X0 || py < Y0 || px >= X1 || py >= Y1) continue; const i = ((py - Y0) * (X1 - X0) + (px - X0)) * 4, R = d[i], Gg = d[i + 1], Bb = d[i + 2];
      const cl = isOrange(R, Gg, Bb) ? 1 : (R + Gg + Bb < 240 ? 0 : 2); if (cl === 1) o++; else if (cl === 0) k++;
      if (cl < 2) { if (first < 0) first = cl; if (prev >= 0 && cl !== prev) tr++; prev = cl; } }
    if (prev >= 0 && prev !== first) tr++;
    if (o < 4 || o > 12 || k < 3 || tr < 3 || tr > 6) return null;
    return { x: cx, y: cy, r, n }; }).filter(Boolean);
}
function frontClip(img) {
  const mk = findMarkers(img); if (mk.length < 3) return null;
  let best = null;
  for (let i = 0; i < mk.length; i++) for (let j = i + 1; j < mk.length; j++) {
    const a = mk[i], b = mk[j], L = Math.hypot(b.x - a.x, b.y - a.y), mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    for (let k = 0; k < mk.length; k++) { if (k === i || k === j) continue; const c = mk[k], e = Math.hypot(c.x - mid.x, c.y - mid.y) / L;
      const rs = [a.r, b.r, c.r], rr = Math.max(...rs) / Math.min(...rs);
      if (e < .06 && rr < 1.8 && L > 8 * Math.max(...rs) && (!best || L > best.L)) best = { a, b, c, L, e }; } }
  if (!best) return null;
  let [A, B] = best.a.x < best.b.x ? [best.a, best.b] : [best.b, best.a];
  const rest = mk.filter(x => x !== A && x !== B && x !== best.c), near = (p) => rest.filter(q => Math.hypot(q.x - p.x, q.y - p.y) < best.L * .3).sort((u, v) => Math.hypot(u.x - p.x, u.y - p.y) - Math.hypot(v.x - p.x, v.y - p.y))[0] || null;
  return { A, B, C: best.c, HA: near(A), HB: near(B) };
}
function clipScale(cl) {
  const ab = Math.hypot(cl.B.x - cl.A.x, cl.B.y - cl.A.y), sBar = CLIP.AB / ab;
  let Z = null, how = 'assumed 40 cm';
  if (cl.HA && cl.HB) { const r = Math.hypot(cl.HB.x - cl.HA.x, cl.HB.y - cl.HA.y) / ab; if (r > .8 && r < .995) { Z = CLIP.HOOK * r / (1 - r); how = 'from the clip'; } }
  if (!Z || Z < 150 || Z > 2000) { Z = 400; how = 'assumed 40 cm'; }
  const roll = Math.atan2(cl.B.y - cl.A.y, cl.B.x - cl.A.x) * 180 / Math.PI;
  return { sBar, Z, how, roll, ab };
}

const YEL = '#ffe600';
let S = null;                   // side photo: { img, w, h, n1, n2, f1, f2, rt, rb, c }

export function enter() { (mode === 'capture' || mode === 'sidecap') ? startLive() : draw(); }
export function leave() { cancelAnimationFrame(loop); loop = 0; }

/* ---------- live capture ---------- */
async function startLive() {
  setStep(mode === 'sidecap' ? 2 : 1); $('#mGuide').style.display = mode === 'sidecap' ? 'none' : ''; video.style.display = ''; cv.style.display = 'none';
  $('#mCapTxt').textContent = mode === 'sidecap' ? 'Keep the same frame on. Ask the customer to turn the head about 30° to one side and look ahead. Keep the chin level.' : 'Customer wears the chosen frame and looks straight into the camera. Keep the head level.';
  hint('Starting camera…');
  try { await camera.attach(video); } catch (e) { hint(camError(e), 'warn'); return; }
  hint('Loading face tracking…');
  try { await detectFace(video); } catch (e) { hint('Face tracking failed to load: ' + e.message, 'warn'); return; }
  let last = 0;
  const tick = async t => {
    loop = requestAnimationFrame(tick);
    if (t - last < 90 || busy || !video.videoWidth) return; last = t; busy = true;
    try { live = await detectFace(video); } finally { busy = false; }
    showLive();
  };
  cancelAnimationFrame(loop); loop = requestAnimationFrame(tick);
}
function showLive() {
  const box = $('#mLive');
  if (!live) { box.innerHTML = tile('Face', 'Not found', 0); hint('Sit in front of the camera', 'warn'); return; }
  const ps = headPose(live.matrix) || { yaw: 0, pitch: 0, roll: 0 };
  const ir = irisInfo(live.lm, video.videoWidth, video.videoHeight);
  const irisPct = (ir.R.d + ir.L.d) / 2 / video.videoWidth * 100;
  const sideCap = mode === 'sidecap', ay = Math.abs(ps.yaw);
  const yawOk = sideCap ? ay > 22 && ay < 40 : ay < 4, rollOk = Math.abs(ps.roll) < 2.5, pitchOk = Math.abs(ps.pitch) < 8, distOk = irisPct > 1.1;
  box.innerHTML = tile('Head turn', fmt(Math.abs(ps.yaw), 1) + '°', yawOk) + tile('Head tilt', fmt(Math.abs(ps.roll), 1) + '°', rollOk) + tile('Chin up/down', fmt(Math.abs(ps.pitch), 0) + '°', pitchOk) + tile('Distance', distOk ? 'Good' : 'Come closer', distOk);
  const msg = !distOk ? 'Come a little closer' : !yawOk ? (sideCap ? (ay <= 22 ? 'Turn the head a little more (about 30°)' : 'Turn the head back a little (about 30°)') : 'Turn the head to face the camera') : !rollOk ? 'Keep the head level' : !pitchOk ? 'Look straight ahead' : 'Perfect – ready to capture';
  hint(msg, yawOk && rollOk && distOk && pitchOk ? 'good' : 'warn');
}
const tile = (k, v, ok) => `<div class="${ok ? 'ok' : 'bad'}">${k}<b>${v}</b></div>`;

$('#mCapture').onclick = async () => {
  if (!video.videoWidth) return;
  const c = $('#mCount');
  for (let i = 3; i > 0; i--) { c.textContent = i; await new Promise(r => setTimeout(r, 800)); }
  c.textContent = '';
  const img = videoToCanvas(video);
  flash();
  if (mode === 'sidecap') await useSide(img); else await usePhoto(img);
};
$('#mFile').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (f) { const img = await fileToCanvas(f); if (mode === 'sidecap') await useSide(img); else await usePhoto(img); } };
function flash() { const s = $('#mStage'); s.animate([{ background: '#fff' }, { background: '#120e26' }], 300); }

async function usePhoto(img) {
  leave(); hint(''); $('#mHint').style.opacity = 0;
  let r = null;
  await scanFx($('#mStage'), img, async fx => { try { r = await detectStill(img); } catch { } fx.points(r?.lm); await fx.beat(); }, { title: 'Scanning the face…' }); $('#mHint').style.opacity = '';
  P = { img, w: img.width, h: img.height, lm: r?.lm || null, matrix: r?.matrix || null };
  try { P.clip = frontClip(img); } catch { P.clip = null; }
  autoPoints();
  setCal(P.clip ? 'clip' : (opts.cal === 'clip' ? 'iris' : opts.cal));
  mode = 'adjust'; zoom = 1; pan = { x: 0, y: 0 };
  setStep(1); $('#mGuide').style.display = 'none'; video.style.display = 'none'; cv.style.display = '';
  $('#mZoomBar').hidden = false;
  if (!r) hint('No face found – place the points by hand', 'warn'); else hint('Check the points, then press Report', 'good');
  setTimeout(() => $('#mHint').style.opacity = 0, 2500);
  zoomToEyes(); draw(); results();
}

function autoPoints() {
  const { w, h, lm } = P;
  let pR = { x: w * .42, y: h * .45 }, pL = { x: w * .58, y: h * .45 }, k = (w * .16) / 62;
  P.roll = 0; P.irisD = null;
  if (lm) {
    const ir = irisInfo(lm, w, h);
    pR = ir.R.c; pL = ir.L.c; P.irisD = (ir.R.d + ir.L.d) / 2; k = P.irisD / IRIS_MM;
    P.roll = Math.atan2(pL.y - pR.y, pL.x - pR.x) * 180 / Math.PI;
  }
  if (P.clip) { const cs = clipScale(P.clip); k = 1 / (cs.sBar * (cs.Z + 5) / cs.Z); P.roll = cs.roll; }
  const mid = P.clip ? P.clip.C.x : (pR.x + pL.x) / 2, A = 50 * k, B = 36 * k, dbl = 18 * k;
  P.pR = { ...pR }; P.pL = { ...pL };
  P.R = { r: mid - dbl / 2, l: mid - dbl / 2 - A, t: pR.y - .45 * B, b: pR.y + .55 * B };
  P.L = { l: mid + dbl / 2, r: mid + dbl / 2 + A, t: pL.y - .45 * B, b: pL.y + .55 * B };
}

/* ---------- drawing ---------- */
const IM = () => mode === 'side' ? S : P;
function view() { const { w, h } = sizeCanvas(cv), I = IM(); return { cw: w, ch: h, ...fitRect(w, h, I.w, I.h, zoom, pan) }; }
function zoomToEyes() {
  const { cw, ch } = { cw: cv.clientWidth, ch: cv.clientHeight };
  const fw = P.L.r - P.R.l; if (!fw || !cw) return;
  const base = Math.min(cw / P.w, ch / P.h);
  zoom = clamp((cw * .8) / (fw * base), 1, 6);
  const s = base * zoom, cx = (P.R.l + P.L.r) / 2, cy = (P.R.t + P.L.b) / 2;
  const d = devicePixelRatio || 1;
  pan = { x: (cw / 2 - ((cw - P.w * s) / 2 + cx * s)) * d, y: (ch / 2 - ((ch - P.h * s) / 2 + cy * s)) * d };
}
function draw() {
  if (mode === 'side' && S) return drawSide();
  if (mode !== 'adjust' || !P) return;
  const V = view(), d = devicePixelRatio || 1;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#120e26'; ctx.fillRect(0, 0, V.cw, V.ch);
  ctx.setTransform(V.s, 0, 0, V.s, V.x, V.y);
  ctx.drawImage(P.img, 0, 0);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const X = x => V.x + x * V.s, Y = y => V.y + y * V.s;
  ctx.lineWidth = 2 * d;
  for (const k of ['R', 'L']) {
    const b = P[k];
    ctx.strokeStyle = YEL; ctx.setLineDash([]);
    for (const [x1, y1, x2, y2] of [[b.l, b.t - 40, b.l, b.b + 40], [b.r, b.t - 40, b.r, b.b + 40], [b.l - 40, b.t, b.r + 40, b.t], [b.l - 40, b.b, b.r + 40, b.b]]) {
      ctx.beginPath(); ctx.moveTo(X(x1), Y(y1)); ctx.lineTo(X(x2), Y(y2)); ctx.stroke();
    }
    for (const [x, y] of [[b.l, (b.t + b.b) / 2], [b.r, (b.t + b.b) / 2], [(b.l + b.r) / 2, b.t], [(b.l + b.r) / 2, b.b]]) dot(X(x), Y(y), d);
    ctx.font = `700 ${18 * d}px Manrope,sans-serif`; ctx.fillStyle = YEL;
    ctx.fillText(k === 'R' ? 'R' : 'L', X(k === 'R' ? b.l : b.r) + (k === 'R' ? -22 : 8) * d, Y(b.t) - 8 * d);
  }
  // bridge centre and fitting height guides
  const bx = (P.R.r + P.L.l) / 2;
  ctx.strokeStyle = 'rgba(255,230,0,.75)'; ctx.setLineDash([6 * d, 6 * d]);
  ctx.beginPath(); ctx.moveTo(X(bx), Y(Math.min(P.R.t, P.L.t) - 30)); ctx.lineTo(X(bx), Y(Math.max(P.R.b, P.L.b) + 30)); ctx.stroke();
  for (const [p, b] of [[P.pR, P.R], [P.pL, P.L]]) { ctx.beginPath(); ctx.moveTo(X(p.x), Y(p.y)); ctx.lineTo(X(p.x), Y(b.b)); ctx.stroke(); }
  ctx.setLineDash([]);
  for (const p of [P.pR, P.pL]) cross(X(p.x), Y(p.y), d, (P.irisD || 40) * V.s / 2);
  if (P.clip && opts.cal === 'clip') { const c = P.clip; ctx.strokeStyle = '#00e0ff'; ctx.lineWidth = 2 * d; ctx.beginPath(); ctx.moveTo(X(c.A.x), Y(c.A.y)); ctx.lineTo(X(c.B.x), Y(c.B.y)); ctx.stroke();
    for (const [p, l] of [[c.A, 'A'], [c.C, 'C'], [c.B, 'B'], [c.HA, ''], [c.HB, '']]) if (p) { ctx.beginPath(); ctx.arc(X(p.x), Y(p.y), Math.max(6 * d, p.r * V.s * .9), 0, 7); ctx.stroke(); if (l) { ctx.font = `800 ${12 * d}px Manrope,sans-serif`; ctx.fillStyle = '#00e0ff'; ctx.fillText(l, X(p.x) + 10 * d, Y(p.y) - 10 * d); } } }
  if (drag) loupe(V, drag.pt, d);
}
function dot(x, y, d, label) {
  ctx.setLineDash([]); ctx.beginPath(); ctx.arc(x, y, 7 * d, 0, 7); ctx.fillStyle = YEL; ctx.fill(); ctx.lineWidth = 2 * d; ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.stroke();
  if (label) { ctx.font = `800 ${11 * d}px Manrope,sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#1d1640'; ctx.fillText(label, x, y + .5 * d); ctx.textAlign = 'start'; ctx.textBaseline = 'alphabetic'; }
}
function cross(x, y, d, ir) {
  // VISUFIT-style pupil marker: iris ring, outer dashed ring, pupil ring and centre
  ir = Math.max(ir, 14 * d);
  ctx.setLineDash([]); ctx.lineWidth = 3.5 * d; ctx.strokeStyle = 'rgba(0,0,0,.35)';
  ctx.beginPath(); ctx.arc(x, y, ir, 0, 7); ctx.stroke();
  ctx.lineWidth = 1.6 * d; ctx.strokeStyle = YEL; ctx.beginPath(); ctx.arc(x, y, ir, 0, 7); ctx.stroke();
  ctx.setLineDash([3 * d, 4 * d]); ctx.beginPath(); ctx.arc(x, y, ir * 1.35, 0, 7); ctx.stroke(); ctx.setLineDash([]);
  ctx.beginPath(); ctx.arc(x, y, ir * .38, 0, 7); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x - ir * .2, y); ctx.lineTo(x + ir * .2, y); ctx.moveTo(x, y - ir * .2); ctx.lineTo(x, y + ir * .2); ctx.stroke();
}
function loupe(V, pt, d) {
  const R = 90 * d, m = 3, cx = 20 * d + R, cy = 20 * d + R;
  ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, R, 0, 7); ctx.clip();
  const s = V.s * m;
  ctx.setTransform(s, 0, 0, s, cx - pt.x * s, cy - pt.y * s); ctx.drawImage(IM().img, 0, 0);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.strokeStyle = YEL; ctx.lineWidth = 1.5 * d;
  ctx.beginPath(); ctx.moveTo(cx - R, cy); ctx.lineTo(cx + R, cy); ctx.moveTo(cx, cy - R); ctx.lineTo(cx, cy + R); ctx.stroke();
  ctx.restore(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 4 * d; ctx.beginPath(); ctx.arc(cx, cy, R, 0, 7); ctx.stroke();
}

/* ---------- interaction ---------- */
cv.addEventListener('pointerdown', e => {
  if (mode === 'side') return sideDown(e);
  if (mode !== 'adjust') return;
  cv.setPointerCapture(e.pointerId);
  const V = view(), d = devicePixelRatio || 1, r = cv.getBoundingClientRect();
  const sx = (e.clientX - r.left) * d, sy = (e.clientY - r.top) * d;
  const ix = (sx - V.x) / V.s, iy = (sy - V.y) / V.s, tol = 26 * d / V.s;
  let best = null, bd = tol;
  const test = (dist, h) => { if (dist < bd) { bd = dist; best = h; } };
  for (const k of ['pR', 'pL']) test(Math.hypot(P[k].x - ix, P[k].y - iy) * .7, { k, type: 'p' });
  for (const k of ['R', 'L']) {
    const b = P[k], inY = iy > b.t - 50 && iy < b.b + 50, inX = ix > b.l - 50 && ix < b.r + 50;
    if (inY) { test(Math.abs(ix - b.l), { k, e: 'l' }); test(Math.abs(ix - b.r), { k, e: 'r' }); }
    if (inX) { test(Math.abs(iy - b.t), { k, e: 't' }); test(Math.abs(iy - b.b), { k, e: 'b' }); }
  }
  drag = best ? { ...best, ox: ix, oy: iy } : { type: 'pan', sx, sy, px: pan.x, py: pan.y };
  drag.pt = best?.type === 'p' ? P[best.k] : { x: ix, y: iy };
  if (drag.type === 'pan') drag.pt = null;
  draw();
});
cv.addEventListener('pointermove', e => {
  if (!drag) return;
  if (mode === 'side') return sideMove(e);
  const V = view(), d = devicePixelRatio || 1, r = cv.getBoundingClientRect();
  const sx = (e.clientX - r.left) * d, sy = (e.clientY - r.top) * d;
  if (drag.type === 'pan') { pan = { x: drag.px + sx - drag.sx, y: drag.py + sy - drag.sy }; return draw(); }
  const ix = clamp((sx - V.x) / V.s, 0, P.w), iy = clamp((sy - V.y) / V.s, 0, P.h);
  if (drag.type === 'p') { P[drag.k].x = ix; P[drag.k].y = iy; drag.pt = P[drag.k]; }
  else {
    const b = P[drag.k]; const v = /[lr]/.test(drag.e) ? ix : iy; b[drag.e] = v;
    drag.pt = /[lr]/.test(drag.e) ? { x: v, y: (b.t + b.b) / 2 } : { x: (b.l + b.r) / 2, y: v };
  }
  draw(); results();
});
const end = () => { if (drag) { drag = null; if (mode === 'side') { draw(); sideResults(); return; } normBoxes(); draw(); results(); } };
cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
cv.addEventListener('wheel', e => { if (mode !== 'adjust' && mode !== 'side') return; e.preventDefault(); zoomBy(e.deltaY < 0 ? 1.15 : 1 / 1.15); }, { passive: false });
function normBoxes() { for (const k of ['R', 'L']) { const b = P[k]; if (b.l > b.r) [b.l, b.r] = [b.r, b.l]; if (b.t > b.b) [b.t, b.b] = [b.b, b.t]; } }
function zoomBy(f) { const nz = clamp(zoom * f, 1, 8); pan.x *= nz / zoom; pan.y *= nz / zoom; zoom = nz; draw(); }
$('#mZoomIn').onclick = () => zoomBy(1.3); $('#mZoomOut').onclick = () => zoomBy(1 / 1.3); $('#mZoomFit').onclick = () => { mode === 'side' ? zoomToSide() : zoomToEyes(); draw(); };
new ResizeObserver(() => draw()).observe(cv);

/* ---------- calculations ---------- */
function setCal(v) { opts.cal = v; $$('#mCal button').forEach(x => x.classList.toggle('on', x.dataset.v === v)); $('#mAfld').hidden = v !== 'frame'; const f = $('#mCEfld'); if (f) f.hidden = v !== 'clip'; }
$$('#mCal button').forEach(b => b.onclick = () => { setCal(b.dataset.v); if (P) draw(); results(); });
['#mCE', '#mA', '#mVD', '#mPT', '#mWR'].forEach(s => $(s).oninput = results);

export function compute() {
  if (!P) return null;
  const A_in = parseFloat($('#mA').value);
  const Apx = ((P.R.r - P.R.l) + (P.L.r - P.L.l)) / 2;
  let mm, scale, mmE = null, conv = 1, cs = null;
  if (opts.cal === 'clip' && P.clip) { cs = clipScale(P.clip); const dE = +($('#mCE') || {}).value || 22;
    mm = cs.sBar * (cs.Z + 5) / cs.Z; mmE = cs.sBar * (cs.Z + dE) / cs.Z; conv = (cs.Z + dE + 10.5) / (cs.Z + dE);
    scale = `Measuring clip (150 mm bar, camera ${Math.round(cs.Z / 10)} cm ${cs.how}; PD corrected to distance vision)`; }
  else if (opts.cal === 'frame' && A_in > 20) { mm = A_in / Apx; scale = `Frame lens width ${A_in} mm`; }
  else if (P.irisD) { mm = IRIS_MM / P.irisD; scale = 'Iris diameter (approx.)'; }
  else { mm = 62 / (P.w * .16); scale = 'Default (enter frame size!)'; }
  const bridge = (P.R.r + P.L.l) / 2;
  let pdX = null;
  if (cs) { const u = { x: (P.clip.B.x - P.clip.A.x) / cs.ab, y: (P.clip.B.y - P.clip.A.y) / cs.ab }, C = P.clip.C, f = mmE * conv;
    const pr = p => (p.x - C.x) * u.x + (p.y - C.y) * u.y; pdX = { pd: (pr(P.pL) - pr(P.pR)) * f, pdR: Math.abs(pr(P.pR)) * f, pdL: Math.abs(pr(P.pL)) * f }; }
  const vd = +$('#mVD').value || 12, panto = +$('#mPT').value || 0, wrap = +$('#mWR').value || 0, sm = S && S.res ? S.res : null;
  const m = {
    pd: Math.hypot(P.pL.x - P.pR.x, P.pL.y - P.pR.y) * mm,
    pdR: Math.abs(bridge - P.pR.x) * mm, pdL: Math.abs(P.pL.x - bridge) * mm,
    clipDist: cs ? cs.Z : null,
    hR: (P.R.b - P.pR.y) * mm, hL: (P.L.b - P.pL.y) * mm,
    A: Apx * mm, B: ((P.R.b - P.R.t) + (P.L.b - P.L.t)) / 2 * mm, DBL: (P.L.l - P.R.r) * mm,
    vd, panto, wrap, scale, roll: P.roll || 0, date: new Date().toISOString(),
    side: !!sm, base: sm ? sm.base : null, headTurn: sm ? sm.th : null
  };
  if (pdX) Object.assign(m, pdX);
  const nf = 400 / (400 + vd + 13.5);           // near convergence at 40 cm
  m.npd = m.pd * nf; m.npdR = m.pdR * nf; m.npdL = m.pdL * nf;
  m.ED = Math.hypot(m.A, m.B) * .98;
  const dec = ((m.A + m.DBL) / 2 - (m.pdR + m.pdL) / 2);
  m.mbsR = m.ED + 2 * Math.abs((m.A + m.DBL) / 2 - m.pdR) + 2;
  m.mbsL = m.ED + 2 * Math.abs((m.A + m.DBL) / 2 - m.pdL) + 2;
  m.dec = dec;
  return m;
}
function results() {
  const m = compute(); if (!m) return;
  const warn = [];
  if (Math.abs(m.roll) > 2) warn.push(`Head tilted ${fmt(Math.abs(m.roll))}° – retake for best accuracy.`);
  if (opts.cal === 'clip' && !P.clip) warn.push('Clip markers not found – use good light and keep all orange markers in the photo.');
  if (opts.cal === 'iris') warn.push('Iris scale is approximate (±1.5 mm). Enter the frame lens width for better accuracy.');
  if (m.hR < 10 || m.hL < 10) warn.push('Fitting height under 10 mm – check the bottom lines.');
  $('#mResults').innerHTML = `<span class="h"></span><span class="h">Right (OD)</span><span class="h">Left (OS)</span>
    <span class="k">Mono PD</span><span class="v">${fmt(m.pdR)}</span><span class="v">${fmt(m.pdL)}</span>
    <span class="k">Fitting height</span><span class="v">${fmt(m.hR)}</span><span class="v">${fmt(m.hL)}</span>
    <span class="k">PD / Near PD</span><span class="v">${fmt(m.pd)}</span><span class="v">${fmt(m.npd)}</span>
    <span class="k">A × B / DBL</span><span class="v">${fmt(m.A, 1)} × ${fmt(m.B, 1)}</span><span class="v">${fmt(m.DBL)}</span>
    ${warn.map(w => `<span class="w">${esc(w)}</span>`).join('')}`;
}

/* ---------- steps ---------- */
function setStep(n) {
  ['#ms1', '#ms2', '#ms3'].forEach((s, i) => $(s).classList.toggle('on', i + 1 === n));
  const cap = mode === 'capture' || mode === 'sidecap';
  $('#mCapturePane').hidden = !cap; $('#mAdjustPane').hidden = mode !== 'adjust'; $('#mSidePane').hidden = mode !== 'side';
  $('#mZoomBar').hidden = cap;
}
function hint(t, cls = '') { const h = $('#mHint'); h.textContent = t; h.className = 'hint ' + cls; h.style.opacity = 1; }
$('#mRetake').onclick = () => { mode = 'capture'; P = null; S = null; enter(); };
$('#mAuto').onclick = () => { autoPoints(); zoomToEyes(); draw(); results(); };
$('#mDone').onclick = () => { setStep(3); openReport(); };

// Annotated crop of the eye area for the report and Lens Studio.
function annotated(withMarks = true) {
  const pad = (P.L.r - P.R.l) * .25;
  const x0 = Math.max(0, P.R.l - pad), x1 = Math.min(P.w, P.L.r + pad);
  const y0 = Math.max(0, Math.min(P.R.t, P.L.t) - pad * 1.2), y1 = Math.min(P.h, Math.max(P.R.b, P.L.b) + pad * 1.2);
  const s = Math.min(1, 1200 / (x1 - x0));
  const c = document.createElement('canvas'); c.width = (x1 - x0) * s; c.height = (y1 - y0) * s;
  const g = c.getContext('2d'); g.drawImage(P.img, x0, y0, x1 - x0, y1 - y0, 0, 0, c.width, c.height);
  if (withMarks) {
    const X = x => (x - x0) * s, Y = y => (y - y0) * s;
    g.strokeStyle = YEL; g.lineWidth = 2;
    for (const b of [P.R, P.L]) g.strokeRect(X(b.l), Y(b.t), (b.r - b.l) * s, (b.b - b.t) * s);
    g.strokeStyle = YEL; g.lineWidth = 2.5;
    for (const p of [P.pR, P.pL]) { g.beginPath(); g.moveTo(X(p.x) - 14, Y(p.y)); g.lineTo(X(p.x) + 14, Y(p.y)); g.moveTo(X(p.x), Y(p.y) - 14); g.lineTo(X(p.x), Y(p.y) + 14); g.stroke(); }
  }
  return c.toDataURL('image/jpeg', .88);
}

export function frameDiagram(m) {
  const k = 4, A = m.A * k, B = m.B * k, D = m.DBL * k, W = 2 * A + D + 80, H = B + 150;
  const x0 = 40, y0 = 40, rx = A * .22;
  const pR = x0 + A + D / 2 - m.pdR * k, pL = x0 + A + D / 2 + m.pdL * k;
  const yR = y0 + B - m.hR * k, yL = y0 + B - m.hL * k, mid = x0 + A + D / 2;
  const dim = (x1, x2, y, t) => `<line x1="${x1}" y1="${y}" x2="${x2}" y2="${y}" stroke="#1d1640" marker-start="url(#ar)" marker-end="url(#ar)"/><text x="${(x1 + x2) / 2}" y="${y - 6}" text-anchor="middle">${t}</text>`;
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;font:13px Manrope,sans-serif;fill:#1d1640">
    <defs><marker id="ar" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z"/></marker></defs>
    <rect x="${x0}" y="${y0}" width="${A}" height="${B}" rx="${rx}" fill="#f6eefa" stroke="#1d1640" stroke-width="3"/>
    <rect x="${x0 + A + D}" y="${y0}" width="${A}" height="${B}" rx="${rx}" fill="#f6eefa" stroke="#1d1640" stroke-width="3"/>
    <path d="M${x0 + A} ${y0 + B * .3}q${D / 2} -18 ${D} 0" fill="none" stroke="#1d1640" stroke-width="3"/>
    <line x1="${mid}" y1="${y0 - 20}" x2="${mid}" y2="${y0 + B + 20}" stroke="#e0a100" stroke-dasharray="5 5"/>
    ${[[pR, yR], [pL, yL]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="6" fill="#e63946"/><line x1="${x}" y1="${y}" x2="${x}" y2="${y0 + B}" stroke="#e63946" stroke-dasharray="4 4"/>`).join('')}
    <text x="${pR + 8}" y="${(yR + y0 + B) / 2}">${fmt(m.hR)}</text><text x="${pL + 8}" y="${(yL + y0 + B) / 2}">${fmt(m.hL)}</text>
    ${dim(pR, mid, y0 + B + 40, fmt(m.pdR))}${dim(mid, pL, y0 + B + 40, fmt(m.pdL))}
    ${dim(x0, x0 + A, y0 + B + 80, 'A ' + fmt(m.A))}${dim(x0 + A, x0 + A + D, y0 + B + 80, 'DBL ' + fmt(m.DBL))}
    <text x="${x0 - 8}" y="${y0 - 12}" font-weight="700">R</text><text x="${x0 + 2 * A + D}" y="${y0 - 12}" font-weight="700">L</text>
  </svg>`;
}

export function reportHTML(m, img, cust) {
  const d = new Date(m.date);
  const row = (k, r, l) => `<tr><td>${k}</td><td>${r}</td><td>${l}</td></tr>`;
  return `<div class="rep-head"><div><h2>Centration report</h2><div class="muted">${esc(cust?.name || 'Walk-in customer')}${cust?.phone ? ' · ' + esc(cust.phone) : ''}</div></div>
    <div style="text-align:right"><img src="img/emaar.svg" alt="EMAAR" style="height:34px;width:auto;display:block;margin-left:auto"><div class="muted">${d.toLocaleDateString()} ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div></div></div>
    <div class="rep-grid"><img src="${img}" alt="Customer with measurement marks">${frameDiagram(m)}</div>
    <table class="rt" style="margin-top:16px"><thead><tr><th>Measurement (mm)</th><th>Right (OD)</th><th>Left (OS)</th></tr></thead><tbody>
    ${row('Mono PD (far)', fmt(m.pdR), fmt(m.pdL))}${row('Mono PD (near, 40 cm)', fmt(m.npdR), fmt(m.npdL))}
    ${row('Fitting height', fmt(m.hR), fmt(m.hL))}${row('Minimum blank size', fmt(m.mbsR, 0), fmt(m.mbsL, 0))}
    ${row('Total PD far / near', fmt(m.pd), fmt(m.npd))}${row('Frame A × B', fmt(m.A) + ' × ' + fmt(m.B), 'DBL ' + fmt(m.DBL))}
    ${row('Effective diameter (ED)', fmt(m.ED), '')}${row('Vertex / Pantoscopic / Wrap' + (m.side ? ' (measured)' : ''), m.vd + ' mm', m.panto + '° / ' + m.wrap + '°')}
    ${m.base != null ? row('Frame base curve (estimated)', 'Base ' + fmt(m.base, 1), 'from ' + fmt(m.headTurn, 0) + '° side photo') : ''}
    </tbody></table>
    ${m.sideImg ? `<div class="rep-grid"><img src="${m.sideImg}" alt="Side view with measurement marks"><div><h4>Side view (head turned ${fmt(m.headTurn, 0)}°)</h4><p class="muted small">Wrap from the width ratio of the near and far lens; pantoscopic tilt from the rim line; vertex distance from the cornea to the lens plane. Values are estimates from a single camera.</p></div></div>` : ''}
    <p class="rep-note">Scale: ${esc(m.scale)}. Head tilt at capture: ${fmt(Math.abs(m.roll))}°. Camera-based measurement; verify critical values (progressive fittings) against the frame before ordering.</p>`;
}

function openReport() {
  const m = compute(), img = annotated(true);
  if (S && S.res) m.sideImg = sideAnnotated();
  state.measurement = m;
  state.photo = { url: P.img.toDataURL('image/jpeg', .9), w: P.w, h: P.h, lm: P.lm, R: { ...P.R }, L: { ...P.L }, pR: { ...P.pR }, pL: { ...P.pL } };
  emit('photo', state.photo);
  $('#reportBody').innerHTML = reportHTML(m, img, state.customer) +
    `<div class="row noprint"><button class="btn" id="rpSave">Save to customer</button><button class="btn ghost" id="rpPrint">Print / PDF</button><button class="btn ghost" id="rpStudio">Show lenses on this face</button><button class="btn ghost" id="rpClose">Close</button></div>`;
  $('#report').hidden = false;
  $('#rpClose').onclick = () => { $('#report').hidden = true; setStep(mode === 'side' ? 2 : 1); };
  $('#rpPrint').onclick = () => window.print();
  $('#rpStudio').onclick = () => { $('#report').hidden = true; setStep(mode === 'side' ? 2 : 1); emit('go', 'studio'); };
  $('#rpSave').onclick = async () => {
    if (await saveToCustomer({ measurement: m, photo: img })) { toast('Saved to ' + state.customer.name); $('#rpSave').disabled = true; $('#reportBody .muted').textContent = state.customer.name + (state.customer.phone ? ' · ' + state.customer.phone : ''); }
  };
}

/* ---------- side photo (head turned ~30°): wrap, pantoscopic tilt, vertex, frame base ---------- */
$('#mSide').onclick = () => { mode = 'sidecap'; S = null; startLive(); };
$('#sRetake').onclick = () => { mode = 'sidecap'; S = null; startLive(); };
$('#sBack').onclick = () => { mode = 'adjust'; setStep(1); zoomToEyes(); draw(); results(); };
$('#sDone').onclick = () => { setStep(3); openReport(); };
['#sTh', '#sPo'].forEach(q => $(q).oninput = () => { sideResults(); draw(); });

async function useSide(img) {
  leave(); hint(''); $('#mHint').style.opacity = 0;
  let r = null;
  await scanFx($('#mStage'), img, async fx => { try { r = await detectStill(img); } catch { } fx.points(r?.lm); await fx.beat(); }, { title: 'Scanning the face…' }); $('#mHint').style.opacity = '';
  S = { img, w: img.width, h: img.height };
  const m = compute(), A = m ? m.A : 50, B = m ? m.B : 36;
  let th = 30;
  if (r?.matrix) { const ps = headPose(r.matrix); if (ps && Math.abs(ps.yaw) > 8) th = Math.round(Math.abs(ps.yaw)); }
  $('#sTh').value = th; $('#sA').value = fmt(A, 1);
  let e1 = { x: S.w * .45, y: S.h * .45 }, e2 = { x: S.w * .6, y: S.h * .45 }, k = S.w * .12 / 60;
  if (r?.lm) {
    const ir = irisInfo(r.lm, S.w, S.h);
    const [nr, fr] = ir.R.d >= ir.L.d ? [ir.R, ir.L] : [ir.L, ir.R];
    e1 = nr.c; e2 = fr.c; k = nr.d / IRIS_MM;
  }
  const dir = Math.sign(e2.x - e1.x) || 1, t = th * Math.PI / 180;
  const wn = A * Math.cos(t) * k, wf = A * Math.cos(t + .17) * k * .92;
  S.n1 = { x: e1.x - dir * wn / 2, y: e1.y + 2 * k }; S.n2 = { x: e1.x + dir * wn / 2, y: e1.y + 2 * k };
  S.f1 = { x: e2.x - dir * wf / 2, y: e2.y + 2 * k }; S.f2 = { x: e2.x + dir * wf / 2, y: e2.y + 2 * k };
  S.rt = { x: e1.x - dir * wn * .55, y: e1.y - B * .5 * k }; S.rb = { x: e1.x - dir * wn * .5, y: e1.y + B * .55 * k };
  S.c = { x: e1.x - dir * 4 * k, y: e1.y };
  mode = 'side'; zoom = 1; pan = { x: 0, y: 0 };
  setStep(2); $('#mGuide').style.display = 'none'; video.style.display = 'none'; cv.style.display = '';
  hint(r ? 'Check the yellow points, then press Report' : 'No face found – place the points by hand', r ? 'good' : 'warn');
  setTimeout(() => $('#mHint').style.opacity = 0, 2500);
  zoomToSide(); draw(); sideResults();
}
const SK = [['n1', '1'], ['n2', '2'], ['f1', '3'], ['f2', '4'], ['rt', '5'], ['rb', '6'], ['c', 'C']];
function zoomToSide() {
  const cw = cv.clientWidth, ch = cv.clientHeight; if (!cw || !S) return;
  const xs = SK.map(([k]) => S[k].x), ys = SK.map(([k]) => S[k].y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const base = Math.min(cw / S.w, ch / S.h);
  zoom = clamp(Math.min((cw * .7) / Math.max(1, (x1 - x0) * base), (ch * .7) / Math.max(1, (y1 - y0) * base)), 1, 6);
  const s = base * zoom, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, d = devicePixelRatio || 1;
  pan = { x: (cw / 2 - ((cw - S.w * s) / 2 + cx * s)) * d, y: (ch / 2 - ((ch - S.h * s) / 2 + cy * s)) * d };
}
function sideCalc() {
  if (!S || !S.n1) return null;
  const m = compute(); if (!m) return null;
  const D = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const th = clamp(+$('#sTh').value || 30, 10, 60), t = th * Math.PI / 180, post = (+$('#sPo').value || 0) * Math.PI / 180;
  // wrap: near lens looks wider than the far lens; ratio R = cos(θ−w)/cos(θ+w)
  const Wn = D(S.n1, S.n2), Wf = Math.max(1, D(S.f1, S.f2)), R = Wn / Wf;
  const wrap = clamp(Math.atan(((R - 1) / (R + 1)) / Math.tan(t)) * 180 / Math.PI, 0, 40);
  // pantoscopic: the rim's tilt is seen foreshortened by sin θ in a turned view
  const vx = S.rb.x - S.rt.x, vy = S.rb.y - S.rt.y;
  const app = Math.max(0, Math.atan2(Math.abs(vx), Math.abs(vy)) - post);
  const panto = clamp(Math.atan(Math.tan(app) / Math.sin(t)) * 180 / Math.PI, 0, 25);
  // vertex: cornea to lens plane, scaled by the near lens width (frame A)
  const mmS = m.A / (Wn / Math.cos(t - wrap * Math.PI / 180));
  const L = Math.hypot(vx, vy) || 1, perp = Math.abs((S.c.x - S.rt.x) * vy - (S.c.y - S.rt.y) * vx) / L;
  const vd = clamp(perp / Math.sin(t) * mmS, 5, 25);
  // frame front curve (base) from wrap and the frame width: R = (A+DBL) / (2·tan w), base = 530 / R
  const w = wrap * Math.PI / 180, base = wrap > .5 ? clamp(530 / ((m.A + m.DBL) / (2 * Math.tan(w))), 0, 10) : 0;
  return { th, wrap, panto, vd, base, R };
}
function sideResults() {
  const s = sideCalc(); if (!s) return;
  S.res = s;
  const h = v => Math.round(v * 2) / 2;
  $('#mVD').value = h(s.vd); $('#mPT').value = h(s.panto); $('#mWR').value = h(s.wrap);
  $('#sResults').innerHTML = `<span class="h"></span><span class="h">Measured</span><span class="h"></span>
    <span class="k">Wrap (face form)</span><span class="v">${fmt(s.wrap)}°</span><span></span>
    <span class="k">Pantoscopic tilt</span><span class="v">${fmt(s.panto)}°</span><span></span>
    <span class="k">Vertex distance</span><span class="v">${fmt(s.vd)} mm</span><span></span>
    <span class="k">Frame base (est.)</span><span class="v">Base ${fmt(s.base, 1)}</span><span></span>
    ${Math.abs(s.th - 30) > 12 ? `<span class="w">Head turn ${fmt(s.th, 0)}° – about 30° gives the best result.</span>` : ''}
    <span class="w" style="color:var(--mut)">Single-camera estimate. Values are copied into the as-worn fields.</span>`;
}
function drawSide() {
  const V = view(), d = devicePixelRatio || 1;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#120e26'; ctx.fillRect(0, 0, V.cw, V.ch);
  ctx.setTransform(V.s, 0, 0, V.s, V.x, V.y); ctx.drawImage(S.img, 0, 0); ctx.setTransform(1, 0, 0, 1, 0, 0);
  const X = p => V.x + p.x * V.s, Y = p => V.y + p.y * V.s, ln = (a, b, dash) => { ctx.setLineDash(dash ? [6 * d, 5 * d] : []); ctx.beginPath(); ctx.moveTo(X(a), Y(a)); ctx.lineTo(X(b), Y(b)); ctx.stroke(); };
  ctx.lineWidth = 2 * d; ctx.strokeStyle = YEL;
  ln(S.n1, S.n2); ln(S.f1, S.f2, true);
  const vx = S.rb.x - S.rt.x, vy = S.rb.y - S.rt.y, ext = .35;
  ln({ x: S.rt.x - vx * ext, y: S.rt.y - vy * ext }, { x: S.rb.x + vx * ext, y: S.rb.y + vy * ext });
  const post = (+$('#sPo').value || 0) * Math.PI / 180, L = Math.hypot(vx, vy) || 1;
  ctx.strokeStyle = 'rgba(255,230,0,.55)';
  ln(S.rt, { x: S.rt.x + Math.sin(post) * L * 1.2, y: S.rt.y + Math.cos(post) * L * 1.2 }, true);
  const tt = ((S.c.x - S.rt.x) * vx + (S.c.y - S.rt.y) * vy) / (L * L), foot = { x: S.rt.x + vx * tt, y: S.rt.y + vy * tt };
  ctx.strokeStyle = YEL; ln(S.c, foot, true); ctx.setLineDash([]);
  for (const [k, l] of SK) dot(X(S[k]), Y(S[k]), d * 1.25, l);
  const s = S.res;
  if (s) {
    ctx.font = `700 ${13 * d}px Manrope,sans-serif`;
    const tag = (txt, p, dx, dy) => { const w = ctx.measureText(txt).width + 14 * d; const x = X(p) + dx * d, y = Y(p) + dy * d; ctx.fillStyle = 'rgba(29,22,64,.85)'; ctx.beginPath(); ctx.rect(x, y - 14 * d, w, 22 * d); ctx.fill(); ctx.fillStyle = YEL; ctx.fillText(txt, x + 7 * d, y + 2 * d); };
    tag(`Panto ${fmt(s.panto)}°`, S.rb, 12, 26); tag(`Vertex ${fmt(s.vd)} mm`, S.c, 12, -18); tag(`Wrap ${fmt(s.wrap)}°`, S.n2, 12, 28);
  }
  if (drag && drag.pt) loupe(V, drag.pt, d);
}
function sideDown(e) {
  cv.setPointerCapture(e.pointerId);
  const V = view(), d = devicePixelRatio || 1, r = cv.getBoundingClientRect();
  const sx = (e.clientX - r.left) * d, sy = (e.clientY - r.top) * d, ix = (sx - V.x) / V.s, iy = (sy - V.y) / V.s, tol = 28 * d / V.s;
  let best = null, bd = tol;
  for (const [k] of SK) { const dd = Math.hypot(S[k].x - ix, S[k].y - iy); if (dd < bd) { bd = dd; best = k; } }
  drag = best ? { type: 's', k: best, pt: S[best] } : { type: 'pan', sx, sy, px: pan.x, py: pan.y, pt: null };
  draw();
}
function sideMove(e) {
  const V = view(), d = devicePixelRatio || 1, r = cv.getBoundingClientRect();
  const sx = (e.clientX - r.left) * d, sy = (e.clientY - r.top) * d;
  if (drag.type === 'pan') { pan = { x: drag.px + sx - drag.sx, y: drag.py + sy - drag.sy }; return draw(); }
  S[drag.k].x = clamp((sx - V.x) / V.s, 0, S.w); S[drag.k].y = clamp((sy - V.y) / V.s, 0, S.h); drag.pt = S[drag.k];
  sideResults(); draw();
}
function sideAnnotated() {
  const xs = SK.map(([k]) => S[k].x), ys = SK.map(([k]) => S[k].y);
  const pad = (Math.max(...xs) - Math.min(...xs)) * .5;
  const x0 = Math.max(0, Math.min(...xs) - pad), x1 = Math.min(S.w, Math.max(...xs) + pad), y0 = Math.max(0, Math.min(...ys) - pad), y1 = Math.min(S.h, Math.max(...ys) + pad);
  const s = Math.min(1, 1000 / (x1 - x0)), c = document.createElement('canvas'); c.width = (x1 - x0) * s; c.height = (y1 - y0) * s;
  const g = c.getContext('2d'); g.drawImage(S.img, x0, y0, x1 - x0, y1 - y0, 0, 0, c.width, c.height);
  const P2 = p => [(p.x - x0) * s, (p.y - y0) * s];
  g.strokeStyle = YEL; g.lineWidth = 2.5;
  for (const [a, b] of [['n1', 'n2'], ['f1', 'f2'], ['rt', 'rb'], ['c', 'rt']]) { g.beginPath(); g.moveTo(...P2(S[a])); g.lineTo(...P2(S[b])); g.stroke(); }
  g.fillStyle = YEL; for (const [k] of SK) { g.beginPath(); g.arc(...P2(S[k]), 5, 0, 7); g.fill(); }
  return c.toDataURL('image/jpeg', .88);
}
on('customer', () => { if (mode === 'adjust') results(); if (mode === 'side') sideResults(); });
