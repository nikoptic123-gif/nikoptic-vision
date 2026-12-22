// Shared services: DOM helpers, camera, face tracking, local database, dialogs.
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const fmt = (v, d = 1) => (v == null || !isFinite(v)) ? '–' : v.toFixed(d);

export const bus = new EventTarget();
export const emit = (n, d) => bus.dispatchEvent(new CustomEvent(n, { detail: d }));
export const on = (n, f) => bus.addEventListener(n, e => f(e.detail));

export const state = { customer: null, photo: null, measurement: null, rx: null, frame: null, view: 'home' };

export function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('on'), 2600);
}

export function dialog(html, bind) {
  const d = $('#dlg'); $('#dlgBody').innerHTML = html; d.hidden = false;
  const close = () => { d.hidden = true; $('#dlgBody').innerHTML = ''; };
  d.onclick = e => { if (e.target === d) close(); };
  bind && bind($('#dlgBody'), close);
  return close;
}

/* ---------------- Camera ---------------- */
const PREF = 'nik.cam';
export const camera = {
  stream: null, deviceId: null, starting: null,
  async start(deviceId) {
    if (this.stream && (!deviceId || deviceId === this.deviceId)) return this.stream;
    if (this.starting && !deviceId) return this.starting;
    this.stop();
    try { deviceId = deviceId || localStorage.getItem(PREF) || undefined; } catch { }
    const want = { width: { ideal: 1920 }, height: { ideal: 1080 }, facingMode: 'user' };
    this.starting = (async () => {
      try {
        this.stream = await navigator.mediaDevices.getUserMedia({ video: deviceId ? { ...want, deviceId: { exact: deviceId } } : want, audio: false });
      } catch (e) {
        if (deviceId) this.stream = await navigator.mediaDevices.getUserMedia({ video: want, audio: false });
        else throw e;
      }
      const tr = this.stream.getVideoTracks()[0];
      this.deviceId = tr.getSettings().deviceId;
      try { localStorage.setItem(PREF, this.deviceId); } catch { }
      const s = tr.getSettings();
      setCamStatus(`${tr.label || 'Camera'} · ${s.width}×${s.height}`, true);
      emit('camera', this.stream);
      return this.stream;
    })();
    try { return await this.starting; }
    catch (e) { setCamStatus('Camera unavailable', false); throw e; }
    finally { this.starting = null; }
  },
  stop() { this.stream?.getTracks().forEach(t => t.stop()); this.stream = null; setCamStatus('Camera off', false); },
  async list() { const d = await navigator.mediaDevices.enumerateDevices(); return d.filter(x => x.kind === 'videoinput'); },
  async attach(video) {
    const s = await this.start();
    if (video.srcObject !== s) { video.srcObject = s; }
    await video.play().catch(() => { });
    if (!video.videoWidth) await new Promise(r => video.addEventListener('loadedmetadata', r, { once: true }));
    return video;
  }
};
function setCamStatus(t, ok) { const p = $('#camStatus'); p.textContent = t; p.classList.toggle('ok', ok); }

export function camError(e) {
  if (!window.isSecureContext) return 'Camera needs https:// or localhost. Open the app through its web address.';
  if (e?.name === 'NotAllowedError') return 'Camera permission was blocked. Allow the camera in the browser and reload.';
  if (e?.name === 'NotFoundError') return 'No camera found. Connect the camera and press Camera in the menu.';
  return 'Camera could not start: ' + (e?.message || e);
}

/* ---------------- Face tracking (MediaPipe Face Landmarker) ---------------- */
let flPromise = null, lastTs = 0;
export function faceLandmarker() {
  if (!flPromise) flPromise = (async () => {
    const { FilesetResolver, FaceLandmarker } = await import('../lib/vision_bundle.mjs');
    const files = await FilesetResolver.forVisionTasks(new URL('../lib/wasm', import.meta.url).href);
    const opts = d => ({ baseOptions: { modelAssetPath: new URL('../models/face_landmarker.task', import.meta.url).href, delegate: d }, runningMode: 'VIDEO', numFaces: 1, outputFacialTransformationMatrixes: true, outputFaceBlendshapes: false });
    try { return await FaceLandmarker.createFromOptions(files, opts('GPU')); }
    catch { return await FaceLandmarker.createFromOptions(files, opts('CPU')); }
  })();
  return flPromise;
}
// Detect on a video frame or a still image/canvas. Returns {lm, matrix} or null.
export async function detectFace(src) {
  const fl = await faceLandmarker();
  const ts = Math.max(performance.now(), lastTs + 1); lastTs = ts;
  const r = fl.detectForVideo(src, ts);
  if (!r.faceLandmarks?.length) return null;
  return { lm: r.faceLandmarks[0], matrix: r.facialTransformationMatrixes?.[0]?.data || null };
}
// Still images: run a few passes so the tracker settles on this image.
export async function detectStill(canvas) {
  let r = null;
  for (let i = 0; i < 3; i++) r = await detectFace(canvas) || r;
  return r;
}
// Head pose (degrees) from the transformation matrix (column-major 4x4).
export function headPose(m) {
  if (!m) return null;
  const r00 = m[0], r10 = m[1], r20 = m[2], r21 = m[6], r22 = m[10];
  const yaw = Math.atan2(-r20, Math.hypot(r21, r22)) * 180 / Math.PI;
  const pitch = Math.atan2(r21, r22) * 180 / Math.PI;
  const roll = Math.atan2(r10, r00) * 180 / Math.PI;
  return { yaw, pitch, roll };
}
// Iris landmarks: 468 + ring 469..472 and 473 + ring 474..477.
export function irisInfo(lm, w, h) {
  const P = i => ({ x: lm[i].x * w, y: lm[i].y * h });
  const dia = (c, a, b, cc, d) => (Math.hypot(P(a).x - P(cc).x, P(a).y - P(cc).y) + Math.hypot(P(b).x - P(d).x, P(b).y - P(d).y)) / 2;
  const A = { c: P(468), d: dia(468, 469, 470, 471, 472) }, B = { c: P(473), d: dia(473, 474, 475, 476, 477) };
  // image-left eye = subject's right eye (OD) for an unmirrored photo
  const [R, L] = A.c.x < B.c.x ? [A, B] : [B, A];
  return { R, L };
}

/* ---------------- Image helpers ---------------- */
export function videoToCanvas(video, maxW = 1920) {
  const s = Math.min(1, maxW / video.videoWidth);
  const c = document.createElement('canvas');
  c.width = Math.round(video.videoWidth * s); c.height = Math.round(video.videoHeight * s);
  c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);
  return c;
}
export function fileToCanvas(file, maxW = 1920) {
  return new Promise((res, rej) => {
    const img = new Image(); img.onload = () => {
      const s = Math.min(1, maxW / img.naturalWidth);
      const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(img.src); res(c);
    }; img.onerror = rej; img.src = URL.createObjectURL(file);
  });
}
export function loadImage(url) { return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; }); }
export function download(name, blobOrUrl) {
  const a = document.createElement('a'); a.download = name;
  a.href = typeof blobOrUrl === 'string' ? blobOrUrl : URL.createObjectURL(blobOrUrl);
  document.body.append(a); a.click(); a.remove();
}
// Map an element-space point to image space for an image drawn with object-fit:contain.
export function fitRect(cw, ch, iw, ih, zoom = 1, pan = { x: 0, y: 0 }) {
  const s = Math.min(cw / iw, ch / ih) * zoom;
  return { s, x: (cw - iw * s) / 2 + pan.x, y: (ch - ih * s) / 2 + pan.y };
}
export function sizeCanvas(cv) {
  const r = cv.getBoundingClientRect(), d = window.devicePixelRatio || 1;
  const w = Math.max(1, Math.round(r.width * d)), h = Math.max(1, Math.round(r.height * d));
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  return { w, h, d };
}

/* ---------------- Local database (IndexedDB) ---------------- */
let dbp;
function db() {
  return dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open('nikoptic', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('customers', { keyPath: 'id' });
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function tx(mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction('customers', mode), s = t.objectStore('customers');
    const out = fn(s); t.oncomplete = () => res(out?.result ?? out); t.onerror = () => rej(t.error);
  });
}
export const store = {
  all: () => tx('readonly', s => s.getAll()),
  get: id => tx('readonly', s => s.get(id)),
  put: c => tx('readwrite', s => { s.put(c); return c; }),
  del: id => tx('readwrite', s => s.delete(id)),
};
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

// Add a piece of work to the active customer's session for today.
export async function saveToCustomer(patch) {
  if (!state.customer) { await askCustomer(); if (!state.customer) return false; }
  const c = await store.get(state.customer.id) || state.customer;
  c.sessions ||= [];
  let s = c.sessions.find(x => x.id === state.sessionId);
  if (!s) { s = { id: state.sessionId = uid(), date: new Date().toISOString(), tryons: [] }; c.sessions.unshift(s); }
  if (patch.measurement) { s.measurement = patch.measurement; s.photo = patch.photo; }
  if (patch.rx) { s.rx = patch.rx; if (patch.rxPhoto) s.rxPhoto = patch.rxPhoto; }
  if (patch.order) { s.orders = (s.orders || []).filter(o => o.id !== patch.order.id); s.orders.unshift(patch.order); }
  if (patch.tryon) s.tryons.push(patch.tryon);
  await store.put(c); state.customer = c; emit('customer', c);
  return true;
}

export function askCustomer() {
  return new Promise(resolve => {
    dialog(`<h3>Customer session</h3>
      <label class="fld">Full name<input type="text" id="cName" autocomplete="off"></label>
      <label class="fld">Phone<input type="tel" id="cPhone" autocomplete="off"></label>
      <label class="fld">Notes (Rx, preferences)<input type="text" id="cNote" autocomplete="off"></label>
      <div class="row"><button class="btn" id="cOk">Start session</button><button class="btn ghost" id="cPick">Choose existing</button><button class="btn ghost" id="cNo">Cancel</button></div>
      <div id="cList" class="list"></div>`, (el, close) => {
      el.querySelector('#cName').focus();
      el.querySelector('#cNo').onclick = () => { close(); resolve(null); };
      el.querySelector('#cOk').onclick = async () => {
        const name = el.querySelector('#cName').value.trim(); if (!name) return el.querySelector('#cName').focus();
        const c = { id: uid(), name, phone: el.querySelector('#cPhone').value.trim(), notes: el.querySelector('#cNote').value.trim(), created: new Date().toISOString(), sessions: [] };
        await store.put(c); setCustomer(c); close(); resolve(c);
      };
      el.querySelector('#cPick').onclick = async () => {
        const all = (await store.all()).sort((a, b) => b.created.localeCompare(a.created));
        const box = el.querySelector('#cList');
        box.innerHTML = all.length ? all.map(c => `<button data-id="${esc(c.id)}">${esc(c.name)}<small>${esc(c.phone)}</small></button>`).join('') : '<p class="muted">No customers yet.</p>';
        box.onclick = e => { const b = e.target.closest('button'); if (!b) return; const c = all.find(x => x.id === b.dataset.id); setCustomer(c); close(); resolve(c); };
      };
    });
  });
}
export function setCustomer(c) {
  state.customer = c; state.sessionId = null; state.photo = null; state.measurement = null; state.rx = null; state.frame = null;
  const chip = $('#custChip');
  chip.textContent = c ? c.name : '+ Start customer session'; chip.classList.toggle('on', !!c);
  emit('customer', c);
}
