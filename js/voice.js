// Persian prescription dictation that runs on the device (Vosk, small vocabulary). No Google or Apple service is used.
const PARTS = { engine: 2, fa: 8 }, TOTAL = 30598442, CACHE = 'nik-voice-1', at = p => new URL('../lib/voice/' + p, import.meta.url).href;
let ready = null, W = null, seq = 0, cur = null;
async function pull(name, tick) {
  const c = await caches?.open?.(CACHE).catch(() => null), out = [];
  for (let i = 0; i < PARTS[name]; i++) { const u = at(name + i + '.bin'); let r = await c?.match(u); let b = r && await r.arrayBuffer();
    if (!b) { r = await fetch(u); if (!r.ok) throw new Error('voice file ' + r.status); b = await r.arrayBuffer(); c?.put(u, new Response(b.slice(0))).catch(() => { }); } out.push(b); tick(b.byteLength); }
  return out;
}
export function load(progress = () => { }) {
  load.cb = progress; let got = 0; const tick = n => { got += n; load.cb(Math.min(1, got / TOTAL)); };
  return ready ||= (async () => {
    const e = URL.createObjectURL(new Blob(await pull('engine', tick), { type: 'text/javascript' })), m = URL.createObjectURL(new Blob(await pull('fa', tick)));
    W = new Worker(e); await new Promise((ok, no) => { W.onerror = x => no(new Error(x.message || 'worker')); W.onmessage = ({ data: d }) => { if (d.event === 'load') d.result ? ok() : no(new Error('model')); else if (d.event === 'error') no(new Error(d.error)); }; W.postMessage({ action: 'load', modelUrl: m }); });
    URL.revokeObjectURL(e); URL.revokeObjectURL(m); W.onerror = null; W.onmessage = ({ data: d }) => cur?.msg(d);
  })().catch(x => { ready = null; W?.terminate(); W = null; throw x; });
}
// Must be called from a tap. Returns { stop }. Speech is kept while the model is still loading.
export function listen({ text, progress, level, end, error }) {
  const AC = window.AudioContext || window.webkitAudioContext, ac = new AC(), id = 'r' + (++seq); ac.resume(); let stream, node, src, done = '', queue = [], live = false, over = false, out = 0;
  const send = f => { const d = new Float32Array(f.length); for (let i = 0; i < f.length; i++) d[i] = f[i] * 32768; out++; W.postMessage({ action: 'audioChunk', recognizerId: id, data: d, sampleRate: ac.sampleRate }, [d.buffer]); };
  const me = { msg(d) { if (!d || !d.event) return; if (d.recognizerId && d.recognizerId !== id) return; out--; const clean = s => (s || '').replace(/\[unk\]/g, ' ').replace(/\s+/g, ' ').trim();
    if (d.event === 'partialresult') text(done + clean(d.result.partial)); else if (d.event === 'result') { const s = clean(d.result.text); if (s) done += s + ' '; text(done); if (over && out <= 0) finish(); } } };
  const finish = () => { if (cur !== me) return; cur = null; W?.postMessage({ action: 'remove', recognizerId: id }); end(); };
  const mic = () => { src?.disconnect(); node?.disconnect(); stream?.getTracks().forEach(t => t.stop()); ac.close().catch(() => { }); };
  const fail = e => { if (over && cur !== me) return; over = true; mic(); if (cur === me) cur = null; error(e); end(); };
  cur = me;
  (async () => {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: true, autoGainControl: true } }); if (over) return mic();
    src = ac.createMediaStreamSource(stream); node = ac.createScriptProcessor(4096, 1, 1);
    node.onaudioprocess = e => { const f = e.inputBuffer.getChannelData(0); let s = 0; for (let i = 0; i < f.length; i += 8) s += f[i] * f[i]; level?.(Math.sqrt(s / f.length * 8)); live ? send(f) : queue.push(f.slice()); }; src.connect(node); node.connect(ac.destination);
    await load(progress); if (cur !== me) return; W.postMessage({ action: 'create', recognizerId: id, sampleRate: ac.sampleRate }); live = true; queue.splice(0).forEach(send); if (over) last();
    else progress(1);
  })().catch(fail);
  const last = () => { send(new Float32Array(Math.round(ac.sampleRate * .5))); out++; W.postMessage({ action: 'retrieveFinalResult', recognizerId: id }); setTimeout(finish, 4000); };
  return { stop() { if (over) return; over = true; const sr = ac.sampleRate; mic(); if (live) last(); else if (!stream) { cur = null; end(); } } };
}
