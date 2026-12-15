// Centration measurement: capture → adjust points → report.
import { $, $$, state, camera, camError, detectFace, detectStill, headPose, irisInfo, videoToCanvas, fileToCanvas, fitRect, sizeCanvas, clamp, fmt, esc, toast, saveToCustomer, emit, on } from './core.js';

const IRIS_MM = 11.7;           // average horizontal visible iris diameter
const video = $('#mVideo'), cv = $('#mCanvas'), ctx = cv.getContext('2d');
let mode = 'capture', loop = 0, busy = false, live = null;
let P = null;                   // { img, w, h, lm, irisD, pR, pL, R:{l,r,t,b}, L:{...}, roll }
let zoom = 1, pan = { x: 0, y: 0 }, drag = null;
const opts = { cal: 'iris' };

export function enter() { mode === 'capture' ? startLive() : draw(); }
export function leave() { cancelAnimationFrame(loop); loop = 0; }

/* ---------- live capture ---------- */
async function startLive() {
  setStep(1); $('#mGuide').style.display = ''; video.style.display = ''; cv.style.display = 'none';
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
  const yawOk = Math.abs(ps.yaw) < 4, rollOk = Math.abs(ps.roll) < 2.5, pitchOk = Math.abs(ps.pitch) < 8, distOk = irisPct > 1.1;
  box.innerHTML = tile('Head turn', fmt(Math.abs(ps.yaw), 1) + '°', yawOk) + tile('Head tilt', fmt(Math.abs(ps.roll), 1) + '°', rollOk) + tile('Chin up/down', fmt(Math.abs(ps.pitch), 0) + '°', pitchOk) + tile('Distance', distOk ? 'Good' : 'Come closer', distOk);
  const msg = !distOk ? 'Come a little closer' : !yawOk ? 'Turn the head to face the camera' : !rollOk ? 'Keep the head level' : !pitchOk ? 'Look straight ahead' : 'Perfect – ready to capture';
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
  await usePhoto(img);
};
$('#mFile').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (f) await usePhoto(await fileToCanvas(f)); };
function flash() { const s = $('#mStage'); s.animate([{ background: '#fff' }, { background: '#0c1622' }], 300); }

async function usePhoto(img) {
  leave(); hint('Finding pupils…');
  let r = null;
  try { r = await detectStill(img); } catch { }
  P = { img, w: img.width, h: img.height, lm: r?.lm || null, matrix: r?.matrix || null };
  autoPoints();
  mode = 'adjust'; zoom = 1; pan = { x: 0, y: 0 };
  setStep(2); $('#mGuide').style.display = 'none'; video.style.display = 'none'; cv.style.display = '';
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
  const mid = (pR.x + pL.x) / 2, A = 50 * k, B = 36 * k, dbl = 18 * k;
  P.pR = { ...pR }; P.pL = { ...pL };
  P.R = { r: mid - dbl / 2, l: mid - dbl / 2 - A, t: pR.y - .45 * B, b: pR.y + .55 * B };
  P.L = { l: mid + dbl / 2, r: mid + dbl / 2 + A, t: pL.y - .45 * B, b: pL.y + .55 * B };
}

/* ---------- drawing ---------- */
function view() { const { w, h } = sizeCanvas(cv); return { cw: w, ch: h, ...fitRect(w, h, P.w, P.h, zoom, pan) }; }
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
  if (mode !== 'adjust' || !P) return;
  const V = view(), d = devicePixelRatio || 1;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#0c1622'; ctx.fillRect(0, 0, V.cw, V.ch);
  ctx.setTransform(V.s, 0, 0, V.s, V.x, V.y);
  ctx.drawImage(P.img, 0, 0);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const X = x => V.x + x * V.s, Y = y => V.y + y * V.s;
  ctx.lineWidth = 2 * d;
  for (const k of ['R', 'L']) {
    const b = P[k];
    ctx.strokeStyle = '#ff3b4a'; ctx.setLineDash([]);
    for (const [x1, y1, x2, y2] of [[b.l, b.t - 40, b.l, b.b + 40], [b.r, b.t - 40, b.r, b.b + 40], [b.l - 40, b.t, b.r + 40, b.t], [b.l - 40, b.b, b.r + 40, b.b]]) {
      ctx.beginPath(); ctx.moveTo(X(x1), Y(y1)); ctx.lineTo(X(x2), Y(y2)); ctx.stroke();
    }
    ctx.fillStyle = '#ff3b4a';
    for (const [x, y] of [[b.l, (b.t + b.b) / 2], [b.r, (b.t + b.b) / 2], [(b.l + b.r) / 2, b.t], [(b.l + b.r) / 2, b.b]]) { ctx.beginPath(); ctx.arc(X(x), Y(y), 6 * d, 0, 7); ctx.fill(); }
    ctx.font = `700 ${18 * d}px Segoe UI, sans-serif`; ctx.fillStyle = '#fff';
    ctx.fillText(k === 'R' ? 'R' : 'L', X(k === 'R' ? b.l : b.r) + (k === 'R' ? -22 : 8) * d, Y(b.t) - 8 * d);
  }
  // bridge centre and fitting height guides
  const bx = (P.R.r + P.L.l) / 2;
  ctx.strokeStyle = '#ffd166'; ctx.setLineDash([6 * d, 6 * d]);
  ctx.beginPath(); ctx.moveTo(X(bx), Y(Math.min(P.R.t, P.L.t) - 30)); ctx.lineTo(X(bx), Y(Math.max(P.R.b, P.L.b) + 30)); ctx.stroke();
  for (const [p, b] of [[P.pR, P.R], [P.pL, P.L]]) { ctx.beginPath(); ctx.moveTo(X(p.x), Y(p.y)); ctx.lineTo(X(p.x), Y(b.b)); ctx.stroke(); }
  ctx.setLineDash([]);
  for (const p of [P.pR, P.pL]) cross(X(p.x), Y(p.y), d);
  if (drag) loupe(V, drag.pt, d);
}
function cross(x, y, d) {
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 3.5 * d; ring(); ctx.strokeStyle = '#0fa3b1'; ctx.lineWidth = 2 * d; ring();
  function ring() { ctx.beginPath(); ctx.arc(x, y, 13 * d, 0, 7); ctx.moveTo(x - 22 * d, y); ctx.lineTo(x + 22 * d, y); ctx.moveTo(x, y - 22 * d); ctx.lineTo(x, y + 22 * d); ctx.stroke(); }
}
function loupe(V, pt, d) {
  const R = 90 * d, m = 3, cx = 20 * d + R, cy = 20 * d + R;
  ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, R, 0, 7); ctx.clip();
  const s = V.s * m;
  ctx.setTransform(s, 0, 0, s, cx - pt.x * s, cy - pt.y * s); ctx.drawImage(P.img, 0, 0);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.strokeStyle = '#0fa3b1'; ctx.lineWidth = 1.5 * d;
  ctx.beginPath(); ctx.moveTo(cx - R, cy); ctx.lineTo(cx + R, cy); ctx.moveTo(cx, cy - R); ctx.lineTo(cx, cy + R); ctx.stroke();
  ctx.restore(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 4 * d; ctx.beginPath(); ctx.arc(cx, cy, R, 0, 7); ctx.stroke();
}

/* ---------- interaction ---------- */
cv.addEventListener('pointerdown', e => {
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
const end = () => { if (drag) { drag = null; normBoxes(); draw(); results(); } };
cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
cv.addEventListener('wheel', e => { if (mode !== 'adjust') return; e.preventDefault(); zoomBy(e.deltaY < 0 ? 1.15 : 1 / 1.15); }, { passive: false });
function normBoxes() { for (const k of ['R', 'L']) { const b = P[k]; if (b.l > b.r) [b.l, b.r] = [b.r, b.l]; if (b.t > b.b) [b.t, b.b] = [b.b, b.t]; } }
function zoomBy(f) { const nz = clamp(zoom * f, 1, 8); pan.x *= nz / zoom; pan.y *= nz / zoom; zoom = nz; draw(); }
$('#mZoomIn').onclick = () => zoomBy(1.3); $('#mZoomOut').onclick = () => zoomBy(1 / 1.3); $('#mZoomFit').onclick = () => { zoomToEyes(); draw(); };
new ResizeObserver(() => draw()).observe(cv);

/* ---------- calculations ---------- */
$$('#mCal button').forEach(b => b.onclick = () => { opts.cal = b.dataset.v; $$('#mCal button').forEach(x => x.classList.toggle('on', x === b)); $('#mAfld').hidden = opts.cal !== 'frame'; results(); });
['#mA', '#mVD', '#mPT', '#mWR'].forEach(s => $(s).oninput = results);

export function compute() {
  if (!P) return null;
  const A_in = parseFloat($('#mA').value);
  const Apx = ((P.R.r - P.R.l) + (P.L.r - P.L.l)) / 2;
  let mm, scale;
  if (opts.cal === 'frame' && A_in > 20) { mm = A_in / Apx; scale = `Frame lens width ${A_in} mm`; }
  else if (P.irisD) { mm = IRIS_MM / P.irisD; scale = 'Iris diameter (approx.)'; }
  else { mm = 62 / (P.w * .16); scale = 'Default (enter frame size!)'; }
  const bridge = (P.R.r + P.L.l) / 2;
  const vd = +$('#mVD').value || 12, panto = +$('#mPT').value || 0, wrap = +$('#mWR').value || 0;
  const m = {
    pd: Math.hypot(P.pL.x - P.pR.x, P.pL.y - P.pR.y) * mm,
    pdR: Math.abs(bridge - P.pR.x) * mm, pdL: Math.abs(P.pL.x - bridge) * mm,
    hR: (P.R.b - P.pR.y) * mm, hL: (P.L.b - P.pL.y) * mm,
    A: Apx * mm, B: ((P.R.b - P.R.t) + (P.L.b - P.L.t)) / 2 * mm, DBL: (P.L.l - P.R.r) * mm,
    vd, panto, wrap, scale, roll: P.roll || 0, date: new Date().toISOString()
  };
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
  $('#mCapturePane').hidden = n !== 1; $('#mAdjustPane').hidden = n === 1;
  $('#mZoomBar').hidden = n === 1;
}
function hint(t, cls = '') { const h = $('#mHint'); h.textContent = t; h.className = 'hint ' + cls; h.style.opacity = 1; }
$('#mRetake').onclick = () => { mode = 'capture'; P = null; enter(); };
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
    g.strokeStyle = '#ff3b4a'; g.lineWidth = 2;
    for (const b of [P.R, P.L]) g.strokeRect(X(b.l), Y(b.t), (b.r - b.l) * s, (b.b - b.t) * s);
    g.strokeStyle = '#0fa3b1'; g.lineWidth = 2.5;
    for (const p of [P.pR, P.pL]) { g.beginPath(); g.moveTo(X(p.x) - 14, Y(p.y)); g.lineTo(X(p.x) + 14, Y(p.y)); g.moveTo(X(p.x), Y(p.y) - 14); g.lineTo(X(p.x), Y(p.y) + 14); g.stroke(); }
  }
  return c.toDataURL('image/jpeg', .88);
}

export function frameDiagram(m) {
  const k = 4, A = m.A * k, B = m.B * k, D = m.DBL * k, W = 2 * A + D + 80, H = B + 150;
  const x0 = 40, y0 = 40, rx = A * .22;
  const pR = x0 + A + D / 2 - m.pdR * k, pL = x0 + A + D / 2 + m.pdL * k;
  const yR = y0 + B - m.hR * k, yL = y0 + B - m.hL * k, mid = x0 + A + D / 2;
  const dim = (x1, x2, y, t) => `<line x1="${x1}" y1="${y}" x2="${x2}" y2="${y}" stroke="#0b2545" marker-start="url(#ar)" marker-end="url(#ar)"/><text x="${(x1 + x2) / 2}" y="${y - 6}" text-anchor="middle">${t}</text>`;
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;font:13px Segoe UI,sans-serif;fill:#0b2545">
    <defs><marker id="ar" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z"/></marker></defs>
    <rect x="${x0}" y="${y0}" width="${A}" height="${B}" rx="${rx}" fill="#e8f8f9" stroke="#0b2545" stroke-width="3"/>
    <rect x="${x0 + A + D}" y="${y0}" width="${A}" height="${B}" rx="${rx}" fill="#e8f8f9" stroke="#0b2545" stroke-width="3"/>
    <path d="M${x0 + A} ${y0 + B * .3}q${D / 2} -18 ${D} 0" fill="none" stroke="#0b2545" stroke-width="3"/>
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
    <div style="text-align:right"><img src="img/wordmark.png" alt="Nikoptic" style="height:16px;width:auto;display:block;margin-left:auto"><div class="muted">${d.toLocaleDateString()} ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div></div></div>
    <div class="rep-grid"><img src="${img}" alt="Customer with measurement marks">${frameDiagram(m)}</div>
    <table class="rt" style="margin-top:16px"><thead><tr><th>Measurement (mm)</th><th>Right (OD)</th><th>Left (OS)</th></tr></thead><tbody>
    ${row('Mono PD (far)', fmt(m.pdR), fmt(m.pdL))}${row('Mono PD (near, 40 cm)', fmt(m.npdR), fmt(m.npdL))}
    ${row('Fitting height', fmt(m.hR), fmt(m.hL))}${row('Minimum blank size', fmt(m.mbsR, 0), fmt(m.mbsL, 0))}
    ${row('Total PD far / near', fmt(m.pd), fmt(m.npd))}${row('Frame A × B', fmt(m.A) + ' × ' + fmt(m.B), 'DBL ' + fmt(m.DBL))}
    ${row('Effective diameter (ED)', fmt(m.ED), '')}${row('Vertex / Pantoscopic / Wrap', m.vd + ' mm', m.panto + '° / ' + m.wrap + '°')}
    </tbody></table>
    <p class="rep-note">Scale: ${esc(m.scale)}. Head tilt at capture: ${fmt(Math.abs(m.roll))}°. Camera-based measurement; verify critical values (progressive fittings) against the frame before ordering.</p>`;
}

function openReport() {
  const m = compute(), img = annotated(true);
  state.measurement = m;
  state.photo = { url: P.img.toDataURL('image/jpeg', .9), w: P.w, h: P.h, lm: P.lm, R: { ...P.R }, L: { ...P.L }, pR: { ...P.pR }, pL: { ...P.pL } };
  emit('photo', state.photo);
  $('#reportBody').innerHTML = reportHTML(m, img, state.customer) +
    `<div class="row noprint"><button class="btn" id="rpSave">Save to customer</button><button class="btn ghost" id="rpPrint">Print / PDF</button><button class="btn ghost" id="rpStudio">Show lenses on this face</button><button class="btn ghost" id="rpClose">Close</button></div>`;
  $('#report').hidden = false;
  $('#rpClose').onclick = () => { $('#report').hidden = true; setStep(2); };
  $('#rpPrint').onclick = () => window.print();
  $('#rpStudio').onclick = () => { $('#report').hidden = true; setStep(2); emit('go', 'studio'); };
  $('#rpSave').onclick = async () => {
    if (await saveToCustomer({ measurement: m, photo: img })) { toast('Saved to ' + state.customer.name); $('#rpSave').disabled = true; $('#reportBody .muted').textContent = state.customer.name + (state.customer.phone ? ' · ' + state.customer.phone : ''); }
  };
}
on('customer', () => { if (mode === 'adjust') results(); });
