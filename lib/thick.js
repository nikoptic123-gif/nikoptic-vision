// Thickness of an uncut round lens (mm). Same maths as the Lens Demo thickness page.
export const CT = { 1.5: 2, 1.56: 1.7, 1.57: 1.7, 1.6: 1.5, 1.67: 1.3, 1.74: 1.2 };
/** P: power, n: index, D: diameter. zf/zb give the front and back surface height at radius r. */
export function thick(P, n, D) {
  const H = D / 2, F1 = P < 0 ? Math.max(.5, 4 + P * .25) : Math.max(Math.min(10, 4 + P * .6), P), F2 = P - F1, Z = Math.min(H, 400 / Math.max(Math.abs(F1), Math.abs(F2)));
  const R1 = (n - 1) * 1000 / F1, R2 = F2 === 0 ? 1e9 : (n - 1) * 1000 / F2, s = (R, y) => { y = Math.min(Math.abs(y), Z); return R > 0 ? R - Math.sqrt(Math.max(0, R * R - y * y)) : -(-R - Math.sqrt(Math.max(0, R * R - y * y))); };
  const raw = y => s(-R2, y) - s(R1, y), t0 = (P < 0 ? CT[n] || 1.5 : 1) - Math.min(raw(0), raw(H)), zf = r => -s(R1, r), zb = r => zf(r) - (raw(r) + t0);
  return { ct: raw(0) + t0, et: raw(H) + t0, zf, zb, H };
}
