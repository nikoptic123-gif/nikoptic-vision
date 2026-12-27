// Stock: ready-made EMAAR and RIVAL lenses. Enter the prescription and see at once which ones cover it.
import { $, $$, state, on, emit, esc } from './core.js';
import { openWheel, show } from './wheel.js?v=21';
import { STOCK, fits } from './stockdata.js?v=21';
import { useStock } from './rx.js?v=21';

const root = $('#v-stock'); let brand = '', only = false, io; const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const rx = () => state.rx ||= { R: {}, L: {} }, num = v => show('sph', v) || '0.00';
const X = v => (v + 16) / 26 * 100, tick = [-16, -12, -8, -4, 0, 4, 8];
function chart(s) { // sphere across, cylinder down: every filled area is a power on the shelf
  const Y = c => Math.abs(c) / 4 * 44 + 6, r = main(s).sort((a, b) => (b[2] ?? 0) - (a[2] ?? 0)), dot = k => { const e = rx()[k]; if (e?.sph == null) return ''; let S = +e.sph, C = +(e.cyl || 0); if (C > 0) { S += C; C = -C; } const f = fits(s, e); return `<i class="sd ${f}" style="left:${Math.max(0, Math.min(100, X(S)))}%;top:${Math.min(56, Y(C))}px">${k}</i>`; };
  return `<div class="sch" aria-hidden="true">${r.map(([a, b, c]) => `<u class="${c == null ? 'q' : ''}" style="left:${X(a)}%;width:${X(b) - X(a)}%;height:${c == null ? 12 : Math.max(6, Y(c))}px"></u>`).join('')}<em style="left:${X(0)}%"></em>${dot('R')}${dot('L')}</div><div class="sax" aria-hidden="true">${tick.map(t => `<span style="left:${X(t)}%">${t > 0 ? '+' + t : t < 0 ? '−' + -t : 0}</span>`).join('')}</div>`; }
const main = s => s.r.filter((q, i) => !s.r.some((p, j) => j !== i && p[0] <= q[0] && p[1] >= q[1] && p[2] != null && q[2] != null && p[2] <= q[2] && p[3] === q[3])); // ranges already inside a wider one are not repeated
const rows = s => `<table class="srt"><tbody>${main(s).map(([a, b, c, d]) => `<tr><td>${num(a)} to ${num(b)}</td><td>${c == null ? 'cyl on request' : c === 0 ? 'no cyl' : 'cyl to ' + show('cyl', c)}</td>${s.r.some(q => q[3]) ? `<td>Ø ${d}</td>` : ''}</tr>`).join('')}</tbody></table>`;
const BAD = { yes: ['ok', 'Both eyes in stock range'], ask: ['ask', 'Ask Nikoptic'], one: ['half', ''], no: ['no', 'Not in stock range'] };
function judge(s) { const a = ['R', 'L'].map(k => [k, fits(s, rx()[k])]).filter(q => q[1]); if (!a.length) return null; const y = a.filter(q => q[1] === 'yes'), z = a.filter(q => q[1] === 'ask'); if (y.length === a.length) return ['yes', a.length > 1 ? 'Both eyes in stock range' : (a[0][0] === 'R' ? 'Right' : 'Left') + ' eye in stock range']; if (y.length + z.length === a.length) return ['ask', 'Ask Nikoptic for this cylinder']; if (y.length) return ['one', (y[0][0] === 'R' ? 'Right' : 'Left') + ' eye only']; return ['no', BAD.no[1]]; }
const rank = { yes: 0, ask: 1, one: 2, no: 3 };
function render() {
  const x = rx(), any = ['R', 'L'].some(k => x[k]?.sph != null); let L = STOCK.filter(s => !brand || s.b === brand).map(s => ({ s, j: judge(s) })); const n = L.filter(q => q.j?.[0] === 'yes').length; if (any) L.sort((a, b) => rank[a.j[0]] - rank[b.j[0]]); if (any && only) L = L.filter(q => q.j[0] === 'yes');
  io?.disconnect();
  const cell = (k, f) => `<button type="button" class="rxv" data-e="${k}" data-f="${f}" aria-label="${k === 'R' ? 'Right' : 'Left'} ${f === 'sph' ? 'sphere' : 'cylinder'}">${show(f, x[k]?.[f])}</button>`;
  root.innerHTML = `<div class="stk"><div class="stop"><div class="srx"><span></span><small>Sphere</small><small>Cylinder</small>${['R', 'L'].map(k => `<b>${k}</b>${cell(k, 'sph')}${cell(k, 'cyl')}`).join('')}</div>
    <div class="sinfo"><h2>${any ? `${n} of ${STOCK.filter(s => !brand || s.b === brand).length} stock lenses come in this power` : 'Stock lenses'}</h2><p class="muted">${any ? 'The dots show where each eye falls in the stock range.' : 'Tap a number to enter the prescription and see which lenses cover it.'}</p>
      <div class="row"><div class="seg" id="kB">${[['', 'All'], ['EMAAR', 'EMAAR'], ['RIVAL', 'RIVAL']].map(([v, t]) => `<button data-b="${v}" class="${brand === v ? 'on' : ''}" aria-pressed="${brand === v}">${t}</button>`).join('')}</div>${any ? `<button class="chip ${only ? 'on' : ''}" id="kO" aria-pressed="${only}">Matching only</button><button class="btn ghost" id="kC">Clear</button>` : ''}</div></div></div>
    <div class="sgrid">${L.map(({ s, j }) => `<article class="scard ${s.b === 'RIVAL' ? 'rv' : 'em'} ${j ? 'j-' + j[0] : ''}">${s.id === 'e167p' ? '' : `<button type="button" class="srf" data-v="${s.id}" aria-label="Reflection of ${esc(s.b + ' ' + s.n)}, enlarge"><video muted loop playsinline preload="none" poster="media/stock/${s.id}.webp?r=2" src="media/stock/${s.id}.mp4?r=2"></video></button>`}<header><img src="img/stock/${s.id}.webp" alt="" loading="lazy" width="84" height="80"><div><small>${s.b}</small><h3>${esc(s.n.replace(/ 1\.6\d$/, ''))}</h3><p>${esc(s.s || (s.col === 'Clear' ? 'Clear' : s.col))}</p></div><b class="six" style="background:${s.c};color:${s.d ? '#1d1640' : '#fff'}">${s.i}</b></header>
      ${j ? `<p class="sj ${BAD[j[0]][0]}">${j[1]}</p>` : ''}${chart(s)}${rows(s)}${s.hx ? '<p class="shx">Breakage warranty: one replacement within a year. Made for rimless frames.</p>' : ''}<button class="btn ${j?.[0] === 'yes' ? '' : 'ghost'} full" data-o="${s.id}">Order this lens</button></article>`).join('') || '<p class="muted">No stock lens covers this prescription. It can be made to order.</p>'}</div>
    <p class="muted small sfoot">Coating warranty: two years for EMAAR, one year for RIVAL. Scratches and excessive heat are not covered. Ranges from the Shahrivar 1405 list.</p></div>`;
  if (!calm) { io = new IntersectionObserver(q => q.forEach(e => e.isIntersecting ? e.target.play().catch(() => {}) : e.target.pause()), { threshold: .35 }); $$('.srf video', root).forEach(v => io.observe(v)); }
}
function big(id) { // one lens, large, to show the customer
  const s = STOCK.find(q => q.id === id), d = document.createElement('dialog'); d.className = 'srfd'; d.innerHTML = `<video muted loop playsinline ${calm ? 'controls' : 'autoplay'} poster="media/stock/${id}.webp?r=2" src="media/stock/${id}.mp4?r=2"></video><p><small>${s.b}</small><b>${esc(s.n.replace(/ 1\.6\d$/, ''))} ${s.i}</b></p><button type="button" class="btn ghost">Close</button>`;
  document.body.append(d); d.addEventListener('close', () => d.remove()); d.addEventListener('click', e => { if (e.target === d || e.target.closest('button')) d.close(); }); d.showModal(); }
root.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.v) return big(b.dataset.v);
  if (b.dataset.f) return openWheel({ cols: ['sph', 'cyl'], eye: b.dataset.e, focus: b.dataset.f, from: b, get: (k, f) => rx()[k]?.[f], set: (k, f, v) => { (rx()[k] ||= {})[f] = v; emit('rx'); const t = root.querySelector('.stk')?.parentNode.scrollTop; render(); root.scrollTop = t || 0; } });
  if (b.dataset.b != null) { brand = b.dataset.b; render(); } else if (b.id === 'kO') { only = !only; render(); } else if (b.id === 'kC') { for (const k of ['R', 'L']) { rx()[k].sph = null; rx()[k].cyl = null; } only = false; emit('rx'); render(); } else if (b.dataset.o) { useStock(b.dataset.o); emit('go', 'order'); } });
on('customer', () => { if (root.classList.contains('on')) render(); });
export function enter() { render(); }
