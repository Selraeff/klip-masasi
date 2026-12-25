// Proje düzenleyici: sıralama, kısaltma/uzatma, klibe özel ses, önizleme, video hazırlama ve YouTube.
import { confirmSheet, part } from "./app.js";
import { SECS, TEMPLATES, cardOf, drawCard, fontReady, hueOf, logo } from "./cards.js";
import { S, add, addClips, del, delProject, endClip, isMedia, needClips, newProject, note, patch, projectItems, render, roomLabel, setTarget, span, streamerName, total, vals, withEnds } from "./state.js";
import { backend } from "./backend.js";
import { auth, fileUrl, keep, sweep } from "./drive.js";
import { addMedia, asPlaylist, openMedia } from "./media.js";
import { Cancelled, QUALITIES, ZOOM, canMake, fetchVideo, makeVideo, savedVideo } from "./studio.js";
import { $, ago, closeSheet, esc, face, icon, mb, oops, sheet, store, time, toast, uid } from "./ui.js";
import { attach } from "./player.js";
import * as youtube from "./youtube.js";

const E = { pid: null, sel: null, at: 0, playing: false, hold: false, src: null };
const J = { pid: null, ctrl: null, part: 0, step: "" }; // süren video işi
const ready = new Map(); // bu cihazdaki video: proje -> {file, url, duration, chapters, stamp, at}; at Drive'daki kaydınkiyle aynıysa kaydedilmiştir
const K = new Map(); // Drive'a kaydedilenler: proje -> {part, ctrl} ya da {error}
const hue = (c) => hueOf(c?.streamer_id);
const items = () => projectItems(E.pid);
const all = () => withEnds(E.pid); // başında introsu, sonunda outrosuyla
const ENDS = { intro: "Intro", outro: "Outro" };
const byId = (id) => all().find((i) => i.id === id);
const clipOf = (i) => S.clips.get(i?.clip_id);
const stampOf = (p) => JSON.stringify([p.format, p.fade, p.level, projectItems(p.id).map((i) => [i.clip_id, i.start_s, i.end_s, i.volume, i.zoom, Object.values(cardOf(p, i))]), ...withEnds(p.id).filter((i) => i.end).map((i) => [i.id, i.clip_id])]);
// Çizime hazır kart: ad boşsa kanalın adı, logo yüklenmişse resmi.
const pics = new Map();
function ready4(c, i) {
  const clip = clipOf(i), url = S.streamers.get(clip?.streamer_id)?.avatar;
  if (url && !pics.has(url)) { pics.set(url, null); logo(url).then((x) => pics.set(url, x)); }
  if (isMedia(clip)) return { ...c, logo: false, color: hue(clip) };
  return { ...c, name: c.name || streamerName(clip), img: pics.get(url), color: hue(clip) };
}

export const view = {
  html: (id) => {
    Object.assign(E, { pid: id, sel: null, want: null, clip: null, more: false, at: 0, playing: false, src: null });
    return `<header class="hero slim"><div class="head"><a class="ico" href="#/projeler" aria-label="Projelere dön">${icon("left")}</a><input type="text" class="name grow" id="pname" maxlength="80" aria-label="Proje adı"><span class="faces" id="here"></span><button class="ico" data-a="projectMenu" aria-label="Proje seçenekleri">${icon("dots")}</button></div></header>
    <div class="in editor split"><div><div class="stage"><div class="screen" id="escreen"><video id="ev" playsinline preload="metadata"></video><img id="eimg" alt=""><canvas id="ecv"></canvas></div><div class="bar" id="ebar"></div>
      <div class="row"><button class="play" data-a="playAll" id="eplay" aria-label="Oynat">${icon("play")}</button><span class="num grow" id="eclock"></span><button class="btn main" data-a="makeSheet">${icon("film")} Videoyu hazırla</button></div></div><div id="edone" class="stack"></div></div>
      <div><div id="eitems"></div><div id="emore"></div><div id="elog"></div></div></div>`;
  },
  enter: async (id) => { setTarget(id); bindVideo(); bindDrag(); if (!ready.has(id)) { const f = await savedVideo(id + ".mp4"), m = store.get("video-" + id); if (f && m) { ready.set(id, { file: f, url: URL.createObjectURL(f), ...m }); render(); } } },
  draw,
};

function draw(id) {
  const p = S.projects.get(id);
  if (!p) { $("main").innerHTML = `<div class="empty"><b>Bu proje artık yok</b><a class="btn" href="#/projeler">Projelere dön</a></div>`; return; }
  const n = $("#pname"); if (!n) return;
  if (document.activeElement !== n && n.value !== p.name) n.value = p.name;
  part("here", Object.keys(S.presence).filter((u) => u !== S.me && S.presence[u].includes(id)).map((u) => face(S.people.get(u), true)).join(""));
  const its = items(), every = all(), sum = total(every);
  if (E.hold) return; // parmak kaydırıcıdayken listeyi yenileme
  if (E.sel && !S.items.has(E.sel)) E.sel = null;
  const w = every.findIndex((i) => i.id === E.want); // ilk parça eklenince ya da intro değişince önizleme yenilensin
  if (w < 0 || every[w].clip_id !== E.clip) { E.want = null; if (clipOf(every[Math.max(0, w)])) { stop(); show(Math.max(0, w), { play: false }); } }
  $("#escreen").classList.toggle("tall", p.format === "9:16");
  part("ebar", every.map((i) => `<button data-a="select" data-id="${i.id}" style="flex:${span(i)} 1 0;--c:${i.end ? "var(--dim)" : hue(clipOf(i))}" aria-label="${esc(clipOf(i)?.title)}" aria-current="${i.id === E.want}"></button>`).join(""));
  if (!E.playing) $("#eclock").innerHTML = `<b class="big" style="font-size:20px">${time(sum)}</b><br><span class="small dim">${its.length} parça</span>`;
  const cap = (id) => every.filter((i) => i.id === id).map(capRow).join(""), top = cap("intro"), tail = cap("outro");
  part("eitems", top + (its.length ? its.map((i, k) => row(i, k, its.length)).join("") + tail + `<a class="btn wide" style="margin-top:12px" href="#/klipler">${icon("plus")} Klip ekle</a><button class="btn wide" style="margin-top:8px" data-a="addMedia">${icon("pic")} Kendi videonu veya görselini ekle</button><button class="btn wide" style="margin-top:4px;background:none" data-a="addLink">${icon("link")} Kick bağlantısıyla ekle</button>`
    : `<div class="empty"><b>Projede klip yok</b><p>Kliplerdeki artıya dokun, buraya sırayla dizilsinler.</p><a class="btn main" href="#/klipler">Klip seç</a><button class="btn" data-a="addMedia">Kendi videonu veya görselini ekle</button><button class="btn" data-a="addLink">Kick bağlantısıyla ekle</button></div>` + tail));
  part("emore", `<button class="btn wide" style="margin-top:4px;background:none" data-a="more" aria-expanded="${E.more}">${icon(E.more ? "up" : "down")} Gelişmiş seçenekler</button>${E.more ? `<div class="stack" style="gap:8px;margin-top:4px">${Object.keys(ENDS).map((k) => { const c = endClip(p, k); return `<button class="pick" data-a="endSheet" data-n="${k}">${c ? `<img class="mini" src="${esc(c.thumb)}" alt="">` : icon("film")}<span class="grow" style="min-width:0"><b>${ENDS[k]} değiştir</b><br><span class="small dim cut" style="display:block">${p[k] ? "Bu projeye özel: " + esc(c?.title) : c ? "Ortak " + k : "Seçilmedi"}</span></span>${icon("right")}</button>`; }).join("")}</div>` : ""}`);
  const r = ready.get(id), vids = vals("videos").filter((v) => v.project_id === id).sort((a, b) => b.at - a.at), P = { unlisted: "Liste dışı", private: "Gizli", public: "Herkese açık" };
  const kept = S.renders.get(id), other = kept && kept.at !== r?.at && !(K.get(id)?.part >= 0) ? kept : null;
  part("edone", (r ? `<button class="pick" data-a="result"><span style="color:var(--main)">${icon("check")}</span><span style="flex:1"><b>Video hazır</b><br><span class="small dim num">${time(r.duration)}, ${mb(r.file.size)}. ${keptText(id)}${r.stamp !== stampOf(p) ? " Sonradan değişiklik yapıldı." : ""}</span></span>${icon("right")}</button>` : "")
    + (other ? `<button class="pick" data-a="getRender"><span style="color:var(--main)">${icon("film")}</span><span style="flex:1;min-width:0"><b>${r ? "Drive'daki video" : "Video hazır"}</b><br><span class="small dim num">${esc(S.people.get(other.person_id)?.name || "Ekip")} hazırladı, ${ago(other.at)}. ${time(other.duration)}, ${mb(other.bytes)}${!r && other.stamp !== stampOf(p) ? ". Sonradan değişiklik yapıldı" : ""}</span></span>${icon("right")}</button>` : "")
    + vids.map((v) => `<a class="pick" style="color:inherit;text-decoration:none" href="https://youtu.be/${encodeURIComponent(v.yt_id)}" target="_blank" rel="noopener"><span style="color:var(--heart)">${icon("yt")}</span><span style="flex:1;min-width:0"><b class="cut" style="display:block">${esc(v.title)}</b><span class="small dim">${P[v.privacy] || ""} · ${esc(S.people.get(v.person_id)?.name)}, ${ago(v.at)}</span></span>${icon("link")}</a>`).join(""));
  const log = vals("activity").filter((a) => a.project_id === id).sort((a, b) => b.at - a.at).slice(0, 8);
  part("elog", log.length ? `<div class="dayhead"><h2>Son değişiklikler</h2></div>${log.map((a) => `<p class="small" style="padding:5px 0"><b>${esc(S.people.get(a.person_id)?.name)}</b> ${esc(a.text)} <span class="dim">${ago(a.at)}</span></p>`).join("")}` : "");
}

const capRow = (i) => `<button class="cap" data-a="select" data-id="${i.id}"><img class="mini" src="${esc(clipOf(i).thumb)}" alt=""><span style="min-width:0"><b>${ENDS[i.id]}</b><br><span class="small dim num">${S.projects.get(E.pid)?.[i.id] ? "Bu projeye özel" : "Her projede"} · ${time(span(i))}</span></span></button>`;
function row(i, k, n) {
  const c = clipOf(i), open = i.id === E.sel, cut = c && c.kind !== "image" && (i.start_s > 0.05 || i.end_s < c.duration - 0.05);
  return `<div class="item ${open ? "sel" : ""}" data-item="${i.id}" style="--c:${hue(c)}"><div class="line"><span class="grip" aria-hidden="true">${icon("grip")}</span><button class="open" data-a="select" data-id="${i.id}" aria-expanded="${open}"><span class="pic"><img src="${esc(c?.thumb)}" alt="" loading="lazy"><span>${k + 1}</span></span><span style="min-width:0"><b class="cut" style="display:block">${esc(c?.title || "Klip yükleniyor")}</b><span class="small dim cut num" style="display:block">${esc(streamerName(c))}${c?.source ? " · #" + esc(roomLabel(c.source)) : ""} · ${time(span(i))}${cut ? " kısaltıldı" : ""}${i.volume !== 1 ? ` · ses %${Math.round(i.volume * 100)}` : ""}</span>${i.note ? `<span class="small cut" style="display:block">${esc(i.note)}</span>` : ""}</span></button></div>${open && c ? panel(i, c, k, n) : ""}</div>`;
}
const secs = (v) => String(Math.round(v * 10) / 10).replace(".", ",") + " sn";
const pct = (v, c) => ((v / c.duration) * 100).toFixed(2);
function panel(i, c, k, n) {
  const still = c.kind === "image", own = isMedia(c), max = Math.max(20, Math.ceil(i.end_s / 10) * 10), r = (name, v, label) => `<input type="range" data-trim="${name}" min="0" max="${c.duration}" step="0.1" value="${v}" aria-label="${label}">`;
  return `<div class="panel">${still ? `<div><div class="row"><b class="grow">Ekranda kalma süresi</b><b class="num" data-show="stay">${secs(i.end_s)}</b></div><div class="row"><button class="ico" data-a="stay" data-n="-1" aria-label="Bir saniye kısalt" style="font-size:26px">−</button><input type="range" class="vol" data-stay min="1" max="${max}" step="0.5" value="${i.end_s}" aria-label="Görselin ekranda kalma süresi"><button class="ico" data-a="stay" data-n="1" aria-label="Bir saniye uzat" style="font-size:26px">+</button></div></div>
    <label class="toggle"><span>Yavaşça yaklaşsın<br><small class="dim">Görsel dururken hafifçe büyür.</small></span><input type="checkbox" data-zoom ${i.zoom ? "checked" : ""}></label>` : `<div class="trim"><span class="rail"></span><span class="keep" style="left:${pct(i.start_s, c)}%;right:${(100 - pct(i.end_s, c)).toFixed(2)}%"></span>${r("start_s", i.start_s, "Başlangıç")}${r("end_s", i.end_s, "Bitiş")}</div>
    <div class="two">${["start_s", "end_s"].map((f, x) => `<div><p class="small dim" style="margin-bottom:4px">${x ? "Bitiş" : "Başlangıç"}</p><div class="step"><button data-a="nudge" data-f="${f}" data-n="-0.5" aria-label="Yarım saniye geri">−</button><b class="num" data-show="${f}">${time(i[f], true)}</b><button data-a="nudge" data-f="${f}" data-n="0.5" aria-label="Yarım saniye ileri">+</button></div>${c.duration > 90 ? `<div class="hops">${[-60, -10, 10, 60].map((s) => `<button class="chip" data-a="nudge" data-f="${f}" data-n="${s}" aria-label="${Math.abs(s)} saniye ${s < 0 ? "geri" : "ileri"}">${s < 0 ? "−" : "+"}${Math.abs(s) === 60 ? "1 dk" : "10 sn"}</button>`).join("")}</div>` : ""}</div>`).join("")}</div>
    <div class="chips flow"><button class="chip" data-a="here" data-f="start_s">Buradan başlat</button><button class="chip" data-a="here" data-f="end_s">Burada bitir</button><button class="chip" data-a="split">${icon("cut")} İkiye böl</button>${span(i) < c.duration - 0.05 ? `<button class="chip" data-a="full">Tamamına uzat</button>` : ""}</div>
    <div><div class="row">${icon("vol")}<b class="grow">${own ? "Bu videonun sesi" : "Bu klibin sesi"}</b><b class="num" data-show="volume">%${Math.round(i.volume * 100)}</b></div><input type="range" class="vol" data-vol min="0" max="2" step="0.05" value="${i.volume}" aria-label="Klibin sesi"><p class="small dim ${i.volume > 1 ? "" : "hide"}" data-loud>%100'ün üstü önizlemede duyulmaz, hazırlanan videoda uygulanır.</p></div>`}
    <button class="pick" data-a="cardSheet" style="background:var(--bg)">${own ? `<span style="padding-left:8px">${icon("text")}</span>` : `<img class="ava" style="width:46px;height:46px" src="${esc(S.streamers.get(c.streamer_id)?.avatar)}" alt="">`}<span class="grow"><b>${own ? "Başlık yazısı" : "İsim kartı"}</b><br><span class="small dim">${(() => { const k = cardOf(S.projects.get(E.pid), i); return k.on ? `${TEMPLATES.find((x) => x[0] === k.tpl)?.[1]}, ${SECS.find((x) => x[0] === k.secs)?.[1] || k.secs + " sn"}` : "Kapalı"; })()}</span></span>${icon("right")}</button>
    <label class="f">Ekip için not<input type="text" data-text="note" maxlength="200" value="${esc(i.note)}" placeholder="Örneğin: sonunu biraz kıs"></label>
    <div class="row wrap"><button class="btn" data-a="move" data-n="-1" ${k ? "" : "disabled"} aria-label="Yukarı taşı">${icon("up")}</button><button class="btn" data-a="move" data-n="1" ${k < n - 1 ? "" : "disabled"} aria-label="Aşağı taşı">${icon("down")}</button><button class="btn" data-a="twin" aria-label="Kopyala">${icon("copy")}</button><span class="grow"></span><button class="btn bad" data-a="drop">${icon("trash")} Çıkar</button></div></div>`;
}

// ---- önizleme ----
const vid = () => $("#ev");
const still = () => clipOf(byId(E.want))?.kind === "image"; // görselin saati videodan değil E.t'den gelir
const now = () => (still() ? E.t : vid().currentTime);
const seek = (t) => { if (still()) E.t = t; else vid().currentTime = t; };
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
  const go = () => { v.currentTime = at ?? i.start_s; v.volume = Math.min(1, i.volume); v.muted = i.volume === 0; if (play) v.play().catch(() => stop()); };
  if (E.src !== c.playback) { E.src = c.playback; if (isMedia(c)) openMedia(c.playback).then((m) => { if (E.src !== c.playback) return; attach(v, c.playback, fail, { text: asPlaylist(m), auth: m.auth }); }).catch(fail); else attach(v, c.playback, fail); v.poster = c.thumb || ""; v.addEventListener("loadedmetadata", () => { if (E.src === c.playback) go(); }, { once: true }); } else go();
  render();
}
function stop() { E.playing = false; vid()?.pause(); const b = $("#eplay"); if (b) { b.innerHTML = icon("play"); b.setAttribute("aria-label", "Oynat"); } render(); }
function bindVideo() {
  const v = vid(), img = $("#eimg");
  let last = 0;
  const tick = (ms) => {
    if (!v.isConnected) return;
    const gone = Math.min(1, (ms - last) / 1000 || 0); last = ms;
    const its = all(), k = its.findIndex((x) => x.id === E.want), i = its[k];
    const pic = clipOf(i)?.kind === "image";
    if (pic) { if (E.playing) E.t += gone; img.style.transform = i.zoom ? `scale(${1 + ZOOM * Math.min(1, E.t / span(i))})` : ""; }
    if (i && E.playing && (pic || (!v.seeking && E.src === clipOf(i)?.playback))) {
      if (now() >= i.end_s - 0.03 || (!pic && v.ended)) { if (E.solo || k + 1 >= its.length) stop(); else show(k + 1, { play: true }); }
      else $("#eclock").textContent = `${time(total(its.slice(0, k)) + Math.max(0, now() - i.start_s))} / ${time(total(its))}`;
    }
    const cv = $("#ecv"), r = cv.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1), w = Math.round(r.width * dpr), h = Math.round(r.height * dpr), g = cv.getContext("2d");
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; } else g.clearRect(0, 0, w, h);
    if (i && w) { const c = cardOf(S.projects.get(E.pid), i); if (c.on) drawCard(g, w, h, ready4(c, i), E.playing ? now() - i.start_s : Math.max(now() - i.start_s, c.secs ? Math.min(1, span(i) / 2) : 1) , span(i)); }
    requestAnimationFrame(tick);
  };
  fontReady(); requestAnimationFrame(tick);
 if (all().length) show(0, { play: false });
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
    const t = e.target, i = sel(), c = clipOf(i); if (!i) return;
    if (t.dataset.trim) {
      E.hold = true;
      const f = t.dataset.trim; let v = +t.value;
      v = f === "start_s" ? Math.min(v, i.end_s - 0.5) : Math.max(v, i.start_s + 0.5);
      t.value = v; S.items.set(i.id, { ...i, [f]: v });
      const now = sel(), keep = $(".trim .keep", box); keep.style.left = pct(now.start_s, c) + "%"; keep.style.right = 100 - pct(now.end_s, c) + "%";
      $(`[data-show=${f}]`, box).textContent = time(v, true);
      E.playing = false; vid().pause(); vid().currentTime = v;
    } else if ("stay" in t.dataset) { E.hold = true; const v = +t.value; S.items.set(i.id, { ...i, end_s: v }); $("[data-show=stay]", box).textContent = secs(v);
    } else if ("vol" in t.dataset) { E.hold = true; const v = +t.value; $("[data-show=volume]", box).textContent = `%${Math.round(v * 100)}`; $("[data-loud]", box).classList.toggle("hide", v <= 1); vid().volume = Math.min(1, v); vid().muted = v === 0; }
  });
  box.addEventListener("change", (e) => {
    const t = e.target, i = sel(); if (!i) return;
    if (t.dataset.trim) { E.hold = false; patch("items", i.id, { start_s: i.start_s, end_s: i.end_s }, 250); }
    else if ("stay" in t.dataset) { E.hold = false; patch("items", i.id, { end_s: +t.value }, 250); }
    else if ("zoom" in t.dataset) { patch("items", i.id, { zoom: t.checked }); actions.replay(); }
    else if ("vol" in t.dataset) { E.hold = false; patch("items", i.id, { volume: +t.value }, 250); }
    else if (t.dataset.text) patch("items", i.id, { [t.dataset.text]: t.value.trim() });
  });
  $("#pname").addEventListener("change", (e) => { const v = e.target.value.trim(); if (v) { patch("projects", E.pid, { name: v }); note(E.pid, `projenin adını “${v}” yaptı`); } else render(); });
}
function moveTo(id, k) {
  const its = items().filter((x) => x.id !== id), a = its[k - 1]?.pos, b = its[k]?.pos;
  patch("items", id, { pos: a === undefined ? (b ?? 1) - 1 : b === undefined ? a + 1 : (a + b) / 2 });
  note(E.pid, `“${clipOf(S.items.get(id))?.title}” klibinin yerini değiştirdi`);
}

// ---- video hazırlama ----
export function jobBar(here) {
  if (!J.pid) {
    const [pid, k] = [...K].find(([, k]) => k.part >= 0) || []; if (!k) return "";
    return `<div class="dock" style="flex-wrap:wrap"><span style="flex:1;min-width:0"><b class="cut" style="display:block">${esc(S.projects.get(pid)?.name || "Video")} Drive'a kaydediliyor</b><span class="small num">%${Math.round(k.part * 100)}. Bitene kadar uygulama açık kalsın.</span></span><div class="prog" style="width:100%"><i style="--p:${k.part.toFixed(3)}"></i></div></div>`;
  }
  const p = S.projects.get(J.pid);
  return `<div class="dock" style="flex-wrap:wrap"><span style="flex:1;min-width:0"><b class="cut" style="display:block">${esc(p?.name || "Video")} hazırlanıyor</b><span class="small num">%${Math.round(J.part * 100)}, ${esc(J.step)}. Bu ekranı açık tut.</span></span>${here === J.pid ? "" : `<a class="btn ghost" href="#/proje/${J.pid}">Aç</a>`}<button class="btn ghost" data-a="cancelJob">Durdur</button><div class="prog" style="width:100%"><i style="--p:${J.part.toFixed(3)}"></i></div></div>`;
}
addEventListener("beforeunload", (e) => { if (J.pid || [...K.values()].some((k) => k.part >= 0)) e.preventDefault(); });

const keptText = (pid) => { const k = K.get(pid), r = ready.get(pid), d = S.renders.get(pid); return k?.part >= 0 ? `Drive'a kaydediliyor, %${Math.round(k.part * 100)}` : d && d.at === r?.at ? "Drive'a kaydedildi." : "Yalnızca bu cihazda duruyor."; };
const meta4 = (r) => ({ duration: r.duration, stamp: r.stamp, chapters: r.chapters, at: r.at });
// Hazır videoyu projenin Drive'daki videosu yapar; eskisi silinir.
async function saveRender(pid) {
  const r = ready.get(pid), p = S.projects.get(pid); if (!r || !p || K.get(pid)?.part >= 0) return;
  const k = { part: 0, ctrl: new AbortController() }, show = () => { render(); const el = $("#kept"); if (el?.dataset.id === pid) el.innerHTML = keptBox(pid); };
  K.set(pid, k); show();
  const lock = await navigator.wakeLock?.request("screen").catch(() => null);
  try {
    const row = await keep({ project: pid, name: fileName(p), type: "video/mp4", size: r.file.size, signal: k.ctrl.signal, onSent: (n) => { k.part = Math.min(1, n / r.file.size); show(); } }, async (out) => {
      for (let at = 0; at < r.file.size; at += 4 * 2 ** 20) await out.push(r.file.slice(at, at + 4 * 2 ** 20));
      return { duration: r.duration, stamp: r.stamp, chapters: r.chapters };
    });
    S.renders.set(pid, row); r.at = row.at; store.set("video-" + pid, meta4(r)); K.delete(pid);
  } catch (e) { if (k.ctrl.signal.aborted) K.delete(pid); else { K.set(pid, { error: e.message }); oops(e); } } finally { lock?.release?.().catch(() => {}); show(); }
}
function keptBox(pid) {
  const k = K.get(pid), d = S.renders.get(pid), r = ready.get(pid);
  if (k?.part >= 0) return `<p class="small" style="margin-bottom:6px"><b>Drive'a kaydediliyor, %${Math.round(k.part * 100)}</b><br><span class="dim">Bitene kadar uygulama açık kalsın. Bu arada videoyu kullanabilirsin.</span></p><div class="prog"><i style="--p:${k.part.toFixed(3)}"></i></div>`;
  if (d && d.at === r?.at) return `<p class="small dim">Drive'a kaydedildi. Ekipteki herkes açıp indirebilir.</p>`;
  return `<p class="small" style="margin-bottom:8px">${esc(k?.error || "Bu video yalnızca bu cihazda duruyor.")}</p><button class="btn wide" data-a="saveRender" data-id="${pid}">${icon("save")} Drive'a kaydet</button>`;
}
// Başka cihazda hazırlanan videoyu Drive'dan alıp bu cihazda açar.
async function getRender(pid) {
  const d = S.renders.get(pid); if (!d) return; if (J.pid === pid) return toast("Şu an bu projenin videosu hazırlanıyor.");
  stop(); const ctrl = new AbortController();
  sheet("Video açılıyor", `<p class="dim num">${time(d.duration)}, ${mb(d.bytes)}. Drive'dan bu cihaza indiriliyor.</p><div class="prog" id="getr"><i style="--p:0"></i></div>`);
  const bar = $("#getr");
  try {
    const file = await fetchVideo(pid + ".mp4", fileUrl(d.file), await auth(), d.bytes, (x) => { if (bar.isConnected) bar.firstElementChild.style.setProperty("--p", x.toFixed(3)); else ctrl.abort(); }, ctrl.signal);
    if (ready.get(pid)) URL.revokeObjectURL(ready.get(pid).url);
    ready.set(pid, { file, url: URL.createObjectURL(file), ...meta4(d) }); store.set("video-" + pid, meta4(d)); render();
    if (bar.isConnected) result(pid);
  } catch (e) { if (!ctrl.signal.aborted) { oops(e); if (bar.isConnected) closeSheet(); } }
}

async function run(pid, quality) {
  K.get(pid)?.ctrl?.abort(); K.delete(pid); // yenisi hazırlanıyor, eskisinin kaydı bırakılır
  const p = S.projects.get(pid);
  await needClips([...projectItems(pid).map((i) => i.clip_id), ...Object.keys(ENDS).map((k) => p[k] || S.ends.get(k)?.clip_id).filter(Boolean)]);
  const its = withEnds(pid), stamp = stampOf(p);
  const own = new Map(await Promise.all([...new Set(its.map(clipOf))].filter(isMedia).map(async (c) => [c.id, { ...c, ...(await openMedia(c.playback)) }])));
  const cards = await Promise.all(its.map(async (i) => { const c = cardOf(p, i); return c.on ? { ...ready4(c, i), img: await logo(S.streamers.get(clipOf(i).streamer_id)?.avatar) } : null; }));
  Object.assign(J, { pid, ctrl: new AbortController(), part: 0, step: "başlıyor" }); stop(); render();
  try {
    const r = await makeVideo({ name: pid + ".mp4", format: p.format, fade: p.fade, level: p.level, quality, signal: J.ctrl.signal, onProgress: (x) => { Object.assign(J, x); render(); },
      items: its.map((i, k) => ({ clip: own.get(i.clip_id) || clipOf(i), start_s: i.start_s, end_s: Math.min(i.end_s, clipOf(i).duration), volume: i.volume, card: cards[k], zoom: i.zoom })) });
    const meta = { duration: r.duration, stamp, chapters: r.chapters.map((c, k) => ({ at: c.at, title: its[k].end ? ENDS[its[k].id] : c.clip.title, name: isMedia(c.clip) ? "" : streamerName(c.clip), slug: S.streamers.get(c.clip.streamer_id)?.slug })) };
    if (ready.get(pid)) URL.revokeObjectURL(ready.get(pid).url);
    ready.set(pid, { file: r.file, url: URL.createObjectURL(r.file), ...meta }); store.set("video-" + pid, meta);
    J.pid = null; note(pid, "videoyu hazırladı"); saveRender(pid); result(pid);
  } catch (e) { if (e instanceof Cancelled) toast("Durduruldu"); else oops(e); } finally { J.pid = null; render(); }
}

const fileName = (p) => (p.name.replace(/[\\/:*?"<>|]+/g, " ").trim() || "video") + ".mp4";
function result(pid) {
  const r = ready.get(pid), p = S.projects.get(pid); if (!r || !p) return;
  youtube.warmUp();
  const f = new File([r.file], fileName(p), { type: "video/mp4" }), share = navigator.canShare?.({ files: [f] });
  sheet("Video hazır", `<video class="watch" src="${r.url}" controls playsinline style="${p.format === "9:16" ? "aspect-ratio:9/16;max-height:50dvh;width:auto;max-width:100%;margin:auto" : ""}"></video><p class="dim num">${time(r.duration)}, ${mb(r.file.size)}</p><div id="kept" data-id="${pid}">${keptBox(pid)}</div>
    <button class="btn main wide" data-a="ytSheet" data-id="${pid}">${icon("yt")} YouTube'a yükle</button>${share ? `<button class="btn wide" id="sharefile">${icon("share")} Paylaş</button>` : ""}<a class="btn wide" href="${r.url}" download="${esc(fileName(p))}">${icon("save")} Cihaza kaydet</a>`);
  if (share) $("#sharefile").onclick = () => navigator.share({ files: [f], title: p.name }).catch((e) => { if (e.name !== "AbortError") toast("Paylaşılamadı. Cihaza kaydedip oradan gönder."); });
}
export function describe(chapters) {
  const names = [...new Map(chapters.filter((c) => c.name).map((c) => [c.name, c.slug])).entries()];
  return chapters.map((c) => `${time(Math.floor(c.at))} ${c.name ? c.name + ": " : ""}${c.title}`).join("\n") + (names.length ? "\n\nYayıncılar\n" + names.map(([n, s]) => `${n}: https://kick.com/${s}`).join("\n") : "");
}
function ytSheet(pid) {
  const id = S.settings.get("yt_client_id")?.value, r = ready.get(pid), p = S.projects.get(pid);
  if (!id) return sheet("YouTube'a yükle", `<p>Doğrudan yükleme henüz açılmadı. İki yol var:</p><button class="btn main wide" data-a="result">${icon("share")} Paylaş ile YouTube uygulamasına gönder</button><p class="small dim">YouTube uygulamasında görünürlüğü “Liste dışı” seç.</p><button class="btn wide" data-a="ytSetup">Doğrudan yüklemeyi aç</button>`);
  sheet("YouTube'a yükle", `<form id="yu" class="stack"><label class="f">Başlık<input type="text" name="t" required maxlength="100" value="${esc(p.name)}"></label><label class="f">Açıklama<textarea name="d" rows="7" maxlength="4900">${esc(describe(r.chapters))}</textarea></label><p class="small dim">Video senin seçtiğin kanala liste dışı gider: yalnızca bağlantısı olan izler. Kapağı ekleyip yayınlamayı sonra YouTube Studio'dan yaparsın.</p><div id="yp"></div><button class="btn main wide">${icon("yt")} Kanalını seç ve yükle</button></form>`);
  $("#yu").onsubmit = async (e) => {
    e.preventDefault(); const f = e.target, title = f.t.value.trim(), want = "unlisted", bar = $("#yp"), btn = e.submitter; if (!title) return;
    btn.disabled = true; bar.innerHTML = `<p class="small" style="margin-bottom:6px">Yükleniyor. Bu ekranı açık tut.</p><div class="prog"><i style="--p:0"></i></div>`;
    try {
      const v = await youtube.upload({ clientId: id, file: r.file, title, description: f.d.value, privacy: want, onProgress: (x) => { const i = $("i", bar); if (i) i.style.setProperty("--p", x); } });
      await add("videos", { id: uid(), project_id: pid, person_id: S.me, title, at: Date.now(), duration: r.duration, yt_id: v.id, privacy: v.privacy });
      note(pid, "videoyu YouTube'a yükledi");
      const url = "https://youtu.be/" + v.id;
      sheet("YouTube'a yüklendi", `${v.privacy !== want ? `<p class="note warn">YouTube videoyu “${v.privacy === "private" ? "gizli" : esc(v.privacy)}” olarak kaydetti. YouTube Studio'dan değiştirebilirsin.</p>` : `<p>Videon kanalında, liste dışı duruyor. Kapağını ekleyip açıklamasını YouTube Studio'da düzenleyebilir, hazır olunca oradan yayınlayabilirsin.</p>`}<a class="btn main wide" href="https://studio.youtube.com/video/${encodeURIComponent(v.id)}/edit" target="_blank" rel="noopener">${icon("edit")} Kapak ve açıklama ekle</a><p class="code" style="font-size:18px">${esc(url)}</p><button class="btn wide" id="cp2">Bağlantıyı kopyala</button><a class="btn wide" href="${esc(url)}" target="_blank" rel="noopener">YouTube'da aç</a>`);
      $("#cp2").onclick = () => navigator.clipboard.writeText(url).then(() => toast("Kopyalandı"));
    } catch (err) { oops(err); if (btn.isConnected) { btn.disabled = false; bar.innerHTML = ""; } }
  };
}

const cur = () => S.items.get(E.sel);
function cardSheet() {
  const i = cur(), clip = clipOf(i), own = isMedia(clip), proj = () => S.projects.get(E.pid), was = JSON.stringify(i.card || {}); let draft = { ...(i.card || {}) }; // Kaydet'e basılana kadar yalnızca burada durur
  const c = () => cardOf(proj(), { ...i, card: draft }), save = (p) => { draft = { ...draft, ...p }; };
  stop();
  sheet(own ? "Başlık yazısı" : "İsim kartı", `<label class="toggle"><span><b>${own ? "Üstünde yazı göster" : "Bu klibin başında göster"}</b><br><small class="dim">${own ? "Aşağıya yazdığın metin seçtiğin tasarımla çıkar." : "Klibin başını kırpsan da kart yeni başlangıçta çıkar."}</small></span><input type="checkbox" id="kon"></label>
    <div class="stack" id="kbody"><div class="tpls">${TEMPLATES.map(([k, n]) => `<button data-tpl="${k}"><canvas width="320" height="180"></canvas>${n}</button>`).join("")}</div>
    <div><b>Ne kadar kalsın?</b><div class="chips flow" style="margin-top:8px">${SECS.map(([v, n]) => `<button class="chip" data-secs="${v}">${n}</button>`).join("")}</div></div>
    <label class="f">${own ? "Yazı" : "Ad"}<input type="text" data-k="name" maxlength="40" placeholder="${own ? "Örneğin: Haftanın en iyileri" : esc(streamerName(clip))}"></label><label class="f">Altına küçük yazı<input type="text" data-k="sub" maxlength="50" placeholder="İstersen yaz, örneğin: Komik anlar"></label>
    <label class="toggle ${own ? "hide" : ""}"><span>Kanal logosunu göster</span><input type="checkbox" id="klogo"></label></div>
    <button class="btn wide ${own ? "hide" : ""}" id="kall">Bu görünümü bütün kliplere uygula</button><div class="two stick"><button class="btn" data-close>Vazgeç</button><button class="btn main" id="kok">Kaydet</button></div>`);
  $("#kok").onclick = async () => { if (JSON.stringify(draft) !== was) patch("items", i.id, { card: draft }); await closeSheet(); };
  const box = $("#sheet .sh"), thumb = new Image(); thumb.src = clip.thumb || "";
  const sync = () => { const k = c(); $("#kon").checked = k.on; $("#klogo").checked = k.logo; $("#kbody").classList.toggle("hide", !k.on); box.querySelectorAll("[data-tpl]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.tpl === k.tpl)); box.querySelectorAll("[data-secs]").forEach((b) => b.setAttribute("aria-pressed", +b.dataset.secs === k.secs)); box.querySelectorAll("[data-k]").forEach((x) => { if (document.activeElement !== x) x.value = k[x.dataset.k]; }); };
  sync();
  const t0 = performance.now(), calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const loop = (now) => {
    if (!box.isConnected) return;
    const t = calm ? 1 : ((now - t0) / 1000) % 3.2, k = ready4(c(), i);
    if (!k.name) k.name = "Yazın";
    if (!$("#kbody").classList.contains("hide")) box.querySelectorAll("[data-tpl]").forEach((b) => { const cv = b.firstElementChild, g = cv.getContext("2d"); g.fillStyle = "#4a2538"; g.fillRect(0, 0, 320, 180); if (thumb.naturalWidth) g.drawImage(thumb, 0, 0, 320, 180); g.save(); if (b.dataset.tpl !== "perde") { g.translate(0, 180); g.scale(1.7, 1.7); g.translate(0, -180); } drawCard(g, 320, 180, { ...k, tpl: b.dataset.tpl, secs: 2.8 }, t, 2.8); g.restore(); }); // köşedeki kartlar küçük karede de okunsun
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  box.addEventListener("click", (e) => { const a = e.target.closest("[data-tpl]"), b = e.target.closest("[data-secs]"); if (a) save({ tpl: a.dataset.tpl }); else if (b) save({ secs: +b.dataset.secs }); else return; sync(); });
  box.addEventListener("input", (e) => { const k = e.target.dataset.k; if (k) save({ [k]: e.target.value.trim() }); });
  $("#kon").onchange = (e) => { save({ on: e.target.checked }); sync(); }; $("#klogo").onchange = (e) => save({ logo: e.target.checked });
  $("#kall").onclick = async () => {
    const { on, tpl, secs, logo: lg } = c(); // ad ve alt yazı klibe özel kalır
    patch("projects", E.pid, { card: { on, tpl, secs, logo: lg } });
    for (const x of items()) if ((x.card || x.id === i.id) && !isMedia(clipOf(x))) { const { name, sub } = x.id === i.id ? draft : x.card; patch("items", x.id, { card: name || sub ? { name: name || "", sub: sub || "" } : null }); }
    note(E.pid, on ? `bütün kliplere “${TEMPLATES.find((x) => x[0] === tpl)[1]}” isim kartını uyguladı` : "isim kartlarını kapattı"); toast("Bütün kliplere uygulandı"); await closeSheet();
  };
}
// ---- kendi medyan ----
async function mediaSheet() {
  const pid = E.pid; stop();
  sheet("Kendi medyanı ekle", `<label class="btn main wide" id="mpick">${icon("plus")} Video veya görsel seç<input type="file" id="mfile" accept="image/*,video/*" multiple class="ghostfile"></label><p class="small dim">Video istediğin uzunlukta olabilir. Uzun video çok yer kaplamasın diye biraz küçültülür. Eklediklerini ekip de görür ve kullanabilir.</p><div id="mroom"></div><div id="mjob"></div><div id="mlib" class="stack"></div>`);
  const input = $("#mfile"), job = $("#mjob"), lib = $("#mlib");
  let room = null;
  const bar = () => { const el = $("#mroom"); if (el && room) el.innerHTML = room.on ? `<div class="row small dim"><span class="grow">Drive'daki ortak alan</span><span class="num">${mb(room.used)} / ${mb(room.cap)}</span></div><div class="prog"><i style="--p:${Math.min(1, room.used / room.cap).toFixed(3)}"></i></div>` : `<p class="note warn">Google Drive henüz bağlanmadı. Bağlanınca buradan medya ekleyebilirsin.</p>`; };
  const refresh = async () => {
    backend.drive("status").then((d) => { room = d; bar(); }).catch(() => {});
    const rows = (await backend.list("clips", [["kind", "in", ["video", "image"]]])).sort((a, b) => b.created - a.created).filter((c) => ![...S.ends.values()].some((e) => e.clip_id === c.id)); // ortak intro ve outro buradan silinmesin
    rows.forEach((c) => S.clips.set(c.id, c));
    if (!lib.isConnected) return;
    lib.innerHTML = rows.length ? `<h2>Daha önce eklenenler</h2><div class="lib">${rows.map((c) => `<div><button data-use="${c.id}" aria-label="${esc(c.title)} ekle"><img src="${esc(c.thumb)}" alt=""><span class="tag">${c.kind === "image" ? "Görsel" : time(c.duration)}</span></button><div class="row"><span class="small cut grow">${esc(c.title)}</span><button class="ico" data-kill="${c.id}" aria-label="${esc(c.title)} sil">${icon("trash")}</button></div></div>`).join("")}</div>` : "";
  };
  refresh().catch(oops);
  input.onchange = async () => {
    const files = [...input.files], ids = []; if (!files.length) return;
    $("#mpick").classList.add("hide");
    const say = (text, p) => { if (job.isConnected) job.innerHTML = `<p style="margin-bottom:8px"><b>${esc(text)}</b><br><span class="small dim">Bitene kadar bu ekranı açık tut.</span></p><div class="prog"><i style="--p:${p}"></i></div>`; };
    for (const [n, f] of files.entries()) {
      const at = files.length > 1 ? `${n + 1}/${files.length} ` : "";
      try {
        const word = at + "Hazırlanıp yükleniyor", id = "m-" + uid(); say(word, 0);
        const row = await addMedia(f, { id, title: f.name.replace(/\.[^.]+$/, "").slice(0, 80) || "Medya", creator: S.people.get(S.me)?.name || null }, (p) => say(`${word}, %${Math.round(p * 100)}`, p * 0.98));
        S.clips.set(id, row); ids.push(id);
      } catch (e) { oops(e); }
    }
    if (ids.length && (await addClips(pid, ids)) && job.isConnected) { await closeSheet(); show(all().findIndex((i) => i.id === items().at(-ids.length)?.id), { play: false }); toast(ids.length > 1 ? `${ids.length} medya sona eklendi` : "Sona eklendi. Tutup istediğin yere taşı."); }
    else if (job.isConnected) { job.innerHTML = ""; input.value = ""; $("#mpick").classList.remove("hide"); }
  };
  lib.onclick = async (e) => {
    const u = e.target.closest("[data-use]"), k = e.target.closest("[data-kill]");
    if (u) { if (await addClips(pid, [u.dataset.use])) { await closeSheet(); toast("Sona eklendi"); } }
    if (k) {
      const c = S.clips.get(k.dataset.kill), its = [...S.items.values()].filter((i) => i.clip_id === c.id), caps = vals("projects").flatMap((p) => Object.keys(ENDS).filter((w) => p[w] === c.id).map((w) => [p.id, w])), n = new Set([...its.map((i) => i.project_id), ...caps.map(([id]) => id)]).size;
      confirmSheet("Medya silinsin mi?", `“${c.title}” herkes için silinir${n ? ` ve ${n} projeden çıkar` : ""}. Bu geri alınamaz.`, "Sil", async () => {
        try { for (const i of its) await del("items", i.id); for (const [id, w] of caps) await patch("projects", id, { [w]: null }); await backend.remove("clips", c.id); S.clips.delete(c.id); sweep(); toast("Medya silindi"); } catch (err) { oops(err); }
      });
    }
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
  patch("items", i.id, { [f]: Math.min(c.duration, Math.max(0, v)) }, 300);
  stop(); seek(v);
};
export const actions = {
  cardSheet,
  more: () => { E.more = !E.more; render(); }, endSheet: (d) => endSheet(d.n),
  select: (d) => { const its = all(), k = its.findIndex((i) => i.id === d.id); if (k < 0) return; E.sel = its[k].end || E.sel === d.id ? null : d.id; E.solo = !!E.sel; stop(); show(k, { play: false }); },
  playAll: () => { if (E.playing) return stop(); if (!all().length) return; const its = all(), k = Math.max(0, its.findIndex((i) => i.id === (E.sel || E.want))), i = its[k], t = now(), same = still() || E.src === clipOf(i)?.playback; E.solo = !!E.sel; E.playing = true; $("#eplay").innerHTML = icon("pause"); $("#eplay").setAttribute("aria-label", "Duraklat"); show(k, { play: true, at: same && E.want === i?.id && t > i.start_s && t < i.end_s - 0.2 ? t : null }); },
  nudge: (d) => setTrim(d.f, cur()[d.f] + +d.n), here: (d) => setTrim(d.f, now()),
  full: () => { patch("items", E.sel, { start_s: 0, end_s: clipOf(cur()).duration }); },
  split: async () => {
    const i = cur(), t = Math.round(now() * 10) / 10, its = items(), k = its.findIndex((x) => x.id === i.id), nx = its[k + 1]?.pos;
    if (t < i.start_s + 0.5 || t > i.end_s - 0.5) return toast("Önce oynatıp bölmek istediğin yerde duraklat.");
    if (await add("items", { ...i, id: uid(), start_s: t, card: { ...i.card, on: false }, pos: nx === undefined ? i.pos + 1 : (i.pos + nx) / 2, added_by: S.me })) { patch("items", i.id, { end_s: t }); note(E.pid, `“${clipOf(i).title}” klibini ikiye böldü`); }
  },
  twin: async () => { const i = cur(), its = items(), nx = its[its.findIndex((x) => x.id === i.id) + 1]?.pos; await add("items", { ...i, id: uid(), pos: nx === undefined ? i.pos + 1 : (i.pos + nx) / 2, added_by: S.me }); toast("Kopyalandı"); },
  move: (d) => { const k = items().findIndex((i) => i.id === E.sel); moveTo(E.sel, k + +d.n); },
  drop: () => { const i = cur(), t = clipOf(i)?.title; del("items", i.id); note(E.pid, `“${t}” klibini çıkardı`); toast("Klip çıkarıldı", "Geri al", () => add("items", i)); },
  stay: (d) => { const i = cur(); patch("items", i.id, { end_s: Math.min(60, Math.max(1, i.end_s + +d.n)) }, 300); },
  replay: () => { const k = all().findIndex((i) => i.id === E.sel); if (k < 0) return; E.solo = true; E.playing = true; $("#eplay").innerHTML = icon("pause"); show(k, { play: true }); },
  addMedia: () => mediaSheet(),
  addLink: () => {
    sheet("Kick bağlantısıyla ekle", `<form id="al" class="stack"><input type="text" name="u" placeholder="https://kick.com/…/clips/clip_…" aria-label="Klip bağlantısı" autocomplete="off" required><button class="btn main wide">Ekle</button></form>`);
    $("#al").onsubmit = async (e) => { e.preventDefault(); const b = e.submitter; b.disabled = true; try { const c = await backend.kick("clip", { url: e.target.u.value }); S.clips.set(c.id, c); if (!S.streamers.has(c.streamer_id)) for (const s of await backend.list("streamers", [["id", "eq", c.streamer_id]])) S.streamers.set(s.id, s); await addClips(E.pid, [c.id]); await closeSheet(); } catch (err) { oops(err); b.disabled = false; } };
  },
  projectMenu: () => {
    const p = S.projects.get(E.pid);
    sheet(p.name, `<button class="btn wide" id="pc">${icon("copy")} Projenin kopyasını çıkar</button><button class="btn bad wide" id="pd">${icon("trash")} Projeyi sil</button>`);
    $("#pc").onclick = async () => { const its = projectItems(p.id); await closeSheet(); const q = await newProject(p.name + " kopya"); if (!q) return; if (its.length) await backend.insert("items", its.map((i) => ({ ...i, id: uid(), project_id: q.id }))); patch("projects", q.id, { format: p.format, card: p.card, fade: p.fade, level: p.level, intro: p.intro || null, outro: p.outro || null }); location.hash = "#/proje/" + q.id; };
    $("#pd").onclick = () => confirmSheet("Proje silinsin mi?", `“${p.name}” herkes için silinir. Drive'daki videosu ve yalnızca bu projede kullanılan kendi medyan da kalıcı olarak silinir. Bu geri alınamaz. Kick klipleri ve favoriler durur.`, "Projeyi sil", () => { location.hash = "#/projeler"; delProject(p.id); });
  },
  makeSheet: () => {
    const p = () => S.projects.get(E.pid); if (!items().length) return toast("Önce projeye klip ekle."); if (J.pid) return toast("Şu an bir video hazırlanıyor.");
    if (!canMake()) return toast("Bu tarayıcı video hazırlayamıyor. Güncel Chrome veya Safari ile dene.");
    const every = all().filter((i) => i.end);
    let q = store.get("quality", matchMedia("(pointer: coarse)").matches ? "hizli" : "iyi");
    const x = { format: p().format, level: p().level, fade: p().fade }, keep = () => { store.set("quality", q); patch("projects", E.pid, { ...x }); }; // düğmeye basılana kadar kaydedilmez
    const go = () => { $("#mk").innerHTML = `<div><b>Biçim</b><div class="chips flow" style="margin-top:8px">${[["16:9", "Yatay video"], ["9:16", "Dikey (Shorts)"]].map(([v, n]) => `<button class="chip" data-f="${v}" aria-pressed="${x.format === v}">${n}</button>`).join("")}</div></div><div><b>Kalite</b><div class="chips flow" style="margin-top:8px">${Object.entries(QUALITIES).map(([k, v]) => `<button class="chip" data-q="${k}" aria-pressed="${q === k}">${v.name} <span class="n">${v.hint}</span></button>`).join("")}</div></div>
      <div>${[["level", "Klip seslerini dengele", "Kısık ve bağıran klipleri yakın seviyeye getirir."], ["fade", "Yumuşak geçiş", "Klipler arası kısa kararma."]].map(([k, n, h]) => `<label class="toggle"><span>${n}${h ? `<br><small class="dim">${h}</small>` : ""}</span><input type="checkbox" data-t="${k}" ${x[k] ? "checked" : ""}></label>`).join("")}</div>
      <p class="small dim">${items().length} klip${every.length ? " (" + every.map((i) => i.id).join(" ve ") + " ile)" : ""}, ${time(total(all()))}. Yaklaşık ${mb((total(all()) * QUALITIES[q].bitrate) / 8)}. Video bu cihazda hazırlanır, sonra kendiliğinden Drive'a kaydedilir. Bitene kadar ekranı açık tut.</p><div class="two stick"><button class="btn" data-keep>Yalnızca kaydet</button><button class="btn main" data-go>Hazırla</button></div>`; };
    sheet("Videoyu hazırla", `<div class="stack" id="mk"></div>`); go();
    $("#mk").onclick = async (e) => { const f = e.target.closest("[data-f]"), k = e.target.closest("[data-q]"); if (f) x.format = f.dataset.f; else if (k) q = k.dataset.q; else if (e.target.closest("[data-keep]")) { keep(); await closeSheet(); return toast("Ayarlar kaydedildi"); } else if (e.target.closest("[data-go]")) { keep(); await closeSheet(); return run(E.pid, q); } else return; go(); };
    $("#mk").onchange = (e) => { x[e.target.dataset.t] = e.target.checked; go(); };
  },
  cancelJob: () => J.ctrl?.abort(), result: () => result(E.pid), getRender: () => getRender(E.pid), saveRender: (d) => saveRender(d.id), ytSheet: (d) => ytSheet(d.id),
};
