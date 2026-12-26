// Scroll wheels for prescription numbers: no typing, a sign button for plus and minus, 0.25 steps ready to pick.
const H = 44, MIN = '−';
const seq = (a, b, s) => Array.from({ length: Math.round((b - a) / s) + 1 }, (_, i) => +(a + i * s).toFixed(2));
const both = m => [...seq(.25, m, .25).reverse(), 0, ...seq(.25, m, .25).map(v => -v)]; // plus above zero, minus below
export const COL = {
  sph: { l: 'Sphere', v: both(30), dec: 2, sign: 1 }, cyl: { l: 'Cylinder', v: both(12), dec: 2, sign: 1 },
  ax: { l: 'Axis', v: [null, ...seq(1, 180, 1)], dec: 0, deg: 1 }, add: { l: 'Addition', v: [null, ...seq(.5, 4, .25)], dec: 2, plus: 1 },
  pd: { l: 'Mono PD', v: [null, ...seq(20, 42, .5)], dec: 1, start: 31.5 }, fit: { l: 'Fitting height', v: [null, ...seq(8, 40, .5)], dec: 1, start: 20 },
  dia: { l: 'Diameter', v: [null, ...seq(45, 85, 1)], dec: 0, start: 65 }, base: { l: 'Base curve', v: [null, ...seq(0, 12, .5)], dec: 1, start: 4 }
};
export const show = (f, v) => { if (v == null || v === '') return ''; const c = COL[f] || {}, a = Math.abs(v).toFixed(c.sign || c.plus ? 2 : Number.isInteger(+v) ? 0 : 1); return (c.sign ? (v < 0 ? MIN : v > 0 ? '+' : '') : c.plus ? '+' : '') + a; };

let el = null, cur = null;
function build() {
  el = document.createElement('div'); el.id = 'wheel'; el.hidden = true; el.innerHTML = '<div class="wbox" role="dialog" aria-modal="true" aria-label="Prescription"><div class="whead"></div><div class="wcols"></div><p class="wnote" role="status"></p><div class="wfoot"></div></div>'; document.body.append(el);
  el.addEventListener('click', e => { if (e.target === el) return close(); const b = e.target.closest('button,li'); if (!b) return; const c = b.closest('.wcol')?._c;
    if (b.dataset.sg) { c.flip(b.dataset.sg === '-'); return; } if (b.tagName === 'LI') return c.dr || c.to(+b.dataset.i, true);
    if (b.dataset.eye) return eye(b.dataset.eye); if (b.dataset.a === 'x' || b.dataset.a === 'ok') { if (b.dataset.a === 'ok') settle(); return close(); }
    if (b.dataset.a === 'next') { settle(); eye('L'); } if (b.dataset.a === 'copy') { for (const f of cur.cols) cur.set('L', f, cur.get('R', f)); settle(); eye('L'); } });
  el.addEventListener('keydown', key);
}
// a sphere that was looked at and accepted is plano, not empty
function settle() { if (cur.cols.includes('sph') && cur.get(cur.eye, 'sph') == null) cur.set(cur.eye, 'sph', 0); }
function close() { if (!cur) return; el.hidden = true; const f = cur.from; cur.done?.(); cur = null; f?.focus?.(); }
function key(e) { const c = document.activeElement.closest?.('.wcol')?._c; if (e.key === 'Escape') { e.preventDefault(); return close(); } if (!c) return; const k = e.key;
  if (k === 'ArrowDown' || k === 'ArrowUp') { e.preventDefault(); c.to(c.i + (k === 'ArrowDown' ? 1 : -1)); } else if (k === 'PageDown' || k === 'PageUp') { e.preventDefault(); c.to(c.i + (k === 'PageDown' ? 4 : -4)); }
  else if (k === 'Enter') { e.preventDefault(); settle(); close(); } else if ((k === '-' || k === '+') && c.o.sign) { c.flip(k === '-'); }
  else if (/^[0-9.,]$/.test(k)) { clearTimeout(c.bt); c.buf = (c.buf || '') + k.replace(',', '.'); c.bt = setTimeout(() => c.buf = '', 1200); const n = parseFloat(c.buf) * (c.o.sign && c.neg ? -1 : 1); if (!isNaN(n)) { let b = 0, d = 1e9; c.o.v.forEach((v, i) => { if (v != null && Math.abs(v - n) < d - 1e-9) { d = Math.abs(v - n); b = i; } }); c.to(b); } } }
function column(f) {
  const o = COL[f], d = document.createElement('div'); d.className = 'wcol'; const c = d._c = { f, o, i: 0, neg: true };
  d.innerHTML = `<b>${o.l}</b>${o.sign ? `<div class="wsg"><button type="button" data-sg="-" aria-label="${o.l} minus">${MIN}</button><button type="button" data-sg="+" aria-label="${o.l} plus">+</button></div>` : cur.cols.some(q => COL[q].sign) ? '<div class="wsg none"></div>' : ''}<div class="wlist"><ul tabindex="0" role="listbox" aria-label="${o.l}">${o.v.map((v, i) => `<li data-i="${i}" role="option">${v == null ? '–' : (o.plus || o.sign && v > 0 ? '+' : v < 0 ? MIN : '') + Math.abs(v).toFixed(o.dec) + (o.deg ? '°' : '')}</li>`).join('')}</ul></div>`;
  const u = d.querySelector('ul'), sg = [...d.querySelectorAll('[data-sg]')]; let quiet = 0, on = null;
  const mark = () => { if (o.sign && o.v[c.i]) c.neg = o.v[c.i] < 0; on?.classList.remove('on'); on = u.children[c.i]; on.classList.add('on'); on.setAttribute('aria-selected', 'true'); sg.forEach(b => { const s = !!o.v[c.i] && (b.dataset.sg === '-') === c.neg; b.classList.toggle('on', s); b.setAttribute('aria-pressed', s); }); d.classList.toggle('minus', !!o.sign && c.neg); };
  c.push = () => { mark(); const v = o.v[c.i]; cur.set(cur.eye, f, v == null ? null : v); hintUp(); };
  c.flip = neg => { const v = Math.abs(o.v[c.i]) || 0; c.neg = neg; if (v) c.to(o.v.indexOf(neg ? -v : v)); else { sg.forEach(b => { const s = (b.dataset.sg === '-') === neg; b.classList.toggle('on', s); b.setAttribute('aria-pressed', s); }); c.to(o.v.indexOf(neg ? -.25 : .25), true); } };
  c.to = (i, smooth) => { i = Math.max(0, Math.min(o.v.length - 1, i)); if (smooth) u.scrollTo({ top: i * H, behavior: 'smooth' }); else { quiet = 1; c.i = i; u.scrollTop = i * H; c.push(); setTimeout(() => quiet = 0, 60); } };
  c.load = () => { const v = cur.get(cur.eye, f), ot = cur.get(cur.eye === 'R' ? 'L' : 'R', f); let i = Math.max(0, o.sign ? o.v.indexOf(0) : 0); if (v == null || v === '') { if (o.start && cur.cols.length === 1) i = o.v.indexOf(o.start); c.neg = !(ot > 0); } else { const a = +v; c.neg = v ? v < 0 : !(ot > 0); let b = 1e9; o.v.forEach((q, k) => { if (q != null && Math.abs(q - a) < b - 1e-9) { b = Math.abs(q - a); i = k; } }); }
    quiet = 1; c.i = i; mark(); u.scrollTop = i * H; setTimeout(() => quiet = 0, 60); };
  u.addEventListener('scroll', () => { if (quiet) return; const i = Math.max(0, Math.min(o.v.length - 1, Math.round(u.scrollTop / H))); if (i !== c.i) { c.i = i; c.push(); } }, { passive: true });
  let acc = 0; u.addEventListener('wheel', e => { e.preventDefault(); acc += e.deltaMode ? e.deltaY * 30 : e.deltaY; if (Math.abs(acc) >= 40) { c.to(c.i + Math.sign(acc) * Math.max(1, Math.min(4, Math.floor(Math.abs(acc) / 90)))); acc = 0; } }, { passive: false });
  // a mouse can drag the wheel too
  let my = null; u.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse') my = [e.clientY, u.scrollTop, 0]; });
  u.addEventListener('pointermove', e => { if (!my) return; const dy = my[0] - e.clientY; if (!my[2] && Math.abs(dy) > 4) { my[2] = 1; u.setPointerCapture(e.pointerId); u.style.scrollSnapType = 'none'; } if (my[2]) u.scrollTop = my[1] + dy; });
  const up = () => { if (my?.[2]) { u.style.scrollSnapType = ''; c.to(c.i); c.dr = 1; setTimeout(() => c.dr = 0, 30); } my = null; }; u.addEventListener('pointerup', up); u.addEventListener('pointercancel', up);
  return d;
}
function hintUp() { const g = f => cur.get(cur.eye, f), n = el.querySelector('.wnote'); n.textContent = cur.cols.includes('cyl') && g('cyl') && !g('ax') ? 'This cylinder needs an axis.' : ''; }
function eye(k) {
  cur.eye = k; const two = cur.eyes !== false;
  el.querySelector('.whead').innerHTML = two ? `<div class="seg">${[['R', 'OD', 'Right'], ['L', 'OS', 'Left']].map(([q, a, b]) => `<button type="button" data-eye="${q}" class="${q === k ? 'on' : ''}">${a} <small>${b}</small></button>`).join('')}</div><button type="button" class="wx" data-a="x" aria-label="Close">×</button>` : '';
  el.querySelector('.wfoot').innerHTML = k === 'R' ? '<button type="button" class="btn ghost" data-a="copy">Copy to left eye</button><button type="button" class="btn" data-a="next">Next: left eye</button>' : '<button type="button" class="btn" data-a="ok">Done</button>';
  el.querySelectorAll('.wcol').forEach(d => d._c.load()); hintUp();
}
/** o: { cols, eye, focus, get(eye, field), set(eye, field, value), done(), from } */
export function openWheel(o) {
  if (!el) build(); cur = o; o.cols = o.cols || ['sph', 'cyl', 'ax']; el.hidden = false; const w = el.querySelector('.wcols'); w.innerHTML = ''; w.style.setProperty('--n', o.cols.length); for (const f of o.cols) w.append(column(f)); eye(o.eye || 'R');
  const t = [...w.children].find(d => d._c.f === o.focus) || w.firstChild; t.querySelector('ul').focus({ preventScroll: true }); if (o.key) t.querySelector('ul').dispatchEvent(new KeyboardEvent('keydown', { key: o.key, bubbles: true }));
}
