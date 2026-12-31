// Klip başında gelip giden isim kartları (kanal logosu + ad). Önizleme ve hazırlanan video aynı kodu kullanır.
// Kart, klibin kırpılmış haline göre zamanlanır: başı ne kadar kesilirse kesilsin yeni başlangıçta çıkar.

export const TEMPLATES = [["hap", "Hap"], ["balon", "Balon"], ["serit", "Şerit"], ["sticker", "Çıkartma"], ["perde", "Büyük giriş"], ["sade", "Sade"]];
export const SECS = [[2, "2 sn"], [3, "3 sn"], [5, "5 sn"], [0, "Klip boyunca"]];
export const DEFAULT = { on: true, tpl: "hap", secs: 3, logo: true, name: "", sub: "" };
export const cardOf = (project, item) => ({ ...DEFAULT, ...(project?.card || {}), ...(item?.card || {}) });

const HUES = ["#ffb300", "#26c6a6", "#ff6f91", "#5c9dff", "#a4d65e", "#b98bff", "#ff8f57", "#4dd0f0"];
export const hueOf = (sid) => HUES[Math.abs(Number(sid) || 0) % HUES.length];
const INK = "#33071a", FONT = '"Baloo 2", Nunito, ui-rounded, "SF Pro Rounded", system-ui, sans-serif';

const logos = new Map();
export function logo(url) {
  if (!url) return Promise.resolve(null);
  if (!logos.has(url)) logos.set(url, new Promise((res) => { const i = new Image(); i.crossOrigin = "anonymous"; i.onload = () => { i.decode().then(() => res(i), () => res(i)); }; i.onerror = () => { logos.delete(url); res(null); }; i.src = url; }));
  return logos.get(url);
}
export const fontReady = () => Promise.all([document.fonts.load(`600 40px "Baloo 2"`, "ğüşıöçAİ"), document.fonts.load(`500 40px "Baloo 2"`, "ğüşıöçAİ")]).catch(() => {});

const cl = (x) => Math.max(0, Math.min(1, x));
const out3 = (x) => 1 - (1 - cl(x)) ** 3, in3 = (x) => cl(x) ** 3;
const back = (x) => { x = cl(x) - 1; return 1 + 2.4 * x ** 3 + 1.4 * x ** 2; };

function rr(g, x, y, w, h, r, fill) { if (w <= 0 || h <= 0) return; g.beginPath(); g.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2)); g.fillStyle = fill; g.fill(); }
function disc(g, c, cx, cy, r, ring) { // logo; yoksa baş harf
  if (r <= 0) return;
  g.save();
  if (ring) { g.beginPath(); g.arc(cx, cy, r + ring, 0, 7); g.fillStyle = "#fff"; g.fill(); }
  g.beginPath(); g.arc(cx, cy, r, 0, 7); g.fillStyle = c.color; g.fill(); g.clip();
  if (c.img) { const k = Math.max((2 * r) / c.img.naturalWidth, (2 * r) / c.img.naturalHeight), w = c.img.naturalWidth * k, h = c.img.naturalHeight * k; g.drawImage(c.img, cx - w / 2, cy - h / 2, w, h); }
  else { g.fillStyle = INK; g.font = `600 ${r * 1.1}px ${FONT}`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText((c.name || "?")[0].toLocaleUpperCase("tr"), cx, cy + r * 0.06); }
  g.restore();
}
function fit(g, text, size, max, weight = 600) { // sığmazsa küçült
  g.font = `${weight} ${size}px ${FONT}`;
  const w = g.measureText(text).width, k = Math.min(1, max / w);
  if (k < 1) g.font = `${weight} ${size * k}px ${FONT}`;
  return { w: Math.min(w, max), size: size * k };
}

/** Projenin isimleri için boyut ve yer; hiç ayarlanmadıysa boş kalır, böylece eski kartların kaydı değişmez. */
export const spotOf = (c) => ({ size: c?.size || 1, x: c?.x ?? null, y: c?.y ?? null });
export const spotCard = ({ size, x, y }) => (x === null ? (size === 1 ? {} : { size }) : { size, x, y });

/** c: {tpl, name, sub, img, color, secs, logo, size, x, y}; t: klibin (kırpılmış) başından geçen süre; dur: klip süresi.
 * size: boyut (1 olağan). x, y: kartın kenar boşlukları içindeki yeri, 0-1; yoksa tasarımın kendi yeri. -> kartın oturduğu kutu */
export function drawCard(g, W, H, c, t, dur) {
  const stay = !c.secs, len = Math.min(c.secs || dur, dur);
  if (t < 0 || t >= len || !(c.name || c.sub)) return;
  const s = Math.min(W, H), tall = H > W, inT = Math.min(0.55, len * 0.3), outT = Math.min(0.4, len * 0.25), a = t / inT, z = (t - (len - outT)) / outT; // a: geliş, z: gidiş
  let k = c.size || 1; const free = typeof c.x === "number", M = s * 0.055, show = !!c.logo, max = Math.min((tall ? W : W * 0.62) - M * 2, (W - M * 2) / k);
  let box = null;
  // Kartın kutusu belli olunca tuvali onun yerine ve boyuna göre kaydırır. Ayar yoksa hiçbir şeye dokunmaz.
  const place = (x, y, w, h, side = M, mid = false) => {
    if (k > 1) k = Math.max(1, Math.min(k, (H - M * 2) / h)); // çok büyükse ekrana sığsın
    const rx = Math.max(0, W - side * 2 - w * k), ry = Math.max(0, H - M * 2 - h * k), X = free ? side + c.x * rx : mid ? x + (w - w * k) / 2 : x, Y = free ? M + c.y * ry : mid ? y + (h - h * k) / 2 : y + h - h * k;
    box = { x: X, y: Y, w: w * k, h: h * k, rx, ry, fx: rx ? cl((X - side) / rx) : 0, fy: ry ? cl((Y - M) / ry) : 0 };
    if (free || k !== 1) { g.translate(X, Y); g.scale(k, k); g.translate(-x, -y); }
  };
  g.save(); g.textAlign = "left"; g.textBaseline = "middle";
  const two = !!c.sub, base = tall ? H * 0.76 : H - M;

  if (c.tpl === "hap") {
    const h = s * (two ? 0.135 : 0.11), r = h / 2, pad = show ? h + s * 0.018 : s * 0.04, n = fit(g, c.name, s * 0.056, max - pad - s * 0.05), nf = g.font, u = two ? fit(g, c.sub, s * 0.034, max - pad - s * 0.05, 500) : { w: 0 }, uf = g.font;
    const full = pad + Math.max(n.w, u.w) + s * 0.05, open = out3((t - inT * 0.55) / inT) * (1 - in3(z * 1.15)), w = h + (full - h) * open, pop = back(a) * (1 - in3((z - 0.35) / 0.65)), x = M, y = base - h;
    place(x, y, full, h); g.translate(x + r, y + r); g.scale(pop, pop); g.translate(-x - r, -y - r);
    g.shadowColor = "rgba(0,0,0,.35)"; g.shadowBlur = s * 0.02 * k; g.shadowOffsetY = s * 0.006 * k; rr(g, x, y, w, h, r, "#fff"); g.shadowColor = "transparent";
    g.save(); g.beginPath(); g.roundRect(x, y, w, h, r); g.clip(); g.globalAlpha *= open;
    g.fillStyle = INK; g.font = nf; g.fillText(c.name, x + pad, y + h * (two ? 0.37 : 0.53)); if (two) { g.font = uf; g.fillStyle = "#8a4a61"; g.fillText(c.sub, x + pad, y + h * 0.73); } g.restore();
    if (show) disc(g, c, x + r, y + r, r * 0.84); else if (open < 0.3) disc(g, { ...c, img: null, name: " " }, x + r, y + r, r * 0.3);
  } else if (c.tpl === "balon") {
    const R = show ? s * 0.085 : 0, cx = M + R, cy = base - R - s * 0.01, p1 = back(a) * (1 - in3((z - 0.3) / 0.7)), p2 = back((t - inT * 0.6) / inT) * (1 - in3(z * 1.4));
    const bx = show ? cx + R + s * 0.045 : M, n = fit(g, c.name, s * 0.056, max - (bx - M) - s * 0.09), nf = g.font, u = two ? fit(g, c.sub, s * 0.034, max - (bx - M) - s * 0.09, 500) : { w: 0 }, uf = g.font, bw = Math.max(n.w, u.w) + s * 0.08, bh = s * (two ? 0.14 : 0.105), by = cy - bh * 0.72;
    const up = Math.min(cy - R, by); place(M, up, bx - M + bw, Math.max(cy + R, by + bh) - up);
    if (show) { g.save(); g.translate(cx, cy); g.rotate((1 - p1) * -0.5); g.scale(p1, p1); disc(g, c, 0, 0, R, s * 0.012); g.restore(); }
    if (p2 > 0.01) { g.save(); g.translate(bx, cy); g.scale(p2, p2); g.translate(-bx, -cy); g.fillStyle = c.color; if (show) { g.beginPath(); g.moveTo(bx - s * 0.028, cy + s * 0.006); g.lineTo(bx + s * 0.04, cy - s * 0.03); g.lineTo(bx + s * 0.04, cy + s * 0.018); g.fill(); } rr(g, bx, by, bw, bh, s * 0.04, c.color);
      g.fillStyle = INK; g.font = nf; g.fillText(c.name, bx + s * 0.04, by + bh * (two ? 0.36 : 0.53)); if (two) { g.font = uf; g.fillText(c.sub, bx + s * 0.04, by + bh * 0.74); } g.restore(); }
  } else if (c.tpl === "serit") {
    const h = s * 0.1, h2 = two ? s * 0.062 : 0, y = base - h - h2, sl = h * 0.32, L = show ? h * 1.25 : s * 0.02, n = fit(g, c.name, s * 0.058, Math.min(max - L - s * 0.09, free || k !== 1 ? W / k - L - s * 0.135 - sl - M : Infinity)), nf = g.font, w = L + n.w + s * 0.1, u = two ? fit(g, c.sub, s * 0.036, max - s * 0.1, 500) : { w: 0 };
    place(0, y - s * 0.012, Math.max(w + s * 0.035 + sl, u.w + s * 0.05 + sl) + M, h + s * 0.024 + h2, 0);
    const band = (yy, hh, ww, k, col) => { const p = out3(k) * (1 - in3(z)); if (p <= 0) return 0; g.beginPath(); g.moveTo(0, yy); g.lineTo(ww * p + sl, yy); g.lineTo(ww * p, yy + hh); g.lineTo(0, yy + hh); g.fillStyle = col; g.fill(); return p; };
    band(y - s * 0.012, h + s * 0.024, w + M + s * 0.035, a, "#fff"); const p = band(y, h, w + M, (t - inT * 0.2) / inT, c.color);
    g.save(); g.beginPath(); g.rect(0, y - h, (w + M) * p, h * 3); g.clip(); if (show) disc(g, c, M + h * 0.5, y + h / 2, h * 0.4, s * 0.006); g.fillStyle = INK; g.font = nf; g.fillText(c.name, M + L + s * 0.01 - (1 - p) * s * 0.1, y + h * 0.53); g.restore();
    if (two) { fit(g, c.sub, s * 0.036, max - s * 0.1, 500); const uw = u.w + M + s * 0.05, q = band(y + h + s * 0.012, h2, uw, (t - inT * 0.55) / inT, INK); g.save(); g.beginPath(); g.rect(0, y, uw * q, H); g.clip(); g.fillStyle = "#fff"; g.fillText(c.sub, M, y + h + s * 0.012 + h2 * 0.54); g.restore(); }
  } else if (c.tpl === "sticker") {
    const p = back(a) * (1 - in3(z)), R = show ? s * 0.075 : 0, n = fit(g, c.name, s * 0.085, max - R * 2 - s * 0.05), nf = g.font, w = R * 2 + (show ? s * 0.03 : 0) + n.w, x = M + s * 0.02, cy = base - s * (two ? 0.12 : 0.07), cx = x + w / 2;
    place(x, cy - Math.max(R, s * 0.055), w, Math.max(R, s * 0.055) + (two ? s * 0.11 : Math.max(R, s * 0.055)));
    g.translate(cx, cy); g.rotate(-0.06 + Math.sin(t * 5) * 0.012 + (1 - p) * 0.5); g.scale(p, p); g.translate(-cx, -cy); g.lineJoin = "round";
    if (show) disc(g, c, x + R, cy, R, s * 0.014);
    const tx = x + w - n.w, line = (f, txt, yy, col, wd) => { g.font = f; g.strokeStyle = INK; g.lineWidth = wd * 1.9; g.strokeText(txt, tx, yy + wd * 0.25); g.strokeStyle = "#fff"; g.lineWidth = wd; g.strokeText(txt, tx, yy); g.fillStyle = col; g.fillText(txt, tx, yy); };
    line(nf, c.name, cy + s * 0.004, c.color, s * 0.022); if (two) { fit(g, c.sub, s * 0.042, max - R * 2); line(g.font, c.sub, cy + s * 0.078, INK, s * 0.013); }
  } else if (c.tpl === "perde") {
    // Klip boyunca seçilirse ortada durup görüntüyü kapatmasın: en çok 3 saniye.
    const l2 = Math.min(len, 3), z2 = (t - (l2 - outT)) / outT; if (t >= l2) return void g.restore();
    const p = back(a) * (1 - in3(z2)), v = out3(a) * (1 - in3(z2)), R = show ? s * 0.15 : 0, cx = W / 2, cy = H * 0.45;
    g.globalAlpha = 0.5 * v; g.fillStyle = INK; g.fillRect(0, 0, W, H); g.globalAlpha = 1;
    { const bw = Math.max(fit(g, c.name, s * 0.115, (W * 0.86) / Math.max(1, k)).w, two ? fit(g, c.sub, s * 0.05, (W * 0.8) / Math.max(1, k), 500).w : 0, R * 2.4), up = cy - R * 1.4 - s * 0.022; place(cx - bw / 2, up, bw, cy + R * 0.9 + s * (two ? 0.165 : 0.11) - up, M, true); }
    for (let i = 0; i < 12; i++) { const q = out3((t - inT * 0.35) / 0.7), an = (i / 12) * 6.283, d = R + s * (0.03 + 0.14 * q); if (q > 0 && q < 1) { g.beginPath(); g.arc(cx + Math.cos(an) * d, cy - R * 0.4 + Math.sin(an) * d, s * 0.011 * (1 - q), 0, 7); g.fillStyle = i % 2 ? "#fff" : c.color; g.fill(); } }
    g.save(); g.translate(cx, cy - R * 0.4); g.scale(p, p); if (show) { g.beginPath(); g.arc(0, 0, R + s * 0.022, 0, 7); g.fillStyle = c.color; g.fill(); disc(g, c, 0, 0, R, s * 0.008); } g.restore();
    const q = back((t - inT * 0.4) / inT) * (1 - in3(z2 * 1.2)); g.textAlign = "center"; g.fillStyle = "#fff"; g.globalAlpha = cl(q); fit(g, c.name, s * 0.115, (W * 0.86) / Math.max(1, k)); g.fillText(c.name, cx, cy + R * 0.9 + s * 0.05 + (1 - q) * s * 0.06); if (two) { fit(g, c.sub, s * 0.05, (W * 0.8) / Math.max(1, k), 500); g.fillStyle = c.color; g.fillText(c.sub, cx, cy + R * 0.9 + s * 0.135 + (1 - q) * s * 0.06); }
  } else {
    const v = out3(a) * (1 - in3(z)), R = show ? s * 0.042 : 0, x = M + (1 - v) * -s * 0.04, y = base - s * (two ? 0.085 : 0.045), tx = x + (show ? R * 2 + s * 0.022 : 0);
    { const bw = Math.max(fit(g, c.name, s * 0.056, max - R * 2).w, two ? fit(g, c.sub, s * 0.036, max - R * 2, 500).w : 0) + tx - x, up = y - Math.max(R, s * 0.04); place(M, up, bw, y + s * (two ? 0.092 : 0.046) - up); }
    g.globalAlpha = v; if (show) disc(g, c, x + R, y, R, s * 0.004);
    g.shadowColor = "rgba(0,0,0,.75)"; g.shadowBlur = s * 0.016 * k; g.fillStyle = "#fff"; const n = fit(g, c.name, s * 0.056, max - R * 2); g.fillText(c.name, tx, y + s * 0.003); g.shadowColor = "transparent"; rr(g, tx, y + s * 0.037, n.w * out3((t - inT * 0.3) / inT), s * 0.007, s, c.color);
    if (two) { g.shadowColor = "rgba(0,0,0,.75)"; g.fillStyle = "#fff"; fit(g, c.sub, s * 0.036, max - R * 2, 500); g.fillText(c.sub, tx, y + s * 0.072); }
  }
  g.restore();
  return box;
}
