// Videonun üstündeki katmanlar: bindirilen görüntü, yazı, emoji ve bulanık alan. Önizleme ile hazırlanan video aynı çizimi kullanır.
// layers.look: {x, y: orta noktası, w: genişliği, h: bulanık alanın yüksekliği (hepsi ekranın oranı), s: yazının ya da emojinin boyu (kısa kenarın oranı), op: görünürlük, ro: eğim (derece), an: hareket,
//  m: bindirmenin yeri (MODES), rd: yuvarlak köşe, mi: ayna, z, px, py: yarım ekranda büyütme ve kaydırma, sp: hız, co, br, ct, st: renk (arac.js), du: altındaki kliplerin sesi kapalı,
//  cs: altyazı {klip: [[başı, sonu, yazı]]}, klibin saniyesiyle; klip kesilse ya da yeri değişse de sözüyle kayar (state.js captions), t: metin, fn: yazı tipi, ts: yazı biçimi, c: yazı rengi, mo: mozaik}

export const MODES = [["", "Serbest"], ["ust", "Üst yarı"], ["alt", "Alt yarı"], ["sol", "Sol yarı"], ["sag", "Sağ yarı"], ["tam", "Tam ekran"]]; // "ses": görüntüsü yok, yalnızca sesi duyulur
const OTHER = { ust: "alt", alt: "ust", sol: "sag", sag: "sol" };
export const MOVES = [["", "Yok"], ["belir", "Belirsin"], ["buyu", "Büyüsün"], ["kay", "Alttan gelsin"], ["yan", "Yandan gelsin"], ["don", "Dönerek gelsin"], ["zipla", "Zıplasın"], ["salla", "Sallansın"], ["yaz", "Harf harf yazılsın"]];
export const FONTS = [["baloo", "Yuvarlak", '600', '"Baloo 2"'], ["nunito", "Sade", '800', "Nunito"], ["anton", "Kalın", '400', "Anton"], ["bangers", "Çizgi roman", '400', "Bangers"], ["lobster", "Süslü", '400', "Lobster"], ["caveat", "El yazısı", '700', "Caveat"], ["playfair", "Klasik", '700', '"Playfair Display"'], ["piksel", "Piksel", '400', '"Press Start 2P"']];
export const STYLES = [["golge", "Gölgeli"], ["kontur", "Çizgili"], ["kutu", "Kutulu"], ["neon", "Neon"], ["retro", "Kabartma"], ["duz", "Düz"]];
export const COLORS = [["#ffffff", "Beyaz"], ["#1b1014", "Siyah"], ["#ffd23f", "Sarı"], ["#ff5470", "Pembe"], ["#ff8f3f", "Turuncu"], ["#2cc9ab", "Yeşil"], ["#5c9dff", "Mavi"], ["#9b6bff", "Mor"]];
export const PRESETS = [{ fn: "baloo", ts: "golge", c: "#ffffff" }, { fn: "anton", ts: "kontur", c: "#ffd23f" }, { fn: "baloo", ts: "kutu", c: "#ff5470" }, { fn: "bangers", ts: "kontur", c: "#ffffff" }, { fn: "nunito", ts: "kutu", c: "#1b1014" }, { fn: "lobster", ts: "golge", c: "#ffffff" }, { fn: "baloo", ts: "neon", c: "#ff5470" }, { fn: "bangers", ts: "retro", c: "#ffd23f" }, { fn: "caveat", ts: "golge", c: "#ffffff" }, { fn: "piksel", ts: "retro", c: "#2cc9ab" }];
export const EMOJI = [["Yüzler", "😂🤣😭😍🥹😎🤩😱😡🤯🥳😴🤔🙄😏🫣🤡💀👻🤖"], ["Eller", "👏👍👎🙏💪👉👈👆👇✌️🤝🫶👀🧠"], ["Kalpler", "❤️🧡💛💚💙💜🖤💔💯🔥✨⭐💥💫⚡🎉🎊"], ["Oyun", "🎮🕹️🏆🥇🎯🔫💣🚗🏎️🚓🚨💰💎👑🎤🎧📸🎬"], ["İşaretler", "➡️⬅️⬆️⬇️❌✅❗❓⛔🔴🟢⭕💬🔔⏰🔊🔇📍"]];
export const emojis = (s) => [...new Intl.Segmenter("tr", { granularity: "grapheme" }).segment(s)].map((x) => x.segment);

const cl = (x) => Math.max(0, Math.min(1, x)), out3 = (x) => 1 - (1 - cl(x)) ** 3, back = (x) => { x = cl(x) - 1; return 1 + 2.7 * x ** 3 + 1.7 * x ** 2; };
const fontOf = (k) => FONTS.find((f) => f[0] === k) || FONTS[0], face = (l, px) => { const f = fontOf(l.fn); return `${f[2]} ${px}px ${f[3]}, "Baloo 2", system-ui, sans-serif`; };
const FACE4 = (px) => `${px}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
let sheet = null;
/** Yazı tipleri yalnızca düzenleyici açılınca istenir; dosyası ancak kullanılınca iner. */
export function askFonts() { if (sheet) return sheet; const el = document.createElement("link"); el.rel = "stylesheet"; el.href = "https://fonts.googleapis.com/css2?family=Anton&family=Bangers&family=Caveat:wght@700&family=Lobster&family=Playfair+Display:wght@700&family=Press+Start+2P&display=swap"; return (sheet = new Promise((ok) => { el.onload = ok; el.onerror = () => { sheet = null; el.remove(); ok(); }; document.head.append(el); })); }
const asked = new Set();
export async function fontFor(looks) { await askFonts(); await Promise.all([...new Set(looks.map((l) => l.fn || "baloo"))].map((k) => { asked.add(k); return document.fonts.load(face({ fn: k }, 40), "ağüşıöçĞÜŞİÖÇ").catch(() => {}); })); }
const want = (l) => { const k = l.fn || "baloo"; if (!asked.has(k)) fontFor([l]); };

/** Yarım ekranın yeri */
export function half(m, W, H) { return m === "ust" ? { x: 0, y: 0, w: W, h: H / 2 } : m === "alt" ? { x: 0, y: H / 2, w: W, h: H / 2 } : m === "sol" ? { x: 0, y: 0, w: W / 2, h: H } : m === "sag" ? { x: W / 2, y: 0, w: W / 2, h: H } : { x: 0, y: 0, w: W, h: H }; }
/** Şu an yarım ekran bindirme varsa alttaki klibe kalan yer */
export const room = (list, W, H) => { const l = list.findLast((x) => x.kind === "media" && OTHER[x.look.m]); return l ? half(OTHER[l.look.m], W, H) : null; };
const inside = (k, x, y, R, sw, sh, W, H) => { const w = sw * k, h = sh * k, lim = (v, m) => Math.max(-m, Math.min(m, v)); return { x: R.x + (R.w - w) / 2 + lim(x * W, Math.max(0, (w - R.w) / 2)), y: R.y + (R.h - h) / 2 + lim(y * H, Math.max(0, (h - R.h) / 2)), w, h }; };
/** Alttaki klibin yarım ekrandaki yeri: orayı hep doldurur, tam ekrandaki yakınlığı korunur. */
export function squeezed(fx, R, W, H, sw, sh, grow = 1) { const full = Math.max(W / sw, H / sh) / Math.min(W / sw, H / sh); return inside(Math.max(R.w / sw, R.h / sh) * Math.max(1, (fx?.z || 1) / full) * grow, fx?.x || 0, fx?.y || 0, R, sw, sh, W, H); }
const covered = (l, R, W, H, sw, sh) => inside(Math.max(R.w / sw, R.h / sh) * Math.max(1, l.z || 1), l.px || 0, l.py || 0, R, sw, sh, W, H);

/** O anda ekranda olanlar; altyazının o andaki satırı ayrı bir yazı gibi verilir. */
export const active = (list, t) => list.flatMap((l) => {
  if (t < l.at || t >= l.at + l.len || l.look.m === "ses") return []; if (!l.caps) return [l];
  const c = l.caps.find((c) => t >= c.a && t < c.b); return c ? [{ ...l, at: c.a, len: c.b - c.a, look: { ...l.look, t: c.t } }] : [];
});

const scratch = document.createElement("canvas").getContext("2d");
function lines(l, W, H) { // satırlar ekrana sığacak yerden bölünür
  const px = (l.s || 0.1) * Math.min(W, H), max = W * 0.94, rows = []; scratch.font = face(l, px);
  for (const part of String(l.t || "").split("\n")) { let row = ""; for (const word of part.split(" ")) { const next = row ? row + " " + word : word; if (row && scratch.measureText(next).width > max) { rows.push(row); row = word; } else row = next; } rows.push(row); }
  const step = px * (l.fn === "piksel" ? 1.6 : 1.18), w = Math.max(px * 0.5, ...rows.map((r) => scratch.measureText(r).width));
  return { px, rows, step, w, h: step * rows.length };
}
/** Katmanın ekrandaki kutusu: {cx, cy, w, h, ro}; src: görüntünün boyu */
export function boxOf(l, W, H, src) {
  const k = l.look, cx = (k.x ?? 0.5) * W, cy = (k.y ?? 0.5) * H, ro = ((k.ro || 0) * Math.PI) / 180;
  if (l.kind === "media") { if (k.m) { const R = half(k.m, W, H); return { cx: R.x + R.w / 2, cy: R.y + R.h / 2, w: R.w, h: R.h, ro: 0 }; } const w = (k.w || 0.42) * W; return { cx, cy, w, h: (w * (src?.h || 9)) / (src?.w || 16), ro }; }
  if (l.kind === "blur") return { cx, cy, w: (k.w || 0.3) * W, h: (k.h || 0.2) * H, ro: 0 };
  if (l.kind === "emoji") { const s = (k.s || 0.22) * Math.min(W, H) * 1.15; return { cx, cy, w: s, h: s, ro }; }
  const m = lines(k, W, H), pad = k.ts === "kutu" ? m.px * 0.42 : m.px * 0.1; return { cx, cy, w: m.w + pad * 2, h: m.h + pad * (k.ts === "kutu" ? 1 : 2), ro };
}
export function hit(l, W, H, src, x, y) { const b = boxOf(l, W, H, src), dx = x - b.cx, dy = y - b.cy, c = Math.cos(-b.ro), s = Math.sin(-b.ro), m = Math.min(W, H) * 0.03; return Math.abs(dx * c - dy * s) < b.w / 2 + m && Math.abs(dx * s + dy * c) < b.h / 2 + m; }

// Hareketin o andaki hali. Giriş ve çıkış aynı hareketin iki yönüdür; zıplama ve sallanma sürer.
function moved(an, t, len) {
  const r = { op: 1, x: 0, y: 0, s: 1, ro: 0, part: 1 }, long = Math.min(0.45, len / 3), a = cl(t / long), b = cl((len - t) / long), k = Math.min(a, b);
  if (an === "belir") r.op = k;
  else if (an === "buyu") { r.s = Math.max(0.001, a < 1 ? back(a) : out3(b)); r.op = cl(k * 3); }
  else if (an === "kay") { r.y = (1 - out3(k)) * 0.6; r.op = cl(k * 2); }
  else if (an === "yan") { r.x = (out3(a) - 1 + (1 - out3(b))) * 1.1; r.op = cl(k * 2); }
  else if (an === "don") { r.ro = (a < 1 ? out3(a) - 1 : 1 - out3(b)) * 3; r.s = Math.max(0.001, out3(k)); r.op = cl(k * 2); }
  else if (an === "zipla") { r.y = -Math.abs(Math.sin(t * 4.2)) * 0.05; r.op = cl(k * 3); }
  else if (an === "salla") { r.ro = Math.sin(t * 9) * 0.09; r.op = cl(k * 3); }
  else if (an === "yaz") { r.part = cl(t / Math.min(2.5, len * 0.5)); r.op = cl(b * 3); }
  return r;
}
const light = (c) => { const n = parseInt(c.slice(1), 16); return ((n >> 16) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11) / 255; };

function text(g, l, W, H, part) {
  want(l); const m = lines(l, W, H), c = l.c || "#ffffff", dark = light(c) < 0.45, st = l.ts || "golge", px = m.px, y0 = -m.h / 2 + m.step / 2; let left = Math.ceil(m.rows.join("").length * part);
  g.font = face(l, px); g.textAlign = "left"; g.textBaseline = "middle"; g.lineJoin = "round";
  if (st === "kutu") { const p = px * 0.42; g.beginPath(); g.roundRect(-m.w / 2 - p, -m.h / 2 - p * 0.5, m.w + p * 2, m.h + p, px * 0.42); g.fillStyle = c; g.fill(); }
  m.rows.forEach((row, n) => {
    const x = -g.measureText(row).width / 2, y = y0 + n * m.step + px * 0.04, shown = row.slice(0, Math.max(0, left)); left -= row.length; if (!shown) return;
    if (st === "kutu") g.fillStyle = dark ? "#ffffff" : "#1b1014";
    else if (st === "kontur") { g.lineWidth = px * 0.2; g.strokeStyle = dark ? "#ffffff" : "#1b1014"; g.strokeText(shown, x, y); g.fillStyle = c; }
    else if (st === "neon") { g.shadowColor = c; g.fillStyle = c; for (const r of [0.5, 0.25]) { g.shadowBlur = px * r; g.fillText(shown, x, y); } g.shadowBlur = px * 0.08; g.fillStyle = "#ffffff"; }
    else if (st === "retro") { g.fillStyle = dark ? "#ffffff" : "#1b1014"; for (let k = 6; k > 0; k--) g.fillText(shown, x + px * 0.014 * k, y + px * 0.014 * k); g.fillStyle = c; }
    else { if (st === "golge") { g.shadowColor = dark ? "rgba(255,255,255,.7)" : "rgba(0,0,0,.65)"; g.shadowBlur = px * 0.16; g.shadowOffsetY = px * 0.05; } g.fillStyle = c; }
    g.fillText(shown, x, y); g.shadowColor = "transparent"; g.shadowBlur = g.shadowOffsetY = 0;
  });
}

let tiny = null;
/** l: katman; t: başından geçen süre; src: bindirmede {w, h, draw(g, x, y, w, h)}; under: bulanıklaştırılacak kare (g'nin tuvali olabilir) */
export function drawLayer(g, W, H, l, t, src, under) {
  const k = l.look, a = moved(k.an, t, l.len), b = boxOf(l, W, H, src), short = Math.min(W, H);
  if (l.kind === "media" && !src) return;
  g.save(); g.globalAlpha = (k.op ?? 1) * a.op; g.imageSmoothingQuality = "high";
  if (l.kind === "blur") {
    const sx = under.width / W, cell = Math.max(Math.min(b.w, b.h) / 6, short * 0.05), cw = Math.max(2, Math.round(b.w / cell)), ch = Math.max(2, Math.round(b.h / cell)); // altındaki yazı okunmayacak kadar iri
    tiny ||= document.createElement("canvas"); tiny.width = cw * 4; tiny.height = ch * 4; const q = tiny.getContext("2d"), x = b.cx - b.w / 2, y = b.cy - b.h / 2;
    q.drawImage(under, x * sx, y * sx, b.w * sx, b.h * sx, 0, 0, cw * 4, ch * 4); q.drawImage(tiny, 0, 0, cw * 4, ch * 4, 0, 0, cw, ch); // iki adımda küçült: tek adım kareleri atlar
    g.beginPath(); if (k.rd) g.ellipse(b.cx, b.cy, b.w / 2, b.h / 2, 0, 0, 7); else g.roundRect(x, y, b.w, b.h, short * 0.012); g.clip();
    g.imageSmoothingEnabled = !k.mo; g.drawImage(tiny, k.mo ? 0 : 0.5, k.mo ? 0 : 0.5, cw - (k.mo ? 0 : 1), ch - (k.mo ? 0 : 1), x, y, b.w, b.h);
  } else if (l.kind === "media" && k.m) {
    const R = half(k.m, W, H), f = covered(k, R, W, H, src.w, src.h); if (k.m !== "tam") g.globalAlpha = k.op ?? 1;
    g.beginPath(); g.rect(R.x, R.y, R.w, R.h); g.clip(); mirror(g, k.mi, f, () => src.draw(g, f.x, f.y, f.w, f.h));
  } else {
    g.translate(b.cx + a.x * W, b.cy + a.y * H); g.rotate(b.ro + a.ro); g.scale(a.s, a.s);
    if (l.kind === "media") { if (k.rd !== false) { g.beginPath(); g.roundRect(-b.w / 2, -b.h / 2, b.w, b.h, Math.min(b.w, b.h) * 0.09); g.clip(); } mirror(g, k.mi, { x: -b.w / 2, w: b.w }, () => src.draw(g, -b.w / 2, -b.h / 2, b.w, b.h)); }
    else if (l.kind === "emoji") { if (k.mi) g.scale(-1, 1); g.font = FACE4((k.s || 0.22) * short); g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = "#000"; g.fillText(k.t || "⭐", 0, (k.s || 0.22) * short * 0.06); }
    else text(g, k, W, H, a.part);
  }
  g.restore();
}
function mirror(g, on, b, draw) { if (!on) return draw(); g.save(); g.translate(2 * b.x + b.w, 0); g.scale(-1, 1); draw(); g.restore(); }
/** Seçilen katmanın çevresindeki kesik çizgi */
export function outline(g, W, H, l, src) {
  const b = boxOf(l, W, H, src), u = Math.min(W, H) / 180, p = l.look.m ? -3 * u : 3 * u;
  g.save(); g.translate(b.cx, b.cy); g.rotate(b.ro); g.beginPath(); g.roundRect(-b.w / 2 - p, -b.h / 2 - p, b.w + p * 2, b.h + p * 2, 4 * u);
  g.lineWidth = 3 * u; g.strokeStyle = "rgba(0,0,0,.45)"; g.stroke(); g.setLineDash([6 * u, 4 * u]); g.lineWidth = 1.6 * u; g.strokeStyle = "#ffd23f"; g.stroke(); g.restore();
}
