// Scanning animation shown over a photo while it is being analysed.
// scanFx(stage, picture, work, {title, doc}) runs work(fx) and keeps the scan visible for at least one full sweep.
export async function scanFx(stage, pic, work, { title = 'Scanning…', doc = false, min = 1900 } = {}) {
  stage.querySelector('.scanfx')?.remove(); const el = document.createElement('div'); el.className = 'scanfx'; el.innerHTML = '<canvas></canvas><p role="status"></p>'; el.lastChild.textContent = title; stage.append(el);
  const cv = el.firstChild, g = cv.getContext('2d'), t0 = performance.now(), still = matchMedia('(prefers-reduced-motion: reduce)').matches; let lm = null, tl = 0, raf = 0, zoom = 0;
  const draw = now => {
    const d = Math.min(2, devicePixelRatio || 1), w = Math.round(el.clientWidth * d), h = Math.round(el.clientHeight * d); if (!w) return raf = requestAnimationFrame(draw); if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    const W = pic.width, H = pic.height; let s = Math.min(w / W, h / H), x = (w - W * s) / 2, y = (h - H * s) / 2, bx = [x, y, W * s, H * s];
    if (lm) { let a = 1, b = 0, c = 1, e = 0; for (const p of lm) { a = Math.min(a, p.x); b = Math.max(b, p.x); c = Math.min(c, p.y); e = Math.max(e, p.y); } zoom += (1 - zoom) * .07; const S = Math.max(s, Math.min(w / ((b - a) * W * 1.5), h / ((e - c) * H * 1.35))), X = w / 2 - (a + b) / 2 * W * S, Y = h / 2 - (c + e) / 2 * H * S; s += (S - s) * zoom; x += (X - x) * zoom; y += (Y - y) * zoom; const m = .06; bx = [x + (a - m * (b - a)) * W * s, y + (c - m * (e - c)) * H * s, (b - a) * (1 + 2 * m) * W * s, (e - c) * (1 + 2 * m) * H * s]; }
    g.fillStyle = '#120e26'; g.fillRect(0, 0, w, h); g.drawImage(pic, x, y, W * s, H * s); g.fillStyle = 'rgba(18,14,38,.28)'; g.fillRect(0, 0, w, h);
    const [X, Y, BW, BH] = bx, ph = (now - t0) / 1500, f = still ? .5 : .5 - .5 * Math.cos(ph * Math.PI * 2 * .62), ly = Y + BH * f;
    if (lm) { const age = (now - tl) / 900; for (let i = 0; i < 468; i++) { const p = lm[i], q = Math.max(0, Math.min(1, age * 1.6 - (p.y * H * s + y - Y) / BH)); if (!q) continue; const px = x + p.x * W * s, py = y + p.y * H * s, near = Math.max(0, 1 - Math.abs(py - ly) / (BH * .13)); g.globalAlpha = q * (.6 + .4 * near); g.fillStyle = near > .3 ? '#ff8fd0' : '#fff'; const r = (1.5 + near * 1.3) * d; g.fillRect(px - r / 2, py - r / 2, r, r); } g.globalAlpha = 1; }
    const gr = g.createLinearGradient(0, ly - BH * .16, 0, ly); gr.addColorStop(0, 'rgba(227,30,143,0)'); gr.addColorStop(1, 'rgba(227,30,143,.38)'); g.fillStyle = gr; g.fillRect(X, Math.max(Y, ly - BH * .16), BW, ly - Math.max(Y, ly - BH * .16)); g.fillStyle = '#ff6fc0'; g.fillRect(X, ly - d, BW, 2 * d);
    const c = Math.min(BW, BH) * .1; g.strokeStyle = '#fff'; g.lineWidth = 2.5 * d; g.lineCap = 'round'; g.beginPath(); for (const [u, v, i, j] of [[X, Y, 1, 1], [X + BW, Y, -1, 1], [X, Y + BH, 1, -1], [X + BW, Y + BH, -1, -1]]) { g.moveTo(u + i * c, v); g.lineTo(u, v); g.lineTo(u, v + j * c); } g.stroke();
    raf = requestAnimationFrame(draw); };
  raf = requestAnimationFrame(draw); const wait = ms => new Promise(r => setTimeout(r, ms));
  try { await wait(60); const out = await work({ points(p) { if (p) { lm = p; tl = performance.now(); el.lastChild.textContent = 'Face found. Measuring…'; } }, beat: () => wait(lm ? 1100 : 60), say: t => el.lastChild.textContent = t }); await wait(Math.max(0, min - (performance.now() - t0))); return out; }
  finally { cancelAnimationFrame(raf); el.remove(); }
}
