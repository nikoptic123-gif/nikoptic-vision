// Lens Studio: coatings & tints on the customer's face, 3D lens thickness, vision simulator.
import * as THREE from 'three';
import { makeLens, makeShadow, placeShadow, Turn } from '../lib/lens3d.js?v=14';
import { contour, bbox, fitLenses } from './lensfit.js?v=14';
import { scanFx } from './scanfx.js?v=14';
import { $, $$, state, camera, camError, detectStill, irisInfo, videoToCanvas, fileToCanvas, loadImage, sizeCanvas, clamp, fmt, esc, toast, on, dialog } from './core.js';

let tab = 'face', active = false, raf = 0;
const panel = $('#sPanel'), labels = $('#sLabels');
const canFilter = (() => { try { const c = document.createElement('canvas').getContext('2d'); c.filter = 'blur(2px)'; return c.filter === 'blur(2px)'; } catch { return false; } })();

export function enter() { active = true; show(tab); }
export function leave() { active = false; cancelAnimationFrame(raf); raf = 0; pauseSims(); }
$$('#sTabs button').forEach(b => b.onclick = () => show(b.dataset.t));

function show(t) {
  tab = t; cancelAnimationFrame(raf); raf = 0; if (t !== 'sim') pauseSims();
  $$('#sTabs button').forEach(b => b.classList.toggle('on', b.dataset.t === t));
  const vis = { sFace: t === 'face', s3d: t === 'thick' && L3.mode === '3d', s2d: t === 'thick' && L3.mode === '2d', sSim: t === 'sim' };
  for (const id in vis) $('#' + id).toggleAttribute('hidden', !vis[id]);   // svg has no .hidden property
  $('#sEmpty').hidden = true; labels.innerHTML = '';
  ({ face: faceTab, thick: thickTab, sim: simTab })[t]();
}
function loop(fn) { cancelAnimationFrame(raf); const f = t => { if (!active) return; fn(t); raf = requestAnimationFrame(f); }; raf = requestAnimationFrame(f); }
function tag(x, y, html) { return `<div class="tag" style="left:${x}%;top:${y}px">${html}</div>`; }

/* =====================================================================
   1. ON THE FACE
   ===================================================================== */
const PRODUCTS = [
  { id: 'ar', name: 'Anti-Reflective', sub: 'Glare-free, invisible lens', before: 'Lens without AR', after: 'Nikoptic AR coating' },
  { id: 'blue', name: 'Blue Protect', sub: 'Filters screen blue light', before: 'Clear lens', after: 'Nikoptic Blue Protect' },
  { id: 'photo', name: 'Photochromic', sub: 'Darkens in sunlight', before: 'Clear lens outdoors', after: 'Nikoptic Photochromic' },
  { id: 'pol', name: 'Polarized sun', sub: 'Cuts reflected glare', before: 'Regular sun lens', after: 'Nikoptic Polarized' },
  { id: 'tint', name: 'Tints & gradients', sub: 'Fashion and sun colours', before: 'Clear lens', after: 'Tinted lens' },
  { id: 'mirror', name: 'Mirror coating', sub: 'Reflective colour finish', before: 'Plain sun lens', after: 'Mirror finish' },
];
const TINTS = [
  { n: 'Grey', c: [70, 72, 78] }, { n: 'Brown', c: [120, 78, 40] }, { n: 'G-15', c: [62, 86, 60] }, { n: 'Blue', c: [40, 80, 150] },
  { n: 'Rose', c: [205, 95, 120] }, { n: 'Yellow', c: [235, 190, 40] }, { n: 'Purple', c: [110, 70, 150] }, { n: 'Orange', c: [230, 120, 40] }
];
// the four Nikoptic mirrors: gold and fire on a brown base, silver and blue on a grey base (colours sampled from the real lenses)
const MIRRORS = [
  { n: 'Gold Mirror', base: [92, 54, 24], bn: 'Brown base', g: ['#8fe07f', '#f4e52a', '#ffd60a', '#f7a70c'] },
  { n: 'Fire Mirror', base: [92, 54, 24], bn: 'Brown base', g: ['#ffb52e', '#ff6a12', '#f53a0c', '#b3140a'] },
  { n: 'Silver Mirror', base: [58, 60, 66], bn: 'Grey base', g: ['#f1efe8', '#d5d2c8', '#e4e2da', '#b4b2ac'] },
  { n: 'Blue Mirror', base: [58, 60, 66], bn: 'Grey base', g: ['#6a1fe0', '#3b4df2', '#1273f0', '#2a9bff'] }];
const mirGrad = m => `radial-gradient(circle at 32% 24%,#fff9,transparent 26%),linear-gradient(180deg,transparent 52%,#0003 56%,transparent 74%),linear-gradient(118deg,${m.g[0]},${m.g[1]} 32%,${m.g[2]} 66%,${m.g[3]})`;
const F = { edit: false, prod: 'ar', tint: 0, grad: true, dens: 70, mirror: 0, mdens: 80, uv: 0, auto: true, split: .5, ph: 0 };
let face = null;   // { img, crop:{x,y,w,h}, R, L }

on('photo', p => { face = null; if (active && tab === 'face') faceTab(); });

async function ensureFace() {
  if (face) return face;
  const p = state.photo; if (!p) return null;
  const img = await loadImage(p.url);
  face = { img, lens: fitLenses(img, p) };
  const R = bbox(face.lens.R), L = bbox(face.lens.L);
  const fw = L.r - R.l, cx = (R.l + L.r) / 2, cy = (Math.min(R.t, L.t) + Math.max(R.b, L.b)) / 2;
  face.crop = { cx, cy: cy + fw * .12, w: fw * 1.9 };
  return face;
}
function boxesFrom(lm, w, h) {
  const ir = irisInfo(lm, w, h), k = (ir.R.d + ir.L.d) / 2 / 11.7, mid = (ir.R.c.x + ir.L.c.x) / 2, A = 50 * k, B = 38 * k, D = 18 * k;
  return { R: { r: mid - D / 2, l: mid - D / 2 - A, t: ir.R.c.y - .45 * B, b: ir.R.c.y + .55 * B }, L: { l: mid + D / 2, r: mid + D / 2 + A, t: ir.L.c.y - .45 * B, b: ir.L.c.y + .55 * B }, pR: ir.R.c, pL: ir.L.c };
}
/** Use a picture as the customer's photo everywhere (Lens Studio, Frame 3D, order sheet). */
export async function usePhoto(canvas, box) { const r = await scanFx(box, canvas, async fx => { const q = await detectStill(canvas).catch(() => null); fx.points(q?.lm); await fx.beat(); return q; }, { title: 'Scanning the face…' }); if (!r) return null; face = null; return state.photo = { url: canvas.toDataURL('image/jpeg', .9), w: canvas.width, h: canvas.height, lm: r.lm, ...boxesFrom(r.lm, canvas.width, canvas.height) }; }
async function photoFrom(canvas) {
  const r = await scanFx($('#sStage'), canvas, async fx => { const q = await detectStill(canvas).catch(() => null); fx.points(q?.lm); await fx.beat(); return q; }, { title: 'Scanning the face…' });
  if (!r) { toast('No face found in that photo'); return; }
  state.photo = { url: canvas.toDataURL('image/jpeg', .9), w: canvas.width, h: canvas.height, lm: r.lm, ...boxesFrom(r.lm, canvas.width, canvas.height) };
  face = null; faceTab();
}
$('#sFile').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (f) photoFrom(await fileToCanvas(f)); };
$('#sSnap').onclick = async () => {
  const v = document.createElement('video'); v.muted = true; v.playsInline = true;
  try { await camera.attach(v); } catch (e) { return toast(camError(e)); }
  const close = dialog(`<h3>Take photo</h3><div style="position:relative;aspect-ratio:4/3;background:#000;border-radius:12px;overflow:hidden" id="snapBox"></div><div class="row"><button class="btn" id="snapGo">Capture</button><button class="btn ghost" id="snapNo">Cancel</button></div>`, el => {
    v.style.cssText = 'width:100%;height:100%;object-fit:cover;transform:scaleX(-1)'; el.querySelector('#snapBox').append(v);
    el.querySelector('#snapNo').onclick = () => close();
    el.querySelector('#snapGo').onclick = async () => { const c = videoToCanvas(v); close(); toast('Finding the face…'); await photoFrom(c); };
  });
};

function facePanel() {
  const p = PRODUCTS.find(x => x.id === F.prod);
  let extra = '';
  if (F.prod === 'tint') extra = `<h4>Colour</h4><div class="swatches">${TINTS.map((t, i) => `<button class="sw ${i === F.tint ? 'on' : ''}" data-tint="${i}" title="${t.n}" style="background:rgb(${t.c})"></button>`).join('')}</div>
    <h4>Style</h4><div class="seg"><button data-grad="0" class="${!F.grad ? 'on' : ''}">Solid</button><button data-grad="1" class="${F.grad ? 'on' : ''}">Gradient</button></div>
    <h4>Density ${F.dens}%</h4><input type="range" id="fDens" min="10" max="85" value="${F.dens}">`;
  if (F.prod === 'photo') extra = `<h4>Colour</h4><div class="swatches">${TINTS.slice(0, 3).map((t, i) => `<button class="sw ${i === F.tint ? 'on' : ''}" data-tint="${i}" title="${t.n}" style="background:rgb(${t.c})"></button>`).join('')}</div>
    <h4>Sunlight (UV) <span id="fUvV">${Math.round(F.uv)}%</span></h4><input type="range" id="fUv" min="0" max="100" value="${F.uv}">
    <div class="row"><button class="btn ghost" id="fAuto">${F.auto ? 'Pause' : 'Play'} indoor ↔ outdoor</button></div>`;
  if (F.prod === 'mirror') extra = `<h4>Mirror colour</h4><div class="mirs">${MIRRORS.map((t, i) => `<button class="${i === F.mirror ? 'on' : ''}" data-mir="${i}" aria-pressed="${i === F.mirror}"><i style="background:${mirGrad(t)}"></i><b>${t.n}</b><small>${t.bn}</small></button>`).join('')}</div>
    <h4>Base darkness <span id="fMdV">${F.mdens}%</span></h4><input type="range" id="fMd" min="25" max="90" step="5" value="${F.mdens}"><p class="muted small" style="margin:4px 0 0">The darker the base, the stronger the mirror.</p>`;
  const notes = {
    ar: 'Without AR a lens reflects up to 8% of light: customers see glare and others cannot see your eyes. AR makes the lens nearly invisible, sharpens night vision and looks better in photos.',
    blue: 'Digital screens and LED lights emit high-energy blue-violet light. Blue Protect reflects part of it away from the eye, for more comfortable screen time.',
    photo: 'Clear indoors, sunglasses outdoors. The lens reacts to UV and darkens within about a minute, then clears again inside.',
    pol: 'Light reflected from roads, water and car bonnets is polarized. A polarized filter blocks it, removing glare that ordinary sun lenses only darken.',
    tint: 'Any colour, solid or gradient, on prescription lenses. Gradients keep the bottom light for reading and dashboards.',
    mirror: 'A coloured reflective layer on a sun lens: reduces light even more and gives a fashion finish.'
  };
  panel.innerHTML = `<h4 style="margin-top:0">Lens feature</h4><div class="opts">${PRODUCTS.map(x => `<button class="opt ${x.id === F.prod ? 'on' : ''}" data-p="${x.id}"><b>${x.name}</b><span>${x.sub}</span></button>`).join('')}</div>
    ${extra}<p class="muted small" style="margin-top:14px">${notes[F.prod]}</p>
    <p class="muted small">Drag the white line on the face to compare. Left: ${esc(p.before)}. Right: ${esc(p.after)}.</p>
    <div class="row"><button class="btn ${F.edit ? '' : 'ghost'}" id="fEdit">${F.edit ? 'Done' : 'Adjust lens outline'}</button><button class="btn ghost" id="fRefit">Auto-detect frame</button><button class="btn ghost" id="fNew">New photo</button></div>
    ${F.edit ? '<p class="muted small">Drag the white dots to the inner edge of the frame. The yellow dot makes the corners rounder or squarer; the centre dot moves the whole lens.</p>' : ''}`;
  panel.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.p) { F.prod = b.dataset.p; F.tint = 0; facePanel(); }
    else if (b.dataset.tint) { F.tint = +b.dataset.tint; facePanel(); }
    else if (b.dataset.mir) { F.mirror = +b.dataset.mir; facePanel(); }
    else if (b.dataset.grad) { F.grad = b.dataset.grad === '1'; facePanel(); }
    else if (b.id === 'fAuto') { F.auto = !F.auto; facePanel(); }
    else if (b.id === 'fNew') { state.photo = null; face = null; F.edit = false; faceTab(); }
    else if (b.id === 'fEdit') { F.edit = !F.edit; facePanel(); }
    else if (b.id === 'fRefit') { face.lens = fitLenses(face.img, state.photo); toast('Frame outline detected again'); }
  };
  $('#fDens') && ($('#fDens').oninput = e => { F.dens = +e.target.value; e.target.previousElementSibling.textContent = `Density ${F.dens}%`; });
  $('#fMd') && ($('#fMd').oninput = e => { F.mdens = +e.target.value; $('#fMdV').textContent = F.mdens + '%'; });
  $('#fUv') && ($('#fUv').oninput = e => { F.uv = +e.target.value; F.auto = false; $('#fUvV').textContent = F.uv + '%'; const a = $('#fAuto'); a && (a.textContent = 'Play indoor ↔ outdoor'); });
  const pp = PRODUCTS.find(x => x.id === F.prod);
  labels.innerHTML = tag(25, 16, esc(pp.before)) + tag(75, 16, esc(pp.after));
}

async function faceTab() {
  const f = await ensureFace();
  if (!f) { $('#sEmpty').hidden = false; $('#sFace').hidden = true; panel.innerHTML = '<p class="muted">Lens effects are drawn on the customer\'s own photo. Take one here, or capture it in Measure — the measured frame shape is used automatically.</p>'; labels.innerHTML = ''; return; }
  $('#sEmpty').hidden = true; $('#sFace').hidden = false;
  facePanel();
  loop(drawFace);
}

const cvF = $('#sFace'), gF = cvF.getContext('2d');
let drag = null;
const toImg = e => { const r = cvF.getBoundingClientRect(), d = devicePixelRatio || 1, v = face.view; return { x: ((e.clientX - r.left) * d - v.ox) / v.sc, y: ((e.clientY - r.top) * d - v.oy) / v.sc }; };
function handles(p) {
  const e = 2 / p.n, c = Math.SQRT1_2 ** e;
  return { c: [p.cx, p.cy], l: [p.cx - p.aL, p.cy], r: [p.cx + p.aR, p.cy], t: [p.cx, p.cy - p.bT], b: [p.cx, p.cy + p.bB], n: [p.cx + p.aR * c, p.cy - p.bT * c] };
}
cvF.addEventListener('pointerdown', e => {
  if (!face?.view) return;
  cvF.setPointerCapture(e.pointerId);
  if (F.edit) {
    const q = toImg(e), tol = 22 * (devicePixelRatio || 1) / face.view.sc; let best = null, bd = tol;
    for (const side of ['R', 'L']) for (const [h, [x, y]] of Object.entries(handles(face.lens[side]))) { const dd = Math.hypot(x - q.x, y - q.y); if (dd < bd) { bd = dd; best = { side, h }; } }
    drag = best ? { ...best, q, p0: { ...face.lens[best.side] } } : null;
  } else { drag = { split: true }; moveSplit(e); }
});
cvF.addEventListener('pointermove', e => {
  if (!drag) return;
  if (drag.split) return moveSplit(e);
  const q = toImg(e), p = face.lens[drag.side], p0 = drag.p0, dx = q.x - drag.q.x, dy = q.y - drag.q.y;
  if (drag.h === 'c') { p.cx = p0.cx + dx; p.cy = p0.cy + dy; }
  if (drag.h === 'l') p.aL = Math.max(5, p0.aL - dx);
  if (drag.h === 'r') p.aR = Math.max(5, p0.aR + dx);
  if (drag.h === 't') p.bT = Math.max(5, p0.bT - dy);
  if (drag.h === 'b') p.bB = Math.max(5, p0.bB + dy);
  if (drag.h === 'n') p.n = clamp(p0.n + (dx - dy) / (p0.aR + p0.bT) * 8, 1.7, 9);
});
const endDrag = () => drag = null;
cvF.addEventListener('pointerup', endDrag); cvF.addEventListener('pointercancel', endDrag);
function moveSplit(e) { const r = cvF.getBoundingClientRect(); F.split = clamp((e.clientX - r.left) / r.width, .05, .95); }

const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const mix = (c, k) => c.map(v => Math.round(v + (255 - v) * k));
function lensPath(g, p, inset = 0) { const pts = contour(p, 120, inset); g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath(); }
// Draw one lens state inside the customer's real lens opening.
function lensFx(g, p, fx) {
  const b = bbox(p), w = b.r - b.l, h = b.b - b.t, u = 1 / (face.view?.sc || 1);
  g.save(); lensPath(g, p, u * .8); g.clip();
  if (fx.tint) {
    g.globalCompositeOperation = 'multiply';
    const gr = g.createLinearGradient(0, b.t, 0, b.b);
    gr.addColorStop(0, rgba(fx.tint, fx.a)); gr.addColorStop(.55, rgba(fx.tint, fx.grad ? fx.a * .55 : fx.a)); gr.addColorStop(1, rgba(fx.tint, fx.grad ? fx.a * .08 : fx.a * .92));
    g.fillStyle = gr; g.fillRect(b.l, b.t, w, h);
  }
  if (fx.mirror) {   // reflective coating: coloured sky reflection over a dark lens, eyes still faintly visible
    const m = fx.mirror, k = fx.k;   // k: how dark the base is, 0–1
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = .16 + .72 * k;
    const gr = g.createLinearGradient(b.l, b.t, b.l + w * .85, b.b);
    m.g.forEach((c, i) => gr.addColorStop([0, .32, .66, 1][i], c)); g.fillStyle = gr; g.fillRect(b.l, b.t, w, h);
    // what the mirror sees: bright sky, a soft horizon, ground
    g.globalCompositeOperation = 'multiply'; g.globalAlpha = .75;
    const hz = g.createLinearGradient(b.l, b.t, b.l + w * .12, b.b); hz.addColorStop(0, '#ffffff'); hz.addColorStop(.5, '#f2f2f2'); hz.addColorStop(.6, '#8f8b8b'); hz.addColorStop(.78, '#b9b5b3'); hz.addColorStop(1, '#dedbd8'); g.fillStyle = hz; g.fillRect(b.l, b.t, w, h);
    g.globalCompositeOperation = 'screen'; g.globalAlpha = .35 + .5 * k;
    const sh = g.createLinearGradient(b.l, b.t, b.r, b.b);
    sh.addColorStop(.14, 'rgba(255,255,255,0)'); sh.addColorStop(.26, 'rgba(255,255,255,.42)'); sh.addColorStop(.31, 'rgba(255,255,255,.30)'); sh.addColorStop(.36, 'rgba(255,255,255,0)');
    g.fillStyle = sh; g.fillRect(b.l, b.t, w, h); g.globalAlpha = 1;
  }
  g.globalCompositeOperation = 'screen';
  if (fx.refl) {   // broad, soft sky/window reflection of an uncoated lens
    g.globalAlpha = fx.refl;
    const gr = g.createLinearGradient(b.l, b.t, b.r, b.b);
    gr.addColorStop(0, 'rgba(230,238,248,.38)'); gr.addColorStop(.28, 'rgba(230,238,248,.5)'); gr.addColorStop(.42, 'rgba(230,238,248,.08)');
    gr.addColorStop(.6, 'rgba(230,238,248,.05)'); gr.addColorStop(.72, 'rgba(230,238,248,.22)'); gr.addColorStop(1, 'rgba(230,238,248,.06)');
    g.fillStyle = gr; g.fillRect(b.l, b.t, w, h);
    g.globalAlpha = 1;
  }
  if (fx.residual) {
    const gr = g.createRadialGradient(b.l + w * .3, b.t + h * .25, 0, b.l + w * .3, b.t + h * .25, w * .55);
    gr.addColorStop(0, 'rgba(110,255,170,.1)'); gr.addColorStop(1, 'rgba(110,255,170,0)'); g.fillStyle = gr; g.fillRect(b.l, b.t, w, h);
  }
  if (fx.blue) {
    const gr = g.createRadialGradient(b.l + w * .7, b.t + h * .3, 0, b.l + w * .7, b.t + h * .3, w * .75);
    gr.addColorStop(0, 'rgba(95,110,255,.3)'); gr.addColorStop(1, 'rgba(95,110,255,0)'); g.fillStyle = gr; g.fillRect(b.l, b.t, w, h);
  }
  if (fx.tint || fx.mirror) {   // soft shading along the lens edge, like real lens thickness
    g.globalCompositeOperation = 'multiply'; g.filter = `blur(${w * .025}px)`;
    lensPath(g, p); g.strokeStyle = 'rgba(40,40,48,.35)'; g.lineWidth = w * .06; g.stroke(); g.filter = 'none';
  }
  g.restore();
}
function rays(g, p, blocked, t) {
  const b = bbox(p), w = b.r - b.l, sx = b.r + w * 1.2, sy = b.t - w * .6;
  for (let i = 0; i < 4; i++) {
    const tx = b.l + w * (.3 + i * .12), ty = b.t + (b.b - b.t) * .5, ph = ((t / 1400) + i * .23) % 1;
    g.save(); g.strokeStyle = 'rgba(90,115,255,.6)'; g.lineWidth = Math.max(1.5, w * .012); g.setLineDash([w * .05, w * .05]); g.lineDashOffset = -ph * w * .5;
    g.beginPath(); g.moveTo(sx, sy); const mx = sx + (tx - sx) * .8, my = sy + (ty - sy) * .8;
    if (blocked) { g.lineTo(mx, my); g.lineTo(mx + w * .5, my - w * .65); } else g.lineTo(tx, ty);
    g.stroke(); g.restore();
  }
}
function fxFor(side, t) {
  const pr = F.prod, T = TINTS[F.tint].c;
  if (pr === 'ar') return side ? { residual: 1 } : { refl: 1 };
  if (pr === 'blue') return side ? { blue: 1, residual: 1 } : { refl: .4 };
  if (pr === 'photo') { if (F.auto) F.uv = (Math.sin(t / 2200 - Math.PI / 2) * .5 + .5) * 100; return side ? { tint: T, a: F.uv / 100 * .82 } : { refl: .35 }; }
  if (pr === 'pol') return side ? { tint: [58, 60, 66], a: .72 } : { tint: [58, 60, 66], a: .62, refl: 1 };
  if (pr === 'tint') return side ? { tint: T, a: F.dens / 100, grad: F.grad } : { refl: .35 };
  if (pr === 'mirror') { const m = MIRRORS[F.mirror], a = F.mdens / 100; return side ? { tint: m.base, a: Math.min(.95, a + .05), mirror: m, k: a } : { tint: m.base, a, refl: .5 }; }
}
function drawFace(t) {
  if (!face) return;
  const { w, h, d } = sizeCanvas(cvF), cr = face.crop;
  const sc = Math.min(w / cr.w, h / (cr.w * .62)), ox = w / 2 - cr.cx * sc, oy = h / 2 - cr.cy * sc;
  face.view = { sc, ox, oy };
  gF.setTransform(1, 0, 0, 1, 0, 0); gF.fillStyle = '#120e26'; gF.fillRect(0, 0, w, h);
  gF.setTransform(sc, 0, 0, sc, ox, oy);
  gF.drawImage(face.img, 0, 0);
  const sx = (F.split * w - ox) / sc;
  for (const side of [0, 1]) {
    gF.save(); gF.beginPath();
    side ? gF.rect(sx, -1e4, 2e4, 3e4) : gF.rect(-1e4, -1e4, sx + 1e4, 3e4); gF.clip();
    const fx = fxFor(side, t);
    lensFx(gF, face.lens.R, fx); lensFx(gF, face.lens.L, fx);
    if (F.prod === 'blue') rays(gF, face.lens.L, side === 1, t);
    gF.restore();
  }
  if (F.edit) {
    for (const s of ['R', 'L']) {
      const p = face.lens[s]; lensPath(gF, p); gF.strokeStyle = '#e31e8f'; gF.lineWidth = 2 / sc; gF.stroke();
      for (const [k, [x, y]] of Object.entries(handles(p))) { gF.beginPath(); gF.arc(x, y, (k === 'c' ? 9 : 7) * d / sc, 0, 7); gF.fillStyle = k === 'n' ? '#ffd166' : '#fff'; gF.fill(); gF.strokeStyle = '#1d1640'; gF.lineWidth = 1.5 / sc; gF.stroke(); }
    }
  }
  gF.setTransform(1, 0, 0, 1, 0, 0);
  if (!F.edit) {
    const x = F.split * w;
    gF.fillStyle = '#fff'; gF.fillRect(x - 1.5 * d, 0, 3 * d, h);
    gF.beginPath(); gF.arc(x, h / 2, 22 * d, 0, 7); gF.fill();
    gF.fillStyle = '#1d1640'; gF.font = `700 ${18 * d}px Manrope,sans-serif`; gF.textAlign = 'center'; gF.textBaseline = 'middle'; gF.fillText('⟷', x, h / 2 + d);
  }
  if (F.prod === 'photo') { const el = $('#fUvV'); if (el) { el.textContent = Math.round(F.uv) + '%'; const r = $('#fUv'); if (r && F.auto) r.value = F.uv; } }
}

/* =====================================================================
   2. LENS THICKNESS 3D / 2D
   ===================================================================== */
const INDEX = [
  { n: 1.50, abbe: 58, rho: 1.32, tc: 2.0, name: 'Standard 1.50' }, { n: 1.56, abbe: 38, rho: 1.28, tc: 1.8, name: '1.56' },
  { n: 1.60, abbe: 42, rho: 1.30, tc: 1.5, name: '1.60 Thin' }, { n: 1.67, abbe: 32, rho: 1.35, tc: 1.3, name: '1.67 Extra thin' },
  { n: 1.74, abbe: 33, rho: 1.46, tc: 1.2, name: '1.74 Ultra thin' }];
const L3 = { sph: -4, dia: 60, idx: 3, mode: '3d', cut: true, show: [0, 2, 3, 4], turn: null, three: null, dirty: true };

const sag = (F, r, n) => { if (Math.abs(F) < 1e-6) return 0; const R = (n - 1) * 1000 / Math.abs(F); r = Math.min(r, R * .999); return Math.sign(F) * (R - Math.sqrt(R * R - r * r)); };
function lensProfile(sph, dia, I) {
  const n = I.n, F1 = clamp(sph > 0 ? sph + 6 : sph / 2 + 6, .5, 10) * (n - 1) / .53, F2 = sph - F1, H = dia / 2;
  const edge = r => -sag(F1, r, n) - sag(F2, r, n);
  const tc = Math.max(I.tc, 1.0 - edge(H));
  const N = 40, pts = [];
  for (let i = 0; i <= N; i++) { const r = H * i / N; pts.push({ r, zf: tc - sag(F1, r, n), zb: sag(F2, r, n) }); }
  let vol = 0; for (let i = 1; i <= N; i++) { const a = pts[i - 1], b = pts[i]; vol += Math.PI * (b.r * b.r - a.r * a.r) * ((a.zf - a.zb + b.zf - b.zb) / 2); }
  return { pts, tc, te: tc + edge(H), weight: vol / 1000 * I.rho, F1 };
}
function thickPanel() {
  const A = lensProfile(L3.sph, L3.dia, INDEX[0]), B = lensProfile(L3.sph, L3.dia, INDEX[L3.idx]);
  const maxT = Math.max(A.te, A.tc, B.te, B.tc), maxW = Math.max(A.weight, B.weight);
  const thin = Math.round((1 - Math.max(B.te, B.tc) / Math.max(A.te, A.tc)) * 100), light = Math.round((1 - B.weight / A.weight) * 100);
  panel.innerHTML = `<h4 style="margin-top:0">Prescription (sphere) <b>${L3.sph > 0 ? '+' : ''}${L3.sph.toFixed(2)} D</b></h4><input type="range" id="kS" min="-12" max="8" step="0.25" value="${L3.sph}">
    <h4>Lens diameter <b>${L3.dia} mm</b></h4><input type="range" id="kD" min="45" max="75" step="1" value="${L3.dia}">
    <h4>Compare with</h4><div class="opts">${INDEX.slice(1).map((x, i) => `<button class="opt ${i + 1 === L3.idx ? 'on' : ''}" data-i="${i + 1}"><b>${x.name}</b><span>Index ${x.n.toFixed(2)} · Abbe ${x.abbe}</span></button>`).join('')}</div>
    <h4>Lenses on screen</h4><div class="seg" id="kL">${INDEX.map((x, i) => `<button data-l="${i}" class="${L3.show.includes(i) ? 'on' : ''}" aria-pressed="${L3.show.includes(i)}">${x.n.toFixed(2)}</button>`).join('')}</div>
    <p class="muted small" style="margin:6px 0 0">Tap to show one lens, two side by side, or up to four.</p>
    ${L3.mode === '3d' ? '<h4>Angle</h4><div class="seg" id="kV"><button data-v="auto">Auto</button><button data-v="3d">3D</button><button data-v="front">Front</button><button data-v="side">Side</button><button data-v="back">Back</button></div><p class="muted small" style="margin:6px 0 0">Drag a lens to turn it to any angle.</p>' : ''}
    <h4>View</h4><div class="seg"><button data-m="3d" class="${L3.mode === '3d' ? 'on' : ''}">3D</button><button data-m="2d" class="${L3.mode === '2d' ? 'on' : ''}">2D section</button></div>
    <h4>${L3.sph < 0 ? 'Edge' : 'Centre'} thickness</h4><div class="bars">
      <div class="bar"><span>1.50</span><i class="base" style="width:${Math.max(A.te, A.tc) / maxT * 100}%"></i><em>${fmt(L3.sph < 0 ? A.te : A.tc)} mm</em></div>
      <div class="bar"><span>${INDEX[L3.idx].n.toFixed(2)}</span><i style="width:${Math.max(B.te, B.tc) / maxT * 100}%"></i><em>${fmt(L3.sph < 0 ? B.te : B.tc)} mm</em></div></div>
    <h4>Weight (round blank)</h4><div class="bars">
      <div class="bar"><span>1.50</span><i class="base" style="width:${A.weight / maxW * 100}%"></i><em>${fmt(A.weight)} g</em></div>
      <div class="bar"><span>${INDEX[L3.idx].n.toFixed(2)}</span><i style="width:${B.weight / maxW * 100}%"></i><em>${fmt(B.weight)} g</em></div></div>
    <p class="muted small" style="margin-top:12px"><b style="color:#952292;font-size:18px">${thin > 0 ? thin + '% thinner' : 'Same thickness'}</b>${light > 0 ? ` · ${light}% lighter` : ''} than standard 1.50. Values are estimates for a round lens; the cut lens in the frame is thinner at the edge.</p>`;
  $('#kS').oninput = e => { L3.sph = +e.target.value; L3.dirty = true; thickPanel(); };
  $('#kD').oninput = e => { L3.dia = +e.target.value; L3.dirty = true; thickPanel(); };
  panel.onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.l) { const i = +b.dataset.l; if (L3.show.includes(i)) { if (L3.show.length > 1) L3.show = L3.show.filter(x => x !== i); } else if (L3.show.length < 4) L3.show = [...L3.show, i].sort(); else return toast('Up to four lenses at once. Turn one off first.'); thickPanel(); } if (b.dataset.v) { b.dataset.v === 'auto' ? L3.turn.toggle() : L3.turn.set(b.dataset.v); } if (b.dataset.i) { L3.idx = +b.dataset.i; L3.dirty = true; thickPanel(); } if (b.dataset.m) { L3.mode = b.dataset.m; show('thick'); } };
  L3.res = [A, B];
  if (L3.mode === '2d') draw2d(A, B); else viewBar();
}
function thickTab() {
  if (!L3.dia0 && state.measurement) { L3.dia = clamp(Math.round(state.measurement.mbsR || 60), 45, 75); L3.dia0 = 1; }
  thickPanel();
  if (L3.mode === '3d') { init3d(); loop(render3d); }
}
function draw2d(A, B) {
  const svg = $('#s2d'), W = svg.clientWidth || 800, H = svg.clientHeight || 500;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const maxR = L3.dia / 2, all = [...A.pts, ...B.pts], zmin = Math.min(...all.map(p => p.zb)), zmax = Math.max(...all.map(p => p.zf));
  const k = Math.min((W * .8) / (2 * maxR), (H * .3) / Math.max(4, zmax - zmin)) , cx = W / 2;
  const path = (P, oy) => { const f = P.map(p => [cx + p.r * k, oy - p.zf * k]), b = P.map(p => [cx + p.r * k, oy - p.zb * k]);
    const ff = [...f.slice().reverse().map(([x, y]) => [2 * cx - x, y]), ...f], bb = [...b.slice().reverse().map(([x, y]) => [2 * cx - x, y]), ...b];
    return 'M' + ff.map(p => p.join(',')).join('L') + 'L' + bb.reverse().map(p => p.join(',')).join('L') + 'Z'; };
  const y1 = H * .3 + (zmax) * k * .5, y2 = H * .72 + zmax * k * .5;
  svg.innerHTML = `<rect width="${W}" height="${H}" fill="#120e26"/>
    <path d="${path(A.pts, y1)}" fill="#b3aec6" fill-opacity=".55" stroke="#e3dfee" stroke-width="2"/>
    <path d="${path(B.pts, y2)}" fill="#e31e8f" fill-opacity=".55" stroke="#f49ad0" stroke-width="2"/>
    <text x="${cx}" y="${y1 - (zmax - zmin) * k - 26}" fill="#fff" text-anchor="middle" font-size="17" font-weight="600">Standard 1.50 · ${fmt(Math.max(A.te, A.tc))} mm</text>
    <text x="${cx}" y="${y2 - (zmax - zmin) * k - 26}" fill="#f49ad0" text-anchor="middle" font-size="17" font-weight="600">Nikoptic ${INDEX[L3.idx].n.toFixed(2)} · ${fmt(Math.max(B.te, B.tc))} mm</text>`;
}
function init3d() {
  if (L3.three) return;
  const cv = $('#s3d'), r = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: false });
  r.setPixelRatio(Math.min(2, devicePixelRatio)); r.setClearColor('#f4f5f8', 1); r.outputColorSpace = THREE.LinearSRGBColorSpace;
  THREE.ColorManagement.enabled = false; r.setClearColor(0xf4f5f8, 1);
  const sc = new THREE.Scene(), cam = new THREE.PerspectiveCamera(24, 1, 1, 4000), grp = new THREE.Group(); sc.add(grp);
  L3.turn = new Turn(THREE, viewBar); L3.turn.bind(cv);
  L3.three = { r, sc, cam, grp, meshes: [], shadows: [] }; viewBar();
}
function viewBar() { const t = L3.turn; $$('#kV button').forEach(b => b.classList.toggle('on', !!t && (b.dataset.v === 'auto' ? t.auto : !t.auto && t.view === b.dataset.v))); }
function lensMesh(prof, I) {
  const F1 = prof.F1, F2 = L3.sph - F1, R = L3.dia / 2, n = I.n;
  return makeLens(THREE, r => prof.tc - sag(F1, r, n), r => sag(F2, r, n), R);
}
function render3d(t) {
  const T = L3.three, cv = $('#s3d'), w = cv.clientWidth, h = cv.clientHeight, N = L3.show.length;
  if (!w) return;
  const cols = N > 2 && w / h < 1.15 ? 2 : N === 2 && w / h < .62 ? 1 : N, rows = Math.ceil(N / cols), D = L3.dia, sx = D * 1.28, sy = D * 1.62, key = cols + ':' + L3.show.join();
  if (T.w !== w || T.h !== h) { T.w = w; T.h = h; T.r.setSize(w, h, false); T.cam.aspect = w / h; T.cam.updateProjectionMatrix(); }
  const half = Math.tan(12 * Math.PI / 180), z = Math.max((cols * sx + 8) / 2 / half / T.cam.aspect, (rows * sy + D * .25) / 2 / half);
  T.cam.position.set(0, 0, z); T.cam.lookAt(0, 0, 0);
  const pos = k => { const c = k % cols, r = Math.floor(k / cols), inRow = r === rows - 1 ? N - r * cols : cols; return [(c - (inRow - 1) / 2) * sx, ((rows - 1) / 2 - r) * sy - D * .06]; };
  if (L3.dirty || T.key !== key) {
    T.grp.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); }); T.grp.clear();
    L3.profs = L3.show.map(i => lensProfile(L3.sph, L3.dia, INDEX[i]));
    T.meshes = L3.profs.map((P, k) => lensMesh(P, INDEX[L3.show[k]])); T.shadows = L3.profs.map(() => makeShadow(THREE));
    T.grp.add(...T.shadows, ...T.meshes); L3.dirty = false; T.key = key; render3d.lab = 0;
  }
  L3.turn.step(t);
  T.meshes.forEach((m, k) => { const q = pos(k); m.quaternion.copy(L3.turn.q); m.position.set(q[0], q[1] + Math.sin(t / 1100 + k) * .8, 0); placeShadow(THREE, T.shadows[k], m, q[0], q[1] - D * .60, 0); });
  T.r.render(T.sc, T.cam);
  if (!render3d.lab || t - render3d.lab > 300) {
    render3d.lab = t;
    labels.innerHTML = L3.profs.map((P, k) => { const q = pos(k), v = new THREE.Vector3(q[0], q[1] + D * .56, 0).project(T.cam);
      const I = INDEX[L3.show[k]], th = L3.sph < 0 ? P.te : P.tc;
      return tag((v.x + 1) * 50, Math.max(4, (1 - v.y) / 2 * h - 44), `${I.n.toFixed(2)}<small>${fmt(th)} mm · ${fmt(P.weight)} g</small>`); }).join('');
  }
}

/* =====================================================================
   3. VISION SIMULATOR
   ===================================================================== */
const SIMS = [
  { id: 'prog', name: 'Progressive', sub: 'Conventional vs freeform', L: 'Conventional progressive', R: 'Nikoptic Freeform progressive', video: 'media/day.mp4?v=2',
    note: 'A progressive lens has a clear corridor from distance to reading. Freeform design widens the corridor and reading area and reduces side blur and "swim". Drag across the view to turn your head.' },
  { id: 'pol', name: 'Polarized', sub: 'Glare from water and road', L: 'Regular sun lens', R: 'Nikoptic Polarized', video: 'media/coast.mp4',
    note: 'Sunlight reflecting from water and wet roads is horizontally polarized. Polarized lenses block it, so you see through the glare with deeper colours.' },
  { id: 'night', name: 'Night driving', sub: 'Halos and ghost images', L: 'Lens without AR', R: 'Nikoptic AR night', video: 'media/night.mp4',
    note: 'Without anti-reflective coating, headlights and street lamps create halos and double "ghost" images inside the lens. AR coating removes these reflections.' },
  { id: 'photo', name: 'Photochromic', sub: 'Bright sun outdoors', L: 'Clear lens outdoors', R: 'Nikoptic Photochromic', video: 'media/coast.mp4',
    note: 'In strong sunlight a clear lens lets in harsh glare. Photochromic lenses darken outdoors for comfortable, high-contrast vision and clear again indoors.' },
];
const S = { id: 'prog', ox: .5, vids: {}, custom: {}, v: null, lastT: -1 };
function getVid(src) {
  if (S.vids[src]) return S.vids[src];
  const v = document.createElement('video'); v.muted = true; v.loop = true; v.playsInline = true; v.preload = 'auto'; v.src = src;
  return S.vids[src] = v;
}
function pauseSims() { Object.values(S.vids).forEach(v => v.pause()); }
function simTab() {
  const s = SIMS.find(x => x.id === S.id), src = S.custom[s.id] || s.video;
  pauseSims(); S.v = getVid(src); S.v.play().catch(() => { }); S.lastT = -1;
  panel.innerHTML = `<h4 style="margin-top:0">Scenario</h4><div class="opts">${SIMS.map(x => `<button class="opt ${x.id === S.id ? 'on' : ''}" data-s="${x.id}"><b>${x.name}</b><span>${x.sub}</span></button>`).join('')}</div>
    <p class="muted small" style="margin-top:14px">${s.note}</p>
    <div class="row"><label class="btn ghost file">Use another video<input type="file" id="simFile" accept="video/*"></label>${S.custom[s.id] ? '<button class="btn ghost" id="simReset">Default video</button>' : ''}</div>
    <p class="muted small">Footage: Pexels (free licence).</p>`;
  panel.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.s) { S.id = b.dataset.s; simTab(); }
    if (b.id === 'simReset') { delete S.custom[S.id]; simTab(); }
  };
  $('#simFile').onchange = e => { const f = e.target.files[0]; if (f) { S.custom[S.id] = URL.createObjectURL(f); simTab(); } };
  labels.innerHTML = tag(25, 16, esc(s.L)) + tag(75, 16, esc(s.R));
  loop(drawSim);
}
const cvS = $('#sSim'), gS = cvS.getContext('2d');
let sdr = null;
cvS.addEventListener('pointerdown', e => { sdr = { x: e.clientX, o: S.ox }; cvS.setPointerCapture(e.pointerId); });
cvS.addEventListener('pointermove', e => { if (sdr) S.ox = clamp(sdr.o - (e.clientX - sdr.x) / cvS.clientWidth, 0, 1); });
cvS.addEventListener('pointerup', () => sdr = null);

// Frame buffers: the current video frame and the derived layers each effect needs.
const FB = {};
function buf(k, w, h) { let c = FB[k]; if (!c) { c = FB[k] = document.createElement('canvas'); } if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } return c; }
function layer(k, src, filter) {
  const c = buf(k, src.width, src.height), g = c.getContext('2d');
  g.clearRect(0, 0, c.width, c.height);
  if (canFilter) { g.filter = filter; g.drawImage(src, 0, 0); g.filter = 'none'; }
  else if (filter.startsWith('blur')) { const px = parseFloat(filter.slice(5)), k2 = Math.max(2, px / 1.5); const t = buf(k + '_s', Math.round(src.width / k2), Math.round(src.height / k2)); t.getContext('2d').drawImage(src, 0, 0, t.width, t.height); g.drawImage(t, 0, 0, c.width, c.height); }
  else g.drawImage(src, 0, 0);
  return c;
}
function grab(v, id) {
  const w = Math.min(960, v.videoWidth), h = Math.round(v.videoHeight * w / v.videoWidth);
  const f = buf('f', w, h); f.getContext('2d').drawImage(v, 0, 0, w, h);
  if (id === 'prog') { layer('b1', f, 'blur(3px)'); layer('b2', f, 'blur(7px)'); }
  if (id === 'pol' || id === 'night') {
    const hl = layer('hl', f, id === 'night' ? 'brightness(.72) contrast(7) saturate(1.8)' : 'grayscale(1) brightness(.6) contrast(14)');
    layer('hlb', hl, id === 'night' ? 'blur(8px) brightness(3)' : 'blur(12px)'); if (id === 'night') layer('hlb2', hl, 'blur(28px) brightness(6)');
  }
}
function drawSim(t) {
  const sim = SIMS.find(x => x.id === S.id), v = S.v;
  const { w, h, d } = sizeCanvas(cvS), gap = 6 * d, pw = (w - gap) / 2;
  gS.setTransform(1, 0, 0, 1, 0, 0); gS.globalAlpha = 1; gS.globalCompositeOperation = 'source-over'; gS.fillStyle = '#120e26'; gS.fillRect(0, 0, w, h);
  if (!v || v.readyState < 2) { gS.fillStyle = '#fff'; gS.font = `${16 * d}px Manrope,sans-serif`; gS.textAlign = 'center'; gS.fillText('Loading video…', w / 2, h / 2); return; }
  if (v.paused) v.play().catch(() => { });
  if (v.currentTime !== S.lastT) { S.lastT = v.currentTime; grab(v, sim.id); }
  const F = FB.f;
  for (const side of [0, 1]) {
    const px = side * (pw + gap);
    gS.save(); gS.beginPath(); gS.rect(px, 0, pw, h); gS.clip();
    const s = Math.max(pw / (F.width * .7), h / F.height), vw = pw / s, vh = h / s;
    const sx = (F.width - vw) * S.ox, sy = (F.height - vh) / 2;
    const put = (img, dx = 0, dy = 0) => gS.drawImage(img, sx, sy, vw, vh, px + dx, dy, pw, h);
    if (sim.id === 'prog') {
      const ff = side === 1, cx = px + pw / 2;
      put(ff ? FB.b1 : FB.b2);
      const zone = (k) => {
        const cw = pw * (ff ? .2 : .1) * k, nw = pw * (ff ? .58 : .34) * k, top = h * (ff ? .52 : .46), y2 = h * .74;
        gS.beginPath(); gS.moveTo(px - 10, -10); gS.lineTo(px + pw + 10, -10); gS.lineTo(px + pw + 10, top - h * .06 * k);
        gS.bezierCurveTo(cx + pw * .3, top, cx + cw, top, cx + cw / 2, h * .6);
        gS.bezierCurveTo(cx + cw / 2, y2 - 20, cx + nw / 2, y2 - 10, cx + nw / 2, h * .82); gS.lineTo(cx + nw * .4, h + 10); gS.lineTo(cx - nw * .4, h + 10); gS.lineTo(cx - nw / 2, h * .82);
        gS.bezierCurveTo(cx - nw / 2, y2 - 10, cx - cw / 2, y2 - 20, cx - cw / 2, h * .6); gS.bezierCurveTo(cx - cw, top, cx - pw * .3, top, px - 10, top - h * .06 * k); gS.closePath();
      };
      if (!ff) { gS.globalAlpha = .35; put(FB.b2, -14 * d, 6 * d); put(FB.b2, 14 * d, 6 * d); gS.globalAlpha = 1; }   // "swim" double image at the sides
      gS.save(); zone(1.6); gS.clip(); put(FB.b1); gS.restore();
      gS.save(); zone(1); gS.clip(); put(F); gS.restore();
      gS.strokeStyle = 'rgba(255,255,255,.45)'; gS.lineWidth = 2 * d; gS.beginPath(); gS.ellipse(cx, h * .5, pw * .47, h * .47, 0, 0, 7); gS.stroke();
    } else if (sim.id === 'pol') {
      if (side && canFilter) gS.filter = 'saturate(1.4) contrast(1.15) brightness(.97)';
      put(F); gS.filter = 'none';
      gS.globalCompositeOperation = 'multiply'; gS.fillStyle = 'rgba(95,98,104,.5)'; gS.fillRect(px, 0, pw, h);
      if (!side) { gS.globalCompositeOperation = 'screen'; put(FB.hlb); put(FB.hlb); gS.globalAlpha = .7; put(FB.hl); gS.globalAlpha = 1; gS.globalCompositeOperation = 'source-over'; gS.fillStyle = 'rgba(255,255,255,.1)'; gS.fillRect(px, 0, pw, h); }
      gS.globalCompositeOperation = 'source-over';
    } else if (sim.id === 'night') {
      put(F);
      if (!side) {
        gS.globalCompositeOperation = 'screen'; put(FB.hlb); put(FB.hlb2); put(FB.hlb2);
        gS.globalAlpha = .55; put(FB.hl, 30 * d, -22 * d); put(FB.hlb, 30 * d, -22 * d); gS.globalAlpha = 1;   // ghost image
        gS.globalCompositeOperation = 'source-over'; gS.fillStyle = 'rgba(200,210,230,.06)'; gS.fillRect(px, 0, pw, h);
      } else if (canFilter) { gS.filter = 'contrast(1.08)'; put(F); gS.filter = 'none'; }
    } else if (sim.id === 'photo') {
      if (canFilter) gS.filter = side ? 'contrast(1.12) saturate(1.15)' : 'brightness(1.45) contrast(.8) saturate(.8)';
      put(F); gS.filter = 'none';
      if (side) { gS.globalCompositeOperation = 'multiply'; gS.fillStyle = 'rgba(150,120,95,.8)'; gS.fillRect(px, 0, pw, h); gS.globalCompositeOperation = 'source-over'; }
      else { const g2 = gS.createRadialGradient(px + pw * .72, 0, 0, px + pw * .72, 0, pw); g2.addColorStop(0, 'rgba(255,255,240,.6)'); g2.addColorStop(1, 'rgba(255,255,255,0)'); gS.fillStyle = g2; gS.fillRect(px, 0, pw, h); }
    }
    const vg = gS.createRadialGradient(px + pw / 2, h / 2, Math.min(pw, h) * .45, px + pw / 2, h / 2, Math.max(pw, h) * .75);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.5)'); gS.fillStyle = vg; gS.fillRect(px, 0, pw, h);
    gS.restore();
  }
}
new ResizeObserver(() => { if (active && tab === 'thick' && L3.mode === '2d' && L3.res) draw2d(...L3.res); }).observe($('#sStage'));
