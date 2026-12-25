// Klipler arası geçişler. Önizleme, hazırlanan video ve seçim penceresindeki örnekler aynı çizimi kullanır.
// Geçiş videonun süresini değiştirmez: "out" önceki klibin son anı, "in" sonraki klibin ilk anıdır. İki görüntü birden gerekiyorsa öncekinin son karesi kullanılır.
export const JOINS = [["erime", "Erime"], ["bulanik", "Bulanık"], ["itme", "İtme"], ["savurma", "Savurma"], ["yakin", "Yakınlaşma"], ["donus", "Dönüş"], ["parlama", "Işık patlaması"], ["sizinti", "Işık sızıntısı"], ["daire", "Daire"], ["serit", "Renkli şerit"], ["bozulma", "Bozulma"], ["karart", "Kararma"]];
const LATE = ["erime", "itme", "daire"]; // tamamı sonraki klibin başında olanlar
/** Geçişin iki klipteki payı (saniye); klip kısaysa payı da kısalır. */
export const joinTimes = ({ k, s }, before, after) => { const late = LATE.includes(k); return { out: late ? 0 : Math.min(s / 2, before * 0.45), in: Math.min(late ? s : s / 2, after * 0.45) }; };

const boards = new Map();
function board(name, w, h) {
  const key = name + w + "x" + h; let c = boards.get(key);
  if (!c) { if (boards.size > 24) boards.clear(); c = typeof OffscreenCanvas === "undefined" ? Object.assign(document.createElement("canvas"), { width: w, height: h }) : new OffscreenCanvas(w, h); boards.set(key, c); }
  return c;
}
const clamp = (x) => Math.min(1, Math.max(0, x)), into = (p) => p * p * p, outOf = (p) => 1 - (1 - p) ** 3, both = (p) => (p < 0.5 ? 4 * p * p * p : 1 - (2 - 2 * p) ** 3 / 2), mid = (p) => p * p * (3 - 2 * p);

// Görüntüyü çevresine aynalayarak çizer; dönünce ya da küçülünce kenarda boşluk kalmaz.
function tiles(g, img, W, H, wide = 1) {
  for (let i = -wide; i <= wide; i++) for (let j = -1; j <= 1; j++) { g.save(); g.translate(i * W, j * H); g.scale(i % 2 ? -1 : 1, j % 2 ? -1 : 1); g.drawImage(img, -W / 2, -H / 2, W, H); g.restore(); }
}
// Hareket bulanıklığı: aynı kareyi yolun üstünde birkaç kez üst üste bindirir.
function smear(g, img, W, H, p, move, wide) {
  const N = 9, wideStep = 0.14;
  for (let n = 0; n < N; n++) { g.save(); g.globalAlpha = 1 / (n + 1); g.translate(W / 2, H / 2); move(clamp(p + (n / (N - 1) - 0.5) * wideStep)); tiles(g, img, W, H, wide); g.restore(); }
}
function blurred(g, img, W, H, b, alpha = 1) {
  g.save(); g.globalAlpha = alpha; const grow = 1 + b * 0.12;
  if (b < 0.02) g.drawImage(img, 0, 0, W, H);
  else if ("filter" in g) { g.filter = `blur(${(b * W * 0.022).toFixed(1)}px)`; g.drawImage(img, (W - W * grow) / 2, (H - H * grow) / 2, W * grow, H * grow); }
  else { // süzgeç yoksa küçültüp büyüterek yumuşat
    const k = 1 / (1 + b * 22), t = board("blur", W, H), c = t.getContext("2d"), w = Math.max(8, W * k), h = Math.max(8, H * k);
    c.imageSmoothingQuality = g.imageSmoothingQuality = "high"; c.drawImage(img, 0, 0, w, h); g.drawImage(t, 0, 0, w, h, (W - W * grow) / 2, (H - H * grow) / 2, W * grow, H * grow);
  }
  g.restore();
}
function glow(g, x, y, r, color, a) { const c = g.createRadialGradient(x, y, 0, x, y, r); c.addColorStop(0, `rgba(${color},${a})`); c.addColorStop(0.45, `rgba(${color},${a * 0.45})`); c.addColorStop(1, `rgba(${color},0)`); g.fillStyle = c; g.fillRect(x - r, y - r, 2 * r, 2 * r); }
const rnd = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

// Her biri: (g, W, H, first, p, now, last). first: önceki klipteyiz; now: oynayan kare; last: önceki klibin son karesi.
const DRAW = {
  erime(g, W, H, first, p, now, last) { const z = 1 + 0.05 * p; g.drawImage(now, 0, 0, W, H); g.globalAlpha = 1 - mid(p); g.drawImage(last, (W - W * z) / 2, (H - H * z) / 2, W * z, H * z); },
  bulanik(g, W, H, first, p, now, last) { blurred(g, now, W, H, first ? mid(p) : 1 - mid(p)); if (!first && p < 0.4) blurred(g, last, W, H, 1, 1 - p / 0.4); },
  itme(g, W, H, first, p, now, last) {
    const x = both(p) * W; g.drawImage(last, -x, 0, W, H); g.drawImage(now, W - x, 0, W, H);
    const s = g.createLinearGradient(W - x - W * 0.09, 0, W - x, 0); s.addColorStop(0, "rgba(0,0,0,0)"); s.addColorStop(1, `rgba(0,0,0,${0.45 * Math.sin(Math.PI * p)})`); g.fillStyle = s; g.fillRect(W - x - W * 0.09, 0, W * 0.09, H);
  },
  savurma(g, W, H, first, p, now) { smear(g, now, W, H, p, (q) => g.translate(first ? -into(q) * W : (1 - outOf(q)) * W, 0), 2); },
  yakin(g, W, H, first, p, now) { smear(g, now, W, H, p, (q) => { const z = first ? 1 + 1.7 * into(q) : 0.45 + 0.55 * outOf(q); g.scale(z, z); }); },
  donus(g, W, H, first, p, now) { smear(g, now, W, H, p, (q) => { const a = first ? into(q) : 1 - outOf(q); g.rotate((first ? 1 : -1) * a * 1.45); g.scale(1 + a * 0.3, 1 + a * 0.3); }); },
  parlama(g, W, H, first, p, now) {
    const a = first ? into(p) : (1 - p) ** 2, z = 1 + 0.1 * a; g.drawImage(now, (W - W * z) / 2, (H - H * z) / 2, W * z, H * z);
    g.globalCompositeOperation = "lighter"; g.globalAlpha = Math.min(1, a * 1.4); g.drawImage(now, (W - W * z) / 2, (H - H * z) / 2, W * z, H * z);
    glow(g, W / 2, H / 2, Math.max(W, H) * 0.8, "255,238,205", 1); g.globalCompositeOperation = "source-over"; g.globalAlpha = Math.min(1, a * a * 1.05); g.fillStyle = "#fffaf0"; g.fillRect(0, 0, W, H);
  },
  sizinti(g, W, H, first, p, now, last) {
    g.drawImage(now, 0, 0, W, H); if (!first && p < 0.6) { g.globalAlpha = 1 - mid(p / 0.6); g.drawImage(last, 0, 0, W, H); g.globalAlpha = 1; }
    const t = first ? p / 2 : 0.5 + p / 2, a = Math.sin(Math.PI * t) ** 1.3, R = Math.max(W, H); g.globalCompositeOperation = "screen"; // ışık soldan sağa süzülür
    glow(g, W * (-0.25 + 1.5 * t), H * 0.2, R * 0.75, "255,120,30", a); glow(g, W * (-0.05 + 1.25 * t), H * 0.95, R * 0.6, "255,55,95", a * 0.9); glow(g, W * (-0.4 + 1.7 * t), H * 0.55, R * 0.42, "255,225,140", a);
  },
  daire(g, W, H, first, p, now, last) {
    const r = both(p) * Math.hypot(W, H) * 0.54, z = 1.18 - 0.18 * outOf(p), line = Math.min(W, H) * 0.05 * (1 - p * 0.6); g.drawImage(last, 0, 0, W, H); if (r < 1) return;
    for (const [c, e] of [["#ff5470", 2], ["#ffd23f", 1]]) { g.fillStyle = c; g.beginPath(); g.arc(W / 2, H / 2, r + line * e * Math.min(1, p * 5), 0, 7); g.fill(); }
    g.beginPath(); g.arc(W / 2, H / 2, r, 0, 7); g.clip(); g.drawImage(now, (W - W * z) / 2, (H - H * z) / 2, W * z, H * z);
  },
  serit(g, W, H, first, p, now) {
    g.drawImage(now, 0, 0, W, H); const lean = H * 0.35;
    ["#ff5470", "#ffd23f", "#2cc9ab"].forEach((c, n) => {
      const x = both(clamp(p * 1.5 - (first ? n : 2 - n) * 0.25)) * (W + 2 * lean) - lean, a = first ? -2 * lean : x, b = first ? x : W + 2 * lean;
      g.fillStyle = c; g.beginPath(); g.moveTo(a + lean, 0); g.lineTo(b + lean, 0); g.lineTo(b - lean, H); g.lineTo(a - lean, H); g.fill();
    });
  },
  bozulma(g, W, H, first, p, now) {
    const a = first ? p ** 1.5 : (1 - p) ** 1.5, step = Math.floor(p * 7) + (first ? 0 : 50), t = board("rgb", W, H), c = t.getContext("2d");
    g.fillStyle = "#000"; g.fillRect(0, 0, W, H); g.globalCompositeOperation = "lighter"; // renkler ayrı ayrı kayar
    [["#f00", 1], ["#0f0", 0], ["#00f", -1]].forEach(([color, dir]) => { c.globalCompositeOperation = "source-over"; c.drawImage(now, 0, 0, W, H); c.globalCompositeOperation = "multiply"; c.fillStyle = color; c.fillRect(0, 0, W, H); g.drawImage(t, dir * a * W * (0.012 + 0.022 * rnd(step)), 0); });
    g.globalCompositeOperation = "source-over";
    for (let n = 0; n < 11; n++) if (rnd(step * 13 + n) < 0.25 + a * 0.6) { const y = Math.floor(rnd(step * 7 + n) * H), h = Math.ceil(H * (0.015 + 0.09 * rnd(step + n * 3))), k = now.height / H; g.drawImage(now, 0, y * k, now.width, h * k, (rnd(step * 3 + n * 5) - 0.5) * a * W * 0.3, y, W, h); }
    for (let n = 0; n < 5; n++) if (rnd(step * 5 + n) < a) { g.globalAlpha = 0.75; g.fillStyle = ["#ff2e63", "#08f7fe", "#fff"][n % 3]; g.fillRect(rnd(step + n * 11) * W, rnd(step * 2 + n * 17) * H, W * (0.05 + 0.2 * rnd(n + step)), Math.max(2, H * 0.008)); }
  },
  karart(g, W, H, first, p, now) { g.drawImage(now, 0, 0, W, H); g.fillStyle = `rgba(0,0,0,${first ? p : 1 - p})`; g.fillRect(0, 0, W, H); },
};
/** now ve last W×H oranında birer tuval olmalı. */
export function drawJoin(g, W, H, kind, first, p, now, last) { const f = DRAW[kind]; if (!f) return; g.save(); f(g, W, H, first, clamp(p), now, last || now); g.restore(); }
