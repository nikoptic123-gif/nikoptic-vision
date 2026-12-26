// The customer's own photo as a turned 3D head: depth from the 478 face points, the photo as its skin.
import * as THREE from 'three';
import { loadImage } from './core.js';

let seg = null;
/** Cuts the person out of the room; returns a canvas whose alpha is the person, or null. */
export async function cutout(src) {
  try {
    const { FilesetResolver, ImageSegmenter } = await import('../lib/vision_bundle.mjs');
    seg ||= ImageSegmenter.createFromOptions(await FilesetResolver.forVisionTasks(new URL('../lib/wasm', import.meta.url).href), { baseOptions: { modelAssetPath: new URL('../models/person.tflite', import.meta.url).href, delegate: 'CPU' }, runningMode: 'IMAGE', outputConfidenceMasks: true, outputCategoryMask: false });
    const k = Math.min(1, 768 / Math.max(src.width, src.height)), c = document.createElement('canvas'); c.width = Math.round(src.width * k); c.height = Math.round(src.height * k); const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(src, 0, 0, c.width, c.height);
    const r = (await seg).segment(c), m = r.confidenceMasks.at(-1), a = m.getAsFloat32Array(), im = g.createImageData(m.width, m.height); let n = 0; for (let i = 0; i < a.length; i++) { const v = Math.max(0, Math.min(1, (a[i] - .45) / .45)); n += v; im.data[i * 4 + 3] = v * 255; } r.close?.(); if (n < a.length * .05) return null;
    c.width = m.width; c.height = m.height; g.putImageData(im, 0, 0); return c;
  } catch (e) { console.error(e); seg = null; return null; }
}

export async function face3d(photo, w, h, o = {}) {
  const img = await loadImage(photo.url), W = photo.w, Hh = photo.h, lm = photo.lm; if (!lm) return null;
  const P = lm.map(p => [p.x * W, p.y * Hh, -(p.z || 0) * W]), dist = (a, b) => Math.hypot(P[a][0] - P[b][0], P[a][1] - P[b][1]);
  const fw = dist(234, 454), fh = dist(10, 152), roll = Math.atan2(P[454][1] - P[234][1], P[454][0] - P[234][0]), cx = (P[10][0] + P[152][0]) / 2, cy = (P[10][1] + P[152][1]) / 2, zm = P[1][2];
  const { FaceLandmarker: F } = await import('../lib/vision_bundle.mjs'), chain = c => c.map(e => e.start);
  const ov = chain(F.FACE_LANDMARKS_FACE_OVAL).map(i => P[i]);
  const inside = (x, y) => { let c = false; for (let i = 0, j = ov.length - 1; i < ov.length; j = i++) if ((ov[i][1] > y) !== (ov[j][1] > y) && x < (ov[j][0] - ov[i][0]) * (y - ov[i][1]) / (ov[j][1] - ov[i][1]) + ov[i][0]) c = !c; return c; };
  const rim = (x, y) => { let b = 1e9; for (let i = 0, j = ov.length - 1; i < ov.length; j = i++) { const ax = ov[j][0], ay = ov[j][1], dx = ov[i][0] - ax, dy = ov[i][1] - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1))); b = Math.min(b, Math.hypot(x - ax - dx * t, y - ay - dy * t)); } return b; };
  const cut = await cutout(img); const NX = 120, NY = 150, pos = [], uv = [], al = [], idx = [], x0 = cx - fw * 1.1, x1 = cx + fw * 1.1, y0 = cy - fh * 1.02, y1 = cy + fh * 1.12, s2 = 2 * (fw * .042) ** 2, ss = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let j = 0; j <= NY; j++) for (let i = 0; i <= NX; i++) {
    const x = x0 + (x1 - x0) * i / NX, y = y0 + (y1 - y0) * j / NY, isIn = inside(x, y), d = isIn ? 0 : rim(x, y) / fw; let sw = 1e-30, sz = 0;
    for (const p of P) { const q = (x - p[0]) ** 2 + (y - p[1]) ** 2, k = Math.exp(-q / (s2 * (1 + d * 60))); sw += k; sz += k * p[2]; }
    const up = (cy - y) / fh, low = ss(.30, .58, (y - cy) / fh), mixz = (a, b) => a + (b - a) * low, z = sz / sw - zm - fw * mixz(.62 * (1 - Math.exp(-((d / .34) ** 2))), .30 * (1 - Math.exp(-((d / .12) ** 2))));
    // hair above the face stays, the room behind fades out
    const lim = cut ? 1.1 : up > .3 ? .50 : low > .5 ? .62 : .20 + .30 * ss(.0, .35, up), edge = Math.min(x, W - x, y, Hh - y) / fw;
    pos.push(x - cx, cy - y, z); uv.push(x / W, 1 - y / Hh); al.push((1 - ss(lim * .72, lim * 1.12, d)) * ss(0, .06, edge) * (1 - ss(.86, 1.08, (y - cy) / fh)));
  }
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) { const a = j * (NX + 1) + i, b = a + 1, c = a + NX + 1, e = c + 1; if (al[a] + al[b] + al[c] + al[e] > .02) idx.push(a, c, b, b, c, e); }
  const was = THREE.ColorManagement.enabled, cv = document.createElement('canvas'), r = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true, preserveDrawingBuffer: true }); r.setPixelRatio(1); r.setSize(w, h, false); r.setClearColor(0, 0); r.outputColorSpace = THREE.LinearSRGBColorSpace;
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('al', new THREE.Float32BufferAttribute(al, 1)); g.setIndex(idx); g.computeVertexNormals();
  const k = Math.min(1, 2048 / Math.max(img.width, img.height)), tc = document.createElement('canvas'); tc.width = img.width * k; tc.height = img.height * k; tc.getContext('2d').drawImage(img, 0, 0, tc.width, tc.height); const mc = document.createElement('canvas'); mc.width = cut?.width || 2; mc.height = cut?.height || 2; { const g = mc.getContext('2d'); g.fillStyle = cut ? '#000' : '#fff'; g.fillRect(0, 0, mc.width, mc.height); if (cut) { const q = document.createElement('canvas'); q.width = cut.width; q.height = cut.height; const h = q.getContext('2d'); h.fillStyle = '#fff'; h.fillRect(0, 0, q.width, q.height); h.globalCompositeOperation = 'destination-in'; h.drawImage(cut, 0, 0); g.drawImage(q, 0, 0); } } const mt = new THREE.CanvasTexture(mc); mt.colorSpace = THREE.NoColorSpace;
  const tex = new THREE.CanvasTexture(tc); tex.colorSpace = THREE.NoColorSpace; tex.anisotropy = 8;
  const m = new THREE.ShaderMaterial({ transparent: true, uniforms: { t: { value: tex }, k: { value: mt } }, vertexShader: 'attribute float al; varying float vA; varying vec2 vU; varying vec3 vN; void main(){ vA = al; vU = uv; vN = normalMatrix * normal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: 'uniform sampler2D t, k; varying float vA; varying vec2 vU; varying vec3 vN; void main(){ float A = vA * texture2D(k, vU).r; if (A < .02) discard; vec3 n = normalize(vN), c = texture2D(t, vU).rgb; float l = .80 + .30 * max(0., dot(n, normalize(vec3(-.55, .45, .75)))); c *= l; c += .10 * pow(max(0., 1. - n.z), 3.); gl_FragColor = vec4(c, A); }' });
  const grp = new THREE.Group(), mesh = new THREE.Mesh(g, m); grp.add(mesh);
  // measuring mesh over the far cheek, like a scan
  const lp = [], la = []; for (const e of F.FACE_LANDMARKS_TESSELATION) { const a = P[e.start], b = P[e.end]; for (const q of [a, b]) { lp.push(q[0] - cx, cy - q[1], q[2] - zm + fw * .012); la.push(ss(-.05, .42, (q[0] - cx) / fw * (o.turn < 0 ? -1 : 1))); } }
  const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3)); lg.setAttribute('la', new THREE.Float32BufferAttribute(la, 1));
  grp.add(new THREE.LineSegments(lg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { c: { value: new THREE.Color(o.line || '#ffffff') } }, vertexShader: 'attribute float la; varying float v; void main(){ v = la; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: 'uniform vec3 c; varying float v; void main(){ gl_FragColor = vec4(c, v * .55); }' })));
  const sc = new THREE.Scene(), cam = new THREE.PerspectiveCamera(20, w / h, 1, 1e5), D = fh * 1.74 / 2 / Math.tan(10 * Math.PI / 180); mesh.position.z = 0; const pivot = new THREE.Group(); grp.position.z = fw * .45; grp.rotation.z = roll; pivot.add(grp); pivot.rotation.set(o.tilt ?? .06, (o.turn ?? .5), 0); sc.add(pivot);
  cam.position.set(0, fh * .06, D); cam.lookAt(0, fh * .06, 0); r.render(sc, cam);
  const out = document.createElement('canvas'); out.width = w; out.height = h; out.getContext('2d').drawImage(cv, 0, 0); g.dispose(); lg.dispose(); m.dispose(); tex.dispose(); mt.dispose(); r.dispose(); r.forceContextLoss(); THREE.ColorManagement.enabled = was; return out;
}
