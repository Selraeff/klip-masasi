// Profil fotoğrafı: cihazdan ya da bağlantıyla seçilir, yuvarlak çerçevede ayarlanır. Kaydet'e basmadan hiçbir şey değişmez.
import { backend } from "./backend.js";
import { meP, saveFace, S } from "./state.js";
import { $, closeSheet, esc, face, icon, oops, pics, sheet, toast } from "./ui.js";

const SIDE = 256, MOST = 4; // kaydedilen resmin kenarı, en çok büyütme
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const canvas = (w, h = w) => Object.assign(document.createElement("canvas"), { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) });
const brush = (c) => { const g = c.getContext("2d"); g.imageSmoothingQuality = "high"; return g; };

/** Resmi açar ve telefon zorlanmasın diye küçültür. Saydam yerler kişinin rengiyle dolar. */
async function open(blob, color) {
  const url = URL.createObjectURL(blob), img = new Image();
  try {
    await new Promise((ok, no) => { img.onload = ok; img.onerror = () => no(new Error("Bu dosya resim olarak açılamadı. Başka bir fotoğraf dene.")); img.src = url; });
    const w = img.naturalWidth, h = img.naturalHeight; if (!w || !h) throw new Error("Bu dosya resim olarak açılamadı. Başka bir fotoğraf dene.");
    const k = Math.min(1, 1600 / Math.max(w, h)), c = canvas(w * k, h * k), g = brush(c); g.fillStyle = color; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height); return c;
  } finally { URL.revokeObjectURL(url); }
}

export function faceSheet() {
  const me = meP(); let src = null, V = null, no = 0;
  const has = () => pics.has(S.me);
  sheet("Profil fotoğrafı", `<div id="fbox" class="stack"></div>`, { closed: () => { no++; src = null; } });
  const box = $("#fbox"), alive = (n) => n === no && box.isConnected;

  function choose(error = "", link = "") {
    src = null;
    box.innerHTML = `<div class="fnow">${face(me)}</div>${error ? `<p class="note warn" role="alert">${esc(error)}</p>` : ""}
      <label class="btn main wide" id="mpick">${icon("pic")} Cihazdan seç<input type="file" id="ffile" accept="image/*" class="ghostfile"></label>
      <form id="flink" class="flink"><input type="text" name="u" inputmode="url" autocomplete="off" placeholder="Ya da resmin linkini yapıştır" aria-label="Resmin linki" value="${esc(link)}"><button class="btn">Getir</button></form>
      ${has() ? `<button class="btn bad wide" id="fdrop">Fotoğrafı kaldır</button>` : ""}`;
    $("#ffile").onchange = (e) => { const f = e.target.files[0]; if (f) bring(() => f); };
    const form = $("#flink"), ask = () => { const u = form.u.value.trim(); if (!u) return form.u.focus(); bring(() => backend.picture(/^[a-z]+:/i.test(u) ? u : "https://" + u), u); };
    form.onsubmit = (e) => { e.preventDefault(); ask(); };
    form.u.onpaste = () => setTimeout(() => { if (form.isConnected && /^https?:\/\/\S+$/i.test(form.u.value.trim())) ask(); }); // yapıştırınca beklemeden gelir
    if (has()) $("#fdrop").onclick = async (e) => {
      const old = pics.get(S.me).pic; e.target.disabled = true;
      try { await saveFace(null); if (box.isConnected) await closeSheet(); toast("Fotoğrafın kaldırıldı", "Geri al", () => saveFace(old).catch(oops)); } catch (x) { e.target.disabled = false; oops(x); }
    };
  }
  async function bring(get, link) {
    const n = ++no; box.innerHTML = `<div class="fwait" role="status"><i class="busy"></i> Fotoğraf açılıyor</div>`;
    try { const c = await open(await get(), me.color); if (!alive(n)) return; src = c; V = { x: c.width / 2, y: c.height > c.width ? c.height * 0.44 : c.height / 2, z: 1 }; adjust(); }
    catch (e) { if (alive(n)) choose(e.message, link); }
  }

  function adjust() {
    box.innerHTML = `<div class="crop" id="fcrop" tabindex="0" role="application" aria-label="Fotoğrafı ok tuşlarıyla kaydır"><canvas></canvas><i></i></div>
      <label class="fzoom">${icon("pic")}<input type="range" class="vol" id="fzoom" min="1" max="${MOST}" step="0.01" value="1" aria-label="Büyüklük">${icon("pic")}</label>
      <div class="fsee"><canvas width="${SIDE}" height="${SIDE}"></canvas><canvas width="${SIDE}" height="${SIDE}"></canvas><p class="small dim">Uygulamada böyle görünecek. Parmağınla kaydır, iki parmağınla büyüt.</p></div>
      <div class="two stick"><button class="btn" id="fother">Başka seç</button><button class="btn main" id="fok">Kaydet</button></div>`;
    const stage = $("#fcrop"), view = stage.querySelector("canvas"), small = box.querySelectorAll(".fsee canvas"), zoom = $("#fzoom"), fingers = new Map();
    const W = () => stage.clientWidth || 300, D = () => W() - 28, scale = (z = V.z) => (D() / Math.min(src.width, src.height)) * z; // D: dairenin çapı
    const half = () => D() / 2 / scale();
    /** Seçilen kare, istenen boyda. Çok küçülürken adım adım iner; yoksa pürüzlü olur. */
    const cut = (to) => {
      const r = half() * 2; let n = clamp(Math.round(r), to, 1024), c = canvas(n); brush(c).drawImage(src, V.x - r / 2, V.y - r / 2, r, r, 0, 0, n, n);
      while (n > to) { const m = Math.max(to, Math.round(n / 2)), d = canvas(m); brush(d).drawImage(c, 0, 0, m, m); c = d; n = m; } return c;
    };
    const draw = () => {
      const h = half(); V.x = clamp(V.x, h, src.width - h); V.y = clamp(V.y, h, src.height - h); // daire hep resmin içinde kalır
      const w = W(), px = Math.round(w * Math.min(2, devicePixelRatio || 1)), k = px / w, s = scale() * k; if (view.width !== px) view.width = view.height = px;
      const g = brush(view); g.clearRect(0, 0, px, px); g.drawImage(src, px / 2 - V.x * s, px / 2 - V.y * s, src.width * s, src.height * s);
      const c = cut(SIDE); for (const e of small) brush(e).drawImage(c, 0, 0); zoom.value = V.z;
    };
    /** Büyütürken parmağın altındaki yer yerinde kalır. px, py: dairenin ortasına uzaklık */
    const grow = (z, px = 0, py = 0) => { z = clamp(z, 1, MOST); const a = scale(), b = scale(z); V.x += px / a - px / b; V.y += py / a - py / b; V.z = z; };
    const mid = () => { const l = [...fingers.values()], r = stage.getBoundingClientRect(), x = l.reduce((n, p) => n + p.x, 0) / l.length, y = l.reduce((n, p) => n + p.y, 0) / l.length; return { x: x - r.left - r.width / 2, y: y - r.top - r.height / 2, d: l.length > 1 ? Math.hypot(l[0].x - l[1].x, l[0].y - l[1].y) : 0 }; };
    stage.onpointerdown = (e) => { if (fingers.size > 1 || e.button) return; fingers.set(e.pointerId, { x: e.clientX, y: e.clientY }); stage.setPointerCapture(e.pointerId); };
    stage.onpointermove = (e) => {
      if (!fingers.has(e.pointerId)) return; const a = mid(); fingers.set(e.pointerId, { x: e.clientX, y: e.clientY }); const b = mid();
      V.x -= (b.x - a.x) / scale(); V.y -= (b.y - a.y) / scale(); if (a.d > 10 && b.d > 10) grow(V.z * b.d / a.d, b.x, b.y); draw();
    };
    stage.onpointerup = stage.onpointercancel = (e) => fingers.delete(e.pointerId);
    stage.addEventListener("wheel", (e) => { e.preventDefault(); const r = stage.getBoundingClientRect(); grow(V.z * Math.exp(-e.deltaY / 500), e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2); draw(); }, { passive: false });
    stage.onkeydown = (e) => { const k = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!k) return; e.preventDefault(); V.x += k[0] * 12 / scale(); V.y += k[1] * 12 / scale(); draw(); };
    zoom.oninput = () => { grow(+zoom.value); draw(); };
    $("#fother").onclick = () => choose();
    $("#fok").onclick = async (e) => {
      e.target.disabled = true; e.target.textContent = "Kaydediliyor"; const c = cut(SIDE); let q = 0.86, pic = c.toDataURL("image/jpeg", q); while (pic.length > 60000 && q > 0.3) pic = c.toDataURL("image/jpeg", (q -= 0.12));
      try { await saveFace(pic); if (box.isConnected) await closeSheet(); toast("Fotoğrafın kaydedildi"); } catch (x) { e.target.disabled = false; e.target.textContent = "Kaydet"; oops(x); }
    };
    $("#sheet").scrollTop = 0; draw();
  }
  choose();
}
