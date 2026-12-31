// Videonun üstüne konanlar: ekleme, ayarları, ekranda parmakla yerleştirme ve önizlemede oynatma. Çizim katman.js'te.
import { awake, LOOKS, cssFilter } from "./arac.js";
import { canHear, hear, hearAway } from "./altyazi.js";
import { S, add, del, isMedia, layersOf, note, render, span, spoken, total, vals } from "./state.js";
import { backend } from "./backend.js";
import { E, act, all, change, clipOf, head, lead, playFrom, secs, seekTo, shareText, step, stop, times, toPart } from "./editor.js";
import { COLORS, EMOJI, FONTS, MODES, MOVES, PRESETS, STYLES, active, askFonts, drawLayer, emojis, hit, outline } from "./katman.js";
import { cutter } from "./kirp.js";
import { addMedia, asPlaylist, isFilm as film, openMedia } from "./media.js";
import { attach, detach } from "./player.js";
import { $, closeSheet, esc, icon, oops, sheet, store, time, toast, uid } from "./ui.js";

const row = () => S.layers.get(E.lay), now4 = () => layersOf(E.pid).find((l) => l.id === E.lay), r2 = (v, k = 100) => Math.round(v * k) / k;
const isFilm = (l) => l.kind === "media" && S.clips.get(l.clip_id ?? l.clip?.id)?.kind !== "image";
const NAME = { text: "Yazı", emoji: "Emoji", blur: "Bulanık alan" }, ICON = { text: "text", emoji: "smile", blur: "blur" };
const titleOf = (l) => (l.look.cs ? "Altyazı" : l.kind === "text" ? l.look.t?.replace(/\s+/g, " ").trim() || "Yazı" : l.kind === "emoji" ? l.look.t : l.kind === "blur" ? "Bulanık alan" : l.look.m === "ses" ? `${l.clip.title} sesi` : l.clip.title);
const iconOf = (l) => (l.look.cs ? "chat" : l.kind === "media" ? (l.look.m === "ses" ? "note" : isFilm(l) ? "over" : "pic") : ICON[l.kind]);

// ---- ekrandaki şerit ve ekleme düğmeleri ----
export const layerChips = () => `<button class="chip" data-a="addText">${icon("text")} Yazı</button><button class="chip" data-a="autoText">${icon("chat")} Otomatik altyazı</button><button class="chip" data-a="emojiSheet">${icon("smile")} Emoji</button><button class="chip" data-a="overSheet">${icon("over")} Üste görüntü</button><button class="chip" data-a="addSound">${icon("note")} Ses</button><button class="chip" data-a="addBlur">${icon("blur")} Bulanıklaştır</button>`;
export const laneLayers = (list) => list.map((l) => ({ a: l.at, b: l.at + l.len, html: (style) => `<button class="k-${l.look.m === "ses" ? "ses" : l.kind} ${l.len > 0 ? "" : "off"}" data-a="layer" data-id="${l.id}" style="${style}" aria-current="${l.id === E.lay}" aria-label="${esc(titleOf(l))}">${l.kind === "emoji" ? esc(l.look.t) : icon(iconOf(l))}<span class="cut">${l.kind === "emoji" ? "" : esc(titleOf(l))}</span></button>` }));

// ---- seçilenin ayarları ----
const SHOW = { op: shareOf, w: shareOf, h: shareOf, z: shareOf, br: shareOf, ct: shareOf, st: shareOf, s: (v) => shareText(v * 10), ro: (v) => `${Math.round(v)}°`, sp: (v) => times(v), fi: (v) => (v ? secs(v) : "Kapalı"), fo: (v) => (v ? secs(v) : "Kapalı") };
function shareOf(v) { return shareText(v); }
const slide = (k, label, v, min, max, by) => `<div><div class="row"><b class="grow">${label}</b><b class="num" data-show="${k}">${SHOW[k](v)}</b></div><input type="range" class="vol" data-lk="${k}" min="${min}" max="${max}" step="${by}" value="${v}" aria-label="${label}"></div>`;
const flip = (k, label, on, small = "") => `<label class="toggle"><span>${label}${small ? `<br><small class="dim">${small}</small>` : ""}</span><input type="checkbox" data-lf="${k}" ${on ? "checked" : ""}></label>`;
const pct = (v, c) => ((v / c.duration) * 100).toFixed(2);
export function layerPanel(l, sum) {
  const k = l.look, w = l.row, c = l.clip, film = isFilm(l), mute = k.m === "ses", max = Math.max(1, sum);
  const tools = [...(l.caps ? [["satir", "Satırlar", "edit"], ["stil", "Stil", "text"]] : l.kind === "text" ? [["yazi", "Yazı", "edit"], ["stil", "Stil", "text"]] : []), ...(mute ? [] : [["yer", "Yerleşim", "frame"]]), ...(l.caps ? [] : [["sure", "Süre", "clock"]]), ...(film ? [["ses", "Ses", "vol"]] : []), ...(l.kind === "media" && !mute ? [["renk", "Renk", "drop"]] : []), ...(l.kind === "blur" || mute || (k.m && k.m !== "tam") ? [] : [["hareket", "Hareket", "spark"]])];
  const tool = tools.some((t) => t[0] === E.ltool) ? E.ltool : tools[0][0], range = (f, v, label) => `<input type="range" data-ltrim="${f}" min="0" max="${c.duration}" step="0.1" value="${v}" aria-label="${label}">`;
  const body = {
    yazi: () => `<label class="f">Yazın<textarea data-lt rows="3" maxlength="300" placeholder="Buraya yaz">${esc(k.t || "")}</textarea></label>`,
    satir: () => { const once = new Set(), rows = l.caps.filter((c) => !once.has(c.clip + c.n) && once.add(c.clip + c.n)), rest = spoken(E.pid).some((p) => !k.cs[p.clip.id]); return `${rows.length ? `<p class="small dim">Yanlış yazılanı düzelt. Satırı boş bırakırsan görünmez.</p><div class="caps4">${rows.map((c) => `<div><button class="num" data-a="capPlay" data-n="${c.a}" aria-label="${time(c.a)} yerinden oynat">${time(c.a)}</button><input type="text" data-lc="${esc(c.clip)}|${c.n}" maxlength="120" value="${esc(c.t)}" aria-label="${time(c.a)} altyazısı"></div>`).join("")}</div>` : `<p class="small dim">Şu an videoda görünen altyazı yok.</p>`}<div class="chips flow">${rest ? `<button class="chip" data-a="capMore">${icon("plus")} Yeni kliplerin yazısını da çıkar</button>` : ""}<button class="chip" data-a="capAgain">${icon("undo")} Baştan çıkar</button></div>`; },
    stil: () => `<div class="looks wide">${PRESETS.map((p, n) => `<button data-a="layerPreset" data-n="${n}" aria-pressed="${p.fn === (k.fn || "baloo") && p.ts === (k.ts || "golge") && p.c === (k.c || "#ffffff")}" aria-label="${n + 1}. hazır stil"><canvas data-preset="${n}" width="232" height="140"></canvas></button>`).join("")}</div>
      <div><b>Renk</b><div class="grounds">${COLORS.map(([v, t]) => `<button data-a="layerSet" data-k="c" data-v="${v}" aria-pressed="${(k.c || "#ffffff") === v}" aria-label="${t}" title="${t}" style="background:${v}"></button>`).join("")}</div></div>
      <div><b>Yazı tipi</b><div class="chips flow" style="margin-top:8px">${FONTS.map(([v, t, wt, f]) => `<button class="chip" data-a="layerSet" data-k="fn" data-v="${v}" aria-pressed="${(k.fn || "baloo") === v}" style="font-family:${esc(f)};font-weight:${wt}${v === "piksel" ? ";font-size:11px" : ""}">${t}</button>`).join("")}</div></div>
      <div><b>Biçim</b><div class="chips flow" style="margin-top:8px">${STYLES.map(([v, t]) => `<button class="chip" data-a="layerSet" data-k="ts" data-v="${v}" aria-pressed="${(k.ts || "golge") === v}">${t}</button>`).join("")}</div></div>`,
    yer: () => (l.kind === "media" ? `<div class="modes">${MODES.map(([v, t]) => `<button data-a="layerMode" data-v="${v}" aria-pressed="${(k.m || "") === v}"><i class="m-${v || "ser"}"></i>${t}</button>`).join("")}</div>` : "") + `<p class="small dim">${k.m ? "Ekranda sürükleyerek görünen yeri kaydır, iki parmakla yakınlaştır." : l.kind === "blur" ? "Kapatmak istediğin yere sürükle." : "Ekranda sürükleyip yerleştir, iki parmakla büyüt ve çevir."}</p>`
      + (l.kind === "text" ? `<div class="chips flow">${[["0.13", "Üste"], ["0.5", "Ortaya"], ["0.85", "Alta"]].map(([v, t]) => `<button class="chip" data-a="layerSpot" data-v="${v}">${t}</button>`).join("")}</div>` : "")
      + (l.kind === "blur" ? slide("w", "Genişlik", k.w ?? 0.3, 0.04, 1, 0.01) + slide("h", "Yükseklik", k.h ?? 0.2, 0.04, 1, 0.01) + flip("rd", "Yuvarlak olsun", k.rd) + flip("mo", "Kareli (mozaik) olsun", k.mo)
        : (l.kind !== "media" ? slide("s", "Boyut", k.s ?? (l.kind === "text" ? 0.1 : 0.22), 0.03, l.kind === "text" ? 0.4 : 0.9, 0.005) : k.m ? slide("z", "Yakınlık", k.z ?? 1, 1, 4, 0.02) : slide("w", "Boyut", k.w ?? 0.42, 0.08, 1.5, 0.01))
          + slide("op", l.kind === "media" ? "Görünürlük (azaldıkça saydamlaşır)" : "Görünürlük", k.op ?? 1, 0.05, 1, 0.05) + (k.m ? "" : slide("ro", "Eğim", k.ro ?? 0, -180, 180, 1)) + (l.kind === "media" && !k.m ? flip("rd", "Köşeleri yuvarlak", k.rd !== false) : "") + (l.kind === "text" ? "" : flip("mi", "Aynala", k.mi))),
    sure: () => `<div><div class="row"><b class="grow">Videoda başladığı yer</b><b class="num" data-show="lat">${time(l.at, true)}</b></div><div class="row"><button class="ico" data-a="layerAt" data-n="-0.5" aria-label="Yarım saniye öne al" style="font-size:26px">−</button><input type="range" class="vol" data-lat min="0" max="${max.toFixed(1)}" step="0.1" value="${l.at}" aria-label="Videoda başladığı yer"><button class="ico" data-a="layerAt" data-n="0.5" aria-label="Yarım saniye geciktir" style="font-size:26px">+</button></div>${l.len > 0 ? "" : `<p class="small" style="color:var(--main)">Video burada bitmiş oluyor. Daha öne al.</p>`}</div>`
      + (film ? `<div><p style="margin-bottom:4px"><b>Hangi bölümü kullanılsın?</b></p><div class="trim"><span class="rail"></span><span class="keep" style="left:${pct(w.start_s, c)}%;right:${(100 - pct(w.end_s, c)).toFixed(2)}%"></span>${range("start_s", w.start_s, "Başlangıç")}${range("end_s", w.end_s, "Bitiş")}</div><div class="two" style="margin-top:10px">${["start_s", "end_s"].map((f, x) => `<div><p class="small dim" style="margin-bottom:4px">${x ? "Bitiş" : "Başlangıç"}</p><div class="step"><button data-a="layerTrim" data-f="${f}" data-n="-0.5" aria-label="Yarım saniye geri">−</button><b class="num" data-show="${f}">${time(w[f], true)}</b><button data-a="layerTrim" data-f="${f}" data-n="0.5" aria-label="Yarım saniye ileri">+</button></div></div>`).join("")}</div></div>${slide("sp", "Hız", k.sp ?? 1, 0.25, 4, 0.05)}`
        : `<div><div class="row"><b class="grow">Ekranda kalma süresi</b><b class="num" data-show="llen">${secs(w.end_s)}</b></div><input type="range" class="vol" data-llen min="0.5" max="${Math.max(10, Math.ceil(sum), w.end_s)}" step="0.5" value="${w.end_s}" aria-label="Ekranda kalma süresi"></div>`)
      + `<div class="chips flow"><button class="chip" data-a="layerHear">${icon("play")} Buradan oynat</button><button class="chip" data-a="layerHere">Görüntünün durduğu yerde başlasın</button>${film ? "" : `<button class="chip" data-a="layerEnd">Durduğu yerde bitsin</button><button class="chip" data-a="layerWhole">Video boyunca kalsın</button>`}</div>`,
    ses: () => `<div><div class="row"><button class="ico" data-a="layerMute" aria-label="${w.volume ? "Sesi kapat" : "Sesi aç"}">${icon(w.volume ? "vol" : "x")}</button><b class="grow">Sesin seviyesi</b><b class="num" data-show="lvol">${shareText(w.volume)}</b></div><input type="range" class="vol" data-lvol min="0" max="2" step="0.05" value="${w.volume}" aria-label="Sesin seviyesi"></div>${flip("du", "Alttaki klibin sesi kapansın", k.du, "Yalnızca bu sürede. Böylece bir tek bunun sesi duyulur.")}${slide("fi", "Başta yavaşça açılsın", k.fi ?? 0, 0, 5, 0.1)}${slide("fo", "Sonda yavaşça kısılsın", k.fo ?? 0, 0, 5, 0.1)}`,
    renk: () => `<div class="looks">${LOOKS.map(([v, t]) => `<button data-a="layerSet" data-k="co" data-v="${v}" aria-pressed="${(k.co || "") === v}"><img src="${esc(c.thumb)}" alt="" style="filter:${cssFilter({ co: v }) || "none"}">${t}</button>`).join("")}</div>${slide("br", "Parlaklık", k.br ?? 1, 0.4, 1.8, 0.02)}${slide("ct", "Kontrast", k.ct ?? 1, 0.4, 1.8, 0.02)}${slide("st", "Canlılık", k.st ?? 1, 0, 2.5, 0.05)}`,
    hareket: () => `<div class="chips flow">${MOVES.filter(([v]) => l.kind === "text" || v !== "yaz").map(([v, t]) => `<button class="chip" data-a="layerMove" data-v="${v}" aria-pressed="${(k.an || "") === v}">${t}</button>`).join("")}</div><p class="small dim">Dokununca ekranda oynar.</p>`,
  };
  return `<div class="item sel" id="elayer" style="--c:var(--sun)"><div class="sline"><span class="spot">${l.kind === "emoji" ? esc(k.t) : icon(iconOf(l))}</span><b class="grow cut">${esc(l.kind === "emoji" ? "Emoji" : titleOf(l))}</b><span class="small dim num" data-show="long">${time(l.len, true)}</span><button class="ico" data-a="layer" data-id="${l.id}" aria-label="Ayarları kapat">${icon("x")}</button></div><div class="panel"><div class="tools">${tools.map(([v, t, ic]) => act("layerTool", t, ic, v === tool, `data-n="${v}"`)).join("")}<i></i>${film ? act("layerPic", mute ? "Görüntüyü aç" : "Yalnız sesi", mute ? "over" : "note") : ""}${l.caps ? "" : act("layerTwin", "Kopyala", "copy")}${act("layerDrop", "Çıkar", "trash")}</div>${body[tool]()}</div></div>`;
}
/** Hazır yazı stillerinin örnekleri; panel yenilenince yeniden çizilir. */
export function paintPresets() {
  document.querySelectorAll("canvas[data-preset]:not([data-done])").forEach((cv) => { cv.dataset.done = 1; const go = () => { const g = cv.getContext("2d"); g.fillStyle = "#6b4257"; g.fillRect(0, 0, 232, 140); drawLayer(g, 232, 140, { kind: "text", len: 9, look: { ...PRESETS[cv.dataset.preset], t: "Yazı", s: PRESETS[cv.dataset.preset].fn === "piksel" ? 0.24 : 0.4 } }, 4); }; go(); askFonts().then(() => document.fonts.load(`40px ${FONTS.find((f) => f[0] === PRESETS[cv.dataset.preset].fn)[3]}`, "Yazı")).then(go, () => {}); });
}

const setLook = (p, wait) => { const look = { ...row().look, ...p }; for (const k in look) if (look[k] === null || look[k] === "" || look[k] === undefined) delete look[k]; return change("layers", E.lay, { look }, wait); };
const moveAt = (at, wait = 250) => { const max = Math.max(0, total(all()) - 0.5); at = Math.min(max, Math.max(0, at)); change("layers", E.lay, { at_s: r2(at - lead(), 10) }, wait); seekTo(at + 0.02); };
const cut4 = (l, f, v) => { const max = S.clips.get(l.clip_id).duration, gap = Math.min(0.3, max / 2); return f === "start_s" ? Math.max(0, Math.min(v, l.end_s - gap)) : Math.min(max, Math.max(v, l.start_s + gap)); };
export function bindPanel() {
  const box = $("#esound"), say = (k, v) => { const el = $(`[data-show=${k}]`, box); if (el) el.textContent = v; };
  box.addEventListener("input", (e) => {
    const t = e.target, d = t.dataset, l = row(); if (!l || !Object.keys(d).some((k) => ["lk", "lat", "llen", "lvol", "ltrim", "lt"].includes(k))) return;
    E.hold = true; E.before ||= l; const v = +t.value, put = (p) => S.layers.set(l.id, { ...l, ...p });
    if (d.lk) { put({ look: { ...l.look, [d.lk]: v } }); say(d.lk, SHOW[d.lk](v)); }
    else if ("lat" in d) { put({ at_s: v - lead() }); say("lat", time(v, true)); if (E.playing) stop(); }
    else if ("llen" in d) { put({ end_s: v }); say("llen", secs(v)); }
    else if ("lvol" in d) { put({ volume: v }); say("lvol", shareText(v)); }
    else if ("lt" in d) put({ look: { ...l.look, t: t.value } });
    else { const f = d.ltrim, n = { [f]: cut4(l, f, v) }, c = S.clips.get(l.clip_id); t.value = n[f]; put(n); const m = row(), k = $(".keep", box); k.style.left = pct(m.start_s, c) + "%"; k.style.right = 100 - pct(m.end_s, c) + "%"; say(f, time(n[f], true)); }
    const m = now4(); if (m) say("long", time(m.len, true));
  });
  box.addEventListener("keydown", (e) => { if ("lc" in e.target.dataset && e.key === "Enter") e.target.blur(); });
  box.addEventListener("focusin", (e) => { if ("lc" in e.target.dataset) E.hold = true; }); // satırlar arasında gezerken liste yenilenmesin
  box.addEventListener("focusout", (e) => { if ("lc" in e.target.dataset && !e.relatedTarget?.dataset?.lc) { E.hold = false; setTimeout(render, 0); } });
  box.addEventListener("change", (e) => {
    if ("lc" in e.target.dataset && row()) { const [c, n] = e.target.dataset.lc.split("|"), cs = { ...row().look.cs }; cs[c] = cs[c].map((x, k) => (k === +n ? [x[0], x[1], e.target.value.trim()] : x)); E.hold = true; return setLook({ cs }); }
    const t = e.target, d = t.dataset, l = row(); if (!l) return; if (!Object.keys(d).some((k) => k[0] === "l")) return; E.hold = false;
    if (d.lf) return setLook({ [d.lf]: d.lf === "rd" && l.kind === "media" ? t.checked : t.checked || null });
    if ("lat" in d) return moveAt(+t.value);
    change("layers", l.id, d.lk || "lt" in d ? { look: l.look } : "lvol" in d ? { volume: l.volume } : { start_s: l.start_s, end_s: l.end_s }, 250);
  });
  box.addEventListener("focusout", (e) => { if ("lt" in e.target.dataset) { E.hold = false; E.before = null; setTimeout(render, 0); } }); // yazı ilk haline dönerse change gelmez
  box.addEventListener("focusin", (e) => { if ("lt" in e.target.dataset && e.target.value === FIRST) e.target.select(); });
}

// ---- otomatik altyazı ----
const capRow = () => vals("layers").find((l) => l.project_id === E.pid && l.look?.cs);
async function autoText(what = "") {
  const pid = E.pid, old = capRow(); if (old && !what) return pick(old.id);
  const parts = spoken(pid).filter((p) => what !== "more" || !old?.look.cs[p.clip.id]); if (!parts.length) return toast(all().length ? "Sesi açık bir klip yok." : "Önce projeye klip ekle."); stop();
  const near = await canHear(); let far = false; if (!near) try { far = await backend.speechOn(); } catch (e) { return oops(e); }
  if (E.pid !== pid) return;
  if (!near && !far) return sheet("Otomatik altyazı", `<p>Telefonda altyazı henüz açılmamış. Ana yönetici, yönetim panelindeki <b>Altyazı</b> bölümünden açabilir.</p><p class="small dim">O zamana kadar bu projeyi bilgisayarda, güncel Chrome ya da Edge ile açıp yine buraya dokunabilirsin. Çıkan altyazı burada da görünür.</p><button class="btn main wide" data-close>Tamam</button>`);
  const ctrl = new AbortController(), long = parts.reduce((s, p) => s + p.end - p.start, 0);
  sheet("Otomatik altyazı", `<div id="cap" class="stack"><p>Kliplerdeki konuşmalar yazıya dökülür ve videonun altında çıkar. Yanlış duyulan yerleri sonra düzeltirsin.</p><p class="small dim">${time(long)} ses dinlenecek. ${far ? "Kliplerin yalnızca sesi, yazıya dökülmesi için Groq servisine gönderilir." : "Ses bu bilgisayarda kalır, hiçbir yere gönderilmez. Bu bilgisayarda ilk kez kullanıyorsan yaklaşık 560 MB dosya iner."}</p>${old && what !== "more" ? `<p class="note warn">Altyazıda yaptığın düzeltmelerin yerine yenisi gelir.</p>` : ""}<button class="btn main wide" id="capgo">${icon("chat")} Altyazıyı çıkar</button></div>`, { closed: () => ctrl.abort() });
  $("#capgo").onclick = async () => {
    const box = $("#cap"), rest = awake(); let at = 0; const say = (t, p) => { if (box.isConnected) box.innerHTML = `<p style="margin-bottom:8px"><b>${t}, %${Math.round(p * 100)}</b><br><span class="small dim">Bitene kadar bu pencereyi açık tut. Kapatırsan durur.</span></p><div class="prog"><i style="--p:${p.toFixed(3)}"></i></div>`; }; say("Hazırlanıyor", 0);
    try {
      const got = await (far ? hearAway : hear)(parts, (x) => (x.load !== undefined ? say("Gereken dosya iniyor", x.load) : x.wait ? say(`Sıra bekleniyor, ${x.wait} saniye`, at) : say("Konuşmalar yazıya dökülüyor", (at = Math.max(at, x.part)))), ctrl.signal); if (ctrl.signal.aborted) return;
      const lines = Object.values(got).flat().length; await closeSheet(); if (!lines) return toast("Kliplerde anlaşılır bir konuşma bulunamadı.");
      const now = [...S.layers.values()].find((l) => l.project_id === pid && l.look?.cs);
      if (now) { await change("layers", now.id, { look: { ...now.look, cs: { ...now.look.cs, ...got } } }); note(pid, "altyazıyı yeniledi"); if (E.pid === pid) pick(now.id); }
      else { const l = { id: uid(), project_id: pid, kind: "text", clip_id: null, at_s: 0, start_s: 0, end_s: 1, volume: 1, look: { cs: got, y: 0.86, s: 0.075, ts: "kontur" }, added_by: S.me }; if (!(await add("layers", l))) return; note(pid, "altyazı ekledi"); if (E.pid === pid) { step([], [["layers", l.id]]); pick(l.id); } }
      toast(`${lines} satır altyazı eklendi`);
    } catch (e) { if (!ctrl.signal.aborted) { oops(e); if (box.isConnected) closeSheet(); } } finally { rest(); }
  };
}

// ---- ekleme ----
const FIRST = "Yazını buraya yaz";
async function put(kind, more, word) {
  const pid = E.pid, sum = total(all()); if (!sum) return toast("Önce projeye klip ekle."); stop();
  const long = (more.end_s ?? 4) - (more.start_s ?? 0), at = more.at ?? (sum - head() < 0.6 ? Math.max(0, sum - Math.min(long, 4)) : head()); delete more.at;
  const l = { id: uid(), project_id: pid, kind, clip_id: null, at_s: r2(at - lead(), 10), start_s: 0, end_s: 4, volume: 1, look: {}, added_by: S.me, ...more };
  if (!(await add("layers", l))) return; step([], [["layers", l.id]]); note(pid, word); if (E.pid === pid) pick(l.id); return l;
}
function pick(id, tool) {
  stop(); E.sel = null; E.snd = null; E.lay = id; E.ltool = tool || null; E.solo = false; const l = id && now4();
  if (l?.caps) { const c = !active([l], head()).length && (l.caps.find((c) => c.a > head()) || l.caps[0]); if (c) seekTo(c.a + 0.05); else render(); } else if (l && l.len > 0 && !(head() >= l.at && head() < l.at + l.len)) seekTo(l.at + Math.min(0.5, l.len / 2)); else render(); // görünmeyen bir şeyi ayarlamak zorunda kalmasın
  if (id) setTimeout(toPart, 60, "#esound");
}
const tall = () => { const [a, b] = S.projects.get(E.pid).format.split(":"); return +a < +b; };
const over = (c, start = 0, end = c.kind === "image" ? 5 : c.duration, look = {}, at, volume = 1) => put("media", { clip_id: c.id, start_s: start, end_s: end, volume, look: { x: tall() ? 0.7 : 0.77, y: 0.22, w: tall() ? 0.5 : 0.38, ...look }, ...(at === undefined ? {} : { at }) }, `“${c.title}” görüntüsünü üste koydu`);

function emojiSheet() {
  if (!all().length) return toast("Önce projeye klip ekle.");
  stop(); const last = store.get("emoji", []);
  sheet("Emoji ekle", [...(last.length ? [["Son kullandıkların", last]] : []), ...EMOJI.map(([n, s]) => [n, emojis(s)])].map(([n, s]) => `<div><b>${n}</b><div class="emojis">${s.map((x) => `<button data-e="${x}">${x}</button>`).join("")}</div></div>`).join("") + `<form id="ef" class="row"><input type="text" class="grow" name="t" maxlength="12" placeholder="Klavyenden başka emoji yaz" aria-label="Başka emoji"><button class="btn">Ekle</button></form>`);
  const use = async (t) => { store.set("emoji", [t, ...last.filter((x) => x !== t)].slice(0, 10)); await closeSheet(); put("emoji", { look: { t } }, "emoji ekledi"); };
  $("#sheet .sh").onclick = (e) => { const b = e.target.closest("[data-e]"); if (b) use(b.dataset.e); };
  $("#ef").onsubmit = (e) => { e.preventDefault(); const t = e.target.t.value.trim(); if (t) use(t); };
}
function overSheet() {
  if (!all().length) return toast("Önce projeye klip ekle.");
  const pid = E.pid; stop();
  const its = vals("items").filter((i) => i.project_id === pid && clipOf(i)).sort((a, b) => a.pos - b.pos), seen = new Set(its.map((i) => i.clip_id)), favs = [...new Set(vals("favs").sort((a, b) => b.at - a.at).map((f) => f.clip_id))].filter((id) => !seen.has(id) && !S.hidden.has(id) && S.clips.has(id)).slice(0, 24);
  const card = (c, attr) => `<div><button ${attr} aria-label="${esc(c.title)}"><img src="${esc(c.thumb)}" alt="" loading="lazy"><span class="tag">${c.kind === "image" ? "Görsel" : time(c.duration)}</span></button><span class="small cut" style="display:block;margin-top:6px">${esc(c.title)}</span></div>`, part = (n, h) => (h ? `<h3>${n}</h3><div class="lib">${h}</div>` : "");
  sheet("Üste görüntü koy", `<p class="small dim" id="mhint">Seçtiğin görüntü, videonun şu an durduğu yerde üste gelir. Yerini, boyunu ve saydamlığını sonra ayarlarsın.</p><label class="btn main wide" id="mpick">${icon("plus")} Cihazdan video veya görsel seç<input type="file" id="mfile" accept="image/*,video/*" class="ghostfile"></label><div id="mcut"></div><div id="mjob"></div><div id="ol" class="stack">${part("Projedeki klipler", its.filter((i, k) => its.findIndex((x) => x.clip_id === i.clip_id) === k).map((i) => card(clipOf(i), `data-item="${i.id}"`)).join(""))}<div id="mlib" class="stack"></div>${part("Favoriler", favs.map((id) => card(S.clips.get(id), `data-use="${id}"`)).join(""))}</div>`, { closed: () => quit() });
  const box = $("#ol"), job = $("#mjob"), lib = $("#mlib"), input = $("#mfile"), rest = ["#mpick", "#mhint", "#ol"].map((q) => $(q)); let off = null;
  function quit() { off?.(); off = null; }
  const front = (on) => { quit(); job.innerHTML = ""; if (on) input.value = ""; rest.forEach((el) => el.classList.toggle("hide", !on)); };
  backend.list("clips", [["kind", "in", ["video", "image"]]]).then((r) => { r.forEach((c) => S.clips.set(c.id, c)); if (lib.isConnected) lib.innerHTML = part("Kendi medyan", r.filter((c) => !seen.has(c.id)).sort((a, b) => b.created - a.created).slice(0, 40).map((c) => card(c, `data-use="${c.id}"`)).join("")); }).catch(oops);
  box.onclick = async (e) => { const a = e.target.closest("[data-item]"), b = e.target.closest("[data-use]"); if (!a && !b) return; const i = a && S.items.get(a.dataset.item), c = i ? clipOf(i) : S.clips.get(b.dataset.use); await closeSheet(); over(c, i?.start_s, i && c.kind !== "image" ? i.end_s : undefined); };
  input.onchange = () => { const f = input.files[0]; if (!f) return; front(false); if (film(f)) pick(f, null); else send(f, null); };
  const pick = (f, was) => { front(false); off = cutter($("#mcut"), f, { was, back: () => front(true), ok: (r) => { quit(); send(f, r); } }); };
  async function send(f, r) {
    const say = (p) => { if (job.isConnected) job.innerHTML = `<p style="margin-bottom:8px"><b>Hazırlanıp yükleniyor, %${Math.round(p * 100)}</b><br><span class="small dim">Bitene kadar bu ekranı açık tut.</span></p><div class="prog"><i style="--p:${p * 0.98}"></i></div>`; }; say(0);
    try { const c = await addMedia(f, { id: "m-" + uid(), title: f.name.replace(/\.[^.]+$/, "").slice(0, 80) || "Medya", creator: S.people.get(S.me)?.name || null, ...r }, say); S.clips.set(c.id, c); if (job.isConnected) await closeSheet(); if (E.pid === pid) over(c); }
    catch (x) { oops(x); if (job.isConnected) { if (film(f)) pick(f, r); else front(true); } }
  }
}
// Klibin araçlarından: klibi sıradan alıp üste koyar ya da sesini ayırır.
const free = (i) => { if (i.fx?.rv || i.fx?.fz) { toast(i.fx.rv ? "Ters oynayan klipte olmuyor. Önce Ters'i kapat." : "Donmuş karede olmuyor."); return false; } return true; };
const keepFx = (fx) => { const { sp, co, br, ct, st, mi, fi, fo } = fx || {}; return JSON.parse(JSON.stringify({ sp, co, br, ct, st, mi, fi, fo })); };
const placeOf = (i) => { const its = all(); return total(its.slice(0, its.findIndex((x) => x.id === i.id))); };
async function lift(i) {
  if (!free(i)) return; const its = all().filter((x) => !x.end), k = its.findIndex((x) => x.id === i.id); if (its.length < 2) return toast("Altında oynayacak bir klip daha gerekli. Önce projeye klip ekle.");
  const at = k === its.length - 1 ? placeOf(its[k - 1]) : placeOf(i), l = await over(clipOf(i), i.start_s, i.end_s, keepFx(i.fx), at, i.volume); if (!l) return;
  del("items", i.id); step([], [["layers", l.id]], [["items", i]], 1); toast("Klip üste alındı. Altında sıradaki klip oynuyor."); setTimeout(() => pick(l.id, "yer"), 30);
}
function splitSound(i) {
  if (!free(i)) return; const c = clipOf(i); stop();
  sheet("Sesini ayıkla", `<button class="pick" data-n="kal"><span class="badge">${icon("film")}</span><span class="grow"><b>Görüntü kalsın, sesi ayrılsın</b><br><span class="small dim">Klip sessiz oynar. Sesi altta ayrı durur; kaydırır, keser, kısarsın.</span></span></button><button class="pick" data-n="ses"><span class="badge">${icon("note")}</span><span class="grow"><b>Yalnızca sesi kalsın</b><br><span class="small dim">Görüntüsü gider. Sesi, yerine gelen klibin üstünde duyulur.</span></span></button>`);
  $("#sheet .sh").onclick = async (e) => {
    const b = e.target.closest("[data-n]"); if (!b) return; const only = b.dataset.n === "ses", its = all().filter((x) => !x.end), k = its.findIndex((x) => x.id === i.id);
    if (only && its.length < 2) return toast("Sesin altında oynayacak bir klip daha gerekli. Önce projeye klip ekle.");
    await closeSheet(); const { sp, fi, fo } = keepFx(i.fx), at = only && k === its.length - 1 ? placeOf(its[k - 1]) : placeOf(i);
    const l = await put("media", { clip_id: c.id, start_s: i.start_s, end_s: i.end_s, volume: i.volume || 1, look: JSON.parse(JSON.stringify({ m: "ses", sp, fi, fo })), at }, `“${c.title}” klibinin sesini ayırdı`); if (!l) return;
    if (only) { del("items", i.id); step([], [["layers", l.id]], [["items", i]], 1); } else { change("items", i.id, { volume: 0 }); step([["items", i.id, { volume: i.volume }]], [["layers", l.id]], [], 2); }
    toast(only ? "Yalnızca sesi kaldı. Yerini ve seviyesini buradan ayarla." : "Sesi ayrıldı, klip artık sessiz."); setTimeout(() => pick(l.id, "sure"), 30);
  };
}

export const layerActions = {
  addText: () => put("text", { look: { t: FIRST, y: 0.8, an: "buyu" } }, "yazı ekledi"), addBlur: () => put("blur", { look: { x: 0.5, y: 0.5, w: 0.3, h: 0.2 } }, "bulanık alan ekledi"), emojiSheet: () => emojiSheet(), overSheet: () => overSheet(),
  autoText: () => autoText(), capMore: () => autoText("more"), capAgain: () => autoText("again"), capPlay: (d) => { if (E.playing) stop(); else playFrom(Math.max(0, +d.n - 0.1)); },
  layer: (d) => pick(E.lay === d.id ? null : d.id), layerTool: (d) => { E.ltool = d.n; stop(); },
  layerSet: (d) => setLook({ [d.k]: d.v }), layerPreset: (d) => setLook(PRESETS[d.n]), layerSpot: (d) => setLook({ x: 0.5, y: +d.v }),
  layerMode: (d) => setLook({ m: d.v || null, ...(d.v ? {} : { x: row().look.x ?? 0.5, y: row().look.y ?? 0.5 }) }),
  layerMove: (d) => { setLook({ an: d.v || null }); const w = now4(), l = w.caps ? active([w], head())[0] || { at: head(), len: 3 } : w; if (l.len > 0) playFrom(l.at, l.at + Math.min(l.len, 3)); },
  layerAt: (d) => moveAt(now4().at + +d.n), layerHere: () => moveAt(head(), 0), layerHear: () => (E.playing ? stop() : playFrom(now4().at)),
  layerEnd: () => { const l = now4(), n = head() - l.at; if (n < 0.3) return toast("Önce videoyu bitmesini istediğin yere getir."); change("layers", l.id, { start_s: 0, end_s: r2(n, 10) }); },
  layerWhole: () => change("layers", E.lay, { at_s: r2(-lead(), 10), start_s: 0, end_s: Math.max(0.5, r2(total(all()), 10)) }),
  layerTrim: (d) => { const l = row(); change("layers", l.id, { [d.f]: r2(cut4(l, d.f, l[d.f] + +d.n)) }, 250); },
  layerMute: () => change("layers", E.lay, { volume: row().volume ? 0 : 1 }),
  layerPic: () => { const on = row().look.m === "ses"; setLook(on ? { m: null, x: 0.5, y: 0.5 } : { m: "ses" }); E.ltool = null; toast(on ? "Görüntüsü geri geldi" : "Görüntüsü gizlendi, sesi kaldı"); },
  layerTwin: async () => { const l = { ...row(), id: uid(), added_by: S.me }; l.look = { ...l.look, ...(l.look.m ? {} : { x: r2(Math.min(0.95, (l.look.x ?? 0.5) + 0.05), 1000), y: r2(Math.min(0.95, (l.look.y ?? 0.5) + 0.05), 1000) }) }; if (await add("layers", l)) { step([], [["layers", l.id]]); pick(l.id); toast("Kopyalandı"); } },
  layerDrop: () => { const l = row(), n = titleOf(now4() || { ...l, clip: S.clips.get(l.clip_id) || { title: "Bindirme" } }); E.lay = null; del("layers", l.id); step([], [], [["layers", l]]); note(E.pid, `“${n}” katmanını çıkardı`); toast("Çıkarıldı", "Geri al", () => { if (!S.layers.has(l.id)) add("layers", l); }); },
  lift: () => lift(S.items.get(E.sel)), splitSound: () => splitSound(S.items.get(E.sel)),
};

// ---- önizleme ----
const films = new Map(), faces = new Map(); // bindirme -> {el, box, key}; görsellerin ve kapakların resimleri
function open(l) {
  let f = films.get(l.id); if (f) return f;
  const box = document.createElement("span"), el = document.createElement("video"); box.className = "ghostvid"; el.playsInline = true; el.preload = "auto"; box.append(el); $("#escreen").append(box);
  f = { el, box, key: null }; films.set(l.id, f); return f;
}
function load(f, l) {
  const c = l.clip, key = c.playback; if (f.key === key) return; rest(f); f.key = key; const bad = () => {};
  if (isMedia(c)) openMedia(key).then((m) => { if (f.key === key) attach(f.el, key, bad, { text: asPlaylist(m), auth: m.auth }); }).catch(bad); else attach(f.el, key, bad);
}
function rest(f) { if (!f.key) return; f.key = null; f.on = false; detach(f.el); f.el.removeAttribute("src"); f.el.load(); } // uzaktaki bindirme internet harcamasın
function shut(id) { const f = films.get(id); films.delete(id); if (f) { rest(f); f.box.remove(); } }
export const closeLayers = () => { for (const [id, f] of films) if (!f.box.isConnected) shut(id); };
/** Parmağın dokunduğu anda çağrılır: telefonlar sesli oynatmaya ancak o sırada izin verir. */
export function unlockLayers() { for (const l of layersOf(E.pid)) if (isFilm(l)) { const f = open(l); if (f.free) continue; f.free = true; f.el.play().catch(() => {}); if (!f.on) f.el.pause(); } }
export const hushLayers = () => { for (const f of films.values()) { f.on = false; f.el.pause(); } };
/** Her karede: at videonun saniyesi, moving görüntünün akıp akmadığı. -> alttaki klibin sesi kapanmalı mı */
export function syncLayers(list, at, moving) {
  let duck = false;
  for (const [id, f] of films) if (!f.box.isConnected || !list.some((l) => l.id === id && isFilm(l))) shut(id);
  for (const l of list) {
    if (!isFilm(l)) continue; const pos = at - l.at, on = pos >= 0 && pos < l.len; if (on && l.look.du) duck = true;
    if (pos < -6 || (!on && pos > 0)) { const f = films.get(l.id); if (f) { f.on = false; if (!f.el.paused) f.el.pause(); if (pos < -20 || pos > l.len + 20) rest(f); } continue; }
    const f = open(l), v = f.el; load(f, l); const sp = l.look.sp || 1, goal = l.start + Math.max(0, pos) * sp; if (!v.readyState) continue;
    f.on = on && moving; if (v.playbackRate !== sp) v.playbackRate = sp;
    if (f.on) {
      const level = Math.min(1, l.volume) * Math.max(0, Math.min(1, l.look.fi ? pos / l.look.fi : 1, l.look.fo ? (l.len - pos) / l.look.fo : 1)); if (Math.abs(v.volume - level) > 0.01) v.volume = level; if (v.muted !== (f.mute || !l.volume)) v.muted = f.mute || !l.volume;
      if (Math.abs(v.currentTime - goal) > 0.3 && !v.seeking) v.currentTime = goal;
      if (v.paused && !f.busy) { f.busy = true; v.play().catch((e) => { if (e.name === "NotAllowedError") f.mute = v.muted = true; }).finally(() => (f.busy = false)); }
    } else { if (!v.paused && !f.busy) v.pause(); if (Math.abs(v.currentTime - goal) > 0.05 && !v.seeking) v.currentTime = goal; }
  }
  return duck;
}
const face = (key, src) => { let f = faces.get(key); if (!f) { f = new Image(); faces.set(key, f); src.then((u) => { f.src = u; }).catch(() => faces.delete(key)); } return f.naturalWidth ? { w: f.naturalWidth, h: f.naturalHeight, draw: (g, ...b) => g.drawImage(f, ...b) } : null; };
function source(l) {
  if (l.kind !== "media" || l.look.m === "ses") return null; const c = l.clip, v = films.get(l.id)?.el;
  if (c.kind === "image") return face(c.id, openMedia(c.playback).then((m) => m.url)) || face("k" + c.id, Promise.resolve(c.thumb));
  return v?.readyState > 1 && v.videoWidth ? { w: v.videoWidth, h: v.videoHeight, draw: (g, ...b) => g.drawImage(v, ...b) } : face("k" + c.id, Promise.resolve(c.thumb));
}
const seen = (list, at) => active(list, at);
export function drawLayers(g, w, h, list, at) {
  for (const l of seen(list, at)) {
    const src = source(l), tone = l.kind === "media" && "filter" in g ? cssFilter(l.look) : ""; if (tone) g.filter = tone;
    drawLayer(g, w, h, E.playing ? l : { ...l, look: { ...l.look, an: "" } }, at - l.at, src, g.canvas); if (tone) g.filter = "none"; // dururken hareketin ortasında kalmasın
    if (l.id === E.lay && !E.playing) outline(g, w, h, l, src);
  }
}

// ---- ekranda parmakla yerleştirme ----
export function bindTouch() {
  const box = $("#escreen"), on = new Map(); let gap = 0, turn = 0, moved = 0;
  const pair = () => { const [a, b] = [...on.values()]; return b ? [Math.hypot(a.x - b.x, a.y - b.y), (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI] : [0, 0]; }, lim = (v, a, b) => r2(Math.min(b, Math.max(a, v)), 1000);
  const find = (e) => { const r = box.getBoundingClientRect(), list = seen(layersOf(E.pid), head()); return list.findLast((l) => hit(l, r.width, r.height, source(l), e.clientX - r.left, e.clientY - r.top))?.id; };
  box.addEventListener("click", (e) => { if (E.lay || box.classList.contains("grab")) return; const id = find(e); if (id) pick(id); });
  box.addEventListener("pointerdown", (e) => { if (!row() || row().look.m === "ses" || on.size > 1) return; e.preventDefault(); if (E.playing) stop(); if (!on.size) moved = 0; on.set(e.pointerId, { x: e.clientX, y: e.clientY }); box.setPointerCapture(e.pointerId); [gap, turn] = pair(); E.before ||= row(); E.hold = true; });
  box.addEventListener("pointermove", (e) => {
    const p = on.get(e.pointerId), l = row(); if (!p || !l) return; const r = box.getBoundingClientRect(), k = { ...l.look }, dx = e.clientX - p.x, dy = e.clientY - p.y; moved += Math.abs(dx) + Math.abs(dy); if (moved < 5) return;
    const [x, y, a, b] = k.m ? ["px", "py", -1.5, 1.5] : ["x", "y", -0.2, 1.2], d = k.m ? 0 : 0.5; k[x] = lim((k[x] ?? d) + dx / r.width / on.size, a, b); k[y] = lim((k[y] ?? d) + dy / r.height / on.size, a, b); on.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (on.size > 1) {
      const [g2, t2] = pair(), f = gap ? g2 / gap : 1; let dt = t2 - turn; if (dt > 180) dt -= 360; if (dt < -180) dt += 360; gap = g2; turn = t2;
      if (k.m) k.z = lim((k.z ?? 1) * f, 1, 4); else if (l.kind === "media") k.w = lim((k.w ?? 0.42) * f, 0.08, 1.5); else if (l.kind === "blur") { k.w = lim((k.w ?? 0.3) * f, 0.04, 1); k.h = lim((k.h ?? 0.2) * f, 0.04, 1); } else k.s = lim((k.s ?? (l.kind === "text" ? 0.1 : 0.22)) * f, 0.03, l.kind === "text" ? 0.4 : 0.9);
      if (!k.m && l.kind !== "blur") { let ro = (k.ro ?? 0) + dt; if (ro > 180) ro -= 360; if (ro < -180) ro += 360; k.ro = r2(ro, 10); }
      for (const n of ["z", "w", "h", "s", "ro"]) { const s = $(`#esound [data-lk=${n}]`); if (s && k[n] !== undefined) { s.value = k[n]; $(`#esound [data-show=${n}]`).textContent = SHOW[n](k[n]); } }
    }
    S.layers.set(l.id, { ...l, look: k });
  });
  const end = (e) => {
    if (!on.delete(e.pointerId)) return; [gap, turn] = pair(); if (on.size) return; E.hold = false; const l = row(); if (!l) return;
    if (moved < 5) { E.before = null; const id = find(e); if (id && id !== l.id) pick(id); return; }
    const k = { ...l.look }; if (!k.m) { for (const x of ["x", "y"]) if (Math.abs((k[x] ?? 0.5) - 0.5) < 0.02) k[x] = 0.5; if (Math.abs(k.ro || 0) < 4) delete k.ro; } change("layers", l.id, { look: k }, 250); // ortaya ve düze yakınsa oturur
  };
  box.addEventListener("pointerup", end); box.addEventListener("pointercancel", end);
}
