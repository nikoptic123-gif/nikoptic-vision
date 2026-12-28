// EMAAR and RIVAL stock lenses, from Nikoptic's price list of Shahrivar 1405.
// r: [sphere from, sphere to, cylinder limit (minus form, null = not stated in the list), diameter, sphere step if it is not 0.25]
export const STOCK = [
  { id: 'e150', b: 'EMAAR', i: '1.50', c: '#1f6b3b', n: 'Crystal', col: 'Clear', r: [[-4, 6, -2], [-4, 4, -4]] },
  { id: 'e156p', b: 'EMAAR', i: '1.56', c: '#5d5b61', n: 'Photo React', s: 'Grey', col: 'Photochromic', r: [[-4, 4, -2], [-4, 0, -4]] },
  { id: 'e157', b: 'EMAAR', i: '1.57', c: '#0b2347', n: 'Hivex Blue Guard', s: 'Blue Control', col: 'Blue Control', hx: 1, r: [[-6, 6, -2], [-6, 6, -4]] },
  { id: 'e160m', b: 'EMAAR', i: '1.60', c: '#d23fa6', n: 'Multi Glare', s: 'MR-8 AS', col: 'Clear', r: [[-6, 6, -4]] },
  { id: 'e160t', b: 'EMAAR', i: '1.60', c: '#2540a8', n: 'Total Control', s: 'MR-8 AS, UV 406 nm, 3rd generation', col: 'Blue Control', r: [[-4, 0, -2], [.25, 6, -2], [-2, 2, -4]] },
  { id: 'e160', b: 'EMAAR', i: '1.60', c: '#f2b90c', d: 1, n: 'AS Crystal 1.60', s: 'MR-8 AS', col: 'Clear', r: [[-4, 6, -2], [-4, 0, -4]] },
  { id: 'e167', b: 'EMAAR', i: '1.67', c: '#c0181f', n: 'AS Crystal 1.67', s: 'MR-10 AS', col: 'Clear', r: [[-10, -2.25, -2], [-10, -2.25, -4], [2.25, 7, -3]] },
  { id: 'e167p', b: 'EMAAR', i: '1.67', c: '#6b6b6b', n: 'AS Photochromic', s: 'Spin coated, grey', col: 'Photochromic', r: [[-10, -2.25, -4], [-12, -10, -2], [-15, -12, 0, null, .5]] },
  { id: 'r156', b: 'RIVAL', i: '1.56', c: '#3f7d14', n: 'SHMC', coat: 'SHMC', col: 'Clear', r: [[-6, 6, -2], [-6, 6, -4], [6.25, 8, -4]] },
  { id: 'r156u', b: 'RIVAL', i: '1.56', c: '#e2590f', n: 'Ultra Tin', col: 'Clear', r: [[2.25, 6, -2, 60], [2.25, 6, -3, 60], [6.25, 10, -3, 55]] },
  { id: 'r156p', b: 'RIVAL', i: '1.56', c: '#77746f', n: 'Photo Grey', col: 'Photochromic', r: [[-6, 6, -2], [-4, 0, -4], [.25, 4, -4]] },
  { id: 'r156b', b: 'RIVAL', i: '1.56', c: '#1f52a5', n: 'Blue Control', col: 'Blue Control', r: [[-6, 6, -2], [-6, 6, -4]] },
  { id: 'r157', b: 'RIVAL', i: '1.57', c: '#087486', n: 'Hivex', col: 'Clear', hx: 1, r: [[-6, 6, -2], [-6, 6, -4]] },
  { id: 'r167', b: 'RIVAL', i: '1.67', c: '#8a2a10', n: 'AS SHMC', coat: 'SHMC', col: 'Clear', r: [[-10, -2.25, -2], [-10, -2.25, -4], [-16, -10.5, 0, null, .5]] },
  { id: 'r174', b: 'RIVAL', i: '1.74', c: '#3b1663', n: 'D AS SHMC', s: 'Blue Coating', coat: 'SHMC, blue', col: 'Clear', r: [[-10, -2.25, -4], [-12, -10.25, -2.5], [-13, -12.25, -2], [-15, -13.5, 0, null, .5]] }
];
export const stockOf = d => { const [g, id] = String(d || '').split('|'); return / stock$/.test(g) ? STOCK.find(q => q.id === id) : null; };
/** 'yes', 'ask' (in the sphere range, cylinder limit not stated) or 'no'. Plus cylinders are read in minus form. */
export function fits(s, e) {
  if (e?.sph == null) return null; let S = +e.sph, C = +(e.cyl || 0); if (C > 0) { S += C; C = -C; } let a = 'no';
  for (const [x, y, c, , st] of s.r) if (S >= x - .001 && S <= y + .001 && !(st && Math.abs(S / st - Math.round(S / st)) > .01)) { if (c == null) a = 'ask'; else if (C >= c - .001) return 'yes'; } return a;
}
