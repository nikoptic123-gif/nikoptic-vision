// Order sheet: one A4 page in the brand's own colours, drawn once so that screen, print and PDF are identical.
import { $, state, esc, toast, loadImage, download } from './core.js';
import { face3d } from './face3d.js?v=12';
import { snapshot } from './frame3d.js?v=12';
import { show } from './wheel.js?v=12';

const BR = {
  EMAAR: { logo: 'img/emaar-w.png', a: '#c3242b', b: '#9c161c', ink: '#a5181f', soft: '#fbf1f1', line: '#ecd3d4' },
  RIVAL: { logo: 'img/rival.png', a: '#f5870f', b: '#e0600f', ink: '#c4500a', soft: '#fdf4ec', line: '#f1dcc8' } };
const W = 210, H = 297, PX = 1860, U = PX / W, INK = '#1c1a26', MUT = '#6d6a78', FONT = 'Manrope,Vazirmatn,Tahoma,sans-serif';
const C128 = '212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112'.split(' ');
export function barcode(t) { const v = [104, ...[...t].map(c => c.charCodeAt(0) - 32)]; v.push(v.reduce((a, q, i) => a + q * (i || 1), 0) % 103, 106); return v.map(q => C128[q]).join(''); }

export async function drawSheet(o, photo) {
  const b = BR[o.lens.brand] || BR.EMAAR, cv = document.createElement('canvas'); cv.width = PX; cv.height = Math.round(H * U); const g = cv.getContext('2d'); g.scale(U, U);
  try { await Promise.all(['500', '600', '700', '800'].map(w => document.fonts.load(`${w} 20px Manrope`))); } catch { }
  const T = (s, x, y, z, w = 500, c = INK, al = 'left', max) => { s = String(s ?? ''); g.font = `${w} ${z}px ${FONT}`; g.fillStyle = c; g.textAlign = al; g.textBaseline = 'alphabetic'; g.direction = 'ltr'; if (max) while (z > 2 && g.measureText(s).width > max) g.font = `${w} ${z -= .1}px ${FONT}`; g.fillText(s, x, y); return g.measureText(s).width; };
  const RR = (x, y, w, h, r) => { g.beginPath(); g.roundRect(x, y, w, h, r); }, line = (x, y, x2, y2, c = b.line, w = .25) => { g.beginPath(); g.moveTo(x, y); g.lineTo(x2, y2); g.strokeStyle = c; g.lineWidth = w; g.stroke(); };
  const order = o.id.slice(-6).toUpperCase(), f1 = (v, d = 1) => v == null || !isFinite(v) ? '–' : (+v).toFixed(d);
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H + 1);
  // head band
  const gr = g.createLinearGradient(0, 0, W, 0); gr.addColorStop(0, b.a); gr.addColorStop(1, b.b); g.fillStyle = gr; g.fillRect(0, 0, W, 27);
  g.save(); g.beginPath(); g.rect(0, 0, W, 27); g.clip(); g.strokeStyle = '#ffffff'; for (const [x, r, a] of [[158, 34, .10], [186, 34, .16]]) { g.globalAlpha = a; g.lineWidth = .5; g.beginPath(); g.arc(x, 20, r, 0, 7); g.stroke(); g.globalAlpha = a * .35; g.fillStyle = '#fff'; g.fill(); } g.restore();
  const logo = await loadImage(b.logo), lh = 11; g.drawImage(logo, 14, 8, lh * logo.width / logo.height, lh);
  T('Order sheet', W - 14, 13.4, 6.4, 700, '#fff', 'right'); T('by Nikoptic', W - 14, 19.4, 3.6, 500, '#fff', 'right');
  // customer
  T('Customer', 14, 36, 3.1, 600, MUT); T(o.customer.name || 'Walk-in customer', 14, 43.6, 6.6, 700, INK, 'left', 82); if (o.customer.phone) T(o.customer.phone, 14, 48.8, 3.7, 500, MUT);
  T('Order', 104, 36, 3.1, 600, MUT); T(order, 104, 43.6, 5.4, 700); T('Date', 130, 36, 3.1, 600, MUT); T(new Date(o.created).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }), 130, 43.4, 4.2, 600);
  { const s = barcode(order), n = [...s].reduce((a, c) => a + +c, 0), w = 36, m = w / n; let x = W - 14 - w; g.fillStyle = '#000'; [...s].forEach((c, i) => { if (i % 2 === 0) g.fillRect(x, 33, m * c, 11.5); x += m * c; }); T(order, W - 14 - w / 2, 48.4, 3.2, 600, INK, 'center'); }
  // pictures: the photo we took and the same photo in 3D
  const px = 14, pw = 66, ph = 71, y1 = 54, y2 = 129, cap = (t, x, y) => { g.font = `600 3px ${FONT}`; const w = g.measureText(t).width + 5; RR(x + 2.5, y + 2.5, w, 5.6, 2.8); g.fillStyle = '#fffffff0'; g.fill(); T(t, x + 5, y + 6.35, 3, 600, INK); };
  let has = false; const empty = (y, t) => { RR(px, y, pw, ph, 3); g.fillStyle = b.soft; g.fill(); T(t, px + pw / 2, y + ph / 2, 3.6, 500, MUT, 'center'); };
  if (photo?.url && photo.lm) {
    const im = await loadImage(photo.url), L = i => [photo.lm[i].x * photo.w, photo.lm[i].y * photo.h], a = L(10), c = L(152), fh = Math.hypot(a[0] - c[0], a[1] - c[1]), roll = Math.atan2(L(454)[1] - L(234)[1], L(454)[0] - L(234)[0]), k = ph / (fh * 1.72);
    g.save(); RR(px, y1, pw, ph, 3); g.clip(); g.fillStyle = '#e9e7ee'; g.fillRect(px, y1, pw, ph); g.translate(px + pw / 2, y1 + ph * .50); g.rotate(-roll); g.scale(k, k); g.translate(-(a[0] + c[0]) / 2, -(a[1] + c[1]) / 2 + fh * .10); g.drawImage(im, 0, 0, photo.w, photo.h); g.restore(); has = true;
    let d3 = null; try { d3 = await face3d(photo, Math.round(pw * U * 1.2), Math.round(ph * U * 1.2)); } catch (e) { console.error(e); }
    if (d3) { g.save(); RR(px, y2, pw, ph, 3); g.clip(); const bg = g.createRadialGradient(px + pw * .42, y2 + ph * .4, 4, px + pw * .5, y2 + ph * .5, pw * .85); bg.addColorStop(0, '#3a3846'); bg.addColorStop(1, '#14121c'); g.fillStyle = bg; g.fillRect(px, y2, pw, ph); g.drawImage(d3, px, y2, pw, ph); g.restore(); cap('3D scan', px, y2); } else empty(y2, 'No 3D view');
    cap('Photo', px, y1);
  } else { empty(y1, 'No customer photo'); empty(y2, 'No 3D view'); }
  // right column
  const x0 = 88, x9 = W - 14, cR = 146, cL = 176; let y = 58; const head = (t, y) => { T(t, x0, y, 4.2, 700, b.ink); };
  const F = [['sph', 'Sphere'], ['cyl', 'Cylinder'], ['ax', 'Axis'], ['add', 'Addition'], ['pd', 'Mono PD'], ['fit', 'Fitting height']];
  const cols = y => { T('Right (OD)', cR, y, 3.2, 600, MUT, 'center'); T('Left (OS)', cL, y, 3.2, 600, MUT, 'center'); }, row = (l, r, q, big) => { line(x0, y - 4.9, x9, y - 4.9); T(l, x0, y, 3.6, 500, MUT); T(r, cR, y, big ? 4.7 : 4, 700, INK, 'center', 28); T(q, cL, y, big ? 4.7 : 4, 700, INK, 'center', 28); y += 7.1; };
  head('Prescription', y); cols(y); y += 7.4; for (const [f, l] of F) { const v = k => { const q = o[k][f]; return q == null ? '–' : f === 'ax' ? q + '°' : ['sph', 'cyl', 'add'].includes(f) ? show(f, q) : f1(q) + ' mm'; }; if (f === 'add' && o.R.add == null && o.L.add == null) continue; row(l, v('R'), v('L'), ['sph', 'cyl', 'ax'].includes(f)); }
  y += 5; head('Lens', y); y += 7.4; for (const [l, v] of [['Design', `${o.lens.brand} ${o.lens.design}`], ['Type', o.lens.family.replace(o.lens.brand, '').trim().replace(/^./, c => c.toUpperCase())], ['Index', o.lens.index], ['Colour', o.lens.colour], ['Coating', o.lens.coating.replace(/ — /g, ' · ')]]) { line(x0, y - 4.9, x9, y - 4.9); T(l, x0, y, 3.6, 500, MUT); T(v, 116, y, 4, 700, INK, 'left', x9 - 116); y += 7.1; }
  // frame, thickness and true-size drawing
  let s = null; try { s = await snapshot(o, photo, 1100, 460); } catch (e) { console.error(e); }
  if (s) { const th = q => q.over ? 'Lenticular' : f1(Math.max(q.max, q.tc), 2) + ' mm'; y += 5; head('Finished lens', y); cols(y); y += 7.4; row('Thickest point', th(s.R), th(s.L)); row('Weight', s.R.over ? '–' : f1(s.R.g) + ' g', s.L.over ? '–' : f1(s.L.g) + ' g'); const t = y - 5.5, ih = Math.min(30, 202 - t), iw = ih * s.img.width / s.img.height; if (ih > 14) g.drawImage(s.img, x0 + (x9 - x0 - iw) / 2, t, iw, ih); }
  const by = 206; line(14, by, W - 14, by, b.ink, .5);
  if (s) {
    const rx = W / 2, top = by + 9, my = top + 33; T(s.demo ? 'Lens shape (sample frame, not scanned)' : s.sized ? 'Lens shape, actual size' : 'Lens shape (enter the lens width for actual size)', 14, by + 6.6, 4.2, 700, b.ink); if (s.sized && !s.demo) T('1:1 when printed at 100% on A4', W - 14, by + 6.6, 3.2, 500, MUT, 'right');
    const cy = Math.max(top + s.B / 2 + 7, my), Y = v => cy - v, dim = (xa, xb, yy, t) => { line(xa, yy, xb, yy, MUT, .22); for (const [x, d] of [[xa, 1], [xb, -1]]) { g.beginPath(); g.moveTo(x, yy); g.lineTo(x + d * 1.6, yy - .7); g.lineTo(x + d * 1.6, yy + .7); g.fillStyle = MUT; g.fill(); } g.font = `700 3.3px ${FONT}`; const w = g.measureText(t).width + 2; g.fillStyle = '#fff'; g.fillRect((xa + xb) / 2 - w / 2, yy - 2, w, 4); T(t, (xa + xb) / 2, yy + 1.15, 3.3, 700, INK, 'center'); };
    for (const k of ['R', 'L']) { let P = s[k].pts; for (let q = 0; q < 3; q++) P = P.map((p, i) => { const a = P[(i || P.length) - 1], c = P[(i + 1) % P.length]; return [p[0] * .5 + (a[0] + c[0]) * .25, p[1] * .5 + (a[1] + c[1]) * .25]; }); const xs = P.map(p => p[0]), ys = P.map(p => p[1]), l = Math.min(...xs), r = Math.max(...xs), t = Math.max(...ys), bo = Math.min(...ys), oc = s[k].oc;
      g.beginPath(); P.forEach(([x, q], i) => i ? g.lineTo(rx + x, Y(q)) : g.moveTo(rx + x, Y(q))); g.closePath(); g.fillStyle = b.soft; g.fill(); g.strokeStyle = b.ink; g.lineWidth = .55; g.stroke();
      const X = rx + oc[0], Z = Y(oc[1]); line(X - 4, Z, X + 4, Z, INK, .3); line(X, Z - 4, X, Z + 4, INK, .3); g.setLineDash([1, 1]); line(X, Z, X, Y(bo), MUT, .2); g.setLineDash([]);
      T(k === 'R' ? 'R' : 'L', k === 'R' ? rx + l + 7 : rx + r - 7, cy + 2.2, 6, 800, b.ink, 'center'); T(f1(o[k].fit ?? oc[1] - bo), X + 1.4, (Z + Y(bo)) / 2 + 1, 3.1, 600, INK);
      dim(rx + l, rx + r, Y(t) - 3.6, f1(s.A)); dim(Math.min(X, rx), Math.max(X, rx), Y(bo) + 4.6, f1(k === 'R' ? s.pdR : s.pdL)); }
    g.setLineDash([1.4, 1]); line(rx, Y(s.B / 2) - 2, rx, Y(-s.B / 2) + 8, b.ink, .25); g.setLineDash([]); T('DBL ' + f1(s.DBL), rx, Y(s.B / 2) - 3.2, 3.1, 600, INK, 'center');
    const hx = rx + s.A + s.DBL / 2 + 5; line(hx, Y(s.B / 2), hx, Y(-s.B / 2), MUT, .22); T(f1(s.B), hx + 1.6, cy + 1.1, 3.3, 700);
  }
  T(`Frame: ${o.frame.type || '–'}${o.note ? '   Note: ' + o.note : ''}`, 14, 290.5, 3.2, 500, MUT, 'left', 150); T('nikoptic.com', W - 14, 290.5, 3.2, 600, b.ink, 'right');
  return { cv, photo: has, shape: s && !s.demo };
}

// a PDF with one A4 page, made here so it works on phones and offline
export function pdf(jpg, w, h) {
  const bin = atob(jpg.split(',')[1]), im = Uint8Array.from(bin, c => c.charCodeAt(0)), enc = new TextEncoder(), out = [], off = []; let n = 0; const put = x => { const u = typeof x === 'string' ? enc.encode(x) : x; out.push(u); n += u.length; }, obj = (i, s, st) => { off[i] = n; put(`${i} 0 obj\n${s}\n`); if (st) { put('stream\n'); put(st); put('\nendstream\n'); } put('endobj\n'); };
  const c = 'q 595.276 0 0 841.89 0 0 cm /I Do Q'; put('%PDF-1.4\n'); obj(1, '<</Type/Catalog/Pages 2 0 R>>'); obj(2, '<</Type/Pages/Kids[3 0 R]/Count 1>>'); obj(3, '<</Type/Page/Parent 2 0 R/MediaBox[0 0 595.276 841.89]/Resources<</XObject<</I 4 0 R>>>>/Contents 5 0 R>>'); obj(4, `<</Type/XObject/Subtype/Image/Width ${w}/Height ${h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${im.length}>>`, im); obj(5, `<</Length ${c.length}>>`, c);
  const x = n; put(`xref\n0 6\n0000000000 65535 f \n${[1, 2, 3, 4, 5].map(i => String(off[i]).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<</Size 6/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`); return new Blob(out, { type: 'application/pdf' });
}
/** Show a finished sheet (jpeg data URL) with print, PDF and share. */
export function openSheet(jpg, o, title = 'Order sheet') {
  const name = `${o.lens.brand}-order-${o.id.slice(-6).toUpperCase()}.pdf`, file = () => new File([pdf(jpg, PX, Math.round(H * U))], name, { type: 'application/pdf' }); let sh = false; try { sh = !!navigator.canShare?.({ files: [new File(['x'], 'x.pdf', { type: 'application/pdf' })] }); } catch { }
  $('#reportBody').innerHTML = `<div class="shead noprint"><h2>${esc(title)}</h2><button class="wx" id="shX" aria-label="Close">×</button></div><img class="osheet" src="${jpg}" alt="Order sheet ${esc(o.id.slice(-6).toUpperCase())}"><div class="row noprint sbar"><button class="btn" id="shD">Download PDF</button>${sh ? '<button class="btn ghost" id="shS">Share</button>' : ''}<button class="btn ghost" id="shP">Print</button></div>`;
  const r = $('#report'); r.hidden = false; r.classList.add('a4'); r.scrollTop = 0; $('#reportBody').scrollTop = 0; const st = document.createElement('style'); st.textContent = '@page{size:A4;margin:0}'; document.head.append(st);
  $('#shX').onclick = () => { r.hidden = true; r.classList.remove('a4'); st.remove(); }; $('#shD').onclick = () => download(name, file()); $('#shP').onclick = () => window.print(); if (sh) $('#shS').onclick = () => navigator.share({ files: [file()], title: name }).catch(e => { if (e.name !== 'AbortError') toast('Sharing did not work. Download the PDF instead.'); });
}
