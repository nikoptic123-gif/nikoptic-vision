// Customer records stored in this browser (IndexedDB), with backup export/import.
import { $, store, state, esc, fmt, toast, dialog, download, setCustomer, askCustomer, on, emit } from './core.js';
import { openSheet } from './sheet.js?v=18';
import { reportHTML } from './measure.js?v=18';

let all = [], openId = null;

export async function enter() { all = await store.all(); all.sort((a, b) => (b.created || '').localeCompare(a.created || '')); list(); if (openId) detail(openId); }
export function leave() { }

function list() {
  const q = $('#rSearch').value.trim().toLowerCase();
  const xs = all.filter(c => !q || c.name.toLowerCase().includes(q) || (c.phone || '').includes(q));
  $('#rList').innerHTML = xs.length ? xs.map(c => `<button data-id="${esc(c.id)}" class="${c.id === openId ? 'on' : ''}">${esc(c.name)}<small>${esc(c.phone || '')} · ${(c.sessions || []).length} visit(s)</small></button>`).join('') : '<p class="muted">No customers yet.</p>';
}
$('#rSearch').oninput = list;
$('#rList').onclick = e => { const b = e.target.closest('button'); if (b) { openId = b.dataset.id; list(); detail(openId); } };
$('#rNew').onclick = async () => { const c = await askCustomer(); if (c) { openId = c.id; enter(); } };

function detail(id) {
  const c = all.find(x => x.id === id); if (!c) return;
  const sess = c.sessions || [];
  $('#rDetail').innerHTML = `<div class="row" style="justify-content:space-between;margin-top:0"><div><h2 style="margin:0">${esc(c.name)}</h2><div class="muted">${esc(c.phone || '')}${c.notes ? ' · ' + esc(c.notes) : ''}</div></div>
    <div class="row" style="margin:0"><button class="btn" id="rOpen">Open session</button><button class="btn ghost" id="rEdit">Edit</button><button class="btn ghost" id="rDel">Delete</button></div></div>
    ${sess.length ? sess.map((s, i) => `<div class="sess"><b>${new Date(s.date).toLocaleString()}</b>
      ${s.measurement ? `<div class="kv"><span>PD (R / L)</span><b>${fmt(s.measurement.pd)} (${fmt(s.measurement.pdR)} / ${fmt(s.measurement.pdL)})</b><span>Fitting height R / L</span><b>${fmt(s.measurement.hR)} / ${fmt(s.measurement.hL)}</b><span>Frame A × B / DBL</span><b>${fmt(s.measurement.A)} × ${fmt(s.measurement.B)} / ${fmt(s.measurement.DBL)}</b></div><div class="row"><button class="btn ghost" data-rep="${i}">Report</button></div>` : '<p class="muted small">No measurement.</p>'}
      ${s.rx ? `<div class="kv">${['R', 'L'].map(k => `<span>Rx ${k}</span><b>${['sph', 'cyl'].map(f => s.rx[k]?.[f] == null ? '–' : (s.rx[k][f] > 0 ? '+' : '') + (+s.rx[k][f]).toFixed(2)).join(' / ')}${s.rx[k]?.ax ? ' × ' + s.rx[k].ax : ''}${s.rx[k]?.add ? ' · ADD +' + (+s.rx[k].add).toFixed(2) : ''}</b>`).join('')}</div>` : ''}
      ${(s.orders || []).map(o => `<div class="kv"><span>Order ${esc(o.id.slice(-6).toUpperCase())}</span><b>${esc(o.lens.brand)} ${esc(o.lens.design)} ${esc(o.lens.index)} · ${{ draft: 'draft', ready: 'ready to send', sent: 'sent' }[o.status] || esc(o.status)}</b></div>${o.sheet ? `<div class="row"><button class="btn ghost" data-sheet="${esc(o.id)}">Order sheet</button></div>` : ''}`).join('')}
      ${s.tryons?.length ? `<div class="thumbs">${s.tryons.map(t => `<img src="${t.img}" alt="${esc(t.label)}" title="${esc(t.label)}">`).join('')}</div>` : ''}</div>`).join('') : '<p class="muted">No visits yet. Open a session to measure.</p>'}`;
  $('#rOpen').onclick = () => { setCustomer(c); toast('Session open for ' + c.name); emit('go', 'measure'); };
  $('#rDel').onclick = () => dialog(`<h3>Delete ${esc(c.name)}?</h3><p>All visits, measurements and photos for this customer will be removed from this device. This cannot be undone.</p><div class="row"><button class="btn danger" id="dYes">Delete</button><button class="btn ghost" id="dNo">Cancel</button></div>`, (el, close) => {
    el.querySelector('#dNo').onclick = close;
    el.querySelector('#dYes').onclick = async () => { await store.del(c.id); if (state.customer?.id === c.id) setCustomer(null); openId = null; close(); $('#rDetail').innerHTML = '<p class="muted">Select a customer.</p>'; enter(); };
  });
  $('#rEdit').onclick = () => dialog(`<h3>Edit customer</h3><label class="fld">Full name<input type="text" id="eN" value="${esc(c.name)}"></label><label class="fld">Phone<input type="tel" id="eP" value="${esc(c.phone || '')}"></label><label class="fld">Notes<input type="text" id="eT" value="${esc(c.notes || '')}"></label><div class="row"><button class="btn" id="eOk">Save</button><button class="btn ghost" id="eNo">Cancel</button></div>`, (el, close) => {
    el.querySelector('#eNo').onclick = close;
    el.querySelector('#eOk').onclick = async () => { c.name = el.querySelector('#eN').value.trim() || c.name; c.phone = el.querySelector('#eP').value.trim(); c.notes = el.querySelector('#eT').value.trim(); await store.put(c); close(); enter(); };
  });
  $('#rDetail').onclick = e => {
    const q = e.target.closest('[data-sheet]'); if (q) { const o = sess.flatMap(v => v.orders || []).find(v => v.id === q.dataset.sheet); if (o) openSheet(o.sheet, o); return; }
    const b = e.target.closest('[data-rep]'); if (!b) return;
    const s = sess[+b.dataset.rep];
    $('#reportBody').innerHTML = reportHTML(s.measurement, s.photo, c) + `<div class="row noprint"><button class="btn ghost" id="rpPrint2">Print / PDF</button><button class="btn ghost" id="rpClose2">Close</button></div>`;
    $('#report').hidden = false;
    $('#rpPrint2').onclick = () => window.print(); $('#rpClose2').onclick = () => $('#report').hidden = true;
  };
}

$('#rExport').onclick = async () => {
  const data = JSON.stringify({ app: 'nikoptic', version: 1, exported: new Date().toISOString(), customers: await store.all() });
  download(`nikoptic-backup-${new Date().toLocaleDateString('en-CA')}.json`, new Blob([data], { type: 'application/json' }));
  toast('Backup downloaded');
};
$('#rImport').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try {
    const d = JSON.parse(await f.text()); let n = 0;
    for (const c of d.customers || []) if (c.id && c.name) { await store.put(c); n++; }
    toast(`Imported ${n} customer(s)`); enter();
  } catch { toast('That file is not a Nikoptic backup'); }
};
on('customer', () => { if ($('#v-records').classList.contains('on')) enter(); });
