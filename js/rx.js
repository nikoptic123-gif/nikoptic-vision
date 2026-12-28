// Order: prescription photo + voice + form, joined with the measurement and sent to Nikoptic.
import { $, $$, state, camera, camError, videoToCanvas, fileToCanvas, esc, fmt, toast, on, emit, dialog, saveToCustomer, askCustomer, uid } from './core.js';
import { scanFx } from './scanfx.js?v=23';
import { openWheel, show as rxShow } from './wheel.js?v=23';
import * as fa from './voice.js?v=23';
import { parseSpeech, parsePrinted } from './rxparse.js?v=23';
import { drawSheet, openSheet } from './sheet.js?v=23';
import { usePhoto } from './studio.js?v=23';
import { STOCK, stockOf, fits } from './stockdata.js?v=25';
import { PROD, COAT, options, listed, MORE, MOREF } from './rxdata.js?v=23';
import { ORDER_API } from './config.js?v=23';

const F = [['sph', 'SPH', .25], ['cyl', 'CYL', .25], ['ax', 'AX', 1], ['add', 'ADD', .25], ['pd', 'PD', .5], ['dia', 'DIA', 1], ['base', 'BASE', .5], ['fit', 'FIT', .5]];
const root = $('#oForm'), stage = $('#oStage'), img = $('#oImg');
let O = null, photo = null, view = { z: 1, x: 0, y: 0, rot: 0 }, rec = null, touched = {};
const blank = () => ({ id: uid(), R: {}, L: {}, frame: {}, lens: { design: 'EMAAR single vision|Version', index: '1.60', coating: 'NANO', photo: 'White' }, more: {}, note: '', ok: false });

export function useStock(id) { O ||= blank(); const s = STOCK.find(q => q.id === id); if (s) O.lens.design = `${s.b} stock|${id}`; }
export function enter() { O ||= blank(); pull(); render(); }
export function leave() { stopVoice(); }
let cid = null;
on('customer', () => { const id = state.customer?.id || null; if (id === cid) return; cid = id; O = null; photo = null; touched = {}; if ($('#v-order').classList.contains('on')) enter(); setPhoto(null); });
function pull() { // take what was already measured or typed elsewhere
  const x = state.rx; if (x) for (const k of ['R', 'L']) for (const f of ['sph', 'cyl', 'ax', 'add']) if (x[k]?.[f] != null) O[k][f] = x[k][f];
  const m = state.measurement; if (m) { const r = v => Math.round(v * 10) / 10, set = (o, f, v) => { if (o[f] == null || o['_' + f]) { o[f] = v; o['_' + f] = 1; } };
    set(O.R, 'pd', r(m.pdR)); set(O.L, 'pd', r(m.pdL)); set(O.R, 'fit', r(m.hR)); set(O.L, 'fit', r(m.hL)); set(O.R, 'dia', Math.ceil(m.mbsR / 5) * 5); set(O.L, 'dia', Math.ceil(m.mbsL / 5) * 5);
    set(O.frame, 'hbox', r(m.A)); set(O.frame, 'vbox', r(m.B)); set(O.frame, 'dbl', r(m.DBL)); set(O.frame, 'ed', r(m.ED)); }
}
function push() { state.rx ||= { R: {}, L: {} }; for (const k of ['R', 'L']) for (const f of ['sph', 'cyl', 'ax', 'add', 'pd']) { if (f === 'pd') state.rx['pd' + k] = O[k].pd ?? null; else state.rx[k][f] = O[k][f] ?? null; } emit('rx'); }

/* ---------- form ---------- */
function fitLens() { const o = options(O.lens.design), I = Object.keys(o); if (!I.includes(O.lens.index)) O.lens.index = I.includes('1.60') ? '1.60' : I[0]; if (!o[O.lens.index].includes(O.lens.photo)) O.lens.photo = o[O.lens.index][0]; if (!COAT.includes(O.lens.coating)) O.lens.coating = 'NANO'; O.more ||= {}; return o; }
let moreOpen = false;
function render() { const opt = fitLens();
  const cell = (k, [f, , st]) => { const v = O[k][f]; return `<td><button type="button" class="rxv ${touched[k + f] || ''}" data-e="${k}" data-f="${f}" aria-label="${k} ${f}">${rxShow(f, v)}</button></td>`; };
  const stk = stockOf(O.lens.design), fr = [['hbox', 'H BOX'], ['vbox', 'V BOX'], ['dbl', 'DBL'], ['ed', 'ED']];
  root.innerHTML = `<div class="otools"><button class="btn" id="oMic"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0013 0M12 18v3"/></svg><span>Say the prescription</span></button><div class="seg" id="oLang"><button data-l="fa-IR" class="${lang === 'fa-IR' ? 'on' : ''}">فارسی</button><button data-l="en-US" class="${lang === 'en-US' ? 'on' : ''}">EN</button></div></div>
  <div id="oHeard" class="heard" hidden></div>
  <div class="otw"><table class="ot"><thead><tr><th></th>${F.map(f => `<th>${f[1]}</th>`).join('')}</tr></thead><tbody>${['R', 'L'].map(k => `<tr><th>${k}</th>${F.map(f => cell(k, f)).join('')}</tr>`).join('')}</tbody></table></div>
  <div id="oWarn"></div>
  <div class="ofr">${fr.map(([f, l]) => `<label class="fld">${l}<input inputmode="decimal" data-fr="${f}" value="${O.frame[f] ?? ''}"></label>`).join('')}<label class="fld">Frame type<select data-fr="type">${['Full rim', 'Half rim', 'Rimless', 'Metal', 'Acetate'].map(t => `<option ${O.frame.type === t ? 'selected' : ''}>${t}</option>`).join('')}</select></label></div>
  <h4>Lens</h4><div class="ole"><label class="fld">Design<select data-le="design">${Object.entries(PROD).map(([g, a]) => `<optgroup label="${g}">${a.map(d => `<option value="${g}|${d}" ${O.lens.design === g + '|' + d ? 'selected' : ''}>${g.split(' ')[0]} ${d}</option>`).join('')}</optgroup>`).join('')}${['EMAAR', 'RIVAL'].map(b => `<optgroup label="${b} stock">${STOCK.filter(q => q.b === b).map(q => `<option value="${b} stock|${q.id}" ${O.lens.design === `${b} stock|${q.id}` ? 'selected' : ''}>${b} stock ${q.i} ${q.n.replace(/ 1\.6\d$/, '')}</option>`).join('')}</optgroup>`).join('')}</select></label>${stk ? `<p class="ostk"><img src="img/stock/${stk.id}.webp" alt=""><span><b>${stk.b} ${esc(stk.n)}</b>Index ${stk.i}, ${stk.col.toLowerCase()}${stk.s && stk.s !== stk.col ? ', ' + esc(stk.s) : ''}. Ready-made stock lens.</span></p>` : `
    <label class="fld">Index<select data-le="index">${Object.keys(opt).map(i => `<option ${O.lens.index === i ? 'selected' : ''}>${i}</option>`).join('')}</select></label>
    <label class="fld">Material<select data-le="photo">${opt[O.lens.index].map(i => `<option ${O.lens.photo === i ? 'selected' : ''}>${i}</option>`).join('')}</select></label>
    <label class="fld">Coating<select data-le="coating">${COAT.map(i => `<option ${O.lens.coating === i ? 'selected' : ''}>${i}</option>`).join('')}</select></label>${listed(O.lens.design) ? '' : '<p class="muted small" style="grid-column:1/-1;margin:0">This design has no index list on the website yet. Please check with Nikoptic.</p>'}`}</div>
  ${stk ? '' : `<details class="omore" ${moreOpen ? 'open' : ''}><summary>More Rx details</summary><div class="omg">${['R', 'L'].map(k => MORE.map(([f, l, a]) => mf(k + '.' + f, k + ' ' + l, Array.isArray(a) ? a : null)).join('')).join('')}${MOREF.map(([f, l, a]) => mf(f, l, a)).join('')}</div></details>`}
  <label class="fld">Notes<input type="text" id="oNote" value="${esc(O.note)}"></label>
  <div class="ophoto">${state.photo ? `<img src="${state.photo.url}" alt="Customer photo"><span><b>Customer photo</b>Used on the order sheet, also in 3D.</span>` : '<span><b>Customer photo</b>Needed for the order sheet: the photo and its 3D view.</span>'}<div class="row"><button class="btn ghost" id="oFace">${state.photo ? 'Retake' : 'Take photo'}</button><label class="btn ghost file">Upload<input type="file" id="oFaceF" accept="image/*"></label></div></div>
  <label class="chk"><input type="checkbox" id="oOk" ${O.ok ? 'checked' : ''}> I compared these numbers with the original prescription.</label>
  <div class="row"><button class="btn" id="oSend">Send order to Nikoptic</button><button class="btn ghost" id="oSave">Save to customer</button><button class="btn ghost" id="oPrint">Order sheet</button><button class="btn ghost" id="oClear">Clear</button></div>`;
  warn();
}
const mf = (k, l, a) => a ? `<label class="fld">${l}<select data-mo="${k}">${a.map(v => `<option value="${v}" ${(O.more[k] ?? a[0]) === v ? 'selected' : ''}>${v || '–'}</option>`).join('')}</select></label>` : `<label class="fld">${l}<input inputmode="decimal" data-mo="${k}" value="${esc(String(O.more[k] ?? ''))}"></label>`;
root.addEventListener('toggle', e => { if (e.target.classList?.contains('omore')) moreOpen = e.target.open; }, true);
root.addEventListener('input', e => { const i = e.target, d = i.dataset, num = () => { const s = i.value.replace(/[۰-۹]/g, c => '۰۱۲۳۴۵۶۷۸۹'.indexOf(c)).replace(/[٫,/]/g, '.').replace(/[−–]/g, '-').trim(); const v = parseFloat(s); return isNaN(v) ? null : v; };
  if (d.fr) O.frame[d.fr] = d.fr === 'type' ? i.value : num(); else if (d.le) { O.lens[d.le] = i.value; if (d.le === 'design' || d.le === 'index') { render(); $(`[data-le=${d.le}]`, root).focus(); } } else if (d.mo) { O.more[d.mo] = i.tagName === 'SELECT' ? i.value : num();} else if (i.id === 'oNote') O.note = i.value; });
function setVal(k, f, v) { O[k][f] = v; delete O[k]['_' + f]; delete touched[k + f]; const b = $(`.rxv[data-e=${k}][data-f=${f}]`, root); if (b) { b.textContent = rxShow(f, v); b.classList.remove('new'); } unok(); push(); warn(); }
const wheel = (b, key) => { const f = b.dataset.f, rx = ['sph', 'cyl', 'ax', 'add']; openWheel({ cols: rx.includes(f) ? rx : [f], eye: b.dataset.e, focus: f, from: b, key, get: (k, q) => O[k][q], set: setVal }); };
root.addEventListener('keydown', e => { const b = e.target.closest?.('.rxv'); if (b && /^[0-9+\-]$/.test(e.key)) { e.preventDefault(); wheel(b, e.key); } });
root.addEventListener('change', async e => { if (e.target.id === 'oOk') O.ok = e.target.checked; if (e.target.id === 'oFaceF') { const f = e.target.files[0]; e.target.value = ''; if (f) facePhoto(await fileToCanvas(f)); } });
on('photo', () => { if ($('#v-order').classList.contains('on')) render(); });
async function facePhoto(c) { if (!await usePhoto(c, stage)) return toast('No face was found in that photo.'); emit('photo', state.photo); }
async function faceSnap() { const v = document.createElement('video'); v.muted = true; v.playsInline = true; try { await camera.attach(v); } catch (e) { return toast(camError(e)); }
  const close = dialog(`<h3>Customer photo</h3><div id="ofB" style="aspect-ratio:4/3;background:#000;border-radius:12px;overflow:hidden"></div><p class="muted">Customer wears the frame and looks straight at the camera.</p><div class="row"><button class="btn" id="ofG">Capture</button><button class="btn ghost" id="ofN">Cancel</button></div>`, el => { v.style.cssText = 'width:100%;height:100%;object-fit:cover;transform:scaleX(-1)'; el.querySelector('#ofB').append(v); el.querySelector('#ofN').onclick = () => { close(); camera.stop(); }; el.querySelector('#ofG').onclick = () => { const c = videoToCanvas(v, 1600); close(); camera.stop(); facePhoto(c); }; }); }
root.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.f) return wheel(b); if (b.dataset.l) { lang = b.dataset.l; try { localStorage.setItem('nik.vlang', lang); } catch { } stopVoice(); render(); } ({ oMic: voice, oSend: send, oSave: save, oPrint: sheet, oFace: faceSnap, oClear: () => { O = blank(); touched = {}; state.rx = null; setPhoto(null); render(); } })[b.id]?.(); });
function unok() { O.ok = false; const c = $('#oOk'); if (c) c.checked = false; }
function problems(hard) { const w = [], soft = t => hard || w.push(t); for (const k of ['R', 'L']) { const e = O[k], n = k === 'R' ? 'Right' : 'Left'; if (e.sph == null) w.push(`${n}: SPH is empty.`); if (e.cyl && !e.ax) w.push(`${n}: CYL needs an axis.`); if (e.ax != null && (e.ax < 1 || e.ax > 180)) w.push(`${n}: axis must be 1–180.`); for (const f of ['sph', 'cyl', 'add']) if (e[f] != null && Math.abs(e[f] * 4 - Math.round(e[f] * 4)) > .001) w.push(`${n}: ${f.toUpperCase()} is not a 0.25 step.`); if (e.sph != null && Math.abs(e.sph) > 30 || e.cyl != null && Math.abs(e.cyl) > 8) soft(`${n}: very high power, please check.`); if (e.pd == null) w.push(`${n}: PD is empty.`); else if (e.pd < 22 || e.pd > 40) w.push(`${n}: mono PD ${e.pd} looks wrong.`); }
  if (/progressive|bifocal/.test(O.lens.design)) for (const k of ['R', 'L']) { if (!O[k].add) w.push(`${k}: ADD is needed for this design.`); if (!O[k].fit) w.push(`${k}: fitting height is needed for this design.`); }
  { const s = stockOf(O.lens.design); if (s) for (const k of ['R', 'L']) { const f = fits(s, O[k]), n = k === 'R' ? 'Right' : 'Left'; if (f === 'no') w.push(`${n}: this power is outside the stock range of ${s.b} ${s.n}.`); else if (f === 'ask') soft(`${n}: ask Nikoptic if this cylinder is in stock.`); } }
  if (O.R.sph && O.L.sph && O.R.sph * O.L.sph < 0) soft('One eye is plus and the other minus. Please check the signs.'); return w; }
function warn() { const e = $('#oWarn'), w = problems(); if (e) e.innerHTML = Object.keys(O.R).length + Object.keys(O.L).length && w.length ? `<ul class="owarn">${w.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''; }
function apply(r, src) { let n = 0; for (const k of ['R', 'L']) for (const f of ['sph', 'cyl', 'ax', 'add', 'pd', 'fit']) if (r[k][f] != null) { O[k][f] = r[k][f]; delete O[k]['_' + f]; touched[k + f] = 'new'; n++; }
  if (r.pd) { for (const k of ['R', 'L']) { O[k].pd = r.pd / 2; delete O[k]._pd; touched[k + 'pd'] = 'new'; } n++; } if (n) { const q = $(".onote", root); unok(); push(); render(); if (q) root.prepend(q); } else if (src) toast(src); return n; }

/* ---------- voice ---------- */
let lang = 'fa-IR'; try { lang = localStorage.getItem('nik.vlang') || lang; } catch { }
function voiceFa() { // Persian runs on the device, so it works on iPhone and without Google
  const base = JSON.stringify([O.R, O.L]); let heard = '';
  rec = fa.listen({ text: t => { heard = t; [O.R, O.L] = JSON.parse(base); apply(parseSpeech(t)); micUI(t); },
    progress: p => { loadP = p < 1 ? p : null; micUI(heard); }, level: v => { const b = $('#oMic'); if (b) b.style.setProperty('--lv', Math.min(1, v * 9).toFixed(2)); },
    error: e => { console.error(e); toast(/NotAllowed|Permission/i.test(e.name + e.message) ? 'Allow the microphone in the browser.' : /NotFound/i.test(e.name) ? 'No microphone was found.' : 'Voice could not start. Check the internet connection and try again.'); },
    end: () => { rec = null; loadP = null; if (heard.trim()) { [O.R, O.L] = JSON.parse(base); if (!apply(parseSpeech(heard))) toast('No prescription numbers were heard. Please try again.'); } micUI(); if (heard.trim()) { const h = $('#oHeard'); h.hidden = false; h.dir = 'auto'; h.textContent = heard; } } }); micUI('');
}
let loadP = null;
function voice() {
  if (rec) return stopVoice(); if (lang === 'fa-IR') return voiceFa(); const SR = window.SpeechRecognition || window.webkitSpeechRecognition; if (!SR) return toast('Voice input works in Chrome or Edge. Please type the numbers.');
  const base = JSON.stringify([O.R, O.L]); let done = ''; rec = new SR(); rec.lang = lang; rec.continuous = true; rec.interimResults = true;
  rec.onresult = e => { let live = ''; done = ''; for (const r of e.results) r.isFinal ? done += r[0].transcript + ' ' : live += r[0].transcript; [O.R, O.L] = JSON.parse(base); apply(parseSpeech(done + live)); micUI(done + live); };
  rec.onerror = e => { const m = { 'not-allowed': 'Allow the microphone in the browser.', network: 'The browser\'s speech service is not reachable from this connection. Please type the numbers.', 'no-speech': 'Nothing was heard. Try again closer to the microphone.', 'language-not-supported': 'This language is not supported by the browser.' }[e.error]; if (m) toast(m); };
  rec.onend = () => { rec = null; micUI(); }; try { rec.start(); micUI(''); } catch { rec = null; }
}
function stopVoice() { rec?.stop(); }
function micUI(t) { const b = $('#oMic'), h = $('#oHeard'); if (!b) return; b.classList.toggle('rec', !!rec); $('span', b).textContent = rec ? 'Listening… tap to stop' : 'Say the prescription'; if (rec) { h.hidden = false; h.dir = 'auto'; h.innerHTML = (loadP != null ? `<b class="ld">Preparing Persian voice, only the first time: ${Math.round(loadP * 100)}%. You can already speak.</b>` : '') + (t ? esc(t) : (lang === 'fa-IR' ? '<i dir="rtl">مثلاً: راست، اسفر منفی دو و نیم، سیلندر منفی نیم، محور ۸۵، چپ …، پی‌دی ۶۲</i>' : '<i>e.g. right sphere minus two fifty, cylinder minus half, axis 85, left …, PD 62</i>')); } else if (t === undefined && h && !h.textContent) h.hidden = true; }

/* ---------- prescription photo ---------- */
function setPhoto(url) { photo = url; view = { z: 1, x: 0, y: 0, rot: 0 }; $('#oEmpty').hidden = !!url; $('#oBar').hidden = !url; img.hidden = !url; if (url) img.src = url; else img.removeAttribute('src'); place(); }
function place() { img.style.transform = `translate(${view.x}px,${view.y}px) scale(${view.z}) rotate(${view.rot}deg)`; }
const toUrl = c => { const k = Math.min(1, 1500 / Math.max(c.width, c.height)), o = document.createElement('canvas'); o.width = c.width * k; o.height = c.height * k; o.getContext('2d').drawImage(c, 0, 0, o.width, o.height); return o.toDataURL('image/jpeg', .85); };
$('#oFile').onchange = $('#oFile2').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (f) { setPhoto(toUrl(await fileToCanvas(f, 2200))); read(true); } };
$('#oSnap').onclick = async () => { const v = document.createElement('video'); v.muted = true; v.playsInline = true; try { await camera.attach(v); } catch (e) { return toast(camError(e)); }
  const close = dialog(`<h3>Photograph the prescription</h3><div id="osB" style="aspect-ratio:4/3;background:#000;border-radius:12px;overflow:hidden"></div><div class="row"><button class="btn" id="osG">Capture</button><button class="btn ghost" id="osN">Cancel</button></div>`, el => { v.style.cssText = 'width:100%;height:100%;object-fit:contain'; el.querySelector('#osB').append(v); el.querySelector('#osN').onclick = () => { close(); camera.stop(); }; el.querySelector('#osG').onclick = () => { const c = videoToCanvas(v, 1920); close(); camera.stop(); setPhoto(toUrl(c)); read(true); }; }); };
let dg = null; const pts = new Map();
stage.addEventListener('pointerdown', e => { if (!photo || e.target.closest('button,label')) return; pts.set(e.pointerId, [e.clientX, e.clientY]); stage.setPointerCapture(e.pointerId); dg = null; });
stage.addEventListener('pointermove', e => { if (!pts.has(e.pointerId)) return; const p = pts.get(e.pointerId); if (pts.size === 1) { view.x += e.clientX - p[0]; view.y += e.clientY - p[1]; } pts.set(e.pointerId, [e.clientX, e.clientY]); if (pts.size === 2) { const [a, b] = [...pts.values()], D = Math.hypot(a[0] - b[0], a[1] - b[1]); if (dg) view.z = Math.min(8, Math.max(.6, view.z * D / dg)); dg = D; } place(); });
const pu = e => { pts.delete(e.pointerId); dg = null; }; stage.addEventListener('pointerup', pu); stage.addEventListener('pointercancel', pu);
stage.addEventListener('wheel', e => { if (!photo) return; e.preventDefault(); view.z = Math.min(8, Math.max(.6, view.z * (e.deltaY < 0 ? 1.15 : 1 / 1.15))); place(); }, { passive: false });
$('#oIn').onclick = () => { view.z = Math.min(8, view.z * 1.3); place(); }; $('#oOut').onclick = () => { view.z = Math.max(.6, view.z / 1.3); place(); }; $('#oRot').onclick = () => { view.rot = (view.rot + 90) % 360; place(); };
$('#oRead').onclick = () => read(false);
let reading = false, ocr = null;
const engine = () => ocr ||= (async () => { const T = await import('../lib/ocr/tesseract.esm.min.js'), at = p => new URL('../lib/ocr/' + p, import.meta.url).href, w = await (T.createWorker || T.default.createWorker)('eng', 1, { workerPath: at('worker.min.js'), corePath: at('core.js'), langPath: at('').replace(/\/$/, ''), workerBlobURL: false }); await w.setParameters({ preserve_interword_spaces: '1' }); return w; })().catch(e => { ocr = null; throw e; });
function ink(c) { // shadows out, ink black: each pixel against the average around it (works in every browser, unlike canvas filters)
  const w = c.width, h = c.height, g = c.getContext('2d', { willReadFrequently: true }), im = g.getImageData(0, 0, w, h), d = im.data, I = new Float64Array((w + 1) * (h + 1)), R = Math.round(w / 40);
  for (let y = 0; y < h; y++) { let s = 0; for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; s += d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11; I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + s; } }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const a = Math.max(0, x - R), b = Math.min(w, x + R), e = Math.max(0, y - R), f = Math.min(h, y + R), m = (I[f * (w + 1) + b] - I[e * (w + 1) + b] - I[f * (w + 1) + a] + I[e * (w + 1) + a]) / ((b - a) * (f - e)), i = (y * w + x) * 4, v = d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11, q = Math.max(0, Math.min(255, 255 - (m * .96 - v) * 6)); d[i] = d[i + 1] = d[i + 2] = q; }
  g.putImageData(im, 0, 0); return c; }
async function read(auto) {
  if (reading || !photo) return; reading = true; const b = $('#oRead'), mine = photo; b.disabled = true; b.textContent = 'Reading…'; let res = null, err = null;
  try { const im = new Image(); im.src = photo; await im.decode(); const c = document.createElement('canvas'), sw = view.rot % 180, k = Math.max(1, 1800 / Math.max(im.width, im.height)); c.width = (sw ? im.height : im.width) * k; c.height = (sw ? im.width : im.height) * k; const g = c.getContext('2d'); g.translate(c.width / 2, c.height / 2); g.rotate(view.rot * Math.PI / 180); g.scale(k, k); g.drawImage(im, -im.width / 2, -im.height / 2);
    const show = document.createElement('canvas'); show.width = c.width; show.height = c.height; show.getContext('2d').drawImage(c, 0, 0);
    await scanFx(stage, show, async () => { const w = await engine(); ink(c); for (const psm of ['6', '4', '11']) { await w.setParameters({ tessedit_pageseg_mode: psm }); const { data } = await w.recognize(c), r = parsePrinted(data.text, sure(data)); (window.__ocr ||= []).push([psm, data.confidence, data.text]); const n = score(r); if (n > (res ? score(res) : 0)) res = r; if (n >= 4) break; } }, { title: 'Reading the prescription…', doc: true });
  } catch (e) { console.error(e); err = e; }
  reading = false; b.disabled = false; b.textContent = 'Read printed text'; if (mine !== photo) return;
  if (res && score(res) >= 2) { apply(res); note('ok', 'Read from the photo. Please compare every number with the prescription.'); }
  else note('hand', err ? 'The text reader could not start. Please say or type the numbers.' : 'The numbers could not be read. Handwriting is not read automatically yet. Tap “Say the prescription” and read it aloud, or type the numbers.');
}
const score = r => ['R', 'L'].reduce((n, k) => n + ['sph', 'cyl', 'ax'].filter(f => r[k][f] != null).length, 0);
const sure = d => { const L = (d.blocks || []).flatMap(b => b.paragraphs.flatMap(p => p.lines)); return t => { const l = (d.lines || L).find(x => x.text.trim() === t.trim()); return l ? l.confidence : d.confidence; }; };
function note(c, t) { root.querySelector('.onote')?.remove(); const e = document.createElement('p'); e.className = 'onote ' + c; e.textContent = t; e.setAttribute('role', 'status'); root.prepend(e); }

/* ---------- save, print, send ---------- */
const clean = o => Object.fromEntries(Object.entries(o).filter(([k, v]) => k[0] !== '_' && v != null && v !== ''));
function build() { const s = stockOf(O.lens.design), [g, d] = O.lens.design.split('|'); return { id: O.id, created: O.created ||= new Date().toISOString(), status: O.status || 'draft', customer: { name: state.customer?.name || '', phone: state.customer?.phone || '' }, R: clean(O.R), L: clean(O.L), frame: { type: 'Full rim', ...clean(O.frame) }, lens: s ? { brand: s.b, family: g, design: s.n, index: s.i, colour: s.col + (s.s && s.s !== s.col ? ', ' + s.s : ''), coating: s.coat || 'Factory coating', stock: s.id } : { brand: g.split(' ')[0], family: g, design: d, index: O.lens.index, colour: O.lens.photo, coating: O.lens.coating }, more: s ? {} : clean(Object.fromEntries(Object.entries(O.more).filter(([k, v]) => v !== 'auto'))), note: O.note }; }
async function save(quiet) { const o = build(), old = state.customer?.sessions?.flatMap(q => q.orders || []).find(q => q.id === o.id); if (old?.sheet) o.sheet = old.sheet; if (!await saveToCustomer({ rx: { R: o.R, L: o.L }, rxPhoto: photo, order: o })) return false; if (quiet !== true) toast('Saved to ' + state.customer.name); return o; }
async function send() { const w = problems(true); if (w.length) return toast(w[0]); if (!O.ok) return toast('First confirm that you compared the numbers with the prescription.'); if (!state.customer && !await keep(askCustomer)) return;
  O.status = 'ready'; if (!await save(true)) return; let t = 'Order saved';
  if (ORDER_API) try { const r = await fetch(ORDER_API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...build(), photo }) }); if (!r.ok) throw new Error(r.status); O.status = 'sent'; await save(true); t = 'Order sent to Nikoptic'; } catch (e) { toast('Not sent. The order is saved, please try again.'); }
  await sheet(null, t); }
async function keep(fn) { const k = O, p = photo, t = touched, m = state.measurement, x = state.rx, ph = state.photo, c = await fn(); if (c) { O = k; touched = t; state.measurement = m; state.rx = x; state.photo = ph; setPhoto(p); render(); } return c; }
let busy = false;
async function sheet(_, title) { // the A4 page that goes out with every order
  if (busy) return; const h = problems(true); if (!title && h.length) return toast(h[0]); busy = true; const b = $('#oPrint'); if (b) { b.disabled = true; b.textContent = 'Preparing…'; }
  try { const o = build(), r = await drawSheet(o, state.photo), jpg = r.cv.toDataURL('image/jpeg', .9); if (title && state.customer) await saveToCustomer({ order: { ...o, sheet: jpg } }); openSheet(jpg, o, title || 'Order sheet'); if (!r.photo) toast('Add a customer photo to fill the picture side of the sheet.'); }
  catch (e) { console.error(e); toast('The order sheet could not be prepared. Please try again.'); } finally { busy = false; const q = $('#oPrint'); if (q) { q.disabled = false; q.textContent = 'Order sheet'; } } }
