// Bağlantıyla ekleme: Kick klibi olduğu gibi, Kick yayını seçilen aralığıyla, YouTube videosu ise elindeki dosyasından seçilen aralıkla eklenir.
import { S } from "./state.js";
import { backend } from "./backend.js";
import { addMedia } from "./media.js";
import { attach, detach } from "./player.js";
import { vodLink } from "./yayin.js";
import { $, closeSheet, esc, icon, oops, sheet, uid } from "./ui.js";

const UNITS = [["sa", 3600], ["dk", 60], ["sn", 1]];
export const words = (s) => { s = Math.round(s); return UNITS.map(([u, k]) => { const n = Math.floor(s / k); s -= n * k; return n ? `${n} ${u}` : ""; }).filter(Boolean).join(" ") || "0 sn"; };
const isYt = (t) => /(^|[/.\s])(youtube\.com|youtu\.be)\//i.test(t);
const ytAt = (t) => { const m = t.match(/[?&#](?:t|start)=(?:(\d+)h)?(?:(\d+)m)?(\d+)?s?/i); return m ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : 0; };

const boxes = (k, label) => `<div class="tm" data-t="${k}"><b>${label}</b><div>${UNITS.map(([u]) => `<label><input type="text" inputmode="numeric" maxlength="8" autocomplete="off" placeholder="0" aria-label="${label}, ${{ sa: "saat", dk: "dakika", sn: "saniye" }[u]}"><span>${u}</span></label>`).join("")}</div><button type="button" class="chip" data-now="${k}">Şu anki yer</button></div>`;

/** pid: hangi projeye; yoksa yalnızca klip olarak kaydedilir. done(clip) eklenince çağrılır. */
export function linkSheet({ pid = null, done }) {
  let mode = null, info = null, file = null, blob = "", busy = false, look = 0;
  const stopAll = () => { const v = $("#sheet video"); if (v) detach(v); if (blob) URL.revokeObjectURL(blob); blob = ""; };
  sheet("Bağlantıyla ekle", `<form id="al" class="stack"><input type="text" name="u" inputmode="url" placeholder="Bağlantıyı buraya yapıştır" aria-label="Klip, yayın ya da video bağlantısı" autocomplete="off" required>
    <p class="small dim" id="lhint">Kick klibi, Kick yayın kaydı ya da YouTube videosu olabilir. Yayında ve videoda hangi aralığın ekleneceğini sen seçersin.</p><div id="lbox" class="stack"></div><button class="btn main wide" id="lgo">Devam</button></form>`, { closed: () => { look++; stopAll(); } });
  const form = $("#al"), box = $("#lbox"), go = $("#lgo"), hint = $("#lhint");
  const video = () => box.querySelector("video"), fields = (k) => [...box.querySelectorAll(`[data-t="${k}"] input`)];
  const read = (k) => fields(k).reduce((s, el, i) => s + (parseInt(el.value, 10) || 0) * UNITS[i][1], 0);
  const write = (k, s) => { s = Math.max(0, Math.floor(s)); const f = fields(k); UNITS.forEach(([, n], i) => { const x = Math.floor(s / n); s -= x * n; f[i].value = x || (i === 2 ? "0" : ""); }); };
  const typed = (k) => fields(k).some((el) => el.value.trim());
  const most = () => info?.duration || (Number.isFinite(video()?.duration) ? video().duration : 0);
  const wrong = () => {
    const a = read("from"), b = read("to"), d = most();
    if (!typed("to")) return "Başlangıcı ve bitişi yaz ya da videoyu izlerken “Şu anki yer”e bas.";
    if (b <= a) return "Bitiş, başlangıçtan sonra olmalı.";
    if (d && b > d + 2) return `${mode === "vod" ? "Yayın" : "Video"} ${words(d)} sürüyor. Aralık bunun dışında kalıyor.`;
    if (mode === "vod" && b - a > 3600) return "Tek seferde en çok 1 saatlik aralık eklenebilir.";
    return "";
  };
  const show = () => { const el = $("#lsum"); if (!el) return; const bad = wrong(); el.textContent = bad || `Eklenecek bölüm: ${words(read("to") - read("from"))}`; go.disabled = busy || !!bad || (mode === "yt" && !file); };
  const range = (at) => `${boxes("from", "Başlangıç")}${boxes("to", "Bitiş")}<p class="small" id="lsum" role="status"></p><input type="text" name="n" maxlength="120" autocomplete="off" placeholder="Adı (boş bırakabilirsin)" aria-label="Adı">`;
  const wire = (at) => { if (at) write("from", at); go.textContent = pid ? "Projeye ekle" : "Klip olarak ekle"; show(); };
  const reset = () => { look++; stopAll(); mode = info = file = null; box.innerHTML = ""; hint.classList.remove("hide"); go.textContent = "Devam"; go.disabled = false; };

  function openVod(d, at) {
    mode = "vod"; info = d; hint.classList.add("hide");
    box.innerHTML = `<div class="vbox"><video class="watch" controls playsinline></video></div><div><b class="cut" style="display:block">${esc(d.title || "Yayın")}</b><p class="small dim">${esc(d.name)} · ${new Date(d.start).toLocaleDateString("tr-TR", { day: "numeric", month: "long" })} · ${words(d.duration)}${d.mature ? " · 18+" : ""}</p></div>${range()}
      ${d.expires ? `<p class="small dim">Kick bu yayını ${new Date(d.expires).toLocaleDateString("tr-TR", { day: "numeric", month: "long" })} tarihinde siliyor. Bu bölümü kullandığın videoyu o güne kadar hazırla.</p>` : ""}`;
    const v = video(); if (at) v.addEventListener("loadedmetadata", () => { v.currentTime = at; }, { once: true });
    attach(v, d.master, () => { if (v.isConnected) v.closest(".vbox").outerHTML = `<p class="note">Yayın bu tarayıcıda açılamadı. Aralığı yazarak yine de ekleyebilirsin.</p>`; });
    wire(at);
  }
  function openYt(at) {
    mode = "yt"; hint.classList.add("hide");
    if (!pid) { box.innerHTML = `<p class="note">YouTube videosu projenin içinden eklenir. Projeni aç, listenin altındaki “Bağlantıyla ekle”ye bas.</p>`; go.disabled = true; return; }
    box.innerHTML = `<p class="note">YouTube, videonun dosyasını uygulamalara vermiyor. Video seninse YouTube Studio'dan indir, başkasınınsa dosyasını ondan iste ve burada seç. Yalnızca yazdığın aralık yüklenir.</p><label class="btn wide" id="mpick">${icon("plus")} <span>Video dosyasını seç</span><input type="file" id="lfile" accept="video/*" class="ghostfile"></label><div id="lview"></div>${range()}<div id="mjob"></div>`;
    $("#lfile").onchange = (e) => {
      file = e.target.files[0] || null; if (blob) URL.revokeObjectURL(blob); blob = file ? URL.createObjectURL(file) : "";
      $("#mpick span").textContent = file ? file.name : "Video dosyasını seç";
      $("#lview").innerHTML = file ? `<video class="watch" src="${blob}" controls playsinline></video>` : "";
      const v = video(); if (v) { v.onloadedmetadata = () => { if (typed("from")) v.currentTime = Math.min(read("from"), v.duration); show(); }; v.onerror = () => v.remove(); }
      show();
    };
    wire(at);
  }
  /** Kartın resmi seçilen bölümün başından olsun */
  async function picture(at) {
    const v = video(); if (!v?.videoWidth) return null;
    try {
      v.pause(); const to = Math.min(at + 0.5, (v.duration || Infinity) - 0.1);
      if (Math.abs(v.currentTime - to) > 0.05) await new Promise((ok, no) => { const t = setTimeout(no, 8000); v.addEventListener("seeked", () => { clearTimeout(t); ok(); }, { once: true }); v.currentTime = to; });
      const k = 360 / Math.max(v.videoWidth, v.videoHeight), c = document.createElement("canvas"); c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
      c.getContext("2d").drawImage(v, 0, 0, c.width, c.height); return c.toDataURL("image/jpeg", 0.72);
    } catch { return null; }
  }

  box.addEventListener("input", (e) => {
    const el = e.target; if (!el.closest(".tm")) return;
    const k = el.closest(".tm").dataset.t, whole = el.value.trim().match(/^(?:(\d+)[:.])?(\d+)[:.](\d+)$/); // "1:23:45" tek kutuya yapıştırılabilir
    if (whole) write(k, (+whole[1] || 0) * 3600 + +whole[2] * 60 + +whole[3]); else { const n = el.value.replace(/[^\d:.]/g, ""); if (n !== el.value) el.value = n; }
    show();
  });
  box.addEventListener("change", (e) => { const t = e.target.closest(".tm"), v = video(); if (t && v?.readyState) { const s = read(t.dataset.t); if (s < (v.duration || 0)) v.currentTime = s; } });
  box.onclick = (e) => { const b = e.target.closest("[data-now]"), v = video(); if (!b) return; if (!v?.readyState) return oops(new Error(mode === "yt" ? "Önce video dosyasını seç." : "Yayın daha açılmadı.")); write(b.dataset.now, b.dataset.now === "to" ? Math.ceil(v.currentTime) : v.currentTime); show(); };
  form.u.oninput = () => { if (mode && !busy) reset(); };

  form.onsubmit = async (e) => {
    e.preventDefault(); if (busy) return;
    const url = form.u.value.trim(), vod = vodLink(url), label = go.textContent, turn = look;
    busy = true; go.disabled = form.u.disabled = true;
    const free = () => { busy = false; if (!form.isConnected) return; form.u.disabled = false; go.textContent = label; go.disabled = false; };
    try {
      if (!mode) {
        if (vod) { go.textContent = "Yayın açılıyor…"; const d = await backend.vod("info", { url }); if (turn !== look) return; free(); return openVod(d, vod.at); }
        if (isYt(url)) { free(); return openYt(ytAt(url)); }
        if (!/clip_[0-9A-Z]{26}/.test(url)) throw new Error("Bu bağlantı tanınmadı. Kick klibi, Kick yayın kaydı ya da YouTube bağlantısı yapıştır.");
        go.textContent = "Ekleniyor…"; return await finish(await backend.kick("clip", { url }));
      }
      const from = read("from"), to = read("to"), title = form.n.value.trim();
      if (mode === "vod") { go.textContent = "Ekleniyor…"; return await finish(await backend.vod("add", { url, from, to, title, thumb: await picture(from) })); }
      const say = (p) => { const el = $("#mjob"); if (el && form.isConnected) el.innerHTML = `<p style="margin-bottom:8px"><b>Hazırlanıp yükleniyor, %${Math.round(p * 100)}</b><br><span class="small dim">Bitene kadar bu ekranı açık tut.</span></p><div class="prog"><i style="--p:${p * 0.98}"></i></div>`; };
      go.textContent = "Ekleniyor…"; video()?.pause(); say(0);
      await finish(await addMedia(file, { id: "m-" + uid(), title: (title || file.name.replace(/\.[^.]+$/, "")).slice(0, 80) || "Video", creator: S.people.get(S.me)?.name || null, from, to }, say));
    } catch (err) { free(); if (form.isConnected && $("#mjob")) $("#mjob").innerHTML = ""; if (mode) show(); oops(err); }
  };
  async function finish(c) {
    S.clips.set(c.id, c);
    if (c.streamer_id && !S.streamers.has(c.streamer_id)) for (const s of await backend.list("streamers", [["id", "eq", c.streamer_id]])) S.streamers.set(s.id, s);
    const open = form.isConnected; if (open) await closeSheet();
    await done(c, open);
  }
}
