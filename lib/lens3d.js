// Realistic round glass lens (clear faces, polished silver edge) shared by the Lens Demo and Lens Studio.
const VS = `attribute float part; attribute float ev; attribute float rr; varying vec3 vN, vP; varying float vPart, vE, vR; varying vec3 vD; uniform float uR;
void main(){ vPart = part; vE = ev; vR = rr; vN = normalMatrix * normal; vec4 m = modelViewMatrix * vec4(position, 1.); vP = m.xyz; vD = (m.xyz - (modelViewMatrix * vec4(0., 0., 0., 1.)).xyz) / uR; gl_Position = projectionMatrix * m; }`;
const FS = `precision highp float; varying vec3 vN, vP; varying float vPart, vE, vR; varying vec3 vD; uniform float uBack, uA, uReal;
float sb(float a, float b, float x){ return smoothstep(a, b, x); }
// photo-studio reflections: large white softboxes separated by lavender-grey
vec3 studio(vec3 r){
  float u = r.y * .75 + r.x * .30, f = vD.y * 1.15 - vD.x * .42 - vD.z * .75;      // slides as the lens turns
  float w = .5 + .5 * cos(f * 2.35 + u * 1.5 - .35);
  vec3 c = mix(vec3(.80, .81, .885), vec3(1.), sb(.18, .80, w));
  float g = length(vec2(vD.x * .8 - .9, f * .8 + u * .5 - 1.25)), k = length(vec2(vD.x * .8 + .25, f * .8 + u * .5 + 2.05));
  c -= vec3(.042, .040, .026) * sb(1.36, 1.35, g) * sb(.2, 1.35, g);
  c -= vec3(.036, .034, .020) * sb(1.72, 1.71, k) * sb(1.38, 1.40, k);
  return c; }
vec3 metal(vec3 r){
  float a = atan(r.x, r.z * .6 + .4);
  float s = .5 + .5 * sin(a * 3.4 + .5 + r.y * 1.4), k = .5 + .5 * sin(a * 7.3 - 1.1);
  float v = mix(.34, 1., sb(.10, .80, s)); v = mix(v, v * .62 + .06, sb(.72, .98, k) * .75); v += .30 * sb(.93, 1., s);
  return mix(vec3(.90, .90, 1.02), vec3(1.), sb(.5, 1., v)) * v; }
void main(){
  vec3 N = normalize(vN), V = uReal > 1.5 ? vec3(0., 0., 1.) : normalize(-vP); if (!gl_FrontFacing) N = -N;
  vec3 r = reflect(-V, N); float nv = clamp(dot(N, V), 0., 1.), fr = pow(1. - nv, 4.);
  vec3 c; float a;
  if (uReal > 2.5) { // showroom: solid white ground edge, crystal clear faces
    if (vPart > 1.5) { float l = clamp(.56 + .30 * N.y + .26 * N.z - .24 * N.x, 0., 1.); c = mix(vec3(.50, .58, .70), vec3(1.), sb(.05, .85, l)); c *= 1. - .10 * sb(.55, 1., vE); if (uBack > .5) c *= vec3(.80, .86, .92); a = 1.; }
    else { float f = pow(1. - nv, 3.5), w1 = sb(.30, .36, r.y) * sb(.86, .80, r.y) * sb(-.64, -.58, r.x) * sb(.48, .42, r.x); c = mix(vec3(.55, .78, .90), vec3(1.), max(w1, f)); a = .05 + .42 * f + .13 * w1; if (uBack > .5) a *= .45; }
    gl_FragColor = vec4(c, clamp(a, 0., 1.)); return; }
  if (uReal > .5) {
    if (vPart > 1.5) { // ground edge: frosted, bright where light enters
      float l = .60 + .30 * N.y + .16 * N.x, e = sb(0., .10, vE) * sb(1., .90, vE);
      c = mix(vec3(.96, .985, .99), vec3(.60, .70, .73) * (l + .34), .60 + .32 * e); c += .10 * sb(.05, .0, abs(vE - .5) - .02); a = uBack > .5 ? .42 : .94;
    } else {
      float f = .035 + .75 * pow(1. - nv, 4.5);
      float w1 = sb(.34, .37, r.y) * sb(.80, .77, r.y) * sb(-.62, -.58, r.x) * sb(.46, .42, r.x), w2 = sb(.60, .64, r.x) * sb(.90, .86, r.x) * sb(-.35, -.3, r.y) * sb(.7, .65, r.y);
      float s = max(w1, w2 * .7) * (uReal > 1.5 ? .22 : 1.); c = mix(vec3(.66, .74, .78), vec3(1.), max(s, f)); vec3 ar = vec3(.62, .93, .80); c = mix(c, ar, .30 * s * (1. - f));
      a = .045 + f * .55 + s * .20; float rim = sb(.90, 1., vR); a += rim * .10; if (uBack > .5) a *= .5; if (uReal > 1.5) a *= .5; }
    gl_FragColor = vec4(clamp(c, 0., 1.), clamp(a, 0., 1.)); return; }
  if (vPart > 1.5) {                                   // polished edge
    c = metal(r);
    float fw = max(fwidth(vE), .001), top = sb(.07 + fw, .03, vE), bot = sb(.95 - fw, 1., vE), ln = sb(.014 + fw * .9, .010, abs(vE - .34)) * min(1., .03 / fw);
    c = mix(c, vec3(1.), ln * .75); c = mix(c, vec3(1.), top * .95); c = mix(c, c * .62, bot);
    a = .97;
    if (uBack > .5) { c = mix(c, vec3(.95, .953, .975), .80); a = .38; }
  } else {
    c = studio(r);
    c = mix(c, vec3(.70, .71, .80), sb(.88, 1., vR) * .22);          // darker toward the rim: glass gets deeper
    float ring = sb(.955, .966, vR) * sb(.986, .976, vR); c = mix(c, vec3(1.), ring * .95);
    float ol = sb(.990, .998, vR); c = mix(c, vec3(.50, .51, .60), ol * .75);
    a = mix(.74, .96, fr); a = max(a, max(ring * .95, ol * .9)); a += .16 * sb(.93, 1., c.r) ;
    if (uBack > .5) { a *= .45; }
    a = mix(max(ring * .55, ol * .6) , a, uA);
  }
  gl_FragColor = vec4(clamp(c, 0., 1.), clamp(a, 0., 1.)); }`;

/** zf/zb: surface height (mm) at radius r for front and back; R: lens radius. */
export function makeLens(THREE, zf, zb, R) {
  const NA = 160, NR = 28, pos = [], nor = [], part = [], ev = [], idx = [];
  const rr = [], push = (x, y, z, nx, ny, nz, p, e) => { rr.push(Math.hypot(x, y) / R); pos.push(x, y, z); nor.push(nx, ny, nz); part.push(p); ev.push(e); return part.length - 1; };
  const mid = (zf(0) + zb(0)) / 2;
  for (const face of [0, 1]) {
    const z = face ? zb : zf, sg = face ? -1 : 1, rows = [];
    for (let i = 0; i <= NR; i++) { const r = R * i / NR, h = .05, dz = (z(Math.min(R, r + h)) - z(Math.max(0, r - h))) / (Math.min(R, r + h) - Math.max(0, r - h)), l = Math.hypot(dz, 1), row = [];
      for (let j = 0; j <= NA; j++) { const t = j / NA * Math.PI * 2, c = Math.cos(t), s = Math.sin(t); row.push(push(r * c, r * s, z(r) - mid, sg * -dz * c / l, sg * -dz * s / l, sg / l, face, 0)); }
      rows.push(row); }
    for (let i = 0; i < NR; i++) for (let j = 0; j < NA; j++) { const a = rows[i][j], b = rows[i][j + 1], c = rows[i + 1][j], d = rows[i + 1][j + 1]; face ? idx.push(a, d, c, a, b, d) : idx.push(a, c, d, a, d, b); }
  }
  const e0 = [], e1 = [];
  for (let j = 0; j <= NA; j++) { const t = j / NA * Math.PI * 2, c = Math.cos(t), s = Math.sin(t); e0.push(push(R * c, R * s, zf(R) - mid, c, s, 0, 2, 0)); e1.push(push(R * c, R * s, zb(R) - mid, c, s, 0, 2, 1)); }
  for (let j = 0; j < NA; j++) idx.push(e0[j], e1[j], e1[j + 1], e0[j], e1[j + 1], e0[j + 1]);
  return build(THREE, { pos, nor, part, ev, rr, idx }, R, { R, te: zf(R) - zb(R) });
}
function build(THREE, d, R, info, uA = 1, real = 0) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(d.pos, 3)); g.setIndex(d.idx);
  if (d.nor) g.setAttribute('normal', new THREE.Float32BufferAttribute(d.nor, 3)); else g.computeVertexNormals();
  g.setAttribute('part', new THREE.Float32BufferAttribute(d.part, 1)); g.setAttribute('ev', new THREE.Float32BufferAttribute(d.ev, 1)); g.setAttribute('rr', new THREE.Float32BufferAttribute(d.rr, 1));
  const mk = back => new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, transparent: true, depthWrite: false, toneMapped: false, side: back ? THREE.BackSide : THREE.FrontSide, uniforms: { uR: { value: R }, uBack: { value: back ? 1 : 0 }, uA: { value: uA }, uReal: { value: real } } });
  const o = new THREE.Group(), m0 = new THREE.Mesh(g, mk(true)), m1 = new THREE.Mesh(g, mk(false)); m0.renderOrder = 1; m1.renderOrder = 2; o.add(m0, m1);
  o.userData = info; return o;
}
/** Lens cut to a frame: contour = [[x,y]…] counter-clockwise in mm around (0,0); zf/zb = surface heights at (x,y). */
export const BEV = { h: .6, w: .55, at: t => Math.min(1.4, Math.max(.35, t * .34)) }; // V bevel: height, half width, distance from the front edge
export function makeCutLens(THREE, contour, zf, zb, real = 1) {
  const N = contour.length, NR = 22, pos = [], part = [], ev = [], rr = [], idx = [], R = Math.max(...contour.map(p => Math.hypot(p[0], p[1])));
  const push = (x, y, z, p, e, r) => { pos.push(x, y, z); part.push(p); ev.push(e); rr.push(r); return part.length - 1; };
  for (const f of [0, 1]) { const z = f ? zb : zf, c0 = push(0, 0, z(0, 0), f, 0, 0), rows = [];
    for (let i = 1; i <= NR; i++) rows.push(contour.map(([x, y]) => push(x * i / NR, y * i / NR, z(x * i / NR, y * i / NR), f, 0, i / NR)));
    for (let j = 0; j < N; j++) { const k = (j + 1) % N; f ? idx.push(c0, rows[0][k], rows[0][j]) : idx.push(c0, rows[0][j], rows[0][k]); }
    for (let i = 1; i < NR; i++) for (let j = 0; j < N; j++) { const k = (j + 1) % N, a = rows[i - 1][j], b = rows[i - 1][k], c = rows[i][j], d = rows[i][k]; f ? idx.push(a, d, c, a, b, d) : idx.push(a, c, d, a, d, b); } }
  if (real === 3) { // edge wall with a real V bevel
    const rows = [], q = contour.map(([x, y]) => { const a = zf(x, y), b = zb(x, y), t = a - b, z = a - BEV.at(t), w = Math.min(BEV.w, BEV.at(t) * .9, (t - BEV.at(t)) * .9), l = Math.hypot(x, y), o = 1 + BEV.h / l; return [[x, y, a], [x, y, z + w], [x * o, y * o, z], [x, y, z - w], [x, y, b]]; });
    for (let i = 0; i < 4; i++) { const A = q.map(v => push(...v[i], 2, i / 4, 1)), B = q.map(v => push(...v[i + 1], 2, (i + 1) / 4, 1)); for (let j = 0; j < N; j++) { const k = (j + 1) % N; idx.push(A[j], B[j], B[k], A[j], B[k], A[k]); } }
    return build(THREE, { pos, part, ev, rr, idx }, R, { R }, 1, real); }
  const e0 = contour.map(([x, y]) => push(x, y, zf(x, y), 2, 0, 1)), e1 = contour.map(([x, y]) => push(x, y, zb(x, y), 2, 1, 1));
  for (let j = 0; j < N; j++) { const k = (j + 1) % N; idx.push(e0[j], e1[j], e1[k], e0[j], e1[k], e0[k]); }
  return build(THREE, { pos, part, ev, rr, idx }, R, { R }, 1, real);
}
/** Soft studio shadow under a floating lens. */
export function makeShadow(THREE) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, toneMapped: false, uniforms: {},
    vertexShader: 'varying vec2 u; void main(){ u = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: 'varying vec2 u; void main(){ float d = length(u); float a = .38 * exp(-d * d * 6.5) + .14 * exp(-d * d * 2.6); a *= smoothstep(1., .75, d); gl_FragColor = vec4(.27, .27, .36, a); }' }));
  m.renderOrder = 0; return m;
}
export function placeShadow(THREE, sh, lens, x, y, z) {
  const n = new THREE.Vector3(0, 0, 1).applyQuaternion(lens.quaternion), R = lens.userData.R, t = lens.userData.te / 2;
  sh.scale.set((R * Math.sqrt(Math.max(0, 1 - n.x * n.x)) + t * Math.abs(n.x)) * 1.35 + 5, 5.5 + 3 * Math.sqrt(Math.max(0, 1 - n.z * n.z)), 1); sh.position.set(x, y, z);
}
const E = (T, x, y, z) => new T.Quaternion().setFromEuler(new T.Euler(x, y, z, 'ZYX'));
export const VIEWS = { '3d': T => E(T, -1.10, 0, .40), front: T => E(T, 0, 0, 0), side: T => E(T, 0, -Math.PI / 2, 0), back: T => E(T, 0, Math.PI, 0) };
/** One shared orientation for every lens: drag turns it to any angle, or it turns by itself. */
export class Turn {
  constructor(T, onChange) { this.T = T; this.q = VIEWS['3d'](T); this.to = null; this.auto = true; this.view = '3d'; this.v = [0, 0]; this.cb = onChange || (() => {}); this.t = 0; }
  set(v) { this.view = v; this.auto = false; this.v = [0, 0]; this.to = VIEWS[v](this.T); this.cb(); }
  toggle() { this.auto = !this.auto; this.v = [0, 0]; if (this.auto) { this.to = null; this.view = ''; } this.cb(); }
  spin(dx, dy) { const T = this.T, q = new T.Quaternion().setFromEuler(new T.Euler(dy, dx, 0)); this.q.premultiply(q).normalize(); }
  bind(el) { el.style.touchAction = 'none'; el.style.cursor = 'grab'; let p = null;
    el.addEventListener('pointerdown', e => { p = [e.clientX, e.clientY]; this.to = null; this.v = [0, 0]; if (this.auto || this.view) { this.auto = false; this.view = ''; this.cb(); } el.setPointerCapture(e.pointerId); el.style.cursor = 'grabbing'; });
    el.addEventListener('pointermove', e => { if (!p) return; const dx = (e.clientX - p[0]) * .011, dy = (e.clientY - p[1]) * .011; p = [e.clientX, e.clientY]; this.v = [dx, dy]; this.spin(dx, dy); });
    const up = () => { p = null; this.held = 0; el.style.cursor = 'grab'; }; el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); this.isHeld = () => !!p; }
  step(t) { const dt = Math.min(50, t - (this.t || t)); this.t = t;
    if (this.auto) this.spin(dt * .00045, 0);
    else if (this.to) { this.q.slerp(this.to, 1 - Math.exp(-dt * .008)); if (this.q.angleTo(this.to) < .002) { this.q.copy(this.to); this.to = null; } }
    else if (Math.abs(this.v[0]) + Math.abs(this.v[1]) > .0005) { this.v = this.v.map(x => x * Math.exp(-dt * .005)); this.spin(this.v[0], this.v[1]); } }
}
