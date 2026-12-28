import { $, $$, state, camera, camError, dialog, toast, askCustomer, setCustomer, on, esc } from './core.js';
import * as measure from './measure.js?v=23';
import * as studio from './studio.js?v=23';
import * as records from './records.js?v=23';
import * as frame from './frame3d.js?v=23';
import * as order from './rx.js?v=23';
import * as stock from './stock.js?v=24';

const VIEWS = { home: { t: 'Welcome' }, measure: { t: 'Measure', m: measure }, studio: { t: 'Lens Studio', m: studio }, frame: { t: 'Frame 3D', m: frame }, order: { t: 'Order', m: order }, stock: { t: 'Stock', m: stock }, records: { t: 'Customers', m: records } };
let cur = 'home';

function go(v) {
  if (!VIEWS[v]) v = 'home';
  VIEWS[cur].m?.leave?.();
  cur = v; state.view = v;
  $$('.view').forEach(s => s.classList.toggle('on', s.id === 'v-' + v));
  $$('#rail [data-view]').forEach(b => b.classList.toggle('on', b.dataset.view === v));
  $('#viewTitle').textContent = VIEWS[v].t;
  if (location.hash.slice(1) !== v) history.replaceState(null, '', '#' + v);
  // release the camera on screens that don't use it
  if (v === 'home' || v === 'records' || v === 'order' || v === 'stock' || v === 'frame') camera.stop();
  requestAnimationFrame(() => VIEWS[v].m?.enter?.());
}
$$('#rail [data-view]').forEach(b => b.onclick = () => go(b.dataset.view));
$$('[data-go]').forEach(b => b.onclick = () => go(b.dataset.go));
on('go', go);
window.addEventListener('hashchange', () => go(location.hash.slice(1)));

const start = async () => { const c = await askCustomer(); if (c) go('measure'); };
$('#homeStart').onclick = start;
$('#custChip').onclick = () => {
  if (!state.customer) return start();
  dialog(`<h3>${esc(state.customer.name)}</h3><p class="muted">Session in progress.</p><div class="row"><button class="btn" id="cEnd">End session</button><button class="btn ghost" id="cSw">Switch customer</button><button class="btn ghost" id="cX">Close</button></div>`, (el, close) => {
    el.querySelector('#cX').onclick = close;
    el.querySelector('#cEnd').onclick = () => { setCustomer(null); close(); toast('Session ended'); go('home'); };
    el.querySelector('#cSw').onclick = () => { close(); start(); };
  });
};

$('#btnSettings').onclick = async () => {
  let cams = [];
  try { await camera.start(); cams = await camera.list(); } catch (e) { return dialog(`<h3>Camera</h3><p>${esc(camError(e))}</p><div class="row"><button class="btn" id="x">OK</button></div>`, (el, c) => el.querySelector('#x').onclick = c); }
  dialog(`<h3>Camera</h3><p class="muted">Choose the measurement camera connected to this station.</p>
    <label class="fld">Camera<select id="camSel">${cams.map(c => `<option value="${esc(c.deviceId)}" ${c.deviceId === camera.deviceId ? 'selected' : ''}>${esc(c.label || 'Camera')}</option>`).join('')}</select></label>
    <div class="row"><button class="btn" id="camOk">Use this camera</button><button class="btn ghost" id="camX">Close</button></div>`, (el, close) => {
    el.querySelector('#camX').onclick = close;
    el.querySelector('#camOk').onclick = async () => { const id = el.querySelector('#camSel').value; close(); try { await camera.start(id); toast('Camera switched'); const v = cur; go('home'); go(v); } catch (e) { toast(camError(e)); } };
  });
};

go(location.hash.slice(1) || 'home');
