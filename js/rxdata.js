// Made-to-order (Rx) lenses exactly as the order form of nikoptic.com offers them: design > index > material. Read on 28 Dec 2026.
// W White, B/G photochromic brown/grey, 8 Transitions GEN 8, S Transitions GEN S, N NuPolar, P Polarized, T Transitions Polarized grey, H Hivex white, h Hivex photochromic, Y Poly white, V Trivex white, L LensLet white, D D.I.M.S white, A LensLet H.A.L.T white
const M = { W: ['White'], B: ['Photochromic Brown'], G: ['Photochromic Gray'], 8: ['Transitions GEN 8 Gray', 'Transitions GEN 8 Brown', 'Transitions GEN 8 Green'], S: ['Transitions GEN S Gray', 'Transitions GEN S Brown', 'Transitions GEN S Green'], s: ['Transitions GEN S Gray', 'Transitions GEN S Brown'], e: ['Transitions GEN S Green'], N: ['NuPolar Gray', 'NuPolar Brown', 'NuPolar Green'], n: ['NuPolar Gray', 'NuPolar Brown'], g: ['NuPolar Gray'], P: ['Polarized Gray', 'Polarized Brown', 'Polarized Green'], p: ['Polarized Gray', 'Polarized Green'], T: ['Transitions Polarized Gray'], H: ['Hivex White'], h: ['Hivex Photochromic Gray', 'Hivex Photochromic Brown'], Y: ['Poly White'], V: ['Trivex White'], L: ['LensLet White'], D: ['D.I.M.S White'], A: ['LensLet H.A.L.T White'], b: ['NuPolar Green', 'NuPolar Brown'] };
const R = {
  'RIVAL bifocal': { Executive: '1.60H', Shadow: '1.50W 1.56BG 1.60WBG8H 1.67W8 1.74W', 'Top 28': '1.50W 1.56BG 1.57W' },
  'RIVAL progressive': { Normal: '', Grand: '1.50W8 1.56BG 1.59Y 1.60WBG8Y 1.67W8 1.74W8', Pro: '1.50W8P 1.56BG 1.59Y 1.60WBG8H 1.67W8 1.74W' },
  'RIVAL single vision': { Power: '1.50W8P 1.56BG 1.59Y 1.60WBG8pHh 1.67WBG8P 1.74W', Remove: '1.50W8P 1.56BG 1.59Y 1.60WBG8PHh 1.67WBG8P 1.74W' },
  'RIVAL lifestyle': { 'Office Type': '1.50W 1.60W 1.67W 1.74W', Kids: '1.50W 1.56BG 1.60W8 1.67W8 1.74W', 'Drive Pro': '1.50WP 1.56BG 1.60W8P 1.67WG8P 1.74W', 'Sport Pro': '1.50WBGP 1.60W8P 1.67W8P 1.74W', 'Anti Fatigue': '1.50WBG8 1.53W8 1.60WBG8 1.67WBG8 1.74WBG' },
  'EMAAR bifocal': { Shade: '1.50WBGS 1.60WS 1.67Wg 1.74W', 'Up 28': '1.50WBG' },
  'EMAAR progressive': { Fine: '1.50WSNT 1.53VS 1.56BG 1.60WBGs 1.67WBGS 1.74WBGs', Better: '1.50WSNT 1.53VS 1.56BG 1.60WBGSN 1.67WBGSN 1.74WS', Top: '1.50WS 1.53VS 1.56BG 1.60WBGS 1.67WBGSn 1.74Ws', 'Max level': '1.50WSN 1.53WS 1.56BG 1.60WBGSN 1.67WBGSN 1.74WS', AI: '1.50WS 1.53S 1.56BG 1.60WBGS 1.67WBGS 1.74WS', VR: '1.50WS 1.53S 1.56BG 1.60WBGS 1.67WBGS 1.74WS' },
  'EMAAR single vision': { Version: '1.50WSN 1.53VS 1.56BG 1.60WBGSN 1.67WBGSN 1.74WS', Monopol: '1.50WBGSNT 1.53Vs 1.56BG 1.60WBGSN 1.67WBGSN 1.74WS', Multi: '1.50WBST 1.53VS 1.56BG 1.60WBGSN 1.67WBGSN 1.74WS', AI: '1.50WSN 1.53S 1.56BG 1.60WBGSN 1.67WBGSN 1.74WS', VR: '' },
  'EMAAR lifestyle': { 'Office Pro': '1.50W 1.53V 1.60W 1.67W 1.74W', Energy: '1.50WBGSbT 1.53V 1.56BG 1.60WS 1.67WS 1.74We' },
  'EMAAR myopia control': Object.fromEntries(['Myotech 1', 'Myotech 2', 'Contrast', 'PRO', 'ZONES', 'PAL'].map(d => [d, '1.50LD 1.53V 1.56BG 1.59A 1.60LDS 1.67LDS 1.74W'])) };
export const PROD = Object.fromEntries(Object.entries(R).map(([g, d]) => [g, Object.keys(d)]));
const ALL = '1.50W 1.56BG 1.60W 1.67W 1.74W';
/** { index: [materials] } for "EMAAR single vision|Version" */
export function options(key) { const [g, d] = key.split('|'), s = R[g]?.[d]; return Object.fromEntries((s || ALL).split(' ').map(t => [t.slice(0, 4), [...t.slice(4)].flatMap(c => M[c])])); }
export const listed = key => { const [g, d] = key.split('|'); return !!R[g]?.[d]; };
export const COAT = ['HARDCOATING', 'NANO', 'NANO+UV', 'Inside NANO', 'Inside NANO+UV', 'NATURAL', 'Inside NATURAL', 'NATURAL PLUS', 'LRC Low Reflection', 'Anti Glare Purple', 'BLUECONTROL', 'BLUETECH', 'CARVISION', 'CONTRAST', 'P-ACHROMATIC', 'Dark Vision Yellow', 'GOLD MIRROR', 'FIRE MIRROR', 'SILVER MIRROR', 'BLUE MIRROR', 'PINK MIRROR'];
// the rest of the website's Rx form
export const MORE = [['prism', 'Prism', 1], ['bp', 'Prism base', ['', 'UP', 'DOWN', 'IN', 'OUT', 'IN/UP', 'IN/DOWN', 'OUT/UP', 'OUT/DOWN'], 1], ['dc', 'DC (mm)', 1], ['npd', 'Near PD', 1]];
export const MOREF = [['panto', 'Panto °'], ['ffa', 'FFA °'], ['bvd', 'BVD mm'], ['corridor', 'Corridor', ['auto', '14 mm', '16 mm', '18 mm']], ['tint', 'Colour type', ['', 'Full', 'Gradual', 'Same as sample']], ['prev', 'Previous lens', ['', 'Single vision', 'Bifocal', 'Progressive']], ['age', 'Age'], ['height', 'Height cm']];
