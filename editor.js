// Proje düzenleyici: sıralama, kısaltma/uzatma, klibe özel ses, önizleme, video hazırlama ve YouTube.
import { confirmSheet, part } from "./app.js";
import { awake, FORMATS, LOOKS, cleanFx, clocked, covers, cssFilter, flipped, placed, ratio, srcAt } from "./arac.js";
import { SECS, TEMPLATES, cardOf, drawCard, fontReady, hueOf, logo, spotCard, spotOf } from "./cards.js";
import { S, activeStreamers, add, addClips, del, delProject, endClip, endSound, isMedia, joinOf, mixOf, needClips, newProject, note, ownVolume, layersOf, patch, peopleIn, projectItems, render, roomLabel, saveNameHabit, setTarget, span, streamerName, total, vals, withEnds } from "./state.js";
import { backend } from "./backend.js";
import { auth, fileUrl, keep, sweep } from "./drive.js";
import { linkSheet } from "./baglanti.js";
import { edges } from "./yayin.js";
import { JOINS, drawJoin, joinTimes } from "./gecis.js";
import { active, room, squeezed } from "./katman.js";
import { cutter } from "./kirp.js";
import { addMedia, addSound, asPlaylist, isFilm, openMedia } from "./media.js";
import * as mixer from "./mix.js";
import { Cancelled, QUALITIES, ZOOM, canMake, fetchVideo, makeVideo, savedVideo } from "./studio.js";
import { $, ago, clock, closeSheet, dateShort, dayName, esc, face, icon, mb, oops, sheet, sheetOpen, store, time, toast, uid, weekday, weekShort } from "./ui.js";
import { dayOf } from "./kick.js";
import { attach } from "./player.js";
import { bindPanel, bindTouch, closeLayers, drawLayers, hushLayers, laneLayers, layerActions, layerChips, layerPanel, paintPresets, syncLayers, unlockLayers } from "./ust.js";
import * as queue from "./sira.js";
import { dropParts } from "./parca.js";
import * as youtube from "./youtube.js";

export const E = { pid: null, sel: null, at: 0, playing: false, hold: false, src: null };
const J = { pid: null, ctrl: null, part: 0, step: "", lost: false }; // süren video işi; at: iş kaydının zamanı, lost: başka cihaz devraldı ya da biri kaldırdı
const ready = new Map(); // bu cihazdaki video: proje -> {file, url, duration, chapters, stamp, at}; at Drive'daki kaydınkiyle aynıysa kaydedilmiştir
const K = new Map(); // Drive'a kaydedilenler: proje -> {part, ctrl} ya da {error}
const hue = (c) => hueOf(c?.streamer_id);
const items = () => projectItems(E.pid);
export const all = () => withEnds(E.pid); // başında introsu, sonunda outrosuyla
const ENDS = { intro: "Intro", outro: "Outro" };
const byId = (id) => all().find((i) => i.id === id);
export const clipOf = (i) => S.clips.get(i?.clip_id);
// Sunucu alanları kendi sırasıyla saklar; damga da o sırayla yazılır.
const print = (o) => { let h = 7; for (const [k, v] of Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1))) for (const c of k + JSON.stringify(v)) h = (Math.imul(h, 31) + c.codePointAt(0)) | 0; return h; }; // uzun altyazının kısa izi
const tidy = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.length - b.length || (a < b ? -1 : 1)));
const cardPrint = ({ on, tpl, secs, logo, name, sub, ...more }) => [on, tpl, secs, logo, name, sub, ...Object.values(tidy(more))];
const stampOf = (p) => JSON.stringify([p.format, p.fade, p.level, projectItems(p.id).map((i) => [i.clip_id, i.start_s, i.end_s, i.volume, i.zoom, cardPrint(cardOf(p, i)), ...(i.fx ? [tidy(i.fx)] : [])]), ...withEnds(p.id).filter((i) => i.end).map((i) => [i.id, i.clip_id, ...(i.volume === 1 ? [] : [i.volume])]), ...mixOf(p.id).filter((m) => m.end > m.start).map((m) => ["ses", m.clip.id, m.at, m.start, m.end, m.volume]), ...withEnds(p.id).flatMap((_, k, e) => { const j = joinOf(p, e, k); return j ? [["gecis", k, j.k, j.s]] : []; }), ...layersOf(p.id).filter((l) => l.len > 0).map((l) => ["kat", l.kind, l.clip?.id || "", l.at, l.len, l.start, l.volume, tidy({ ...l.look, ...(l.look.cs && { cs: print(l.look.cs) }) })])]); // ses, geçiş ve katman yoksa eski videoların damgası aynı kalır
// Çizime hazır kart: ad boşsa kanalın adı, logo yüklenmişse resmi.
const pics = new Map();
const manOf = (c) => (c?.sid ? S.streamers.get(c.sid) || null : null); // isim kartına elle seçilen yayıncı; yoksa klibin kendi yayıncısı geçerlidir
const nameOf = (i) => manOf(i.card)?.name || streamerName(clipOf(i));
function ready4(c, i) {
  const clip = clipOf(i), man = manOf(c), url = (man || S.streamers.get(clip?.streamer_id))?.avatar;
  if (url && !pics.has(url)) { pics.set(url, null); logo(url).then((x) => pics.set(url, x)); }
  if (isMedia(clip) && !man) return { ...c, logo: false, color: hue(clip) };
  return { ...c, name: c.name || man?.name || streamerName(clip), img: pics.get(url), color: man ? hueOf(man.id) : hue(clip) };
}

// Bu cihazda daha önce hazırlanan videoyu bulur. -> yeni bulunduysa true
async function recall(id) { if (ready.has(id)) return false; const f = await savedVideo(id + ".mp4"), m = store.get("video-" + id); if (!f || !m || ready.has(id)) return false; ready.set(id, { file: f, url: URL.createObjectURL(f), ...m }); return true; }

export const view = {
  html: (id) => {
    if (E.big) shrink();
    Object.assign(E, { pid: id, sel: null, snd: null, lay: null, ltool: null, hold: false, want: null, clip: null, more: false, shape: false, tool: "kes", before: null, at: 0, playing: false, src: null });
    return `<header class="hero slim"><div class="head"><a class="ico" href="#/projeler" aria-label="Projelere dön">${icon("left")}</a><input type="text" class="name grow" id="pname" maxlength="80" aria-label="Proje adı"><span class="faces" id="here"></span><button class="ico" data-a="projectMenu" aria-label="Proje seçenekleri">${icon("dots")}</button></div></header>
    <div class="in editor split"><div><div id="ejob"></div><div class="stage"><div class="screen" id="escreen"><img id="ebg" alt=""><video id="ev" playsinline preload="metadata"></video><img id="eimg" alt=""><canvas id="ecv"></canvas><button class="ico grow4" data-a="big" aria-label="Tam ekranda izle">${icon("full")}</button></div><div id="edays" class="tape"></div><div class="bar" id="ebar"></div><div id="elane"></div>
      <div class="row"><button class="play" data-a="playAll" id="eplay" aria-label="Oynat">${icon("play")}</button><input type="range" class="vol" id="eseek" min="0" step="0.1" value="0" aria-label="Videonun neresi"><span class="num grow" id="eclock"></span><button class="btn main" data-a="makeSheet">${icon("film")} Videoyu hazırla</button></div><button class="ico" id="ebigx" data-a="small" aria-label="Tam ekrandan çık">${icon("x")}</button></div><div id="etop"></div><div id="edone" class="stack"></div></div>
      <div><div id="esound"></div><div id="eitems"></div><div id="emore"></div><div id="elog"></div></div></div>`;
  },
  enter: async (id) => { U.length = 0; setTarget(id); bindFrame(); bindTouch(); bindVideo(); bindDrag(); bindSound(); bindPanel(); bindBig(); if (await recall(id)) render(); },
  draw,
};

function draw(id) {
  const p = S.projects.get(id);
  if (!p) { $("main").innerHTML = `<div class="empty"><b>Bu proje artık yok</b><a class="btn" href="#/projeler">Projelere dön</a></div>`; return; }
  const n = $("#pname"); if (!n) return;
  if (document.activeElement !== n && n.value !== p.name) n.value = p.name;
  part("here", peopleIn(id).filter((u) => u !== S.me).map((u) => face(S.people.get(u), true)).join(""));
  const its = items(), every = all(), sum = total(every);
  if (E.hold) return; // parmak kaydırıcıdayken listeyi yenileme
  if (E.sel && !S.items.has(E.sel)) E.sel = null;
  const mix = mixOf(id), mine = mix.find((m) => m.row && m.id === E.snd); if (!mine) E.snd = null; if (E.lay && !S.layers.has(E.lay)) E.lay = null; const tops = layersOf(id, every), top4 = tops.find((l) => l.id === E.lay);
  mixer.warm(mix);
  const w = every.findIndex((i) => i.id === E.want); // ilk parça eklenince ya da intro değişince önizleme yenilensin
  if (w < 0 || every[w].clip_id !== E.clip) { E.want = null; if (clipOf(every[Math.max(0, w)])) { stop(); show(Math.max(0, w), { play: false }); } }
  $("#escreen").style.setProperty("--r", ratio(p.format)); $(".stage").classList.toggle("slim", !!(E.sel || top4)); $(".stage").classList.toggle("lay", !!top4); $(".stage").classList.toggle("wide", ratio(p.format) > 1.2); $("#escreen").classList.toggle("grab", E.sel ? E.tool === "yer" : !!top4 && top4.look.m !== "ses");
  const slid = ["#eitems .tools", "#eitems .looks", "#esound .tools", "#esound .looks", "#elane .chips"].map((q) => [q, $(q)?.scrollLeft]), rows = $("#esound .caps4")?.scrollTop; // yenilenince yana kaydırılan yer kaybolmasın
  const shape = (f) => `<i class="shape" style="--r:${ratio(f)}"></i>`;
  part("etop", `<div class="chips"><button class="chip" data-a="shape" aria-expanded="${E.shape}">${shape(p.format)} Ekran ${esc(p.format)}</button>${its.some((i) => shotAt(clipOf(i))) ? `<button class="chip" data-a="days" aria-pressed="${days()}">${icon("clock")} Tarihler</button>` : ""}${U.length ? `<button class="chip" data-a="undo">${icon("undo")} Geri al</button>` : ""}</div>${E.shape ? `<div class="shapes">${FORMATS.map(([f, n]) => `<button data-a="format" data-f="${f}" aria-pressed="${p.format === f}">${shape(f)}<b class="num">${f}</b><span>${n}</span></button>`).join("")}</div>` : ""}`);
  const when = days() && its.some((i) => shotAt(clipOf(i))) ? dated(its) : null; part("edays", when ? tape(its, when) : ""); $("#eitems").classList.toggle("dated", !!when);
  if (when && E.shown !== E.want) { const d = $("#edays"), b = d.querySelector("[aria-current=true]"); if (b && d.clientWidth) { E.shown = E.want; d.scrollTo({ left: b.offsetLeft - (d.clientWidth - b.offsetWidth) / 2, behavior: "smooth" }); } } else if (!when) E.shown = null; // oynayan klibin tarihi ortaya gelsin
  part("ebar", every.map((i) => `<button data-a="select" data-id="${i.id}" style="flex:${span(i)} 1 0;--c:${i.end ? "var(--dim)" : hue(clipOf(i))}" aria-label="${esc(clipOf(i)?.title)}" aria-current="${i.id === E.want}"></button>`).join(""));
  part("elane", every.length ? lane(tops, mix, sum) : ""); part("esound", mine ? soundPanel(mine, sum) : top4 ? layerPanel(top4, sum) : ""); paintPresets(); if (rows && $("#esound .caps4")) $("#esound .caps4").scrollTop = rows;
  if (!E.playing && !E.big) $("#eclock").innerHTML = `<b class="big" style="font-size:20px">${time(sum)}</b><br><span class="small dim">${its.length} parça</span>`;
  const cap = (id) => every.filter((i) => i.id === id).map(capRow).join(""), top = cap("intro"), tail = cap("outro");
  const joint = (id) => { const k = every.findIndex((i) => i.id === id); return k > 0 ? jointRow(id, joinOf(p, every, k)) : ""; };
  part("eitems", namesRow(p) + top + (its.length ? its.map((i, k) => joint(i.id) + row(i, k, its.length, when)).join("") + joint("outro") + tail + `<a class="btn wide" style="margin-top:12px" href="#/klipler">${icon("plus")} Klip ekle</a><button class="btn wide" style="margin-top:8px" data-a="addMedia">${icon("pic")} Kendi videonu veya görselini ekle</button><button class="btn wide" style="margin-top:8px" data-a="addSound">${icon("note")} Ses dosyası ekle</button><button class="btn wide" style="margin-top:4px;background:none" data-a="addLink">${icon("link")} Bağlantıyla ekle (Kick, YouTube)</button>`
    : `<div class="empty"><b>Projede klip yok</b><p>Kliplerdeki artıya dokun, buraya sırayla dizilsinler.</p><a class="btn main" href="#/klipler">Klip seç</a><button class="btn" data-a="addMedia">Kendi videonu veya görselini ekle</button><button class="btn" data-a="addLink">Bağlantıyla ekle (Kick, YouTube)</button></div>` + tail));
  const st = $(".stage"); st.classList.toggle("tall", !E.big && st.offsetHeight + 350 > innerHeight); // telefonda listeye yer kalmıyorsa görüntü tepede durmaz, kayıp gider
  for (const [q, x] of slid) { const el = x && $(q); if (el) el.scrollLeft = x; }
  part("emore", `<button class="btn wide" style="margin-top:4px;background:none" data-a="moreTools" aria-expanded="${E.more}">${icon(E.more ? "up" : "down")} Gelişmiş seçenekler</button>${E.more ? `<div class="stack" style="gap:8px;margin-top:4px">${Object.keys(ENDS).map((k) => { const c = endClip(p, k); return `<button class="pick" data-a="endSheet" data-n="${k}">${c ? `<img class="mini" src="${esc(c.thumb)}" alt="">` : icon("film")}<span class="grow" style="min-width:0"><b>${ENDS[k]} değiştir</b><br><span class="small dim cut" style="display:block">${p[k] ? "Bu projeye özel: " + esc(c?.title) : c ? "Ortak " + k : "Seçilmedi"}</span></span>${icon("right")}</button>`; }).join("")}${Object.keys(ENDS).map((k) => { const s = endSound(p, k); return `<button class="pick" data-a="endSound" data-n="${k}"><span class="badge">${icon("note")}</span><span class="grow" style="min-width:0"><b>${ENDS[k]} sesi</b><br><span class="small dim cut" style="display:block">${p[k + "_ses"] ? "Bu projeye özel: " + esc(s?.clip.title) : p.ses?.[k]?.off ? "Bu projede ek ses yok" : s ? "Ortak ses: " + esc(s.clip.title) : "Ek ses seçilmedi"}</span></span>${icon("right")}</button>`; }).join("")}</div>` : ""}`);
  const r = ready.get(id), vids = vals("videos").filter((v) => v.project_id === id).sort((a, b) => b.at - a.at), P = { unlisted: "Liste dışı", private: "Gizli", public: "Herkese açık" };
  part("ejob", jobBox(id));
  const kept = S.renders.get(id), other = kept && kept.at !== r?.at && !(K.get(id)?.part >= 0) ? kept : null;
  part("edone", (r ? `<button class="pick" data-a="result"><span style="color:var(--main)">${icon("check")}</span><span style="flex:1"><b>Video hazır</b><br><span class="small dim num">${time(r.duration)}, ${mb(r.file.size)}. ${keptText(id)}${r.stamp !== stampOf(p) ? " Sonradan değişiklik yapıldı." : ""}</span></span>${icon("right")}</button>` : "")
    + (other ? `<button class="pick" data-a="driveVideo"><span style="color:var(--main)">${icon("film")}</span><span style="flex:1;min-width:0"><b>${r ? "Drive'daki video" : "Video hazır"}</b><br><span class="small dim num">${esc(S.people.get(other.person_id)?.name || "Ekip")} hazırladı, ${ago(other.at)}. ${time(other.duration)}, ${mb(other.bytes)}${!r && other.stamp !== stampOf(p) ? ". Sonradan değişiklik yapıldı" : ""}</span></span>${icon("right")}</button>` : "")
    + vids.map((v) => `<a class="pick" style="color:inherit;text-decoration:none" href="https://youtu.be/${encodeURIComponent(v.yt_id)}" target="_blank" rel="noopener"><span style="color:var(--heart)">${icon("yt")}</span><span style="flex:1;min-width:0"><b class="cut" style="display:block">${esc(v.title)}</b><span class="small dim">${P[v.privacy] || ""} · ${esc(S.people.get(v.person_id)?.name)}, ${ago(v.at)}</span></span>${icon("link")}</a>`).join(""));
  const log = vals("activity").filter((a) => a.project_id === id).sort((a, b) => b.at - a.at).slice(0, 8);
  part("elog", log.length ? `<div class="dayhead"><h2>Son değişiklikler</h2></div>${log.map((a) => `<p class="small" style="padding:5px 0"><b>${esc(S.people.get(a.person_id)?.name)}</b> ${esc(a.text)} <span class="dim">${ago(a.at)}</span></p>`).join("")}` : "");
}

const joinName = (j) => JOINS.find((x) => x[0] === j.k)?.[1] || "Geçiş";
const jointRow = (id, j) => `<div class="joint"><button class="${j ? "on" : ""}" data-a="joinSheet" data-id="${id}">${icon(j ? "trans" : "plus")} ${j ? `${joinName(j)} <span class="num">${secs(j.s)}</span>` : "Geçiş"}</button></div>`;
const capRow = (i) => `<button class="cap" data-a="select" data-id="${i.id}"><img class="mini" src="${esc(clipOf(i).thumb)}" alt=""><span style="min-width:0"><b>${ENDS[i.id]}</b><br><span class="small dim num">${S.projects.get(E.pid)?.[i.id] ? "Bu projeye özel" : "Her projede"} · ${time(span(i))}</span></span></button>`;
// ---- tarihler: her klibin günü, saati ve önceki klipten ne kadar sonra olduğu. "Tarihler" düğmesiyle açılır, bu cihazda hatırlanır; videoya girmez. Kendi videonun ve görselin çekim zamanı bilinmez. ----
const days = () => store.get("days", false), shotAt = (c) => (c?.created && !isMedia(c) ? c.created : null);
/** İki an arası, ekranda yazan dakikalara göre: "3 saat 5 dk sonra" */
const apart = (a, b) => { const m = Math.floor(b / 60000) - Math.floor(a / 60000), n = Math.abs(m), d = Math.floor(n / 1440), h = Math.floor((n % 1440) / 60); return [[d && d + " gün", h && h + " saat", !d && n % 60 && (n % 60) + " dk"].filter(Boolean).join(" "), m < 0 ? "önce" : "sonra"]; };
/** Parça -> { at, far: [süre, sonra/önce], text }; fark, tarihi bilinen bir önceki klibe göredir. */
function dated(its) {
  let p = null;
  return new Map(its.map((i, k) => {
    const at = shotAt(clipOf(i)); if (!at) return [i.id, null];
    const near = p?.k === k - 1, same = p && (p.clip === i.clip_id ? "aynı klip" : apart(p.at, at)[0] ? "" : "aynı anda"), far = !p ? null : same ? [near ? "öncekiyle" : `${p.k + 1}. kliple`, same] : near ? apart(p.at, at) : [`${p.k + 1}. klipten`, apart(p.at, at).join(" ")];
    const text = !p ? "" : same || !near ? far.join(" ") : "öncekinden " + far.join(" "); p = { at, k, clip: i.clip_id };
    return [i.id, { at, far, text }];
  }));
}
/** Görüntünün altında yana kayan tarihler: her klip okunur boyda, aralarında fark. Dokununca o klibin görüntüsü gelir. */
const tape = (its, when) => its.map((i, k) => { const w = when.get(i.id); return `${w?.far ? `<span class="far num">${w.far.join("<br>")}</span>` : k ? `<span class="far"></span>` : ""}<button data-a="goClip" data-id="${i.id}" style="--c:${hue(clipOf(i))}" aria-current="${i.id === E.want}"><i class="num">${k + 1}</i><span>${w ? `${dateShort(w.at)} ${weekShort(w.at)}<b class="num">${clock(w.at)}</b>` : "Tarihi<br>yok"}</span></button>`; }).join("");
const whenRow = (w) => `<div class="when">${w ? `<b>${dayName(dayOf(w.at))} ${weekday(dayOf(w.at))}</b><span class="num">Saat <b>${clock(w.at)}</b>${w.text ? `<span class="dim"> · ${w.text}</span>` : ""}</span>` : `<span class="dim">Tarihi yok, kendi dosyan</span>`}</div>`;
function row(i, k, n, when) {
  const c = clipOf(i), open = i.id === E.sel, fx = i.fx || {}, cut = c && c.kind !== "image" && !fx.fz && (i.start_s > edges(c)[0] + 0.05 || i.end_s < edges(c)[1] - 0.05);
  return `<div class="item ${open ? "sel" : ""}" data-item="${i.id}" style="--c:${manOf(i.card) ? hueOf(i.card.sid) : hue(c)}">${when ? whenRow(when.get(i.id)) : ""}<div class="line"><span class="grip" aria-hidden="true">${icon("grip")}</span><button class="open" data-a="select" data-id="${i.id}" aria-expanded="${open}"><span class="pic"><img src="${esc(c?.thumb)}" alt="" loading="lazy"><span>${k + 1}</span></span><span style="min-width:0"><b class="cut" style="display:block">${esc(c?.title || "Klip yükleniyor")}</b><span class="small dim cut num" style="display:block">${esc(nameOf(i))}${c?.source ? " · #" + esc(roomLabel(c.source)) : ""} · ${time(span(i))}${cut ? " kısaltıldı" : ""}${fx.fz ? " · donmuş kare" : ""}${fx.sp ? " · " + times(fx.sp) : ""}${fx.rv ? " · ters" : ""}${i.volume !== 1 ? ` · ses %${Math.round(i.volume * 100)}` : ""}</span>${i.note ? `<span class="small cut" style="display:block">${esc(i.note)}</span>` : ""}</span></button></div>${open && c ? panel(i, c, k, n) : ""}</div>`;
}
export const secs = (v) => String(Math.round(v * 10) / 10).replace(".", ",") + " sn", times = (v) => String(Math.round(v * 100) / 100).replace(".", ",") + "×";
const pct = (v, c) => ((v / c.duration) * 100).toFixed(2);

// ---- geri alma: bu cihazda yapılan son değişiklikler ----
const U = [];
function changeAll(list, wait = 0) {
  const b = E.before; E.before = null; list = list.filter(([t, id]) => S[t].has(id)); if (!list.length) return;
  const parts = (t, id, k, v) => (k !== "fx" && k !== "look" ? k : [k, ...Object.keys({ ...S[t].get(id)[k], ...v }).filter((x) => ((b?.id === id ? b : S[t].get(id))[k] || {})[x] !== (v || {})[x])].join("."));
  const sig = list.map(([t, id, p]) => t + id + Object.keys(p).map((k) => parts(t, id, k, p[k]))).join(), at = Date.now(), old = list.map(([t, id, p]) => [t, id, Object.fromEntries(Object.keys(p).map((k) => [k, (b?.id === id ? b : S[t].get(id))[k] ?? null]))]);
  if (U.sig === sig && at - U.at < 1000 && U.length) U.at = at; else { U.push(old); Object.assign(U, { sig, at }); if (U.length > 60) U.shift(); }
  return Promise.all(list.map(([t, id, p]) => patch(t, id, p, wait)));
}
// Klip ya da katman ekleyen, çıkaran adımlar: made eklenenler, gone çıkarılanlar; tablosu yazmayan kliptir. merge: bu adıma katılan önceki adım sayısı
export const step = (back, made = [], gone = [], merge = 0) => { if (merge) U.splice(-merge); const list = (r) => r.map((x) => (Array.isArray(x) ? x : ["items", x])); U.push(Object.assign(back.map((i) => (Array.isArray(i) ? i : ["items", i.id, { start_s: i.start_s, end_s: i.end_s, trans: i.trans ?? null }])), { made: list(made), gone: list(gone) })); U.sig = ""; render(); };
export const change = (table, id, p, wait) => changeAll([[table, id, p]], wait);
const setFx = (p, wait) => change("items", E.sel, { fx: cleanFx({ ...cur().fx, ...p }) }, wait);

// ---- seçilen klibin araçları ----
export const act = (a, name, ic, on = null, data = "") => `<button data-a="${a}" ${data} ${on === null ? "" : `aria-pressed="${on}"`}><span>${icon(ic)}</span>${name}</button>`;
const KEYS = { yer: ["x", "y", "z", "mi", "bg"], renk: ["co", "br", "ct", "st"] };
const SHOW = { sp: times, fz: secs, z: (v) => shareText(v), br: (v) => shareText(v), ct: (v) => shareText(v), st: (v) => shareText(v), fi: (v) => (v ? secs(v) : "Kapalı"), fo: (v) => (v ? secs(v) : "Kapalı") };
const slide = (k, label, v, min, max, step) => `<div><div class="row"><b class="grow">${label}</b><b class="num" data-show="${k}">${SHOW[k](v)}</b></div><input type="range" class="vol" data-fx="${k}" min="${min}" max="${max}" step="${step}" value="${v}" aria-label="${label}"></div>`;
// Ekranı boşluksuz dolduran boyut ve görüntünün boyu (ekranın oranı)
function fill(i) { const pic = clipOf(i)?.kind === "image", el = pic ? $("#eimg") : vid(), a = (pic ? el.naturalWidth / el.naturalHeight : el.videoWidth / el.videoHeight) || 16 / 9, r = ratio(S.projects.get(E.pid).format); return { z: Math.round(Math.max(r / a, a / r) * 1000) / 1000, high: Math.min(1, r / a) }; }
function panel(i, c, k, n) {
  const pic = c.kind === "image", fx = i.fx || {}, own = isMedia(c), max = Math.max(20, Math.ceil(i.end_s / 10) * 10), r = (name, v, label) => `<input type="range" data-trim="${name}" min="0" max="${c.duration}" step="0.1" value="${v}" aria-label="${label}">`;
  const voice = !pic && !fx.fz, tools = [["kes", pic || fx.fz ? "Süre" : "Kes", "cut"], ["yer", "Yerleşim", "frame"], ...(voice ? [["hiz", "Hız", "speed"], ["ses", "Ses", "vol"]] : []), ["renk", "Renk", "drop"], ["not", "Not", "edit"]], tool = tools.some((t) => t[0] === E.tool) ? E.tool : "kes";
  const share = (what) => `<div class="chips flow"><button class="chip" data-a="toolAll">${icon("copy")} Bütün kliplere uygula</button>${KEYS[what].some((x) => fx[x]) ? `<button class="chip" data-a="toolReset">${icon("undo")} Sıfırla</button>` : ""}</div>`;
  const body = {
    kes: () => fx.fz ? `${slide("fz", "Ekranda kalma süresi", fx.fz, 0.5, 10, 0.5)}<p class="small dim hide" data-show="len"></p>` : pic ? `<div><div class="row"><b class="grow">Ekranda kalma süresi</b><b class="num" data-show="stay">${secs(i.end_s)}</b></div><div class="row"><button class="ico" data-a="stay" data-n="-1" aria-label="Bir saniye kısalt" style="font-size:26px">−</button><input type="range" class="vol" data-stay min="1" max="${max}" step="0.5" value="${i.end_s}" aria-label="Görselin ekranda kalma süresi"><button class="ico" data-a="stay" data-n="1" aria-label="Bir saniye uzat" style="font-size:26px">+</button></div></div>`
      : `<div class="trim"><span class="rail"></span><span class="keep" style="left:${pct(i.start_s, c)}%;right:${(100 - pct(i.end_s, c)).toFixed(2)}%"></span>${r("start_s", i.start_s, "Başlangıç")}${r("end_s", i.end_s, "Bitiş")}</div>
    <div class="two">${["start_s", "end_s"].map((f, x) => `<div><p class="small dim" style="margin-bottom:4px">${x ? "Bitiş" : "Başlangıç"}</p><div class="step"><button data-a="nudge" data-f="${f}" data-n="-0.5" aria-label="Yarım saniye geri">−</button><b class="num" data-show="${f}">${time(i[f], true)}</b><button data-a="nudge" data-f="${f}" data-n="0.5" aria-label="Yarım saniye ileri">+</button></div>${c.duration > 90 ? `<div class="hops">${[-60, -10, 10, 60].map((s) => `<button class="chip" data-a="nudge" data-f="${f}" data-n="${s}" aria-label="${Math.abs(s)} saniye ${s < 0 ? "geri" : "ileri"}">${s < 0 ? "−" : "+"}${Math.abs(s) === 60 ? "1 dk" : "10 sn"}</button>`).join("")}</div>` : ""}</div>`).join("")}</div>
    <div class="chips flow"><button class="chip" data-a="here" data-f="start_s">Buradan başlat</button><button class="chip" data-a="here" data-f="end_s">Burada bitir</button><button class="chip" data-a="split">${icon("cut")} İkiye böl</button>${i.end_s - i.start_s < c.duration - 0.05 ? `<button class="chip" data-a="full">Tamamına uzat</button>` : ""}</div>`,
    yer: () => `<p class="small dim">Ekrandaki görüntüyü sürükleyip yerleştir, iki parmakla büyüt.</p><div class="chips flow">${[["sigdir", "Sığdır"], ["doldur", "Ekranı doldur"], ["ust", "Üste al"], ["alt", "Alta al"]].map(([v, t]) => `<button class="chip" data-a="place" data-v="${v}">${t}</button>`).join("")}<button class="chip" data-a="mirror" aria-pressed="${!!fx.mi}">Aynala</button></div>${slide("z", "Boyut", fx.z ?? 1, 0.2, 5, 0.01)}
    <div><b>Boş kalan yer</b><div class="grounds">${[["", "Bulanık"], ["#000000", "Siyah"], ["#ffffff", "Beyaz"], ["#ff5470", "Pembe"], ["#ffd23f", "Sarı"], ["#2cc9ab", "Yeşil"], ["#5c9dff", "Mavi"], ["#7b4be0", "Mor"]].map(([v, t]) => `<button data-a="ground" data-v="${v}" aria-pressed="${(fx.bg || "") === v}" aria-label="${t}" title="${t}" style="${v ? `background:${v}` : `background:center/200% url('${esc(c.thumb)}')`}"></button>`).join("")}</div></div>
    <label class="toggle"><span>Yavaşça yaklaşsın<br><small class="dim">Oynarken görüntü hafifçe büyür.</small></span><input type="checkbox" data-zoom ${i.zoom ? "checked" : ""}></label>${share("yer")}`,
    hiz: () => `<div class="speeds">${[0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3].map((v) => `<button class="chip num" data-a="speed" data-v="${v}" aria-pressed="${(fx.sp || 1) === v}">${v === 1 ? "Normal" : times(v)}</button>`).join("")}</div>${slide("sp", "Hız", fx.sp ?? 1, 0.25, 4, 0.05)}<p class="small dim">Klip <span class="num" data-show="len">${time(span(i), true)}</span> sürer. Ses incelip kalınlaşmaz.</p>`,
    ses: () => `<div><div class="row"><button class="ico" data-a="mute" aria-label="${i.volume ? "Sesi kapat" : "Sesi aç"}">${icon(i.volume ? "vol" : "x")}</button><b class="grow">${own ? "Bu videonun sesi" : "Bu klibin sesi"}</b><b class="num" data-show="volume">%${Math.round(i.volume * 100)}</b></div><input type="range" class="vol" data-vol min="0" max="2" step="0.05" value="${i.volume}" aria-label="Klibin sesi"><p class="small dim ${i.volume > 1 ? "" : "hide"}" data-loud>%100'ün üstü önizlemede duyulmaz, hazırlanan videoda uygulanır.</p></div>${slide("fi", "Başta yavaşça açılsın", fx.fi ?? 0, 0, 5, 0.1)}${slide("fo", "Sonda yavaşça kısılsın", fx.fo ?? 0, 0, 5, 0.1)}`,
    renk: () => `<div class="looks">${LOOKS.map(([v, t]) => `<button data-a="look" data-v="${v}" aria-pressed="${(fx.co || "") === v}"><img src="${esc(c.thumb)}" alt="" style="filter:${cssFilter({ co: v }) || "none"}">${t}</button>`).join("")}</div>${slide("br", "Parlaklık", fx.br ?? 1, 0.4, 1.8, 0.02)}${slide("ct", "Kontrast", fx.ct ?? 1, 0.4, 1.8, 0.02)}${slide("st", "Canlılık", fx.st ?? 1, 0, 2.5, 0.05)}${share("renk")}`,
    not: () => `<label class="f">Ekip için not<input type="text" data-text="note" maxlength="200" value="${esc(i.note)}" placeholder="Örneğin: sonunu biraz kıs"></label>`,
  };
  return `<div class="panel"><div class="tools" id="etools">${tools.map(([v, t, ic]) => act("tool", t, ic, v === tool, `data-n="${v}"`)).join("")}<i></i>${voice ? act("freeze", "Dondur", "ice") + act("reverse", "Ters", "back", !!fx.rv) + act("splitSound", "Sesini ayıkla", "note") : ""}${fx.fz ? "" : act("lift", "Üste bindir", "over")}${act("cardSheet", own && !manOf(i.card) ? "Başlık" : "İsim", "text", !!cardOf(S.projects.get(E.pid), i).on)}${act("whoSheet", "Yayıncı", "user", !!manOf(i.card))}${act("twin", "Kopyala", "copy")}${k ? act("move", "Öne al", "up", null, `data-n="-1"`) : ""}${k < n - 1 ? act("move", "Arkaya al", "down", null, `data-n="1"`) : ""}${act("drop", "Çıkar", "trash")}</div>${body[tool]()}</div>`;
}

// ---- sesler: görüntünün altındaki şerit ve seçilen sesin ayarları ----
export const lead = () => { const i = all()[0]; return i?.id === "intro" ? span(i) : 0; };
export const head = () => { const its = all(), k = its.findIndex((i) => i.id === E.want); return k < 0 ? 0 : total(its.slice(0, k)) + local(its[k]); }; // videonun kaçıncı saniyesindeyiz
export const shareText = (v) => `%${Math.round(v * 100)}`;
function lane(tops, mix, sum) {
  const pack = (list) => { const rows = []; for (const x of list) { const a = Math.min(0.91, x.a / sum), b = Math.min(1, Math.max(a + 0.09, x.b / sum)); let r = rows.find((y) => y.to <= a + 0.001); if (!r) rows.push((r = { to: 0, html: "" })); r.to = b; r.html += x.html(`left:${(a * 100).toFixed(2)}%;width:${((b - a) * 100).toFixed(2)}%`); } return rows.map((r) => `<div class="track">${r.html}</div>`).join(""); }; // üst üste binenler alt alta dizilir
  return `<div class="lane">${pack(laneLayers(tops))}${pack(mix.map((m) => ({ a: m.at, b: m.at + m.end - m.start, html: (style) => { const name = m.which ? ENDS[m.which] + " sesi" : m.clip.title; return `<button class="${m.which ? "fixed" : ""} ${m.end > m.start ? "" : "off"}" ${m.which ? `data-a="endSound" data-n="${m.which}"` : `data-a="sound" data-id="${m.id}"`} style="${style}" aria-current="${m.id === E.snd}" aria-label="${esc(m.which ? name : name + " sesi")}">${icon("note")}<span class="cut">${esc(name)}</span></button>`; } })))}<div class="chips">${layerChips()}</div></div>`;
}
function soundPanel(m, sum) {
  const s = m.row, c = m.clip, over = m.end <= m.start, r = (name, v, label) => `<input type="range" data-strim="${name}" min="0" max="${c.duration}" step="0.1" value="${v}" aria-label="${label}">`;
  return `<div class="item sel" style="--c:var(--teal)"><div class="sline"><span style="color:var(--teal)">${icon("note")}</span><b class="grow cut">${esc(c.title)}</b><span class="small dim num">${time(s.end_s - s.start_s)}</span><button class="ico" data-a="sound" data-id="${s.id}" aria-label="Ses ayarlarını kapat">${icon("x")}</button></div><div class="panel">
    <div><div class="row">${icon("vol")}<b class="grow">Sesin seviyesi</b><b class="num" data-show="svol">${shareText(s.volume)}</b></div><input type="range" class="vol" data-svol min="0" max="2" step="0.05" value="${s.volume}" aria-label="Sesin seviyesi"></div>
    <div><div class="row"><b class="grow">Videoda başladığı yer</b><b class="num" data-show="sat">${time(m.at, true)}</b></div><div class="row"><button class="ico" data-a="soundAt" data-n="-0.5" aria-label="Yarım saniye öne al" style="font-size:26px">−</button><input type="range" class="vol" data-sat min="0" max="${Math.max(1, sum).toFixed(1)}" step="0.1" value="${m.at}" aria-label="Sesin videoda başladığı yer"><button class="ico" data-a="soundAt" data-n="0.5" aria-label="Yarım saniye geciktir" style="font-size:26px">+</button></div>${over ? `<p class="small" style="color:var(--main)">Video burada bitmiş oluyor, bu ses duyulmaz. Daha öne al.</p>` : ""}
      <div class="chips flow" style="margin-top:6px"><button class="chip" data-a="soundHear">${icon("play")} Buradan dinle</button><button class="chip" data-a="soundHere">Görüntünün durduğu yere al</button></div></div>
    <div><p style="margin-bottom:4px"><b>Hangi bölümü çalsın?</b></p><div class="trim"><span class="rail"></span><span class="keep" style="left:${pct(s.start_s, c)}%;right:${(100 - pct(s.end_s, c)).toFixed(2)}%"></span>${r("start_s", s.start_s, "Sesin başlangıcı")}${r("end_s", s.end_s, "Sesin bitişi")}</div>
      <div class="two" style="margin-top:10px">${["start_s", "end_s"].map((f, x) => `<div><p class="small dim" style="margin-bottom:4px">${x ? "Bitiş" : "Başlangıç"}</p><div class="step"><button data-a="soundTrim" data-f="${f}" data-n="-0.5" aria-label="Yarım saniye geri">−</button><b class="num" data-show="${f}">${time(s[f], true)}</b><button data-a="soundTrim" data-f="${f}" data-n="0.5" aria-label="Yarım saniye ileri">+</button></div></div>`).join("")}</div></div>
    <div class="row wrap"><button class="btn" data-a="addSound">${icon("plus")} Başka ses ekle</button><span class="grow"></span><button class="btn bad" data-a="soundDrop">${icon("trash")} Çıkar</button></div></div></div>`;
}
const snd = () => S.sounds.get(E.snd);
const soundMove = (at, wait = 250) => change("sounds", E.snd, { at_s: Math.round((Math.min(Math.max(0, total(all()) - 0.5), Math.max(0, at)) - lead()) * 10) / 10 }, wait);
const cutTo = (s, f, v) => { const max = S.clips.get(s.clip_id).duration, gap = Math.min(0.3, max / 2); v = Math.min(max, Math.max(0, v)); return f === "start_s" ? Math.max(0, Math.min(v, s.end_s - gap)) : Math.min(max, Math.max(v, s.start_s + gap)); };
function bindSound() {
  const box = $("#esound");
  box.addEventListener("input", (e) => {
    const t = e.target, s = snd(); if (!s) return; E.hold = true; E.before ||= s; const v = +t.value;
    if ("svol" in t.dataset) { S.sounds.set(s.id, { ...s, volume: v }); $("[data-show=svol]", box).textContent = shareText(v); }
    else if ("sat" in t.dataset) { S.sounds.set(s.id, { ...s, at_s: v - lead() }); $("[data-show=sat]", box).textContent = time(v, true); if (E.playing) stop(); }
    else if (t.dataset.strim) { const f = t.dataset.strim, c = S.clips.get(s.clip_id), n = { ...s, [f]: cutTo(s, f, v) }; t.value = n[f]; S.sounds.set(s.id, n); const k = $(".keep", box); k.style.left = pct(n.start_s, c) + "%"; k.style.right = 100 - pct(n.end_s, c) + "%"; $(`[data-show=${f}]`, box).textContent = time(n[f], true); }
  });
  box.addEventListener("change", (e) => {
    const t = e.target, s = snd(); E.hold = false; if (!s) return;
    if ("svol" in t.dataset) change("sounds", s.id, { volume: +t.value }, 250); else if ("sat" in t.dataset) soundMove(+t.value); else if (t.dataset.strim) change("sounds", s.id, { start_s: s.start_s, end_s: s.end_s }, 250);
  });
}
/** Görüntüyü videonun verilen saniyesine getirir. */
export function seekTo(at) { const its = all(); if (!its.length) return; let t = 0, k = its.findIndex((i) => (t += span(i)) > at + 0.001); if (k < 0) k = its.length - 1; if (E.playing) stop(); show(k, { play: false, at: Math.max(0, Math.min(span(its[k]) - 0.05, at - total(its.slice(0, k)))) }); }
export function playFrom(at, until = 0) { // videonun verilen saniyesinden (until varsa oraya kadar) oynatır
  const its = all(); let t = 0, k = its.findIndex((i) => (t += span(i)) > at + 0.01); if (!its.length) return; if (k < 0) return toast("Video burada bitmiş oluyor.");
  stop(); unlock(); E.sel = null; E.solo = false; E.until = until; began(); show(k, { play: true, at: at - (t - span(its[k])) });
}
const unlock = () => { mixer.unlock(mixOf(E.pid)); unlockLayers(); };
function began() { E.playing = true; const b = $("#eplay"); b.innerHTML = icon("pause"); b.setAttribute("aria-label", "Duraklat"); }
document.addEventListener("visibilitychange", () => { if (document.hidden && E.playing && (mixOf(E.pid).length || layersOf(E.pid).length)) stop(); }); // başka uygulamaya geçince ses arkada sürmesin

const soundRow = (c, attr, on, sub, kill) => `<div class="row"><button class="pick" ${attr} ${on === null ? "" : `aria-pressed="${on}"`}><span class="badge">${icon("note")}</span><span class="grow" style="min-width:0"><b class="cut" style="display:block">${esc(c.title)}</b><span class="small dim">${sub ?? time(c.duration)}</span></span>${on === null ? "" : `<span class="mark">${icon("check")}</span>`}</button>${kill ? `<button class="ico" data-kill="${c.id}" aria-label="${esc(c.title)} sil">${icon("trash")}</button>` : ""}</div>`;
const pickSound = (word) => `<label class="btn wide" id="spick">${icon("plus")} ${word}<input type="file" id="sfile" accept="audio/*,video/*"></label><p class="small dim">MP3, M4A, WAV olabilir. Video seçersen yalnızca sesi alınır.</p>`;
const oldSounds = async () => { const common = [...S.ends.values()].map((e) => e.clip_id), r = await backend.list("clips", [["kind", "in", ["audio"]]]); r.forEach((c) => S.clips.set(c.id, c)); return r.filter((c) => !common.includes(c.id)).sort((a, b) => b.created - a.created); };
const sendSound = (file, job) => {
  const say = (p) => { if (job.isConnected) job.innerHTML = `<p style="margin-bottom:8px"><b>Hazırlanıp yükleniyor, %${Math.round(p * 100)}</b><br><span class="small dim">Bitene kadar bu ekranı açık tut.</span></p><div class="prog"><i style="--p:${p * 0.98}"></i></div>`; }; say(0);
  return addSound(file, { id: "m-" + uid(), title: file.name.replace(/\.[^.]+$/, "").slice(0, 80) || "Ses", creator: S.people.get(S.me)?.name || null }, say).then((c) => { S.clips.set(c.id, c); return c; });
};
function soundSheet() {
  const pid = E.pid; stop();
  sheet("Ses ekle", `${pickSound("Ses dosyası seç")}<div id="mjob"></div><div id="slib" class="stack" style="gap:8px"></div>`);
  const lib = $("#slib"), job = $("#mjob");
  const list = async () => { const r = await oldSounds(); if (lib.isConnected) lib.innerHTML = r.length ? `<h3>Daha önce eklenenler</h3>${r.map((c) => soundRow(c, `data-use="${c.id}"`, null, null, true)).join("")}` : ""; };
  list().catch(oops);
  const put = async (c) => {
    const s = { id: uid(), project_id: pid, clip_id: c.id, at_s: 0, start_s: 0, end_s: c.duration, volume: 0.5, added_by: S.me };
    if (!(await add("sounds", s))) return;
    note(pid, `“${c.title}” sesini ekledi`); if (job.isConnected) await closeSheet();
    step([], [["sounds", s.id]]); if (E.pid === pid) { E.sel = null; E.lay = null; E.snd = s.id; render(); setTimeout(toPart, 50, "#esound"); } toast("Ses eklendi. Yerini ve seviyesini buradan ayarla.");
  };
  $("#sfile").onchange = async (e) => { const f = e.target.files[0]; if (!f) return; $("#spick").classList.add("hide"); lib.classList.add("hide"); try { await put(await sendSound(f, job)); } catch (x) { oops(x); } if (job.isConnected) { job.innerHTML = ""; e.target.value = ""; $("#spick").classList.remove("hide"); lib.classList.remove("hide"); } };
  lib.onclick = (e) => { const u = e.target.closest("[data-use]"), k = e.target.closest("[data-kill]"); if (u && !lib.dataset.busy) { lib.dataset.busy = 1; put(S.clips.get(u.dataset.use)).finally(() => delete lib.dataset.busy); } else if (k) killMedia(S.clips.get(k.dataset.kill), "Ses"); };
}
// Seçilen sesin ayarları yapışkan görüntünün hemen altında dursun.
// Açılan ayarları, tepede duran görüntünün hemen altına getirir.
export const toPart = (q) => { const el = $(q), top = $(".stage"); if (!el?.firstChild || !top) return; const wide = matchMedia("(min-width: 1000px)").matches, gap = el.getBoundingClientRect().top - (wide ? 10 : top.getBoundingClientRect().height + 4); if (gap < 0 || gap > (wide ? innerHeight * 0.4 : 40)) scrollTo({ top: scrollY + gap, behavior: "smooth" }); };
// İntroya ya da outroya eklenen sesi yalnızca bu projede değiştirir; Kaydet'e basılana kadar hiçbir şey yazılmaz.
function endSoundSheet(which) {
  const pid = E.pid, p = S.projects.get(pid), key = which + "_ses", set = p.ses?.[which] || {}, sharedRow = S.ends.get(key), shared = S.clips.get(sharedRow?.clip_id), film = endClip(p, which), name = which === "intro" ? "intronun" : "outronun";
  let pick = p[key] || null, off = !!set.off, vol = set.volume, own = set.own, file = null, rows = []; const was = JSON.stringify([pick, off, vol, own]), ownNow = ownVolume(p, which);
  stop();
  sheet(ENDS[which] + " sesi", `<p class="small dim">Yalnızca bu projede değişir, diğer projeler aynı kalır.${film ? "" : ` Bu projede ${which} yok; eklenince duyulur.`}</p><div id="elist" class="stack" style="gap:8px"></div>${pickSound("Cihazdan ses seç")}<div id="mjob"></div><div id="evols" class="stack" style="gap:8px"></div><div class="two stick"><button class="btn" data-close>Vazgeç</button><button class="btn main" id="eok">Kaydet</button></div>`);
  const list = $("#elist"), ok = $("#eok"), job = $("#mjob"), vols = $("#evols"), base = () => (pick || file ? 1 : sharedRow?.volume ?? 1);
  const show4 = () => {
    const free = !file && !pick, plain = (attr, on, title, sub) => soundRow({ title }, attr, on, sub);
    list.innerHTML = plain("data-shared", free && !off, "Ortak ses", shared ? esc(shared.title) + ", " + time(shared.duration) : "Yönetim panelinde seçilmedi") + plain("data-none", free && off, "Ek ses olmasın", "Yalnızca videonun kendi sesi duyulur")
      + (file ? plain("data-file", true, file.name, "Kaydedince yüklenir") : "") + (rows.length ? `<h3 style="margin-top:8px">Daha önce eklenenler</h3>${rows.map((c) => soundRow(c, `data-use="${c.id}"`, !file && pick === c.id)).join("")}` : "");
    const bar = (k, label, v) => `<div><div class="row">${icon("vol")}<b class="grow">${label}</b><b class="num">${shareText(v)}</b></div><input type="range" class="vol" data-v="${k}" min="0" max="2" step="0.05" value="${v}" aria-label="${label}"></div>`;
    vols.innerHTML = (file || pick || (shared && !off) ? bar("vol", "Eklenen sesin seviyesi", vol ?? base()) : "") + (film && film.kind !== "image" ? bar("own", ENDS[which] + " videosunun kendi sesi", own ?? ownNow) : "");
  };
  show4();
  oldSounds().then((r) => { rows = r; if (list.isConnected && !ok.disabled) show4(); }).catch(oops);
  vols.oninput = (e) => { const v = +e.target.value; if (e.target.dataset.v === "vol") vol = v; else own = v; e.target.previousElementSibling.lastElementChild.textContent = shareText(v); };
  list.onclick = (e) => { const b = e.target.closest("button"); if (!b || ok.disabled || "file" in b.dataset) return; file = null; pick = b.dataset.use || null; off = "none" in b.dataset; vol = undefined; show4(); };
  $("#sfile").onchange = (e) => { if (e.target.files[0]) { file = e.target.files[0]; pick = null; off = false; vol = undefined; show4(); } e.target.value = ""; };
  ok.onclick = async () => {
    if (!file && JSON.stringify([pick, off, vol, own]) === was) return closeSheet();
    ok.disabled = true; $("#spick").classList.add("hide"); vols.inert = true;
    try {
      if (file) { pick = (await sendSound(file, job)).id; file = null; }
      const mine = Object.fromEntries(Object.entries({ off: off || undefined, volume: vol, own }).filter(([, v]) => v !== undefined)), ses = { ...S.projects.get(pid).ses, [which]: mine }; if (!Object.keys(mine).length) delete ses[which];
      await patch("projects", pid, { [key]: pick, ses: Object.keys(ses).length ? ses : null });
      note(pid, `${name} sesini değiştirdi`); if (ok.isConnected) await closeSheet(); toast(`${ENDS[which]} sesi bu projede değişti`);
      if (E.pid === pid && film) show(all().findIndex((i) => i.id === which), { play: false });
    } catch (e) { oops(e); if (ok.isConnected) { ok.disabled = false; vols.inert = false; job.innerHTML = ""; $("#spick").classList.remove("hide"); show4(); } }
  };
}
// Kendi medyasını herkesten siler: kullanıldığı projelerden de çıkarır.
function killMedia(c, word) {
  const its = vals("items").filter((i) => i.clip_id === c.id), sounds = vals("sounds").filter((s) => s.clip_id === c.id), tops = vals("layers").filter((l) => l.clip_id === c.id), caps = vals("projects").flatMap((p) => ["intro", "outro", "intro_ses", "outro_ses"].filter((w) => p[w] === c.id).map((w) => [p.id, w])), n = new Set([...[...its, ...sounds, ...tops].map((i) => i.project_id), ...caps.map(([id]) => id)]).size;
  confirmSheet(`${word} silinsin mi?`, `“${c.title}” herkes için silinir${n ? ` ve ${n} projeden çıkar` : ""}. Bu geri alınamaz.`, "Sil", async () => {
    try { for (const i of its) await del("items", i.id); for (const s of sounds) await del("sounds", s.id); for (const l of tops) await del("layers", l.id); for (const [id, w] of caps) await patch("projects", id, { [w]: null }); for (const k of vals("packs")) for (const w of ["intro", "outro"]) if (k[w] === c.id) await patch("packs", k.id, { [w]: null }); await backend.remove("clips", c.id); S.clips.delete(c.id); sweep(); toast(`${word} silindi`); } catch (err) { oops(err); }
  });
}

// ---- önizleme ----
const vid = () => $("#ev");
const own4 = (i) => clocked(i, clipOf(i)); // saati videodan değil E.t'den gelenler
/** Parçanın kaçıncı saniyesindeyiz? */
const local = (i) => (own4(i) ? E.t : Math.max(0, (vid().currentTime - i.start_s) / (i.fx?.sp || 1)));
const fadeAt = (i, t) => { const f = i.fx || {}; return Math.max(0, Math.min(1, f.fi ? t / f.fi : 1, f.fo ? (span(i) - t) / f.fo : 1)); };
function show(k, { play = E.playing, at = null } = {}) {
  const i = all()[k], c = clipOf(i), v = vid();
  if (!i || !c || !v) return stop();
  E.at = k; E.want = i.id; E.clip = i.clip_id;
  const img = $("#eimg"), fail = () => { stop(); E.src = null; toast(isMedia(c) ? "Medya açılamadı. İnternetini kontrol et." : "Klip oynatılamadı. İnternetini kontrol et ya da güncel Chrome veya Safari ile dene."); };
  $("#escreen").classList.toggle("still", c.kind === "image");
  if (c.kind === "image") {
    v.pause(); E.t = at ?? 0;
    if (img.dataset.id !== c.id) { img.dataset.id = c.id; img.src = c.thumb; openMedia(c.playback).then((m) => { if (img.dataset.id === c.id) img.src = m.url; }).catch(oops); }
    return render();
  }
  const clock = own4(i); E.t = at ?? 0; if (clock) v.pause();
  const go = () => { v.currentTime = srcAt(i, at ?? 0); v.volume = Math.min(1, i.volume); v.muted = i.volume === 0; if (play && !clock) v.play().catch(() => stop()); };
  if (E.src !== c.playback) { E.src = c.playback; if (isMedia(c)) openMedia(c.playback).then((m) => { if (E.src !== c.playback) return; attach(v, c.playback, fail, { text: asPlaylist(m), auth: m.auth }); }).catch(fail); else attach(v, c.playback, fail); v.poster = c.thumb || ""; v.addEventListener("loadedmetadata", () => { if (E.src === c.playback) go(); }, { once: true }); } else go();
  render();
}
export function stop() { E.playing = false; E.until = 0; vid()?.pause(); mixer.hush(); hushLayers(); const b = $("#eplay"); if (b) { b.innerHTML = icon("play"); b.setAttribute("aria-label", "Oynat"); } render(); }
function bindVideo() {
  const v = vid(), img = $("#eimg");
  let last = 0;
  const tick = (ms) => {
    if (!v.isConnected) { closeLayers(); return mixer.quiet(); }
    const gone = Math.min(1, (ms - last) / 1000 || 0); last = ms;
    const its = all(), k = its.findIndex((x) => x.id === E.want), i = its[k];
    const pic = clipOf(i)?.kind === "image", clock = i && own4(i), here = i && E.src === clipOf(i)?.playback;
    if (i) {
      if (clock && E.playing && (pic || (here && v.readyState > 1))) E.t += gone;
      if (!pic && here && v.readyState > 0) {
        const sp = i.fx?.sp || 1; if (v.playbackRate !== sp) v.playbackRate = sp;
        if (i.fx?.rv && !v.seeking && Math.abs(v.currentTime - srcAt(i, E.t)) > 0.04) v.currentTime = Math.max(0, srcAt(i, E.t)); // tarayıcı geriye oynatamaz, kare kare sarılır
        if ((i.fx?.fi || i.fx?.fo) && !clock) v.volume = Math.min(1, i.volume) * fadeAt(i, local(i));
      }
      dress(i, pic ? img : v);
    }
    const tops = i ? layersOf(E.pid, its) : [], now = i ? total(its.slice(0, k)) + local(i) : 0;
    if (i) {
      const moving = E.playing && (clock || (!v.paused && !v.seeking && v.readyState > 2 && E.src === clipOf(i)?.playback)); mixer.sync(mixOf(E.pid), now, moving);
      const mute = syncLayers(tops, now, moving) || !i.volume; if (!pic && here && v.muted !== mute) v.muted = mute;
    }
    if (E.big && i) bigTick(now, total(its), ms);
    if (i && E.playing && (clock || (!v.seeking && here))) {
      if (local(i) >= span(i) - 0.03 || (!clock && v.ended)) { if (E.solo || k + 1 >= its.length) stop(); else show(k + 1, { play: true }); }
      else if (!E.big) $("#eclock").textContent = `${time(total(its.slice(0, k)) + local(i))} / ${time(total(its))}`;
    }
    if (E.until && E.playing && head() >= E.until) stop();
    const cv = $("#ecv"), dpr = Math.min(2, devicePixelRatio || 1), w = Math.round(cv.clientWidth * dpr), h = Math.round(cv.clientHeight * dpr), g = cv.getContext("2d");
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; } else g.clearRect(0, 0, w, h);
    if (i && w) {
      const p = S.projects.get(E.pid), t = local(i), c = cardOf(p, i), card = (g, w4 = w, h4 = h) => { if (c.on) drawCard(g, w4, h4, ready4(c, i), E.playing ? t : Math.max(t, c.secs ? Math.min(1, span(i) / 2) : 1), span(i)); }, on = active(tops, now), R = room(on, w, h);
      if (!between(g, w, h, its, k, t, pic, card, R)) { if ((R || on.some((l) => l.kind === "blur")) && (pic ? img.naturalWidth : here && v.readyState > 1)) whole(g, w, h, i, t, pic, card, R); else card(g); } // yarım ekran ve bulanık alan için alttaki klip de tuvale çizilir
      drawLayers(g, w, h, on, now);
    }
    requestAnimationFrame(tick);
  };
  fontReady(); requestAnimationFrame(tick);
 if (all().length) show(0, { play: false });
}

// ---- tam ekranda izleme: aynı önizleme ekranı kaplar, telefon dikken yatay video yan döner ----
const B = { seen: 0, drag: null, y: 0, calm: false, sent: 0 }; // seen: düğmelere son dokunuş, drag: parmakla sarılan yer
function bigTick(now, sum, ms) {
  const at = B.drag ?? now, bar = $("#eseek"); bar.max = sum.toFixed(1); if (B.drag === null) bar.value = at;
  const text = `${time(Math.min(at, sum))} / ${time(sum)}`, el = $("#eclock"); if (el.textContent !== text) el.textContent = text;
  $(".stage").classList.toggle("calm", E.playing && B.drag === null && ms - B.seen > 2600);
}
async function enlarge(from) {
  if (E.big || !all().length) return; const at = from ?? head(), root = document.documentElement;
  stop(); B.y = scrollY; B.seen = performance.now(); B.drag = null; B.out = false; Object.assign(E, { big: true, sel: null, snd: null, lay: null, solo: false });
  $(".stage").classList.add("big"); document.body.classList.add("held4"); history.pushState({ big: 1 }, ""); render(); playFrom(at > total(all()) - 0.5 ? 0 : at);
  if (root.requestFullscreen) await root.requestFullscreen({ navigationUI: "hide" }).catch(() => {});
}
function shrink() { // geri tuşu, çarpı ve Esc hep buraya gelir
  if (!E.big) return; E.big = false; B.drag = null; document.body.classList.remove("held4"); $(".stage")?.classList.remove("big", "calm");
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  if ($(".stage")) { stop(); scrollTo({ top: B.y, behavior: "instant" }); }
}
const unbig = () => { if (E.big && !B.out) { B.out = true; history.back(); } }; // çarpı ve Esc üst üste gelirse projeden çıkılmasın
addEventListener("popstate", shrink); document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement) unbig(); });
addEventListener("keydown", (e) => { if (!E.big) return; if (e.key === "Escape") unbig(); else if (e.key === " " && e.target.tagName !== "BUTTON") { e.preventDefault(); bigPlay(); } B.seen = performance.now(); });
const bigPlay = () => { if (E.playing) return stop(); const at = head(); playFrom(at > total(all()) - 0.3 ? 0 : at); };
function bindBig() {
  const st = $(".stage"), bar = $("#eseek"), seen = () => { B.seen = performance.now(); };
  const bare = (e) => E.big && !e.target.closest("button, input");
  st.addEventListener("pointerdown", (e) => { B.calm = st.classList.contains("calm"); seen(); if (bare(e)) e.stopPropagation(); }, true); // büyükken dokunmak yazıyı ya da emojiyi seçmesin st.addEventListener("pointermove", (e) => { if (e.pointerType === "mouse") seen(); });
  st.addEventListener("click", (e) => { if (!bare(e)) return; e.stopPropagation(); if (!B.calm) bigPlay(); }, true);
  bar.addEventListener("input", () => { if (B.drag === null) B.on = E.playing; B.drag = +bar.value; seen(); if (performance.now() - B.sent > 180) { B.sent = performance.now(); seekTo(B.drag); } });
  bar.addEventListener("change", () => { const at = +bar.value; B.drag = null; seen(); if (B.on && at < total(all()) - 0.3) playFrom(at); else seekTo(at); });
}

// Yerleşimi, rengi ve arka planı önizlemeye uygular.
const put = (el, k, v) => { if (el["_" + k] !== v) { el["_" + k] = v; el.style[k] = v; } };
function dress(i, el) {
  const f = i.fx || {}, c = clipOf(i), bg = $("#ebg"), grow = (i.zoom ? 1 + ZOOM * Math.min(1, local(i) / span(i)) : 1) * (f.z || 1), tone = cssFilter(f);
  put(el, "transform", `translate(${((f.x || 0) * 100).toFixed(2)}%,${((f.y || 0) * 100).toFixed(2)}%) scale(${(f.mi ? -grow : grow).toFixed(4)},${grow.toFixed(4)})`); put(el, "filter", tone);
  if (bg.dataset.id !== c.id) { bg.dataset.id = c.id; bg.src = c.thumb || ""; }
  put(bg, "display", f.bg ? "none" : "block"); put(bg, "filter", `${tone} blur(12px) brightness(.65)`); put(bg.parentElement, "backgroundColor", f.bg || "#000");
}
// Yerleşim aracı açıkken görüntü parmakla kayar, iki parmakla büyür.
function bindFrame() {
  const box = $("#escreen"), on = new Map(); let gap = 0;
  const far = () => { const [a, b] = [...on.values()]; return b ? Math.hypot(a.x - b.x, a.y - b.y) : 0; };
  box.addEventListener("pointerdown", (e) => { if (!box.classList.contains("grab") || !cur() || on.size > 1) return; e.preventDefault(); if (E.playing) stop(); on.set(e.pointerId, { x: e.clientX, y: e.clientY }); box.setPointerCapture(e.pointerId); gap = far(); E.before ||= cur(); E.hold = true; });
  box.addEventListener("pointermove", (e) => {
    const p = on.get(e.pointerId), i = cur(); if (!p || !i) return; const r = box.getBoundingClientRect(), f = { x: 0, y: 0, z: 1, ...i.fx }, was = gap, lim = (v, m) => Math.round(Math.min(m, Math.max(-m, v)) * 1000) / 1000;
    f.x = lim(f.x + (e.clientX - p.x) / r.width / on.size, 1.5); f.y = lim(f.y + (e.clientY - p.y) / r.height / on.size, 1.5); on.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (on.size > 1) { gap = far(); if (was) f.z = Math.round(Math.min(5, Math.max(0.2, (f.z * gap) / was)) * 1000) / 1000; const s = $("#eitems [data-fx=z]"); if (s) { s.value = f.z; $("#eitems [data-show=z]").textContent = shareText(f.z); } }
    S.items.set(i.id, { ...i, fx: cleanFx(f) });
  });
  const end = (e) => { if (!on.delete(e.pointerId)) return; gap = far(); if (on.size) return; E.hold = false; const i = cur(); if (!i) return; const f = { ...i.fx }; for (const k of ["x", "y"]) if (Math.abs(f[k] || 0) < 0.02) f[k] = 0; change("items", i.id, { fx: cleanFx(f) }, 250); }; // ortaya yakınsa ortaya oturur
  box.addEventListener("pointerup", end); box.addEventListener("pointercancel", end);
}
// Oynarken geçişi üstteki tuvale çizer; geçiş yoksa false döner. Sıradaki klip yüklenirken önceki klibin son karesi durur.
const page = document.createElement("canvas"), held = document.createElement("canvas");
function whole(c, w, h, i, t, pic, card, R) {
  const src = pic ? $("#eimg") : vid(), sw = pic ? src.naturalWidth : src.videoWidth, sh = pic ? src.naturalHeight : src.videoHeight, grow = i.zoom ? 1 + ZOOM * Math.min(1, t / span(i)) : 1, bg = $("#ebg"), soft = "filter" in c, tone = cssFilter(i.fx);
  const b = R ? squeezed(i.fx, R, w, h, sw, sh, grow) : placed(i.fx, w, h, sw, sh, grow);
  c.fillStyle = (!R && i.fx?.bg) || "#000"; c.fillRect(0, 0, w, h);
  if (!R && !i.fx?.bg && bg.naturalWidth && !covers(b, w, h)) { const f = Math.max(w / bg.naturalWidth, h / bg.naturalHeight) * 1.15, bw = bg.naturalWidth * f, bh = bg.naturalHeight * f; if (soft) c.filter = `${tone} blur(${Math.round(w * 0.03)}px) brightness(.65)`; c.drawImage(bg, (w - bw) / 2, (h - bh) / 2, bw, bh); }
  c.save(); if (R) { c.beginPath(); c.rect(R.x, R.y, R.w, R.h); c.clip(); } if (soft) c.filter = tone || "none"; flipped(c, i.fx?.mi, b, () => c.drawImage(src, b.x, b.y, b.w, b.h)); c.restore(); if (soft) c.filter = "none";
  c.save(); if (R) c.translate(R.x, R.y); card(c, R?.w, R?.h); c.restore();
}
function between(g, w, h, its, k, t, pic, card, R) {
  const p = S.projects.get(E.pid), i = its[k], come = joinOf(p, its, k), go = joinOf(p, its, k + 1), v = vid(), img = $("#eimg");
  if (!E.playing || E.solo || !(come || go)) return false;
  const come4 = come && held.dataset.id === i.id && held.width === w, ok = pic ? img.naturalWidth : v.readyState > 1 && (!v.seeking || i.fx?.rv) && E.src === clipOf(i).playback;
  if (!ok) { if (come4) drawJoin(g, w, h, come.k, false, 0, held, held); return !!come4; }
  const side = come4 ? joinTimes(come, span(its[k - 1]), span(i)).in : 0, exit = go ? joinTimes(go, span(i), span(its[k + 1])).out : 0, left = span(i) - t;
  if (t >= side && left > Math.max(exit, go ? 0.4 : 0)) return false;
  if (page.width !== w || page.height !== h) { page.width = w; page.height = h; }
  const c = page.getContext("2d"); whole(c, w, h, i, t, pic, card, R);
  if (go && left <= Math.max(exit, 0.4)) { if (held.width !== w || held.height !== h) { held.width = w; held.height = h; } held.getContext("2d").drawImage(page, 0, 0); held.dataset.id = its[k + 1].id; }
  if (t < side) drawJoin(g, w, h, come.k, false, t / side, page, held); else if (left < exit) drawJoin(g, w, h, go.k, true, 1 - left / exit, page, page); else return false;
  return true;
}

// ---- parmakla sıralama ----
function bindDrag() {
  const box = $("#eitems");
  box.addEventListener("pointerdown", (e) => {
    const g = e.target.closest(".grip"); if (!g) return;
    e.preventDefault();
    const el = g.closest(".item"), id = el.dataset.item, all = [...box.querySelectorAll(".item")], from = all.indexOf(el), rest = all.filter((o) => o !== el);
    let y = e.clientY, k = from;
    g.setPointerCapture(e.pointerId); E.hold = true;
    const top = el.getBoundingClientRect().top;
    box.classList.add("sorting"); el.classList.add("lift"); // açık panel kapanır, satırlar eşit boyda olur
    scrollBy(0, el.getBoundingClientRect().top - top);
    const y0 = y - (top - el.getBoundingClientRect().top), s0 = scrollY;
    const place = () => {
      el.style.transform = `translateY(${y - y0 + scrollY - s0}px)`;
      k = rest.filter((o) => { const r = o.getBoundingClientRect(); return y > r.top + r.height / 2; }).length;
      rest.forEach((o, n) => { o.classList.toggle("before", k !== from && n === k); o.classList.toggle("after", k !== from && k === rest.length && n === k - 1); });
    };
    const timer = setInterval(() => { const z = y < 160 ? -9 : y > innerHeight - 130 ? 9 : 0; if (z) { scrollBy(0, z); place(); } }, 16);
    const move = (ev) => { y = ev.clientY; place(); };
    const end = (ev) => {
      clearInterval(timer); g.removeEventListener("pointermove", move); g.removeEventListener("pointerup", end); g.removeEventListener("pointercancel", end);
      box.classList.remove("sorting"); el.classList.remove("lift"); el.style.transform = ""; rest.forEach((o) => o.classList.remove("before", "after")); E.hold = false;
      if (k !== from && ev.type === "pointerup") moveTo(id, k); else render();
    };
    g.addEventListener("pointermove", move); g.addEventListener("pointerup", end); g.addEventListener("pointercancel", end);
  });
  const sel = () => S.items.get(E.sel);
  box.addEventListener("input", (e) => {
    const t = e.target, i = sel(), c = clipOf(i); if (!i) return; if (t.type === "range") E.before ||= i;
    if (t.dataset.trim) {
      E.hold = true;
      const f = t.dataset.trim; let v = +t.value;
      v = f === "start_s" ? Math.min(v, i.end_s - 0.5) : Math.max(v, i.start_s + 0.5);
      t.value = v; S.items.set(i.id, { ...i, [f]: v });
      const now = sel(), keep = $(".trim .keep", box); keep.style.left = pct(now.start_s, c) + "%"; keep.style.right = 100 - pct(now.end_s, c) + "%";
      $(`[data-show=${f}]`, box).textContent = time(v, true);
      E.playing = false; vid().pause(); vid().currentTime = v; if (own4(i)) E.t = 0;
    } else if (t.dataset.fx) { E.hold = true; const f = t.dataset.fx, v = +t.value; S.items.set(i.id, { ...i, fx: cleanFx({ ...i.fx, [f]: v }) }); $(`[data-show=${f}]`, box).textContent = SHOW[f](v); if (f === "sp" || f === "fz") $("[data-show=len]", box).textContent = time(span(sel()), true);
    } else if ("stay" in t.dataset) { E.hold = true; const v = +t.value; S.items.set(i.id, { ...i, end_s: v }); $("[data-show=stay]", box).textContent = secs(v);
    } else if ("vol" in t.dataset) { E.hold = true; const v = +t.value; S.items.set(i.id, { ...i, volume: v }); $("[data-show=volume]", box).textContent = `%${Math.round(v * 100)}`; $("[data-loud]", box).classList.toggle("hide", v <= 1); vid().volume = Math.min(1, v); vid().muted = v === 0; }
  });
  box.addEventListener("change", (e) => {
    const t = e.target, i = sel(); if (!i) return;
    if (t.dataset.trim) { E.hold = false; change("items", i.id, { start_s: i.start_s, end_s: i.end_s }, 250); }
    else if (t.dataset.fx) { E.hold = false; change("items", i.id, { fx: i.fx }, 250); }
    else if ("stay" in t.dataset) { E.hold = false; change("items", i.id, { end_s: +t.value }, 250); }
    else if ("zoom" in t.dataset) { change("items", i.id, { zoom: t.checked }); actions.replay(); }
    else if ("vol" in t.dataset) { E.hold = false; change("items", i.id, { volume: +t.value }, 250); }
    else if (t.dataset.text) patch("items", i.id, { [t.dataset.text]: t.value.trim() });
  });
  $("#pname").addEventListener("change", (e) => { const v = e.target.value.trim(); if (v) { patch("projects", E.pid, { name: v }); note(E.pid, `projenin adını “${v}” yaptı`); } else render(); });
}
function moveTo(id, k) {
  const its = items().filter((x) => x.id !== id), a = its[k - 1]?.pos, b = its[k]?.pos;
  change("items", id, { pos: a === undefined ? (b ?? 1) - 1 : b === undefined ? a + 1 : (a + b) / 2 });
  note(E.pid, `“${clipOf(S.items.get(id))?.title}” klibinin yerini değiştirdi`);
}

// ---- video hazırlama ----
export function jobBar(here) {
  if (!J.pid) {
    const [pid, k] = [...K].find(([, k]) => k.part >= 0) || [];
    if (!k) { // benim gönderdiğim, başka cihazda süren iş
      const j = vals("jobs").find((x) => x.person_id === S.me && x.dev !== queue.dev && (x.state === "wait" || (x.state === "run" && !queue.quiet(x)))); if (!j || !(j.pc || j.state === "wait")) return "";
      return `<div class="dock" style="flex-wrap:wrap"><span style="flex:1;min-width:0"><b class="cut" style="display:block">${esc(S.projects.get(j.id)?.name || "Video")}</b><span class="small num">${j.state === "wait" ? "Bilgisayar bekleniyor" : `Bilgisayarda hazırlanıyor, ${doneOf(j)}`}</span></span>${here === j.id ? "" : `<a class="btn ghost" href="#/proje/${j.id}">Aç</a>`}<div class="prog" style="width:100%"><i style="--p:${gone(j.id).toFixed(3)}"></i></div></div>`;
    }
    return `<div class="dock" style="flex-wrap:wrap"><span style="flex:1;min-width:0"><b class="cut" style="display:block">${esc(S.projects.get(pid)?.name || "Video")} Drive'a kaydediliyor</b><span class="small num">%${Math.round(k.part * 100)}. Bitene kadar uygulama açık kalsın.</span></span><div class="prog" style="width:100%"><i style="--p:${k.part.toFixed(3)}"></i></div></div>`;
  }
  const p = S.projects.get(J.pid);
  return `<div class="dock" style="flex-wrap:wrap"><span style="flex:1;min-width:0"><b class="cut" style="display:block">${esc(p?.name || "Video")} hazırlanıyor</b><span class="small num">%${Math.round(J.part * 100)}, ${navigator.onLine ? `${esc(J.step)}. Çıkarsan durur, dönünce sürer.` : "internet bekleniyor."}</span></span>${here === J.pid ? "" : `<a class="btn ghost" href="#/proje/${J.pid}">Aç</a>`}<button class="btn ghost" data-a="cancelJob">Durdur</button><div class="prog" style="width:100%"><i style="--p:${J.part.toFixed(3)}"></i></div></div>`;
}
for (const k of ["online", "offline"]) addEventListener(k, () => render());
addEventListener("beforeunload", (e) => { if (Date.now() - going > 5000 && (J.pid || [...K.values()].some((k) => k.part >= 0))) e.preventDefault(); });

const keptText = (pid) => { const k = K.get(pid), r = ready.get(pid), d = S.renders.get(pid); return k?.part >= 0 ? `Drive'a kaydediliyor, %${Math.round(k.part * 100)}` : d && d.at === r?.at ? "Drive'a kaydedildi." : "Yalnızca bu cihazda duruyor."; };
const meta4 = (r) => ({ duration: r.duration, stamp: r.stamp, chapters: r.chapters, at: r.at, job: r.job });
// Hazır videoyu projenin Drive'daki videosu yapar; eskisi silinir.
async function saveRender(pid) {
  const r = ready.get(pid), p = S.projects.get(pid); if (!r || !p || K.get(pid)?.part >= 0) return;
  const k = { part: 0, ctrl: new AbortController() }, show = () => { render(); const el = $("#kept"); if (el?.dataset.id === pid) el.innerHTML = keptBox(pid); };
  K.set(pid, k); show();
  const rest = awake();
  try {
    const row = await keep({ project: pid, name: fileName(p), type: "video/mp4", size: r.file.size, signal: k.ctrl.signal, onSent: (n) => { k.part = Math.min(1, n / r.file.size); queue.beat(pid, 1).then((ok) => { if (!ok) k.ctrl.abort(); }); show(); } }, async (out) => {
      for (let at = 0; at < r.file.size; at += 4 * 2 ** 20) await out.push(r.file.slice(at, at + 4 * 2 ** 20));
      return { duration: r.duration, stamp: r.stamp, chapters: r.chapters };
    });
    S.renders.set(pid, row); r.at = row.at; store.set("video-" + pid, meta4(r)); K.delete(pid); dropParts(pid + ".mp4"); return true;
  } catch (e) { if (k.ctrl.signal.aborted) K.delete(pid); else { K.set(pid, { error: e.message }); oops(e); } } finally { rest(); show(); }
}
function keptBox(pid) {
  const k = K.get(pid), d = S.renders.get(pid), r = ready.get(pid);
  if (k?.part >= 0) return `<p class="small" style="margin-bottom:6px"><b>Drive'a kaydediliyor, %${Math.round(k.part * 100)}</b><br><span class="dim">Bitene kadar uygulama açık kalsın. Bu arada videoyu kullanabilirsin.</span></p><div class="prog"><i style="--p:${k.part.toFixed(3)}"></i></div>`;
  if (d && d.at === r?.at) return `<p class="small dim">Drive'a kaydedildi. Ekipteki herkes açıp indirebilir.</p>`;
  return `<p class="small" style="margin-bottom:8px">${esc(k?.error || "Bu video yalnızca bu cihazda duruyor.")}</p><button class="btn wide" data-a="saveRender" data-id="${pid}">${icon("save")} Drive'a kaydet</button>`;
}
// Drive'daki video: cihazın kendi indiricisiyle iner ya da uygulamada açılır.
function driveVideo(pid) {
  const d = S.renders.get(pid), p = S.projects.get(pid); if (!d || !p) return;
  sheet("Video hazır", `<p class="dim num">${esc(S.people.get(d.person_id)?.name || "Ekip")} hazırladı, ${ago(d.at)}. ${time(d.duration)}, ${mb(d.bytes)}</p><button class="btn main wide" id="dl">${icon("save")} Cihaza indir</button><p class="small dim">İndirmeyi cihazın kendisi yapar, uygulamadan çıksan da sürer. Bunun için video 3 saatliğine bağlantısı olan herkese açılır, sonra kendiliğinden kapanır.</p><button class="btn wide" data-a="getRender">${icon("play")} Aç, izle veya YouTube'a yükle</button>${descBox()}`); bindDesc(d);
  $("#dl").onclick = async (e) => {
    const b = e.currentTarget; b.disabled = true;
    try { const { url } = await backend.drive("open", { project: pid }); going = Date.now(); location.href = url; toast("İndirme başlıyor. Bildirimlerden izleyebilirsin."); } catch (err) { oops(err); }
    setTimeout(() => (b.disabled = false), 4000);
  };
}
// Başka cihazda hazırlanan videoyu Drive'dan alıp bu cihazda açar.
let going = 0; // indirme sayfadan çıkmaz; "çıkılsın mı" diye sorulmasın
async function getRender(pid) {
  const d = S.renders.get(pid); if (!d) return; if (J.pid === pid) return toast("Şu an bu projenin videosu hazırlanıyor.");
  stop(); const ctrl = new AbortController(), rest = awake();
  sheet("Video açılıyor", `<p class="dim num">${time(d.duration)}, ${mb(d.bytes)}. Drive'dan bu cihaza indiriliyor.</p><div class="prog" id="getr"><i style="--p:0"></i></div>`);
  const bar = $("#getr");
  try {
    const file = await fetchVideo(pid + ".mp4", fileUrl(d.file), await auth(), d.bytes, (x) => { if (bar.isConnected) bar.firstElementChild.style.setProperty("--p", x.toFixed(3)); else ctrl.abort(); }, ctrl.signal);
    if (ready.get(pid)) URL.revokeObjectURL(ready.get(pid).url);
    ready.set(pid, { file, url: URL.createObjectURL(file), ...meta4(d) }); store.set("video-" + pid, meta4(d)); render();
    if (bar.isConnected) result(pid);
  } catch (e) { if (!ctrl.signal.aborted) { oops(e); if (bar.isConnected) closeSheet(); } } finally { rest(); }
}

/** how: "new" bu cihazda yeni iş, "on" bu cihazda yarım kalan, "job" bu bilgisayarın sıradan aldığı */
async function run(pid, quality, how = "new") {
  if (J.pid) return;
  Object.assign(J, { pid, ctrl: new AbortController(), part: how === "new" ? 0 : gone(pid), step: "başlıyor", lost: false, at: how === "new" ? Infinity : S.jobs.get(pid)?.at || 0 }); render();
  await navigator.locks.request("km-video", { ifAvailable: true }, async (lock) => { // iki sekme aynı videoyu birden hazırlamasın
    if (lock) return work(pid, quality, how);
    J.pid = null; render(); if (how === "new") toast("Başka bir sekmede video hazırlanıyor.");
  });
}
async function work(pid, quality, how) {
  const job = how === "job", signal = J.ctrl.signal, alive = () => queue.beat(pid, J.part).then((ok) => { if (!ok && J.pid === pid) { J.lost = true; J.ctrl.abort(); } });
  try {
    K.get(pid)?.ctrl?.abort(); K.delete(pid); // yenisi hazırlanıyor, eskisinin kaydı bırakılır
    if (!job) stop();
    if (how === "new") { store.set("part", { id: pid, part: 0 }); await queue.send(pid, quality, true).then((j) => { J.at = j?.at ?? Infinity; }).catch((e) => console.warn("iş kaydedilemedi:", e.message)); }
    const p = S.projects.get(pid); if (!p) throw new Error("Bu proje artık yok.");
    await needClips([...projectItems(pid).map((i) => i.clip_id), ...vals("sounds").filter((s) => s.project_id === pid).map((s) => s.clip_id), ...vals("layers").filter((l) => l.project_id === pid && l.clip_id).map((l) => l.clip_id), ...["intro", "outro", "intro_ses", "outro_ses"].map((k) => p[k] || S.ends.get(k)?.clip_id).filter(Boolean)]);
    const its = withEnds(pid), stamp = stampOf(p); if (!projectItems(pid).length) throw new Error("Projede klip yok.");
    // Hazırlanmış ama Drive'a gidememiş video yeniden hazırlanmaz.
    const old = store.get("video-" + pid), file = how !== "new" && old?.stamp === stamp && old.job === J.at ? await savedVideo(pid + ".mp4") : null;
    if (file && S.renders.get(pid)?.at === old.at) return queue.end(pid); // kaydedilmiş, yalnızca iş kaydı kalmış
    let made = file && { file, ...old };
    if (!made) {
      const own = new Map(await Promise.all([...new Set(its.map(clipOf))].filter(isMedia).map(async (c) => [c.id, { ...c, ...(await openMedia(c.playback)) }])));
      const sounds = await Promise.all(mixOf(pid).filter((m) => m.end > m.start && m.volume > 0).map(async (m) => ({ ...m, clip: { ...m.clip, ...(await openMedia(m.clip.playback)) } })));
      const layers = await Promise.all(layersOf(pid, its).filter((l) => l.len > 0.02).map(async (l) => (isMedia(l.clip) ? { ...l, clip: { ...l.clip, ...(await openMedia(l.clip.playback)) } } : l)));
      const cards = await Promise.all(its.map(async (i) => { const c = cardOf(p, i); return c.on ? { ...ready4(c, i), img: await logo((manOf(c) || S.streamers.get(clipOf(i).streamer_id))?.avatar) } : null; }));
      const r = await makeVideo({ name: pid + ".mp4", key: "1|" + quality + "|" + stamp, format: p.format, fade: p.fade, level: p.level, quality, sounds, layers, signal, onProgress: (x) => { Object.assign(J, x); store.set("part", { id: pid, part: x.part }); alive(); render(); },
        items: its.map((i, k) => ({ clip: own.get(i.clip_id) || clipOf(i), start_s: i.start_s, end_s: Math.min(i.end_s, clipOf(i).duration), volume: i.volume, card: cards[k], zoom: i.zoom, fx: i.fx, join: joinOf(p, its, k) })) });
      made = { file: r.file, duration: r.duration, stamp, job: J.at, chapters: r.chapters.map((c, k) => { const man = manOf(its[k].card); return { at: c.at, title: its[k].end ? ENDS[its[k].id] : c.clip.title, name: man?.name || (isMedia(c.clip) ? "" : streamerName(c.clip)), slug: (man || S.streamers.get(c.clip.streamer_id))?.slug }; }) };
      note(pid, job ? "videoyu bilgisayarda hazırladı" : "videoyu hazırladı");
    }
    if (ready.get(pid)) URL.revokeObjectURL(ready.get(pid).url);
    ready.set(pid, { ...made, url: URL.createObjectURL(made.file) }); store.set("video-" + pid, meta4(made));
    J.pid = null; const saved = saveRender(pid); if (!job && (how === "new" || E.pid === pid)) result(pid);
    saved.then((ok) => (ok || !job ? queue.end(pid) : queue.fail(pid, 1, K.get(pid)?.error || "Video hazır ama Drive'a kaydedilemedi."))).finally(() => { render(); queue.look(true); });
  } catch (e) {
    const cut = e instanceof Cancelled || signal.aborted;
    if (J.lost) { if (!job) toast(S.jobs.get(pid)?.pc ? "Bu videoyu bilgisayar devraldı" : "Durduruldu"); }
    else if (job) await queue.fail(pid, J.part, cut ? "Bilgisayarda durduruldu." : e.message);
    else { await queue.end(pid); if (cut) toast("Durduruldu"); else oops(e); }
  } finally { if (J.pid === pid) J.pid = null; render(); }
}

// ---- işin durumu: başka cihazda sürüyor, bekliyor, yarım kaldı ----
const gone = (id) => { const j = S.jobs.get(id), l = store.get("part"); return j?.dev === queue.dev && l?.id === id ? l.part : j?.part || 0; }; // bu cihazdaki işin payı sunucuya gidenden yenidir
const doneOf = (j) => `%${Math.round(gone(j.id) * 100)}`;
function jobBox(id) {
  const j = S.jobs.get(id); if (!j || J.pid === id || K.get(id)?.part >= 0) return "";
  const own = j.dev === queue.dev, who = esc(S.people.get(j.person_id)?.name || "Ekip"), here = canMake() ? `<button class="btn" data-a="makeHere">Bu cihazda hazırla</button>` : "", drop = `<button class="btn ghost" data-a="dropJob">${j.state === "fail" ? "Kaldır" : "Durdur"}</button>`;
  const say = (title, text, buttons, bar) => `<div class="note jobbox"><b>${title}</b><p class="small">${text}</p>${bar ? `<div class="prog"><i style="--p:${gone(id).toFixed(3)}"></i></div>` : ""}<div class="row wrap" style="gap:8px">${buttons}</div></div>`;
  if (j.state === "fail") return say("Video hazırlanamadı", esc(j.error || ""), here + (queue.helper() ? `<button class="btn" data-a="sendJob">Bilgisayara gönder</button>` : "") + drop);
  if (j.state === "wait") return queue.helper() || queue.working() ? say("Bilgisayara gönderildi", "Birazdan başlar. Uygulamadan çıkabilirsin.", drop) : say("Bilgisayar bekleniyor", "Hazırlamaya açık bir bilgisayar açılınca kendiliğinden başlar.", here + drop);
  if (own) return say(`Video yarım kaldı, ${doneOf(j)}`, "Hazırlanan bölümler duruyor, sıfırdan başlamaz.", `<button class="btn main" data-a="goOn">Sürdür</button>` + drop, true);
  if (queue.quiet(j)) return say(j.pc ? `Bilgisayar kapandı, ${doneOf(j)}` : `Video yarım kaldı, ${doneOf(j)}`, j.pc ? "Açılınca kaldığı yerden sürer. Başka açık bilgisayar varsa o baştan hazırlar." : `${who} uygulamaya dönünce kaldığı yerden sürer.`, here + drop, true);
  return say(j.pc ? `Bilgisayarda hazırlanıyor, ${doneOf(j)}` : `${who} hazırlıyor, ${doneOf(j)}`, j.pc ? "Uygulamadan çıkabilirsin. Bitince burada indirirsin." : "Video o cihazda hazırlanıyor. Bitince burada görünür.", drop, true);
}
async function sendJob(pid, quality) { await queue.send(pid, quality, false); render(); toast("Bilgisayara gönderildi. Uygulamadan çıkabilirsin."); }
/** Ekip sayfasındaki ayar; yalnızca bilgisayarda görünür. */
export const workerBox = () => (queue.desktop() ? `<div><div class="dayhead"><h2>Bu bilgisayar</h2></div><label class="toggle"><span>Telefonlardan gelen videoları hazırlasın<br><small class="dim">Bu sayfa açık kaldıkça çalışır, başka sekmede gezebilirsin. Bilgisayar uyku moduna geçmesin. Kapanırsa iş durur, sayfayı yeniden açınca kaldığı yerden sürer.</small></span><input type="checkbox" data-a="worker" ${queue.working() ? "checked" : ""}></label></div>` : "");
/** Her çizimde: iş başka cihaza geçtiyse burada dur, sırada iş varsa al. */
export function watch() { const j = J.pid && S.jobs.get(J.pid); if (j && j.dev !== queue.dev && j.at >= J.at) { J.lost = true; J.ctrl.abort(); } queue.look(); }
/** Uygulama açılınca: bu cihazda yarım kalan iş varsa kendiliğinden sürer. Üst üste üç açılışta ilerleyemediyse düğmesi beklenir. */
export async function begin() {
  queue.setUp((j) => run(j.id, j.quality, "job"), () => !J.pid && ![...K.values()].some((k) => k.part >= 0));
  if (queue.working()) return;
  const j = vals("jobs").find((x) => x.dev === queue.dev && x.state === "run"), last = store.get("resumed"); if (!j || !canMake()) return;
  const n = last?.id === j.id && last.part === gone(j.id) ? last.n + 1 : 1; if (n > 3) return;
  store.set("resumed", { id: j.id, part: gone(j.id), n }); await goOn(j.id);
}
async function goOn(id) { const j = S.jobs.get(id); if (!j || J.pid) return; if (!(await queue.beat(id, gone(id), true))) return; toast("Video kaldığı yerden sürüyor"); return run(id, j.quality, "on"); }

const fileName = (p) => (p.name.replace(/[\\/:*?"<>|]+/g, " ").trim() || "video") + ".mp4";
function result(pid) {
  const r = ready.get(pid), p = S.projects.get(pid); if (!r || !p) return;
  youtube.warmUp();
  const f = new File([r.file], fileName(p), { type: "video/mp4" }), share = navigator.canShare?.({ files: [f] });
  sheet("Video hazır", `<video class="watch" src="${r.url}" controls playsinline style="${ratio(p.format) < 1.7 ? `aspect-ratio:${ratio(p.format)};max-height:50dvh;width:auto;max-width:100%;margin:auto` : ratio(p.format) > 1.8 ? "aspect-ratio:21/9" : ""}"></video><p class="dim num">${time(r.duration)}, ${mb(r.file.size)}</p><div id="kept" data-id="${pid}">${keptBox(pid)}</div>
    <button class="btn main wide" data-a="ytSheet" data-id="${pid}">${icon("yt")} YouTube'a yükle</button>${share ? `<button class="btn wide" id="sharefile">${icon("share")} Paylaş</button>` : ""}<a class="btn wide" href="${r.url}" download="${esc(fileName(p))}">${icon("save")} Cihaza kaydet</a>${descBox()}`); bindDesc(r);
  if (share) $("#sharefile").onclick = () => navigator.share({ files: [f], title: p.name }).catch((e) => { if (e.name !== "AbortError") toast("Paylaşılamadı. Cihaza kaydedip oradan gönder."); });
}
// ---- YouTube açıklaması: saniyeleriyle yayıncılar ----
let titled = false; // klip başlıkları da yazılsın mı
const mark = (s) => { const h = Math.floor(s / 3600), two = (n) => String(n).padStart(2, "0"); return h ? `${h}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : time(s); };
/** YouTube videoyu bölümlere ancak ilki 0:00'da başlayan, her biri en az 10 saniyelik en az 3 satırla ayırır; daha kısa klipler aynı satırda birleşir. -> {lines, split} */
export function chaptersOf({ chapters, duration }, full = titled) {
  const list = [], join = (a) => { const t = [...new Set(a)], own = t.filter((x) => !["Intro", "Outro"].includes(x)); return (own.length ? own : t).join(", "); };
  for (const c of chapters) { const text = c.name ? c.name + (full ? ": " + c.title : "") : c.title; if (list.at(-1)?.text !== text) list.push({ at: list.length ? Math.floor(c.at) : 0, text }); }
  const out = []; for (const c of list) { const l = out.at(-1); if (l && c.at - l.at < 10) l.all.push(c.text); else out.push({ at: c.at, all: [c.text] }); }
  if (out.length > 1 && Math.floor(duration) - out.at(-1).at < 10) { const x = out.pop(); out.at(-1).all.push(...x.all); }
  const split = out.length > 2; return { split, lines: (split ? out.map((c) => ({ at: c.at, text: join(c.all) })) : list).map((c) => `${mark(c.at)} ${c.text}`) };
}
export function describe(r) {
  const names = [...new Map(r.chapters.filter((c) => c.name && c.slug).map((c) => [c.name, c.slug])).entries()];
  return chaptersOf(r).lines.join("\n") + (names.length ? "\n\nYayıncılar\n" + names.map(([n, s]) => `${n}: https://kick.com/${s}`).join("\n") : "");
}
const descBox = () => `<div class="desc" id="desc"><div class="row"><button class="pick grow" id="dopen" aria-expanded="false" aria-controls="dbody">${icon("text")}<span class="grow" style="min-width:0"><b>Açıklama</b></span><span id="darrow">${icon("down")}</span></button><button class="btn" id="dcopy">${icon("copy")} Kopyala</button></div><div class="hide stack" id="dbody" style="gap:10px"><p class="dtext" id="dtext"></p><div class="chips flow"><button class="chip" id="dfull">Klip başlıkları da olsun</button></div><p class="small dim" id="dhint">YouTube'un videoyu bölümlere ayırması için en az 3 bölüm gerekir, her biri de en az 10 saniye olmalı.</p></div></div>`;
function bindDesc(r) {
  const paint = () => { $("#dtext").textContent = describe(r); $("#dfull").setAttribute("aria-pressed", titled); $("#dhint").classList.toggle("hide", chaptersOf(r).split); }; paint();
  $("#dopen").onclick = () => { const on = $("#dbody").classList.toggle("hide"); $("#dopen").setAttribute("aria-expanded", !on); $("#darrow").innerHTML = icon(on ? "down" : "up"); if (!on) $("#desc").scrollIntoView({ block: "nearest", behavior: "smooth" }); };
  $("#dfull").onclick = () => { titled = !titled; paint(); };
  $("#dcopy").onclick = () => navigator.clipboard.writeText(describe(r)).then(() => toast("Açıklama kopyalandı"), () => { $("#dbody").classList.remove("hide"); getSelection().selectAllChildren($("#dtext")); toast(document.execCommand("copy") ? "Açıklama kopyalandı" : "Kopyalanamadı. Seçili yazıyı basılı tutup kopyala."); });
}
// Telefonda izin için sayfadan çıkılır. Video bu cihazda ya da Drive'da duruyorsa dönünce kaldığı yerden sürer. -> çıkılamıyorsa false
async function ytLeave(pid, clientId, title, text, bar) {
  const busy = () => J.pid || [...K.values()].some((k) => k.part >= 0);
  if (busy()) bar.innerHTML = `<p class="small">Önce süren video işi bitiyor. Bitince izin sayfası açılacak, bu ekranı açık tut.</p>`;
  while (busy()) { await new Promise((r) => setTimeout(r, 400)); if (!bar.isConnected) return true; }
  if (S.renders.get(pid)?.at !== ready.get(pid)?.at && !(await savedVideo(pid + ".mp4"))) return false;
  const state = "km-" + uid(); store.set("yt", { id: pid, state, title, text, at: Date.now() });
  if (store.get("yt")?.state !== state) return false;
  bar.innerHTML = `<p class="small">Google'ın izin sayfası açılıyor…</p>`; addEventListener("pageshow", () => { bar.innerHTML = ""; const b = $("#yu .btn.main"); if (b) b.disabled = false; }, { once: true }); youtube.leave(clientId, state); return true; // izin sayfasından geri tuşuyla dönülürse düğme yine çalışsın
}
/** Uygulama açılınca: izin sayfasından dönüldüyse yükleme başlar. */
export async function ytBack() {
  const k = store.get("yt"), answer = window.kmBack; delete window.kmBack; if (!k && !answer) return; store.set("yt", null); if (!answer) return; let bad = null;
  try { youtube.back(answer, k && Date.now() - k.at < 3600000 ? k.state : null); } catch (e) { bad = e; }
  if (!k || !S.projects.has(k.id)) return bad && oops(bad);
  await recall(k.id); if (!ready.has(k.id)) await getRender(k.id); if (!ready.has(k.id)) return;
  ytSheet(k.id, k, !bad); if (bad) oops(bad);
}
function ytSheet(pid, was = {}, go = false) {
  const id = S.settings.get("yt_client_id")?.value, r = ready.get(pid), p = S.projects.get(pid);
  if (!id) return sheet("YouTube'a yükle", `<p>Doğrudan yükleme henüz açılmadı. İki yol var:</p><button class="btn main wide" data-a="result">${icon("share")} Paylaş ile YouTube uygulamasına gönder</button><p class="small dim">YouTube uygulamasında görünürlüğü “Liste dışı” seç.</p><button class="btn wide" data-a="ytSetup">Doğrudan yüklemeyi aç</button>`);
  sheet("YouTube'a yükle", `<form id="yu" class="stack"><label class="f">Başlık<input type="text" name="t" required maxlength="100" value="${esc(was.title ?? p.name)}"></label><label class="f">Açıklama<textarea name="d" rows="7" maxlength="4900">${esc(was.text ?? describe(r))}</textarea></label><p class="small dim">Video senin seçtiğin kanala liste dışı gider: yalnızca bağlantısı olan izler. Kapağı ekleyip yayınlamayı sonra YouTube Studio'dan yaparsın.${youtube.leaves() ? " Google'ın izin sayfası açılır, izin verince buraya dönersin ve yükleme kendiliğinden başlar." : ""}</p><div id="yp"></div><button class="btn main wide">${icon("yt")} Kanalını seç ve yükle</button></form>`);
  $("#yu").onsubmit = async (e) => {
    e.preventDefault(); const f = e.target, title = f.t.value.trim(), want = "unlisted", bar = $("#yp"), btn = e.submitter || $(".btn.main", f); if (!title || btn.disabled) return; const rest = awake();
    btn.disabled = true; bar.innerHTML = `<p class="small" style="margin-bottom:6px">Yükleniyor. Bu ekranı açık tut.</p><div class="prog"><i style="--p:0"></i></div>`;
    try {
      if (youtube.leaves() && !youtube.allowed() && (await ytLeave(pid, id, title, f.d.value, bar))) return;
      const v = await youtube.upload({ clientId: id, file: r.file, title, description: f.d.value, privacy: want, onProgress: (x) => { const i = $("i", bar); if (i) i.style.setProperty("--p", x); } });
      await add("videos", { id: uid(), project_id: pid, person_id: S.me, title, at: Date.now(), duration: r.duration, yt_id: v.id, privacy: v.privacy });
      note(pid, "videoyu YouTube'a yükledi");
      const url = "https://youtu.be/" + v.id;
      sheet("YouTube'a yüklendi", `${v.privacy !== want ? `<p class="note warn">YouTube videoyu “${v.privacy === "private" ? "gizli" : esc(v.privacy)}” olarak kaydetti. YouTube Studio'dan değiştirebilirsin.</p>` : `<p>Videon kanalında, liste dışı duruyor. Kapağını ekleyip açıklamasını YouTube Studio'da düzenleyebilir, hazır olunca oradan yayınlayabilirsin.</p>`}<a class="btn main wide" href="https://studio.youtube.com/video/${encodeURIComponent(v.id)}/edit" target="_blank" rel="noopener">${icon("edit")} Kapak ve açıklama ekle</a><p class="code" style="font-size:18px">${esc(url)}</p><button class="btn wide" id="cp2">Bağlantıyı kopyala</button><a class="btn wide" href="${esc(url)}" target="_blank" rel="noopener">YouTube'da aç</a>`);
      $("#cp2").onclick = () => navigator.clipboard.writeText(url).then(() => toast("Kopyalandı"));
    } catch (err) { if (err.shut && (await ytLeave(pid, id, title, f.d.value, bar))) return; oops(err); if (btn.isConnected) { btn.disabled = false; bar.innerHTML = ""; } } finally { rest(); }
  };
  if (go) $("#yu").requestSubmit();
}

const cur = () => S.items.get(E.sel);
function cardSheet(seed = null) {
  const i = cur(), clip = clipOf(i), man = manOf(seed || i.card), own = isMedia(clip) && !man, proj = () => S.projects.get(E.pid), was = JSON.stringify(i.card || {}); let draft = { ...(seed || i.card || {}) }; // Kaydet'e basılana kadar yalnızca burada durur
  const c = () => cardOf(proj(), { ...i, card: draft }), save = (p) => { draft = { ...draft, ...p }; };
  stop();
  sheet(own ? "Başlık yazısı" : "Bu klibin ismi", `<label class="toggle"><span><b>${own ? "Üstünde yazı göster" : "Bu klibin başında göster"}</b><br><small class="dim">${own ? "Aşağıya yazdığın metin seçtiğin tasarımla çıkar." : "Klibin başını kırpsan da kart yeni başlangıçta çıkar."}</small></span><input type="checkbox" id="kon"></label>
    <div class="stack" id="kbody"><button class="pick" id="kwho">${own ? icon("user") : `<img class="ava" src="${esc((man || S.streamers.get(clip.streamer_id))?.avatar)}" alt="">`}<span class="grow" style="min-width:0"><b class="cut" style="display:block">${own ? "Yayıncı ekle" : esc(man?.name || streamerName(clip))}</b><span class="small dim">${man ? "Yayıncıyı sen seçtin" : own ? "Adı ve logosu başında çıksın" : "Otomatik, değiştirmek için dokun"}</span></span>${icon("right")}</button><div class="tpls">${TEMPLATES.map(([k, n]) => `<button data-tpl="${k}"><canvas width="320" height="180"></canvas>${n}</button>`).join("")}</div>
    <div><b>Ne kadar kalsın?</b><div class="chips flow" style="margin-top:8px">${SECS.map(([v, n]) => `<button class="chip" data-secs="${v}">${n}</button>`).join("")}</div></div>
    <label class="f">${own ? "Yazı" : "Ad"}<input type="text" data-k="name" maxlength="40" placeholder="${own ? "Örneğin: Haftanın en iyileri" : esc(man?.name || streamerName(clip))}"></label><label class="f">Altına küçük yazı<input type="text" data-k="sub" maxlength="50" placeholder="İstersen yaz, örneğin: Komik anlar"></label>
    <label class="toggle ${own ? "hide" : ""}"><span>Kanal logosunu göster</span><input type="checkbox" id="klogo"></label><button class="btn wide ${own ? "hide" : ""}" id="kall">Bu tasarımı bütün kliplere uygula</button></div>
    <button class="btn wide ${own ? "hide" : ""}" id="knames">${icon("text")} Bütün isimlerin boyutu, yeri ve görünmesi</button><div class="two stick"><button class="btn" data-close>Vazgeç</button><button class="btn main" id="kok">Kaydet</button></div>`);
  $("#kok").onclick = async () => { if (JSON.stringify(draft) !== was) patch("items", i.id, { card: draft }); await closeSheet(); };
  const box = $("#sheet .sh"), thumb = new Image(); thumb.src = clip.thumb || "";
  const sync = () => { const k = c(); $("#kon").checked = k.on; $("#klogo").checked = k.logo; $("#kbody").classList.toggle("hide", !k.on); box.querySelectorAll("[data-tpl]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.tpl === k.tpl)); box.querySelectorAll("[data-secs]").forEach((b) => b.setAttribute("aria-pressed", +b.dataset.secs === k.secs)); box.querySelectorAll("[data-k]").forEach((x) => { if (document.activeElement !== x) x.value = k[x.dataset.k]; }); };
  sync();
  const t0 = performance.now(), calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const loop = (now) => {
    if (!box.isConnected) return;
    const t = calm ? 1 : ((now - t0) / 1000) % 3.2, k = ready4(c(), i);
    if (!k.name) k.name = "Yazın";
    if (!$("#kbody").classList.contains("hide")) box.querySelectorAll("[data-tpl]").forEach((b) => { const cv = b.firstElementChild, g = cv.getContext("2d"); g.fillStyle = "#4a2538"; g.fillRect(0, 0, 320, 180); if (thumb.naturalWidth) g.drawImage(thumb, 0, 0, 320, 180); g.save(); if (b.dataset.tpl !== "perde") { g.translate(0, 180); g.scale(1.7, 1.7); g.translate(0, -180); } drawCard(g, 320, 180, { ...k, size: 1, x: null, tpl: b.dataset.tpl, secs: 2.8 }, t, 2.8); g.restore(); }); // köşedeki kartlar küçük karede de okunsun
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  box.addEventListener("click", (e) => { const a = e.target.closest("[data-tpl]"), b = e.target.closest("[data-secs]"); if (a) save({ tpl: a.dataset.tpl }); else if (b) save({ secs: +b.dataset.secs }); else return; sync(); });
  box.addEventListener("input", (e) => { const k = e.target.dataset.k; if (k) save({ [k]: e.target.value.trim() }); });
  $("#kon").onchange = (e) => { save({ on: e.target.checked }); sync(); }; $("#klogo").onchange = (e) => save({ logo: e.target.checked });
  $("#kall").onclick = async () => {
    const { tpl, secs, logo } = c(), on = nameState(); on.set(i.id, c().on); // ad, alt yazı ve açık/kapalı seçimi klibe özel kalır
    setNames({ def: cardOf(proj()).on, on, look: { tpl, secs, logo }, seed: { [i.id]: draft } });
    note(E.pid, `bütün kliplere “${TEMPLATES.find((x) => x[0] === tpl)[1]}” isim tasarımını uyguladı`); toast("Tasarım bütün kliplere uygulandı"); await closeSheet();
  };
  $("#knames").onclick = () => namesSheet({ [i.id]: draft });
  $("#kwho").onclick = () => whoSheet(draft);
}
/** Klibin başında adı çıkacak yayıncıyı elle seçtirir; "Otomatik" klibin kendi yayıncısına döner. from: isim penceresinin kaydedilmemiş hali, verilirse seçim oraya döner */
function whoSheet(from = null) {
  const i = cur(), clip = clipOf(i), media = isMedia(clip), old = from || i.card || {}, was = manOf(old), list = activeStreamers(); if (was && !list.includes(was)) list.unshift(was);
  let pick = was?.id ?? null, find = ""; // Kaydet'e basılana kadar yalnızca burada durur
  stop();
  sheet("Yayıncı ekle", `<p class="small dim">Bu klibin başında kimin adı ve logosu çıksın? Öbür klipler değişmez.</p>${list.length > 8 ? `<input type="text" id="wfind" placeholder="Yayıncı ara" aria-label="Yayıncı ara" autocomplete="off">` : ""}<div id="wlist" class="stack" style="gap:10px"></div><div class="two stick"><button class="btn" ${from ? 'id="wback"' : "data-close"}>${from ? "Geri dön" : "Vazgeç"}</button><button class="btn main" id="wok">${from ? "Seç" : "Kaydet"}</button></div>`);
  const box = $("#wlist"), low = (t) => t.toLocaleLowerCase("tr"), line = (id, pic, name, sub) => `<button class="pick" data-w="${id ?? ""}" aria-pressed="${pick === id}">${pic}<span class="grow" style="min-width:0"><b class="cut" style="display:block">${name}</b>${sub ? `<span class="small dim cut" style="display:block">${sub}</span>` : ""}</span><span class="mark">${icon("check")}</span></button>`;
  const draw = () => {
    const some = list.filter((s) => !find || low(`${s.name} ${s.slug} ${s.rp || ""}`).includes(find));
    box.innerHTML = (find ? "" : line(null, icon(media ? "x" : "spark"), media ? "Yayıncı yok" : "Otomatik", media ? "Başında yayıncı adı çıkmaz" : `Klibin kendi yayıncısı: ${esc(streamerName(clip))}`)) + some.map((s) => line(s.id, `<img class="ava" src="${esc(s.avatar)}" alt="" loading="lazy">`, esc(s.name), esc(s.rp || ""))).join("") + (some.length ? "" : `<p class="small dim">Bu adla yayıncı yok. Yayıncılar sayfasından ekleyebilirsin.</p>`);
  };
  draw();
  if ($("#wfind")) $("#wfind").oninput = (e) => { find = low(e.target.value.trim()); draw(); };
  box.onclick = (e) => { const b = e.target.closest("[data-w]"); if (!b) return; pick = list.find((s) => String(s.id) === b.dataset.w)?.id ?? null; box.querySelectorAll("[data-w]").forEach((x) => x.setAttribute("aria-pressed", x === b)); };
  if (from) $("#wback").onclick = () => cardSheet(from);
  $("#wok").onclick = async () => {
    if (pick === (was?.id ?? null)) return from ? cardSheet(from) : closeSheet();
    const { sid, ...card } = old, s = S.streamers.get(pick);
    if (s) { card.sid = s.id; delete card.name; if (!cardOf(S.projects.get(E.pid), { card }).on) card.on = true; } // seçilen yayıncının adı görünsün
    if (from) return cardSheet(card);
    patch("items", i.id, { card: Object.keys(card).length ? card : null }); note(E.pid, s ? `“${clip.title}” klibine yayıncı olarak ${s.name} seçti` : `“${clip.title}” klibinin yayıncısını ${media ? "kaldırdı" : "otomatiğe aldı"}`);
    await closeSheet(); toast(s ? `Başında ${s.name} çıkacak` : media ? "Yayıncı kaldırıldı" : "Yayıncı yine otomatik");
  };
}
/** Projeyi silmeden önce sorar: proje menüsü ve Projeler sayfasındaki çarpı */
export function askDrop(id) {
  const p = S.projects.get(id); if (!p) return;
  const inside = peopleIn(id).filter((u) => u !== S.me).map((u) => S.people.get(u)?.name).filter(Boolean), owner = p.owner !== S.me && S.people.get(p.owner)?.name;
  confirmSheet("Proje silinsin mi?", `${inside.length ? `Şu an ${inside.join(", ")} bu projede çalışıyor. ` : ""}“${p.name}” ${owner ? `projesini ${owner} oluşturdu. Proje ` : ""}herkes için silinir. Drive'daki videosu ve yalnızca bu projede kullanılan kendi medyan da kalıcı olarak silinir. Bu geri alınamaz. Kick klipleri, favoriler ve YouTube'a yüklenen videolar durur.`, "Projeyi sil", async () => { if (location.hash.includes(id)) location.hash = "#/projeler"; if (await delProject(id)) toast(`“${p.name}” silindi`); });
}
// ---- hangi kliplerin başında isim çıksın ----
const named = (pid = E.pid) => projectItems(pid).filter((i) => clipOf(i) && (!isMedia(clipOf(i)) || manOf(i.card)));
const nameState = () => new Map(named().map((i) => [i.id, cardOf(S.projects.get(E.pid), i).on]));
function namesRow(p) {
  const its = named(p.id), n = its.filter((i) => cardOf(p, i).on).length; if (!its.length) return "";
  return `<button class="pick names" data-a="namesSheet"><span class="badge">${icon("text")}</span><span class="grow" style="min-width:0"><b>Klip başındaki isimler</b><br><span class="small dim">${n === its.length ? "Bütün kliplerde çıkıyor" : n ? `${n} klipte çıkıyor, ${its.length - n} klipte kapalı` : "Hiçbir klipte çıkmıyor"}</span></span>${icon("right")}</button>`;
}
/** def: sonradan eklenen klipler, on: klip -> açık mı, look: bütün kliplerin tasarımı (değişmediyse yok), spot: bütün isimlerin boyutu ve yeri, seed: kaydedilmemiş klip ayarı */
function setNames({ def, on, look = null, seed = {}, spot = spotOf(S.projects.get(E.pid).card) }) {
  const p = S.projects.get(E.pid), { tpl, secs, logo } = { ...cardOf(p), ...look }, card = { on: def, tpl, secs, logo, ...spotCard(spot) }, list = [], same = (a, b) => JSON.stringify(tidy(a || {})) === JSON.stringify(tidy(b || {}));
  if (!same(card, p.card)) list.push(["projects", p.id, { card }]);
  for (const x of items()) {
    const old = seed[x.id] || x.card || {}, own = isMedia(clipOf(x)) && !manOf(old), n = Object.fromEntries(Object.entries(old).filter(([k, v]) => (k === "name" || k === "sub" || k === "sid" ? v : k !== "on" && (own || !look))));
    const want = own ? (n.name || n.sub || "on" in old ? cardOf(p, x).on : def) : on.get(x.id) ?? def; // kendi medyanın başlığı bu ekrandan etkilenmez
    if (want !== def) n.on = want;
    if (!same(n, x.card)) list.push(["items", x.id, { card: Object.keys(n).length ? n : null }]);
  }
  return changeAll(list);
}
/** back: "Videoyu hazırla" penceresinden açıldıysa kapanınca oraya döner */
function namesSheet(seed = {}, back = null) {
  const its = named(), p = S.projects.get(E.pid), R4 = ratio(p.format); if (!its.length) return toast("Önce projeye klip ekle."); stop();
  const on = nameState(), first = cardOf(p), look = { tpl: first.tpl, secs: first.secs, logo: first.logo }; let def = first.on, styled = false, open = false, some = false, spot = spotOf(p.card), moved4 = false, last = null, still = 0, cell = "", drag = null; // some: "Bazılarında" seçildi. Kaydet'e basılana kadar yalnızca burada durur
  for (const [id, d] of Object.entries(seed)) if ("on" in d) on.set(id, d.on);
  const was = JSON.stringify([...on]), count = () => [...on.values()].filter(Boolean).length, mode = () => (count() === its.length ? "hep" : count() ? "sec" : "hic");
  sheet("Klip başındaki isimler", `<p class="dim">Yayıncının adı ve logosu, klibi başlarken böyle görünür. Hangi kliplerde çıksın?</p>
    <div class="tri" role="group" aria-label="Hangi kliplerde çıksın">${[["hep", "Hepsinde"], ["sec", "Bazılarında"], ["hic", "Hiçbirinde"]].map(([k, n]) => `<button data-m="${k}">${n}</button>`).join("")}</div>
    <canvas class="nview" width="${Math.round(R4 >= 1 ? 720 : 720 * R4)}" height="${Math.round(R4 >= 1 ? 720 / R4 : 720)}" style="--r:${R4}" aria-hidden="true"></canvas>
    <div class="stack" id="nspot"><p class="small dim" style="text-align:center">İsmi görüntünün üstünde tutup taşıyabilirsin.</p>
      <div class="nplace"><div class="cells" role="group" aria-label="İsmin yeri" style="--r:${R4}">${["üst", "orta", "alt"].map((a, y) => ["sol", "orta", "sağ"].map((b, x) => `<button type="button" data-c="${x / 2},${y / 2}" aria-label="${a} ${b}"></button>`).join("")).join("")}</div>
      <div class="grow" style="min-width:0"><div class="row"><b class="grow">Boyut</b><b class="num" id="nsz"></b></div><input type="range" class="vol" id="nsize" min="60" max="220" step="5" aria-label="İsimlerin boyutu"><button type="button" class="chip" id="nback">Eski haline getir</button></div></div>
      <label class="toggle" id="nkeep"><span><b>Yeni projelerim de böyle başlasın</b><br><small class="dim">Bu boyut, yer ve tasarım varsayılanın olur.</small></span><input type="checkbox" checked></label></div>
    <div id="nlist">${its.map((i) => { const c = clipOf(i), k = items().findIndex((x) => x.id === i.id); return `<label class="toggle nrow"><img class="mini" src="${esc(c.thumb)}" alt="" loading="lazy"><span style="min-width:0"><b class="cut" style="display:block">${k + 1}. ${esc(i.card?.name || nameOf(i))}</b><small class="dim cut" style="display:block">${esc(c.title)}</small></span><input type="checkbox" data-n="${i.id}" ${on.get(i.id) ? "checked" : ""}></label>`; }).join("")}</div>
    <p class="small dim" id="nnew"></p>
    <div id="nlook"><button class="btn wide" id="nopen">${icon("edit")} Tasarımı değiştir</button><div class="stack hide" id="nbody"><div class="tpls dense">${TEMPLATES.map(([k, n]) => `<button data-tpl="${k}"><canvas width="320" height="180"></canvas>${n}</button>`).join("")}</div>
      <div><b>Ne kadar kalsın?</b><div class="chips flow" style="margin-top:8px">${SECS.map(([v, n]) => `<button class="chip" data-secs="${v}">${n}</button>`).join("")}</div></div><label class="toggle"><span>Kanal logosunu göster</span><input type="checkbox" id="nlogo"></label></div></div>
    <div class="two stick"><button class="btn" data-close>Vazgeç</button><button class="btn main" id="nok">Kaydet</button></div>`, { closed: back && (() => setTimeout(() => { if (E.pid === p.id && location.hash.includes(p.id) && !sheetOpen()) back(); })) });
  const box = $("#sheet .sh"), view = $(".nview", box), pic = new Image(); let shown = null;
  const sample = () => its.find((i) => on.get(i.id)) || its[0];
  const sync = () => {
    const m = some ? "sec" : mode(); box.querySelectorAll("[data-m]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.m === m)); box.querySelectorAll("[data-n]").forEach((x) => (x.checked = on.get(x.dataset.n)));
    $("#nnew").textContent = `Sonradan eklediğin kliplerde isim ${def ? "çıkar" : "çıkmaz"}.`; $("#nlook").classList.toggle("hide", !count()); $("#nspot").classList.toggle("hide", !count()); $("#nkeep").classList.toggle("hide", !styled && !moved4);
    $("#nsize").value = Math.round(spot.size * 100); $("#nsz").textContent = "%" + Math.round(spot.size * 100); $("#nback").classList.toggle("hide", spot.size === 1 && spot.x === null); $("#nbody").classList.toggle("hide", !open); $("#nopen").classList.toggle("hide", open);
    box.querySelectorAll("[data-tpl]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.tpl === look.tpl)); box.querySelectorAll("[data-secs]").forEach((b) => b.setAttribute("aria-pressed", +b.dataset.secs === look.secs)); $("#nlogo").checked = look.logo;
    const i = sample(); if (shown !== i.id) { shown = i.id; pic.src = clipOf(i).thumb || ""; }
  };
  const t0 = performance.now(), calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const paint = (cv, k, t, zoom) => { const g = cv.getContext("2d"), w = cv.width, h = cv.height; g.fillStyle = "#4a2538"; g.fillRect(0, 0, w, h); if (pic.naturalWidth) { const z = Math.max(w / pic.naturalWidth, h / pic.naturalHeight), a = pic.naturalWidth * z, b = pic.naturalHeight * z; g.drawImage(pic, (w - a) / 2, (h - b) / 2, a, b); } if (!k) return; g.save(); if (zoom > 1 && k.tpl !== "perde") { g.translate(0, h); g.scale(zoom, zoom); g.translate(0, -h); } const at = drawCard(g, w, h, k, t, 2.8); g.restore(); return at; };
  const loop = (now) => {
    if (!box.isConnected) return;
    const i = sample(), t = calm ? 1 : ((now - t0) / 1000) % 3.2, own = seed[i.id] || i.card || {}, k = { ...ready4({ ...cardOf(p, { card: own }), ...(styled ? look : {}) }, i), secs: 2.8 };
    last = paint(view, count() ? { ...k, size: 1, x: null, ...spotCard(spot) } : null, drag || now < still ? 1 : t, 1) || last; // ayarlarken isim ekranda dursun
    const near = last ? [last.fx, last.fy].map((v) => Math.round(v * 2) / 2).filter((v, n) => Math.abs(v - [last.fx, last.fy][n]) < 0.04).join(",") : ""; if (near !== cell) { cell = near; box.querySelectorAll("[data-c]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.c === cell)); }
    if (open) box.querySelectorAll("[data-tpl]").forEach((b) => paint(b.firstElementChild, { ...k, ...look, size: 1, x: null, secs: 2.8, tpl: b.dataset.tpl }, t, 1.7));
    requestAnimationFrame(loop);
  };
  sync(); requestAnimationFrame(loop);
  const every = (v) => { def = v; for (const i of its) on.set(i.id, v); };
  const setSpot = (v) => { spot = { ...spot, ...v }; moved4 = true; still = performance.now() + 2500; sync(); };
  // İsmin üstünden tutulunca taşınır; başka yerden dokununca sayfa eskisi gibi kayar.
  const spotAt = (e) => { const r = view.getBoundingClientRect(), z = view.width / r.width; return { x: (e.clientX - r.left) * z, y: (e.clientY - r.top) * z, pad: 22 * z }; };
  const over4 = (e) => { const q = spotAt(e); return !!last && count() > 0 && q.x > last.x - q.pad && q.x < last.x + last.w + q.pad && q.y > last.y - q.pad && q.y < last.y + last.h + q.pad; };
  view.addEventListener("touchstart", (e) => { if (over4(e.touches[0])) e.preventDefault(); }, { passive: false });
  view.addEventListener("pointerdown", (e) => { if (drag || !over4(e)) return; e.preventDefault(); const q = spotAt(e); drag = { id: e.pointerId, x: q.x, y: q.y, fx: last.fx, fy: last.fy }; view.setPointerCapture(e.pointerId); });
  view.addEventListener("pointermove", (e) => {
    if (e.pointerId !== drag?.id) { view.style.cursor = over4(e) ? "grab" : ""; return; }
    const q = spotAt(e), snap = (f, d, room) => { const v = Math.min(1, Math.max(0, room ? f + d / room : f)), to = Math.round(v * 2) / 2; return Math.abs(v - to) < 0.025 ? to : Math.round(v * 1000) / 1000; }; // kenara ve ortaya yakınsa oraya oturur
    if (Math.hypot(q.x - drag.x, q.y - drag.y) > 3 || drag.go) { drag.go = true; setSpot({ x: snap(drag.fx, q.x - drag.x, last.rx), y: snap(drag.fy, q.y - drag.y, last.ry) }); }
  });
  for (const ev of ["pointerup", "pointercancel"]) view.addEventListener(ev, (e) => { if (e.pointerId === drag?.id) drag = null; });
  $("#nsize").oninput = (e) => setSpot({ size: +e.target.value / 100 }); $("#nback").onclick = () => setSpot({ size: 1, x: null, y: null });
  box.addEventListener("click", (e) => {
    const m = e.target.closest("[data-m]")?.dataset.m, a = e.target.closest("[data-tpl]"), b = e.target.closest("[data-secs]"), at = e.target.closest("[data-c]");
    if (at) { const [x, y] = at.dataset.c.split(",").map(Number); return setSpot({ x, y }); }
    if (m === "sec") { some = true; sync(); if (mode() !== "sec") toast("Aşağıdaki listeden istediğin klipleri aç ya da kapat."); $("#nlist").scrollIntoView({ block: "nearest", behavior: calm ? "auto" : "smooth" }); return; }
    if (m) { some = false; every(m === "hep"); } else if (a) { look.tpl = a.dataset.tpl; styled = true; } else if (b) { look.secs = +b.dataset.secs; styled = true; } else if (e.target.closest("#nopen")) open = true; else return;
    sync();
  });
  box.addEventListener("change", (e) => { const id = e.target.dataset.n; if (id) on.set(id, e.target.checked); else if (e.target.id === "nlogo") { look.logo = e.target.checked; styled = true; } else return; sync(); });
  $("#nok").onclick = async () => {
    const m = mode(), moved = JSON.stringify([...on]) !== was || def !== first.on; setNames({ def, on, look: styled ? look : null, seed, spot });
    if ((styled || moved4) && $("#nkeep input").checked) saveNameHabit({ tpl: look.tpl, secs: look.secs, logo: look.logo, ...spotCard(spot) });
    if (moved4 && !moved) { note(E.pid, "klip başındaki isimlerin boyutunu ve yerini ayarladı"); toast("Bütün isimler böyle çıkacak"); }
    else if (moved || styled) { note(E.pid, !moved ? "klip başındaki isimlerin tasarımını değiştirdi" : m === "hep" ? "isimleri bütün kliplerde açtı" : m === "hic" ? "isimleri bütün kliplerde kapattı" : `isimleri ${count()} klipte açık bıraktı`); toast(m === "hep" ? "İsimler bütün kliplerde çıkacak" : m === "hic" ? "İsimler hiçbir klipte çıkmayacak" : `İsimler ${count()} klipte çıkacak`); }
    await closeSheet();
  };
}
// ---- iki klip arasındaki geçiş ----
function joinSheet(id) {
  const pid = E.pid, every = all(), k = every.findIndex((i) => i.id === id), A = every[k - 1], B = every[k], proj = () => S.projects.get(pid); if (!A) return;
  const was = joinOf(proj(), every, k), many = every.length > 2; let pick = was?.k || null, s = was?.s || 0.8, whole = false; // Kaydet'e basılana kadar yalnızca burada durur
  stop();
  sheet("Geçiş", `<div class="tpls dense">${[["", "Geçiş yok"], ...JOINS].map(([v, n]) => `<button data-j="${v}"><canvas width="320" height="180"></canvas>${n}</button>`).join("")}</div>
    <div class="stick stack" style="gap:6px"><div id="jlen"><div class="row"><b class="grow">Geçiş süresi</b><b class="num" id="jsec"></b></div><input type="range" class="vol" id="jr" min="0.2" max="3" step="0.1" aria-label="Geçiş süresi"><p class="small dim" id="jshort"></p></div>
    ${many ? `<label class="toggle"><span>Bütün aralara uygula</span><input type="checkbox" id="jall"></label>` : ""}<div class="two"><button class="btn" data-close>Vazgeç</button><button class="btn main" id="jok">Kaydet</button></div></div>`);
  const box = $("#sheet .sh"), r = $("#jr"), T = (n) => joinTimes({ k: n, s }, span(A), span(B)); r.value = s;
  const sync = () => {
    box.querySelectorAll("[data-j]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.j === (pick || ""))); $("#jlen").classList.toggle("hide", !pick); $("#jsec").textContent = secs(s);
    const { out, in: come } = T(pick), real = out + come; $("#jshort").textContent = pick && real < s - 0.05 ? `Klipler kısa olduğu için burada ${secs(real)} sürer.` : "";
  };
  sync();
  // Örnekler bu iki klibin kapaklarıyla, seçilen sürede oynar.
  const pics = [A, B].map((i) => { const cv = document.createElement("canvas"), g = cv.getContext("2d"), im = new Image(); cv.width = 320; cv.height = 180; g.fillStyle = hue(clipOf(i)); g.fillRect(0, 0, 320, 180); im.onload = () => { const f = Math.max(320 / im.naturalWidth, 180 / im.naturalHeight), w = im.naturalWidth * f, h = im.naturalHeight * f; g.drawImage(im, (320 - w) / 2, (180 - h) / 2, w, h); }; im.src = clipOf(i).thumb || ""; return cv; });
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches, t0 = performance.now();
  const loop = (ms) => {
    if (!box.isConnected) return;
    const long = s + 1.4, t = (calm ? s * 0.4 : ((ms - t0) / 1000) % long - 0.7), seen = $("#sheet").getBoundingClientRect();
    box.querySelectorAll("[data-j]").forEach((b) => {
      const cv = b.firstElementChild, at = cv.getBoundingClientRect(); if (at.bottom < seen.top || at.top > seen.bottom) return;
      const g = cv.getContext("2d"), n = b.dataset.j, { out } = joinTimes({ k: n, s }, 99, 99), come = s - out;
      if (!n || t <= 0 || t >= s) return g.drawImage(pics[t < (n ? 0.001 : s / 2) ? 0 : 1], 0, 0);
      if (t < out) drawJoin(g, 320, 180, n, true, t / out, pics[0], pics[0]); else drawJoin(g, 320, 180, n, false, (t - out) / come, pics[1], pics[0]);
    });
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  box.addEventListener("click", (e) => { const b = e.target.closest("[data-j]"); if (b) { pick = b.dataset.j || null; sync(); } });
  r.oninput = () => { s = +r.value; sync(); }; if (many) $("#jall").onchange = (e) => { whole = e.target.checked; };
  $("#jok").onclick = async () => {
    const t = pick && { k: pick, s }, same = (pick || "") === (was?.k || "") && (!pick || s === was.s);
    if (same && !whole) return closeSheet();
    if (whole) { patch("projects", pid, { trans: t ? { all: t } : null }); for (const i of projectItems(pid)) if (i.trans) patch("items", i.id, { trans: null }); }
    else { const v = t || (proj().trans?.all ? { k: "yok" } : null); if (B.end) { const { outro, ...rest } = proj().trans || {}, next = v ? { ...rest, outro: v } : rest; patch("projects", pid, { trans: Object.keys(next).length ? next : null }); } else patch("items", id, { trans: v }); }
    note(pid, t ? `${whole ? "bütün aralara" : "klipler arasına"} “${joinName(t)}” geçişi koydu` : whole ? "bütün geçişleri kaldırdı" : "bir geçişi kaldırdı");
    unlock(); await closeSheet();
    if (t && E.pid === pid) { const at = total(all().slice(0, k)); playFrom(Math.max(0, at - 1.5), at + s + 1); } // sonucu hemen göster
  };
}
// ---- kendi medyan ----
async function mediaSheet() {
  const pid = E.pid; stop();
  sheet("Kendi medyanı ekle", `<label class="btn main wide" id="mpick">${icon("plus")} Video veya görsel seç<input type="file" id="mfile" accept="image/*,video/*" multiple class="ghostfile"></label><p class="small dim" id="mhint">Video istediğin uzunlukta olabilir, seçince istersen yalnızca bir bölümünü alırsın. Uzun video çok yer kaplamasın diye biraz küçültülür. Eklediklerini ekip de görür ve kullanabilir.</p><div id="mroom"></div><div id="mcut"></div><div id="mjob"></div><div id="mlib" class="stack"></div>`, { closed: () => quit() });
  const input = $("#mfile"), job = $("#mjob"), lib = $("#mlib"), cut = $("#mcut"), rest = ["#mpick", "#mhint", "#mroom", "#mlib"].map((q) => $(q));
  let room = null, off = null;
  const bar = () => { const el = $("#mroom"); if (el && room) el.innerHTML = room.on ? `<div class="row small dim"><span class="grow">Drive'daki ortak alan</span><span class="num">${mb(room.used)} / ${mb(room.cap)}</span></div><div class="prog"><i style="--p:${Math.min(1, room.used / room.cap).toFixed(3)}"></i></div>` : `<p class="note warn">Google Drive henüz bağlanmadı. Bağlanınca buradan medya ekleyebilirsin.</p>`; };
  const refresh = async () => {
    backend.drive("status").then((d) => { room = d; bar(); }).catch(() => {});
    const rows = (await backend.list("clips", [["kind", "in", ["video", "image"]]])).sort((a, b) => b.created - a.created).filter((c) => ![...S.ends.values()].some((e) => e.clip_id === c.id)); // ortak intro ve outro buradan silinmesin
    rows.forEach((c) => S.clips.set(c.id, c));
    if (!lib.isConnected) return;
    lib.innerHTML = rows.length ? `<h2>Daha önce eklenenler</h2><div class="lib">${rows.map((c) => `<div><button data-use="${c.id}" aria-label="${esc(c.title)} ekle"><img src="${esc(c.thumb)}" alt=""><span class="tag">${c.kind === "image" ? "Görsel" : time(c.duration)}</span></button><div class="row"><span class="small cut grow">${esc(c.title)}</span><button class="ico" data-kill="${c.id}" aria-label="${esc(c.title)} sil">${icon("trash")}</button></div></div>`).join("")}</div>` : "";
  };
  refresh().catch(oops);
  // Video seçilince önce hangi bölümünün ekleneceği sorulur; birden çok dosyada her biri listeden ayrıca kırpılabilir.
  const front = (on) => rest.forEach((el) => el.classList.toggle("hide", !on));
  function quit() { off?.(); off = null; }
  const home = () => { quit(); cut.innerHTML = job.innerHTML = ""; cut.onclick = null; input.value = ""; front(true); };
  const long = (r) => (r ? `${time(r.from)} – ${time(r.to)}` : "Tamamı eklenecek");
  const single = (x) => { quit(); off = cutter(cut, x.f, { was: x.r, back: home, ok: (r) => { x.r = r; quit(); send([x]); } }); cut.scrollIntoView({ block: "nearest" }); };
  const many = (list) => {
    quit();
    cut.innerHTML = `<div class="stack"><h3>${list.length} dosya seçildi</h3><p class="small dim">Bir bölümünü almak istediğin videoya dokun.</p>${list.map((x, n) => (isFilm(x.f) ? `<button type="button" class="pick" data-n="${n}">${icon("film")}<span class="grow" style="min-width:0"><b class="cut" style="display:block">${esc(x.f.name)}</b><span class="small dim">${long(x.r)}</span></span>${icon("cut")}</button>` : `<div class="pick" style="padding-left:14px;background:var(--card)">${icon("pic")}<span class="grow" style="min-width:0"><b class="cut" style="display:block">${esc(x.f.name)}</b><span class="small dim">Görsel</span></span></div>`)).join("")}<div class="two stick"><button type="button" class="btn" data-back>Vazgeç</button><button type="button" class="btn main" data-all>Hepsini ekle</button></div></div>`;
    cut.onclick = (e) => {
      const n = e.target.closest("[data-n]")?.dataset.n;
      if (n) { const x = list[n]; cut.onclick = null; off = cutter(cut, x.f, { was: x.r, verb: "al", back: () => many(list), ok: (r) => { x.r = r; many(list); } }); $("#sheet").scrollTop = 0; }
      else if (e.target.closest("[data-back]")) home(); else if (e.target.closest("[data-all]")) { cut.innerHTML = ""; cut.onclick = null; send(list); }
    };
  };
  input.onchange = () => {
    const list = [...input.files].map((f) => ({ f, r: null })); if (!list.length) return;
    front(false);
    if (!list.some((x) => isFilm(x.f))) send(list); else if (list.length === 1) single(list[0]); else many(list);
  };
  async function send(list) {
    const ids = [], say = (text, p) => { if (job.isConnected) job.innerHTML = `<p style="margin-bottom:8px"><b>${esc(text)}</b><br><span class="small dim">Bitene kadar bu ekranı açık tut.</span></p><div class="prog"><i style="--p:${p}"></i></div>`; };
    for (const [n, { f, r }] of list.entries()) {
      const at = list.length > 1 ? `${n + 1}/${list.length} ` : "";
      try {
        const word = at + "Hazırlanıp yükleniyor", id = "m-" + uid(); say(word, 0);
        const row = await addMedia(f, { id, title: f.name.replace(/\.[^.]+$/, "").slice(0, 80) || "Medya", creator: S.people.get(S.me)?.name || null, ...r }, (p) => say(`${word}, %${Math.round(p * 100)}`, p * 0.98));
        S.clips.set(id, row); ids.push(id);
      } catch (e) { oops(e); }
    }
    if (ids.length && (await addClips(pid, ids)) && job.isConnected) { await closeSheet(); show(all().findIndex((i) => i.id === items().at(-ids.length)?.id), { play: false }); toast(ids.length > 1 ? `${ids.length} medya sona eklendi` : "Sona eklendi. Tutup istediğin yere taşı."); }
    else if (job.isConnected) { job.innerHTML = ""; if (list.length === 1 && isFilm(list[0].f) && !ids.length) single(list[0]); else home(); } // olmazsa seçilen bölüm kaybolmasın
  }
  lib.onclick = async (e) => {
    const u = e.target.closest("[data-use]"), k = e.target.closest("[data-kill]");
    if (u) { if (await addClips(pid, [u.dataset.use])) { await closeSheet(); toast("Sona eklendi"); } }
    if (k) killMedia(S.clips.get(k.dataset.kill), "Medya");
  };
}
// Yalnızca bu projenin introsunu ya da outrosunu değiştirir; Kaydet'e basılana kadar hiçbir şey yazılmaz.
async function endSheet(which) {
  const pid = E.pid, was = S.projects.get(pid)[which] || null, shared = S.clips.get(S.ends.get(which)?.clip_id); let pick = was, file = null, rows = [];
  stop();
  sheet(ENDS[which] + " değiştir", `<p class="small dim">Yalnızca bu projede değişir, diğer projeler aynı kalır.</p><div id="elist" class="stack" style="gap:12px"></div><label class="btn wide" id="mpick">${icon("plus")} Cihazdan video veya görsel seç<input type="file" id="mfile" accept="image/*,video/*" class="ghostfile"></label><div id="mjob"></div><div class="two stick"><button class="btn" data-close>Vazgeç</button><button class="btn main" id="eok">Kaydet</button></div>`);
  const list = $("#elist"), ok = $("#eok"), job = $("#mjob"), mark = `<span class="mark">${icon("check")}</span>`;
  const line = (attr, on, c, name, sub) => `<button class="pick" ${attr} aria-pressed="${on}">${c ? `<img class="mini" src="${esc(c.thumb)}" alt="">` : icon("film")}<span class="grow" style="min-width:0"><b>${name}</b><br><span class="small dim cut" style="display:block">${sub}</span></span>${mark}</button>`;
  const show4 = () => {
    list.innerHTML = line("data-shared", !file && !pick, shared, "Ortak " + which, shared ? "Yönetim panelinde seçilen, " + time(shared.kind === "image" ? 5 : shared.duration) : "Yönetim panelinde henüz seçilmedi")
      + (file ? line("data-file", true, null, esc(file.name), "Kaydedince yüklenir") : "")
      + (rows.length ? `<h3>Daha önce eklenenler</h3><div class="lib">${rows.map((c) => `<div><button data-use="${c.id}" aria-pressed="${!file && pick === c.id}" aria-label="${esc(c.title)}"><img src="${esc(c.thumb)}" alt=""><span class="tag">${c.kind === "image" ? "Görsel" : time(c.duration)}</span></button><span class="small cut" style="display:block;margin-top:12px">${esc(c.title)}</span></div>`).join("")}</div>` : "");
  };
  show4();
  backend.list("clips", [["kind", "in", ["video", "image"]]]).then((r) => { r.forEach((c) => S.clips.set(c.id, c)); const common = [...S.ends.values()].map((e) => e.clip_id); rows = r.filter((c) => c.id === was || !common.includes(c.id)).sort((a, b) => b.created - a.created); if (list.isConnected && !ok.disabled) show4(); }).catch(oops);
  list.onclick = (e) => { const u = e.target.closest("[data-use]"); if (ok.disabled) return; if (u) { file = null; pick = u.dataset.use; } else if (e.target.closest("[data-shared]")) { file = null; pick = null; } else return; show4(); };
  $("#mfile").onchange = (e) => { if (e.target.files[0]) { file = e.target.files[0]; show4(); } e.target.value = ""; };
  ok.onclick = async () => {
    if (!file && pick === was) return closeSheet();
    ok.disabled = true; $("#mpick").classList.add("hide");
    try {
      if (file) {
        const say = (p) => { if (job.isConnected) job.innerHTML = `<p style="margin-bottom:8px"><b>Hazırlanıp yükleniyor, %${Math.round(p * 100)}</b><br><span class="small dim">Bitene kadar bu ekranı açık tut.</span></p><div class="prog"><i style="--p:${p * 0.98}"></i></div>`; };
        say(0);
        const c = await addMedia(file, { id: "m-" + uid(), title: file.name.replace(/\.[^.]+$/, "").slice(0, 80) || ENDS[which], creator: S.people.get(S.me)?.name || null }, say);
        S.clips.set(c.id, c); pick = c.id;
      }
      await patch("projects", pid, { [which]: pick });
      note(pid, `${which === "intro" ? "introyu" : "outroyu"} değiştirdi`);
      if (ok.isConnected) await closeSheet();
      toast(`${ENDS[which]} bu projede değişti`);
      if (E.pid === pid) show(all().findIndex((i) => i.id === which), { play: false });
    } catch (e) { oops(e); if (ok.isConnected) { ok.disabled = false; job.innerHTML = ""; $("#mpick").classList.remove("hide"); } }
  };
}
const setTrim = (f, v) => {
  const i = cur(), c = clipOf(i); v = Math.round(Math.min(c.duration, Math.max(0, v)) * 10) / 10;
  v = f === "start_s" ? Math.min(v, i.end_s - 0.5) : Math.max(v, i.start_s + 0.5);
  change("items", i.id, { [f]: Math.min(c.duration, Math.max(0, v)) }, 300);
  stop(); if (own4(i)) E.t = 0; vid().currentTime = v;
};
// Sıradakiyle arasına girecek parçanın sırası
const after = (i) => { const its = items(), nx = its[its.findIndex((x) => x.id === i.id) + 1]?.pos; return nx === undefined ? i.pos + 1 : (i.pos + nx) / 2; };
export const actions = {
  undo: () => { const u = U.pop(); stop(); if (!u) return; for (const [t, id] of u.made || []) if (S[t].has(id)) del(t, id); for (const [t, r] of u.gone || []) if (!S[t].has(r.id)) add(t, r); for (const [t, id, old] of u) if (S[t].has(id)) patch(t, id, old); render(); toast("Son değişiklik geri alındı"); },
  shape: () => { E.shape = !E.shape; render(); },
  format: (d) => { E.shape = false; if (S.projects.get(E.pid).format !== d.f) { change("projects", E.pid, { format: d.f }); note(E.pid, `ekran biçimini ${d.f} yaptı`); } render(); },
  tool: (d) => { E.tool = d.n; stop(); },
  mute: () => { const i = cur(); change("items", i.id, { volume: i.volume ? 0 : 1 }); vid().muted = !!i.volume; vid().volume = 1; },
  speed: (d) => { stop(); setFx({ sp: +d.v }); },
  reverse: () => { stop(); setFx({ rv: !cur().fx?.rv }); E.t = 0; toast(cur().fx?.rv ? "Klip tersten oynayacak. Önizleme takılabilir, video akıcı çıkar." : "Klip yeniden düz oynuyor"); actions.replay(); },
  place: (d) => { const f = fill(cur()), z = d.v === "doldur" ? f.z : 1, gap = Math.max(0, 1 - f.high * z) / 2; setFx({ z, x: 0, y: d.v === "ust" ? -gap : d.v === "alt" ? gap : 0 }); },
  mirror: () => setFx({ mi: !cur().fx?.mi }), ground: (d) => setFx({ bg: d.v }),
  look: (d) => setFx({ co: d.v }),
  toolReset: () => setFx(Object.fromEntries(KEYS[E.tool].map((k) => [k, null]))),
  toolAll: () => { const f = cur().fx || {}, keys = KEYS[E.tool]; changeAll(items().filter((i) => i.id !== E.sel).map((i) => ["items", i.id, { fx: cleanFx({ ...i.fx, ...Object.fromEntries(keys.map((k) => [k, f[k] ?? null])) }) }])); note(E.pid, `bütün kliplerin ${E.tool === "yer" ? "yerleşimini" : "rengini"} aynı yaptı`); toast("Bütün kliplere uygulandı"); },
  freeze: async () => {
    const i = cur(), c = clipOf(i), t = Math.min(c.duration - 0.05, Math.max(0, vid().currentTime)), all4 = S.projects.get(E.pid).trans?.all, none = all4 ? { k: "yok" } : null, rv = i.fx?.rv; stop();
    const lo = t < i.start_s + 0.5, hi = t > i.end_s - 0.5, first = rv ? hi : lo, last = rv ? lo : hi, { sp, rv: _, ...look } = i.fx || {}, from = Math.max(0, Math.min(t, c.duration - 0.5)), its = items(), k = its.findIndex((x) => x.id === i.id), before = its[k - 1]?.pos;
    const ice = { ...i, id: uid(), start_s: from, end_s: from + 0.4, volume: 1, zoom: false, note: "", card: { ...i.card, on: false }, fx: { ...look, fz: 2, ft: t }, trans: first ? i.trans : none, added_by: S.me }, newer = [ice.id];
    if (first) { ice.pos = before === undefined ? i.pos - 1 : (before + i.pos) / 2; if (!(await add("items", ice))) return; patch("items", i.id, { trans: none }); }
    else if (last) { ice.pos = after(i); if (!(await add("items", ice))) return; }
    else { const nx = after(i), rest = { ...i, id: uid(), ...(rv ? { end_s: t } : { start_s: t }), card: { ...i.card, on: false }, trans: none, pos: nx, added_by: S.me }; ice.pos = (i.pos + nx) / 2; newer.push(rest.id); if (!(await add("items", rest)) || !(await add("items", ice))) return; patch("items", i.id, rv ? { start_s: t } : { end_s: t }); }
    step([i], newer); note(E.pid, `“${c.title}” klibinde bir kareyi dondurdu`); E.sel = ice.id; E.tool = "kes"; E.solo = true; show(all().findIndex((x) => x.id === ice.id), { play: false }); toast("Kare donduruldu. Ne kadar kalacağını aşağıdan ayarla."); setTimeout(toPart, 50, "#eitems .item.sel");
  },
  cardSheet: () => cardSheet(), whoSheet: () => whoSheet(), namesSheet: () => namesSheet(), joinSheet: (d) => joinSheet(d.id),
  moreTools: () => { E.more = !E.more; render(); }, endSheet: (d) => endSheet(d.n), endSound: (d) => endSoundSheet(d.n), addSound: () => soundSheet(),
  sound: (d) => { stop(); E.sel = null; E.lay = null; E.snd = E.snd === d.id ? null : d.id; render(); if (E.snd) setTimeout(toPart, 50, "#esound"); },
  soundAt: (d) => soundMove(mixOf(E.pid).find((m) => m.id === E.snd).at + +d.n), soundHere: () => soundMove(head(), 0),
  soundHear: () => { const m = mixOf(E.pid).find((x) => x.id === E.snd); if (E.playing) stop(); else playFrom(m.at); },
  soundTrim: (d) => { const s = snd(); change("sounds", s.id, { [d.f]: Math.round(cutTo(s, d.f, s[d.f] + +d.n) * 100) / 100 }, 250); },
  soundDrop: () => { const s = snd(), t = S.clips.get(s.clip_id)?.title; del("sounds", s.id); step([], [], [["sounds", s]]); note(E.pid, `“${t}” sesini çıkardı`); toast("Ses çıkarıldı", "Geri al", () => { if (!S.sounds.has(s.id)) add("sounds", s); }); },
  select: (d) => { const its = all(), k = its.findIndex((i) => i.id === d.id); if (k < 0) return; E.snd = null; E.lay = null; E.sel = its[k].end || E.sel === d.id ? null : d.id; E.solo = !!E.sel; stop(); show(k, { play: false }); if (E.sel) setTimeout(toPart, 50, "#eitems .item.sel"); },
  big: () => enlarge(), small: () => unbig(),
  playAll: () => { if (E.big) return bigPlay(); if (E.playing) return stop(); if (!all().length) return; const its = all(), k = Math.max(0, its.findIndex((i) => i.id === (E.sel || E.want))), i = its[k], t = local(i), same = clipOf(i)?.kind === "image" || E.src === clipOf(i)?.playback; E.solo = !!E.sel; unlock(); began(); show(k, { play: true, at: same && E.want === i?.id && t > 0 && t < span(i) - 0.2 ? t : null }); },
  nudge: (d) => setTrim(d.f, cur()[d.f] + +d.n), here: (d) => setTrim(d.f, vid().currentTime),
  full: () => { change("items", E.sel, { start_s: 0, end_s: clipOf(cur()).duration }); },
  split: async () => {
    const i = cur(), t = Math.round(vid().currentTime * 10) / 10, nx = after(i), rv = i.fx?.rv, id = uid();
    if (t < i.start_s + 0.5 || t > i.end_s - 0.5) return toast("Önce oynatıp bölmek istediğin yerde duraklat.");
    if (await add("items", { ...i, id, ...(rv ? { end_s: t } : { start_s: t }), card: { ...i.card, on: false }, trans: S.projects.get(E.pid).trans?.all ? { k: "yok" } : null, pos: nx, added_by: S.me })) { patch("items", i.id, rv ? { start_s: t } : { end_s: t }); step([i], [id]); note(E.pid, `“${clipOf(i).title}” klibini ikiye böldü`); }
  },
  twin: async () => { const i = cur(), id = uid(); if (!(await add("items", { ...i, id, pos: after(i), added_by: S.me }))) return; step([], [id]); toast("Kopyalandı"); },
  move: (d) => { const k = items().findIndex((i) => i.id === E.sel); moveTo(E.sel, k + +d.n); },
  drop: () => { const i = cur(), t = clipOf(i)?.title; del("items", i.id); step([], [], [i]); note(E.pid, `“${t}” klibini çıkardı`); toast("Klip çıkarıldı", "Geri al", () => { if (!S.items.has(i.id)) add("items", i); }); },
  stay: (d) => { const i = cur(); change("items", i.id, { end_s: Math.min(60, Math.max(1, i.end_s + +d.n)) }, 300); },
  replay: () => { const k = all().findIndex((i) => i.id === E.sel); if (k < 0) return; E.solo = true; unlock(); began(); show(k, { play: true }); },
  addMedia: () => mediaSheet(),
  addLink: () => {
    const pid = E.pid; stop();
    linkSheet({ pid, done: async (c, open) => { if ((await addClips(pid, [c.id])) && open && E.pid === pid) { show(all().findIndex((i) => i.id === items().at(-1)?.id), { play: false }); toast("Sona eklendi. Tutup istediğin yere taşı."); } } });
  },
  days: () => { store.set("days", !days()); render(); },
  goClip: (d) => { const k = all().findIndex((i) => i.id === d.id); if (k < 0) return; E.solo = false; E.until = 0; show(k); },
  projectMenu: () => {
    const p = S.projects.get(E.pid);
    sheet(p.name, `<button class="btn wide" id="pc">${icon("copy")} Projenin kopyasını çıkar</button><button class="btn bad wide" id="pd">${icon("trash")} Projeyi sil</button>`);
    $("#pc").onclick = async () => { const its = projectItems(p.id); await closeSheet(); const heard = vals("sounds").filter((s) => s.project_id === p.id), tops = vals("layers").filter((l) => l.project_id === p.id), q = await newProject(p.name + " kopya"); if (!q) return; if (its.length) await backend.insert("items", its.map((i) => ({ ...i, id: uid(), project_id: q.id }))); patch("projects", q.id, { format: p.format, card: p.card, fade: p.fade, level: p.level, intro: p.intro || null, outro: p.outro || null, intro_ses: p.intro_ses || null, outro_ses: p.outro_ses || null, ses: p.ses || null, trans: p.trans || null }); if (heard.length) await backend.insert("sounds", heard.map((s) => ({ ...s, id: uid(), project_id: q.id }))); if (tops.length) await backend.insert("layers", tops.map((l) => ({ ...l, id: uid(), project_id: q.id }))); location.hash = "#/proje/" + q.id; };
    $("#pd").onclick = () => askDrop(p.id);
  },
  makeSheet: (d) => {
    const p = () => S.projects.get(E.pid); if (!items().length) return toast("Önce projeye klip ekle."); if (J.pid) return toast("Şu an bir video hazırlanıyor.");
    const pc = queue.helper(), able = canMake(); if (!able && !pc) return toast("Bu tarayıcı video hazırlayamıyor. Güncel Chrome veya Safari ile dene.");
    const every = all().filter((i) => i.end);
    let q = d?.kept?.q || store.get("quality", matchMedia("(pointer: coarse)").matches ? "hizli" : "iyi");
    const x = d?.kept?.x || { format: p().format, level: p().level, fade: p().fade }, keep = () => { store.set("quality", q); return patch("projects", E.pid, { ...x }); }; // düğmeye basılana kadar kaydedilmez
    const go = () => { $("#mk").innerHTML = `<div><b>Biçim</b><div class="chips flow" style="margin-top:8px">${FORMATS.map(([v]) => `<button class="chip" data-f="${v}" aria-pressed="${x.format === v}"><i class="shape" style="--r:${ratio(v)}"></i> ${v}</button>`).join("")}</div></div><div><b>Kalite</b><div class="chips flow" style="margin-top:8px">${Object.entries(QUALITIES).map(([k, v]) => `<button class="chip" data-q="${k}" aria-pressed="${q === k}">${v.name} <span class="n">${v.hint}</span></button>`).join("")}</div></div>
      <div>${[["level", "Klip seslerini dengele", "Kısık ve bağıran klipleri yakın seviyeye getirir."], ["fade", "Yumuşak kararma", "Geçiş koyulmayan yerlerde klipler kısa süre kararır."]].map(([k, n, h]) => `<label class="toggle"><span>${n}${h ? `<br><small class="dim">${h}</small>` : ""}</span><input type="checkbox" data-t="${k}" ${x[k] ? "checked" : ""}></label>`).join("")}</div>
      <p class="small dim">${items().length} klip${every.length ? " (" + every.map((i) => i.id).join(" ve ") + " ile)" : ""}, ${time(total(all()))}. Yaklaşık ${mb((total(all()) * QUALITIES[q].bitrate) / 8)}. ${pc ? "Bilgisayara gönderirsen uygulamadan çıkabilirsin, video orada hazırlanıp Drive'a kaydedilir." : "Video bu cihazda hazırlanır, sonra kendiliğinden Drive'a kaydedilir. Uygulamadan çıkarsan durur, dönünce kaldığı yerden sürer."}</p><div class="stick stack" style="gap:8px">${pc ? `<button class="btn main wide" data-send>Bilgisayara gönder</button>` : ""}<div class="two"><button class="btn" data-keep>Yalnızca kaydet</button>${able ? `<button class="btn ${pc ? "" : "main"}" data-go>${pc ? "Burada hazırla" : "Hazırla"}</button>` : ""}</div></div>`; };
    sheet("Videoyu hazırla", `<button class="btn wide" id="mwatch">${icon("full")} Önce tam ekranda izle</button>${namesRow(p())}<div class="stack" id="mk"></div>`); go();
    $("#sheet .names")?.addEventListener("click", (e) => { e.stopPropagation(); namesSheet({}, () => actions.makeSheet({ kept: { x, q } })); }); // seçilen biçim ve kalite dönünce dursun
    $("#mwatch").onclick = async () => { unlock(); await closeSheet(); enlarge(0); };
    $("#mk").onclick = async (e) => { const f = e.target.closest("[data-f]"), k = e.target.closest("[data-q]"); if (f) x.format = f.dataset.f; else if (k) q = k.dataset.q; else if (e.target.closest("[data-keep]")) { keep(); await closeSheet(); return toast("Ayarlar kaydedildi"); } else if (e.target.closest("[data-go]")) { await keep(); await closeSheet(); return run(E.pid, q); } else if (e.target.closest("[data-send]")) { await keep(); await closeSheet(); return sendJob(E.pid, q); } else return; go(); };
    $("#mk").onchange = (e) => { x[e.target.dataset.t] = e.target.checked; go(); };
  },
  ...layerActions,
  driveVideo: () => driveVideo(E.pid), goOn: () => goOn(E.pid), makeHere: () => run(E.pid, S.jobs.get(E.pid)?.quality || "hizli"), sendJob: () => sendJob(E.pid, S.jobs.get(E.pid)?.quality || "hizli"),
  dropJob: () => (S.jobs.get(E.pid)?.state === "fail" ? del("jobs", E.pid) : confirmSheet("Hazırlama durdurulsun mu?", "Projeye bir şey olmaz, istediğin zaman yeniden hazırlayabilirsin.", "Durdur", () => del("jobs", E.pid))), worker: (d, el) => { queue.setWorker(el.checked); toast(el.checked ? "Bu bilgisayar video hazırlamaya açık" : "Kapatıldı"); },
  cancelJob: () => J.ctrl?.abort(), result: () => result(E.pid), getRender: () => getRender(E.pid), saveRender: (d) => saveRender(d.id), ytSheet: (d) => ytSheet(d.id),
};
