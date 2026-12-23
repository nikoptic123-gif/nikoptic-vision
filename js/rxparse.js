// Turns spoken (Persian or English) or printed prescriptions into numbers.
const U = { 'صفر': 0, 'یک': 1, 'یه': 1, 'دو': 2, 'سه': 3, 'چهار': 4, 'چار': 4, 'پنج': 5, 'شش': 6, 'شیش': 6, 'هفت': 7, 'هشت': 8, 'نه': 9, 'ده': 10, 'یازده': 11, 'دوازده': 12, 'سیزده': 13, 'چهارده': 14, 'پانزده': 15, 'پونزده': 15, 'شانزده': 16, 'شونزده': 16, 'هفده': 17, 'هیفده': 17, 'هجده': 18, 'هیجده': 18, 'نوزده': 19, 'بیست': 20, 'سی': 30, 'چهل': 40, 'پنجاه': 50, 'شصت': 60, 'هفتاد': 70, 'هشتاد': 80, 'نود': 90, 'صد': 100, 'یکصد': 100,
  zero: 0, oh: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100 };
const FR = { 'نیم': .5, 'ربع': .25, half: .5, quarter: .25 };
const KEYS = [['R', /^(راست|او ?دی|od|right|آر)$/], ['L', /^(چپ|او ?اس|os|left|ال)$/], ['B', /^(هردو|دوچشم|both|ou)$/], ['sph', /^(اسفر|اسفیر|اسپر|اسفریک|نمره|sph|sphere)$/], ['cyl', /^(سیلندر|سیلندور|سیل|آستیگمات|آستیگماتیسم|cyl|cylinder)$/], ['ax', /^(محور|اکس|آکس|اکسیس|درجه|axis|ax|x|×)$/], ['add', /^(ادیشن|ادیشین|اد|ادد|add|addition)$/], ['pd', /^(پی‌?دی|pd)$/], ['fit', /^(فیتینگ|ارتفاع|fitting|height)$/]];
const FA = s => s.replace(/[۰-۹]/g, c => '۰۱۲۳۴۵۶۷۸۹'.indexOf(c)).replace(/[٠-٩]/g, c => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)).replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/٫/g, '.');
const q25 = v => Math.round(v * 4) / 4;
export function parseSpeech(text) {
  let s = ' ' + FA(text).toLowerCase().replace(/‌/g, ' ').replace(/[−–]/g, '-').replace(/[،؛:]/g, ' ') + ' ';
  s = s.replace(/پی ?دی/g, ' pd ').replace(/p\.? ?d\.?/g, ' pd ').replace(/او ?دی/g, ' راست ').replace(/او ?اس(?=\s)/g, ' چپ ').replace(/هر ?دو( ?چشم)?|دو چشم/g, ' هردو ').replace(/چشم/g, ' ').replace(/به ?علاوه|بعلاوه|\bplus\b/g, ' + ').replace(/منفی|منهای|\bminus\b|\bnegative\b/g, ' - ').replace(/مثبت|\bpositive\b/g, ' + ').replace(/پلانو|\bplano\b/g, ' صفر ').replace(/ممیز|اعشار|\bpoint\b/g, ' . ')
    .replace(/(\d)\s*[\/,]\s*(\d{2,3})(?!\d)/g, '$1.$2').replace(/سه ربع|three quarters?/g, ' _75 ').replace(/([+-])\s*(?=\d)/g, ' $1 ').replace(/([a-z])(\d)/g, '$1 $2');
  const tk = s.split(/\s+/).filter(Boolean), out = { R: {}, L: {}, notes: [] }; let eye = null, fld = null, sign = 0, nums = [], frac = null, dot = false, order = ['sph', 'cyl', 'ax', 'add'];
  const put = (f, v) => { const set = k => out[k][f] = v; if (f === 'pd') { if (eye && v < 45) set(eye === 'B' ? 'R' : eye); else out.pd = v; return; } if (f === 'add' || f === 'fit') { if (!eye || eye === 'B' || f === 'add' && out[eye === 'R' ? 'L' : 'R'].add == null) { if (eye && eye !== 'B' && f === 'fit') set(eye); else { set('R'); set('L'); } return; } }
    if (!eye) { set('R'); set('L'); } else if (eye === 'B') { set('R'); set('L'); } else set(eye); };
  const val = f => { // numbers said for one field
    if (!nums.length && frac == null) return null; const isInt = f === 'ax' || f === 'pd' || f === 'fit';
    let a = nums.slice(), t;
    if (a.some(x => String(x).includes('.'))) { t = a.reduce((p, c) => p + c, 0); if (frac) t += frac; return t; }
    if (isInt) { t = 0; for (const x of a) t = x === 100 && t > 0 && t < 10 ? t * 100 : t + x; if (frac) t += frac; return t; }
    if (a.length === 1 && a[0] >= 25 && a[0] % 25 === 0 && a[0] < 2600) return a[0] / 100 + (frac || 0);  // “175” → 1.75
    let tail = null; const n = a.length;
    if (n && a[n - 1] === 5 && (a[n - 2] === 70 || a[n - 2] === 20)) { tail = (a[n - 2] + 5) / 100; a = a.slice(0, -2); } else if (n && (a[n - 1] === 50 || a[n - 1] === 75 || a[n - 1] === 25)) { tail = a[n - 1] / 100; a = a.slice(0, -1); } else if (dot && n > 1 && a[n - 1] === 5) { tail = .5; a = a.slice(0, -1); }
    return a.reduce((p, c) => p + c, 0) + (tail || 0) + (frac || 0); };
  const flush = () => { let f = fld; const had = nums.length || frac != null; if (!had) return; if (!f) f = order.find(x => { const k = eye && eye !== 'B' ? eye : 'R'; return out[k][x] == null; }) || 'sph';
    let v = val(f); if (v != null) { if (f === 'ax') { v = Math.round(v); if (v === 0) v = 180; } else if (f === 'pd' || f === 'fit') v = Math.round(v * 2) / 2; else { v = q25(v); if (f === 'cyl' && !sign && v) { sign = -1; out.notes.push('cyl'); } if (sign < 0) v = -v; if (f === 'add') v = Math.abs(v); }
      const lim = { sph: 25, cyl: 10, ax: 180, add: 5, pd: 85, fit: 50 }[f]; if (Math.abs(v) <= lim) put(f, v); else out.notes.push(f); }
    nums = []; frac = null; sign = 0; dot = false; fld = null; };
  for (let i = 0; i < tk.length; i++) { const w = tk[i], k = KEYS.find(([, r]) => r.test(w));
    if (k) { flush(); if (/^[RLB]$/.test(k[0])) eye = k[0]; else fld = k[0]; continue; }
    if (w === '-' || w === '+') { if (nums.length || frac != null) flush(); sign = w === '-' ? -1 : 1; continue; }
    if (w === '.') { dot = true; continue; } if (w === '_75') { frac = .75; continue; } if (w === 'و' || w === 'and') continue;
    if (w in FR) { frac = FR[w]; continue; } if (w in U) { nums.push(U[w]); continue; }
    const m = w.match(/^(\d+(?:\.\d+)?)°?$/); if (m) { const v = +m[1]; if (nums.length && m[1].includes('.') ) flush(); nums.push(m[1].includes('.') ? v + 1e-9 : v); } }
  flush(); return out;
}
export function parsePrinted(text, conf = () => 100) { // auto-refractor slips and typed prescriptions
  const out = { R: {}, L: {}, notes: [] }; let eye = null; const fix = s => s.replace(/[Oo](?=[.,\d])/g, '0').replace(/,/g, '.').replace(/\s+/g, '').replace(/[−–—~]/g, '-');
  for (const ln of FA(text).split(/\n/)) {
    const L = ln.trim(); if (!L || conf(ln) < 62) continue; if (/(^|[^a-z])(r|od|o\.d|right|<r>)(?![a-z])/i.test(L)) eye = 'R'; else if (/(^|[^a-z])(l|os|o\.s|left|<l>)(?![a-z])/i.test(L)) eye = 'L';
    const m = L.match(/([+\-−–—~]\s?\d{1,2}[.,]\s?\d{2}|(?:0|O)[.,]00|pl(?:ano)?)\s*[|\/ ]*\s*([+\-−–—~]\s?\d{1,2}[.,]\s?\d{2}|(?:0|O)[.,]00)?\s*(?:[x×*@]|ax(?:is)?)?\s*(\d{1,3})?/i);
    if (m && eye && (m[2] || /sph|s\.?e|[+-]/i.test(L)) && !/p\.?d|add/i.test(L)) { out[eye].sph = q25(/^pl/i.test(m[1]) ? 0 : +fix(m[1])); if (m[2]) out[eye].cyl = q25(+fix(m[2])); if (m[3] && +m[3] <= 180) out[eye].ax = +m[3] || 180; }
    const a = L.match(/add[^\d+]*\+?\s?(\d[.,]\d{2})/i); if (a) { const v = q25(+fix(a[1])); if (eye && /r|l|od|os/i.test(L.split(/add/i)[0])) out[eye].add = v; else { out.R.add = v; out.L.add = v; } }
    const p = L.match(/p\.?\s?d\.?[^\d]*(\d{2}(?:[.,]\d)?)/i); if (p) out.pd = +fix(p[1]);
  }
  return out;
}
