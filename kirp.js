// Videodan bölüm seçme: saat, dakika, saniye kutuları ve cihazdaki videoyu yüklemeden önce kırpma ekranı.
import { $, esc, icon } from "./ui.js";

const UNITS = [["sa", 3600], ["dk", 60], ["sn", 1]];
export const words = (s) => { s = Math.round(s); return UNITS.map(([u, k]) => { const n = Math.floor(s / k); s -= n * k; return n ? `${n} ${u}` : ""; }).filter(Boolean).join(" ") || "0 sn"; };
export const boxes = (k, label) => `<div class="tm" data-t="${k}"><b>${label}</b><div>${UNITS.map(([u]) => `<label><input type="text" inputmode="numeric" maxlength="8" autocomplete="off" placeholder="0" aria-label="${label}, ${{ sa: "saat", dk: "dakika", sn: "saniye" }[u]}"><span>${u}</span></label>`).join("")}</div><button type="button" class="chip" data-now="${k}">Şu anki yer</button></div>`;

/** Yayından alınacak bölümün görüntü kalitesi. list: player.js grades(), q: seçilen boy (0: otomatik), sec: bölümün süresi */
export const gradeHtml = (list, q, sec) => { const g = list.find((x) => x.h === q); return `<div class="chips flow">${[{ h: 0, name: "Otomatik" }, ...list].map((x) => `<button type="button" class="chip" data-grade="${x.h}" aria-pressed="${x.h === q}">${x.name}</button>`).join("")}</div><p class="small dim" style="margin-top:6px">${g ? `Bu bölüm yaklaşık ${Math.max(1, Math.round((g.rate * 1.2 * sec) / 8e6))} MB.` : "Videoyu hazırlarken seçtiğin kaliteye uyar."}</p>`; };

/** Videonun verilen anındaki görüntü; kartın resmi olur. Alınamazsa null. */
export async function picture(v, at) {
  if (!v?.videoWidth) return null;
  try {
    v.pause(); const to = Math.min(at + 0.5, (v.duration || Infinity) - 0.1);
    if (Math.abs(v.currentTime - to) > 0.05) await new Promise((ok, no) => { const t = setTimeout(no, 8000); v.addEventListener("seeked", () => { clearTimeout(t); ok(); }, { once: true }); v.currentTime = to; });
    const k = 360 / Math.max(v.videoWidth, v.videoHeight), c = document.createElement("canvas"); c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
    c.getContext("2d").drawImage(v, 0, 0, c.width, c.height); return c.toDataURL("image/jpeg", 0.72);
  } catch { return null; }
}

/** Kutuları okur ve yazar. k: "from" ya da "to" */
export function ranger(box) {
  const fields = (k) => [...box.querySelectorAll(`[data-t="${k}"] input`)];
  const read = (k) => fields(k).reduce((s, el, i) => s + (parseInt(el.value, 10) || 0) * UNITS[i][1], 0);
  const write = (k, s) => { s = Math.max(0, Math.floor(s)); const f = fields(k); UNITS.forEach(([, n], i) => { const x = Math.floor(s / n); s -= x * n; f[i].value = x || (i === 2 ? "0" : ""); }); };
  const typed = (k) => fields(k).some((el) => el.value.trim());
  /** Yazılanı temizler; "1:23:45" tek kutuya yapıştırılabilir. Hangi kutu olduğunu döndürür. */
  const tidy = (el) => {
    const k = el.closest(".tm")?.dataset.t; if (!k) return null;
    const whole = el.value.trim().match(/^(?:(\d+)[:.])?(\d+)[:.](\d+)$/);
    if (whole) write(k, (+whole[1] || 0) * 3600 + +whole[2] * 60 + +whole[3]); else { const n = el.value.replace(/[^\d:.]/g, ""); if (n !== el.value) el.value = n; }
    return k;
  };
  return { read, write, typed, tidy };
}

/** Cihazdaki videodan bölüm seçtirir. ok(null): tamamı, ok({from, to}): yalnızca o bölüm. was: önceki seçim. Geri dönen işlev ekranı kapatır. */
export function cutter(host, file, { was = null, verb = "ekle", back, ok }) {
  const src = URL.createObjectURL(file);
  host.innerHTML = `<div class="stack"><div><video class="watch" controls playsinline preload="metadata" src="${src}"></video><p class="small dim cut" style="margin-top:8px">${esc(file.name)}</p></div>
    <div class="trim hide"><span class="rail"></span><span class="keep"></span><input type="range" min="0" step="1" data-r="from" aria-label="Başlangıç"><input type="range" min="0" step="1" data-r="to" aria-label="Bitiş"></div>
    ${boxes("from", "Başlangıç")}${boxes("to", "Bitiş")}
    <div class="row"><p class="small grow" id="csum" role="status"></p><button type="button" class="chip" data-look>${icon("play")} Bölümü izle</button></div>
    <div class="two stick"><button type="button" class="btn" data-back>Vazgeç</button><button type="button" class="btn main" data-ok></button></div></div>`;
  const R = ranger(host), v = $("video", host), trim = $(".trim", host), [lo, hi] = trim.querySelectorAll("input"), sum = $("#csum", host), go = $("[data-ok]", host), look = $("[data-look]", host);
  let dur = 0, a = was?.from || 0, b = was ? was.to : null, want = null, till = false; // b boşsa sonuna kadar
  const end = () => b ?? dur, whole = () => a <= 0 && (b === null || (dur > 0 && b >= dur));
  const wrong = () => (dur && (a >= dur || end() > dur + 1) ? `Video ${words(dur)} sürüyor. Aralık bunun dışında kalıyor.` : (b !== null || dur) && end() <= a ? "Bitiş, başlangıçtan sonra olmalı." : "");
  const draw = (skip) => {
    if (skip !== "from") R.write("from", a);
    if (skip !== "to" && (b !== null || dur)) R.write("to", Math.ceil(end()));
    if (dur) { lo.value = a; hi.value = Math.ceil(end()); const p = (x) => Math.min(100, Math.max(0, (x / dur) * 100)); trim.children[1].style.cssText = `left:${p(a)}%;right:${100 - p(end())}%`; }
    const bad = wrong(); go.disabled = !!bad; look.classList.toggle("hide", !dur || whole()); look.disabled = !!bad;
    go.textContent = `${whole() ? "Tamamını" : "Bu bölümü"} ${verb}`;
    sum.textContent = bad || (whole() ? (dur ? `Videonun tamamı seçili: ${words(dur)}` : "Videonun tamamı seçili.") : b === null && !dur ? "Yazdığın yerden sonuna kadar." : `Seçilen bölüm: ${words(end() - a)}`);
  };
  const seek = (s) => { if (!dur) return; s = Math.min(s, Math.max(0, dur - 0.1)); if (v.seeking) want = s; else v.currentTime = s; }; // sürüklerken son istenen yer kazanır
  v.onseeked = () => { if (want !== null) { const s = want; want = null; v.currentTime = s; } };
  const known = () => { if (dur || !v.duration) return; if (!Number.isFinite(v.duration)) { v.currentTime = 1e7; return; } dur = v.duration; if (b !== null && b >= dur) b = null; lo.max = hi.max = Math.ceil(dur); trim.classList.remove("hide"); draw(); if (a || v.currentTime) seek(a); }; // bazı kayıtlar süresini ancak sonuna gidince söyler
  v.onloadedmetadata = v.ondurationchange = known;
  v.ontimeupdate = () => { if (till && v.currentTime >= end()) { till = false; v.pause(); } };
  v.onpause = () => { till = false; };
  v.onerror = () => { if (!v.isConnected) return; v.outerHTML = `<p class="note">Bu video burada oynatılamıyor. İstersen aralığı yazarak yine de kırpabilirsin.</p>`; look.classList.add("hide"); };
  host.oninput = (e) => {
    const el = e.target, r = el.dataset.r;
    if (r === "from") { a = Math.min(+el.value, Math.max(0, Math.ceil(end()) - 1)); seek(a); draw(); }
    else if (r === "to") { const x = Math.max(+el.value, a + 1); b = x >= dur ? null : x; seek(end()); draw(); }
    else { const k = R.tidy(el); if (k === "from") a = R.read(k); else if (k === "to") b = R.typed(k) && !(dur && R.read(k) === Math.ceil(dur)) ? R.read(k) : null; if (k) draw(k); }
  };
  host.onchange = (e) => { const k = e.target.closest(".tm")?.dataset.t; if (k) { draw(); if (!wrong()) seek(k === "from" ? a : end()); } };
  host.onclick = (e) => {
    const now = e.target.closest("[data-now]")?.dataset.now;
    if (now === "from") a = Math.floor(v.currentTime || 0); else if (now === "to") { const x = Math.ceil(v.currentTime || 0); b = x >= dur ? null : x; }
    if (now) return draw();
    if (e.target.closest("[data-look]")) { want = null; v.currentTime = a; till = true; v.play().catch(() => {}); v.scrollIntoView({ block: "center", behavior: "smooth" }); }
    else if (e.target.closest("[data-back]")) back();
    else if (e.target.closest("[data-ok]") && !wrong()) ok(whole() ? null : { from: a, to: b ?? (dur || 1e6) });
  };
  draw();
  return () => { v.onerror = null; v.pause(); URL.revokeObjectURL(src); host.oninput = host.onchange = host.onclick = null; host.innerHTML = ""; };
}
