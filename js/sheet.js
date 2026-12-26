// Order sheet: one A4 page in the brand's own colours, drawn once so that screen, print and PDF are identical.
import { $, state, esc, toast, loadImage, download } from './core.js';
import { face3d } from './face3d.js?v=14';
import { snapshot } from './frame3d.js?v=14';
import { show } from './wheel.js?v=14';

const BR = { EMAAR: { logo: 'img/emaar-w.png', a: '#b31d23' }, RIVAL: { logo: 'img/rival.png', a: '#ea6a10' } };
const W = 210, H = 297, PX = 1860, U = PX / W, INK = '#17161d', MUT = '#74727d', HAIR = '#e2e1e6', FONT = 'Manrope,Vazirmatn,Tahoma,sans-serif';
const C128 = '212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112'.split(' ');
export function barcode(t) { const v = [104, ...[...t].map(c => c.charCodeAt(0) - 32)]; v.push(v.reduce((a, q, i) => a + q * (i || 1), 0) % 103, 106); return v.map(q => C128[q]).join(''); }

export async function drawSheet(o, photo) {
  const b = BR[o.lens.brand] || BR.EMAAR, cv = document.createElement('canvas'); cv.width = PX; cv.height = Math.round(H * U); const g = cv.getContext('2d'); g.scale(U, U);
  try { await Promise.all(['400', '500', '600', '700'].map(w => document.fonts.load(`${w} 20px Manrope`))); } catch { }
  const T = (t, x, y, z, w = 500, c = INK, al = 'left', max) => { t = String(t ?? ''); g.font = `${w} ${z}px ${FONT}`; g.fillStyle = c; g.textAlign = al; g.textBaseline = 'alphabetic'; g.direction = 'ltr'; if (max) while (z > 2 && g.measureText(t).width > max) g.font = `${w} ${z -= .1}px ${FONT}`; g.fillText(t, x, y); return g.measureText(t).width; };
  const line = (x, y, x2, y2, c = HAIR, w = .2) => { g.beginPath(); g.moveTo(x, y); g.lineTo(x2, y2); g.strokeStyle = c; g.lineWidth = w; g.stroke(); }, f1 = (v, d = 1) => v == null || !isFinite(v) ? '–' : (+v).toFixed(d), RR = (x, y, w, h, r) => { g.beginPath(); g.roundRect(x, y, w, h, r); };
  const order = o.id.slice(-6).toUpperCase(), L = 16, R = W - 16; g.fillStyle = '#fff'; g.fillRect(0, 0, W, H + 1);
  // brand
  { const im = await loadImage(b.logo), c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const q = c.getContext('2d'); q.drawImage(im, 0, 0); q.globalCompositeOperation = 'source-in'; q.fillStyle = b.a; q.fillRect(0, 0, c.width, c.height); g.drawImage(c, L, 15, 9.5 * im.width / im.height, 9.5); }
  T(new Date(o.created).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }), R, 18.6, 3.5, 500, MUT, 'right'); T('Order ' + order, R, 24, 3.5, 600, INK, 'right');
  // customer
  T(o.customer.name || 'Walk-in customer', L, 47, 10.5, 600, INK, 'left', 130); if (o.customer.phone) T(o.customer.phone, L, 54, 3.8, 500, MUT);
  T(`${o.lens.brand} ${o.lens.design}`, R, 47, 4.6, 600, b.a, 'right', 60); T(kind(o), R, 54, 3.8, 500, MUT, 'right');
  // the photo, and the same face as a 3D mesh
  let s = null, has = false; try { s = await snapshot(o, photo, 1300, 560); } catch (e) { console.error(e); }
  const pw = 64, ph = 70, y1 = 64, y2 = y1 + ph + 4, panel = (y, t, c = '#f5f5f7') => { RR(L, y, pw, ph, 2); g.fillStyle = c; g.fill(); if (t) T(t, L + pw / 2, y + ph / 2, 3.5, 500, MUT, 'center'); };
  if (photo?.url && photo.lm) { has = true;
    const im = await loadImage(photo.url), q = i => [photo.lm[i].x * photo.w, photo.lm[i].y * photo.h], a = q(10), c = q(152), fh = Math.hypot(a[0] - c[0], a[1] - c[1]), roll = Math.atan2(q(454)[1] - q(234)[1], q(454)[0] - q(234)[0]), k = ph / (fh * 1.72);
    g.save(); panel(y1); g.clip(); g.translate(L + pw / 2, y1 + ph * .5); g.rotate(-roll); g.scale(k, k); g.translate(-(a[0] + c[0]) / 2, -(a[1] + c[1]) / 2 + fh * .1); g.drawImage(im, 0, 0, photo.w, photo.h); g.restore();
    let m = null; try { m = await face3d(photo, Math.round(pw * U * 1.5), Math.round(ph * U * 1.5), {}); } catch (e) { console.error(e); } if (m) { g.save(); panel(y2, '', '#000'); g.clip(); g.imageSmoothingQuality = 'high'; g.drawImage(m, L, y2, pw, ph); g.restore(); } else panel(y2, 'No 3D view');
  } else { panel(y1, 'No customer photo'); panel(y2, 'No 3D view'); }
  // numbers
  const x = 92, lab = (t, X, y, al = 'left') => T(t, X, y, 3.1, 500, MUT, al); let y = y1 + 2.6;
  const F = [['sph', 'Sphere'], ['cyl', 'Cylinder'], ['ax', 'Axis'], ...(o.R.add != null || o.L.add != null ? [['add', 'Add']] : [])], cw = (R - x - 9) / F.length, val = (k, f) => { const q = o[k][f]; return q == null ? '–' : f === 'ax' ? q + '°' : show(f, q); };
  F.forEach(([, l], i) => lab(l, x + 9 + cw * (i + 1), y, 'right'));
  for (const k of ['R', 'L']) { y += 12.4; T(k, x, y, 6, 700, b.a); F.forEach(([f], i) => T(val(k, f), x + 9 + cw * (i + 1), y, 6.4, 600, INK, 'right', cw - 2)); line(x, y + 4.2, R, y + 4.2); }
  const pair = (l, r, q, yy) => { lab(l, x, yy); T(r, x + 9 + (R - x - 9) * .62, yy, 4, 600, INK, 'right'); T(q, R, yy, 4, 600, INK, 'right'); };
  y += 13.4; T('R', x + 9 + (R - x - 9) * .62, y, 3.1, 700, b.a, 'right'); T('L', R, y, 3.1, 700, b.a, 'right'); const th = q => q.over ? 'Lenticular' : f1(Math.max(q.max, q.tc), 2) + ' mm', mm = v => v == null ? '–' : f1(v) + ' mm', rows = [['Mono PD', mm(o.R.pd), mm(o.L.pd)], ['Fitting height', mm(o.R.fit), mm(o.L.fit)]]; if (s) rows.push(['Thickest point', th(s.R), th(s.L)], ['Weight', s.R.over ? '–' : f1(s.R.g) + ' g', s.L.over ? '–' : f1(s.L.g) + ' g']);
  for (const [l, r, q] of rows) { y += 7.2; pair(l, r, q, y); } y += 5; line(x, y, R, y);
  y += 8.4; const half = x + (R - x) / 2 + 2; [['Index', o.lens.index, x], ['Colour', o.lens.colour, half]].forEach(([l, v, X]) => { lab(l, X, y); T(v, X, y + 6, 4.4, 600, INK, 'left', 44); }); y += 14.5; [['Coating', o.lens.coating.replace(/ — /g, ' · '), x], ['Frame', o.frame.type || '–', half]].forEach(([l, v, X]) => { lab(l, X, y); T(v, X, y + 6, 4.4, 600, INK, 'left', 46); }); y += 10;
  if (s) { const room = y2 + ph - y - 3, iw = Math.min(R - x, room * s.img.width / s.img.height), ih = iw * s.img.height / s.img.width; if (ih > 14) g.drawImage(s.img, x + (R - x - iw) / 2, y2 + ph - ih, iw, ih); }
  // lens shape at true size: one thin line, only the numbers a lab needs
  const by = y2 + ph + 9; line(L, by, R, by);
  if (s) { const m = W / 2, cy = by + 11 + Math.max(s.B / 2, 17), Y = v => cy - v, dim = (a, c, yy, t) => { g.font = `600 3.2px ${FONT}`; const w = g.measureText(t).width / 2 + 1.6, q = (a + c) / 2; line(a, yy, q - w, yy, MUT, .16); line(q + w, yy, c, yy, MUT, .16); line(a, yy - 1, a, yy + 1, MUT, .16); line(c, yy - 1, c, yy + 1, MUT, .16); T(t, q, yy + 1.1, 3.2, 600, INK, 'center'); };
    for (const k of ['R', 'L']) { let P = s[k].pts; for (let q = 0; q < 3; q++) P = P.map((p, i) => { const a = P[(i || P.length) - 1], c = P[(i + 1) % P.length]; return [p[0] * .5 + (a[0] + c[0]) * .25, p[1] * .5 + (a[1] + c[1]) * .25]; }); const xs = P.map(p => p[0]), l = Math.min(...xs), r = Math.max(...xs), oc = s[k].oc, bo = -s.B / 2;
      g.beginPath(); P.forEach(([q, v], i) => i ? g.lineTo(m + q, Y(v)) : g.moveTo(m + q, Y(v))); g.closePath(); g.strokeStyle = b.a; g.lineWidth = .4; g.stroke(); const Xo = m + oc[0], Z = Y(oc[1]); line(Xo - 2.4, Z, Xo + 2.4, Z, INK, .22); line(Xo, Z - 2.4, Xo, Z + 2.4, INK, .22); g.setLineDash([.8, .9]); line(Xo, Z + 3.4, Xo, Y(bo), MUT, .16); g.setLineDash([]);
      T(f1(o[k].fit ?? oc[1] - bo), Xo + 1.5, (Z + Y(bo)) / 2 + 2, 3.2, 600); T(k, k === 'R' ? m + l + 6 : m + r - 6, cy + 1.7, 4.6, 700, b.a, 'center'); dim(m + l, m + r, Y(s.B / 2) - 4.6, f1(s.A)); dim(Math.min(Xo, m), Math.max(Xo, m), Y(bo) + 5.6, f1(k === 'R' ? s.pdR : s.pdL)); }
    T(f1(s.DBL), m, cy + 1.1, 3.2, 600, INK, 'center'); const hx = m + s.A + s.DBL / 2 + 4.5; line(hx, Y(s.B / 2), hx, Y(-s.B / 2), MUT, .16); line(hx - 1, Y(s.B / 2), hx + 1, Y(s.B / 2), MUT, .16); line(hx - 1, Y(-s.B / 2), hx + 1, Y(-s.B / 2), MUT, .16); T(f1(s.B), hx + 2, cy + 1.1, 3.2, 600);
    T(s.demo ? 'Sample shape, frame not scanned' : s.sized ? 'Actual size at 100% print' : 'Enter the lens width for actual size', L, H - 13, 3.1, 500, MUT); }
  { const t = barcode(order), n = [...t].reduce((a, c) => a + +c, 0), w = 32, q = w / n; let X = R - w; g.fillStyle = INK; [...t].forEach((c, i) => { if (i % 2 === 0) g.fillRect(X, H - 20.5, q * c, 7.5); X += q * c; }); } T('nikoptic.com', W / 2, H - 13, 3.1, 600, MUT, 'center'); if (o.note) T(o.note, L, H - 18, 3.4, 500, INK, 'left', 140);
  return { cv, photo: has, shape: s && !s.demo };
}
const kind = o => o.lens.family.replace(o.lens.brand, '').trim().replace(/^./, c => c.toUpperCase());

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
