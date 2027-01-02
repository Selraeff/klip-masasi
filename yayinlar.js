// Canlı sayfası: kim yayında, hangi yayın her zamankinden farklı izlendi, gün gün bütün yayınlar. Yayının kendisi izle.js'te açılır.
import { part, strip } from "./app.js";
import { backend, LIGHT } from "./backend.js";
import { addDays, dayOf, dayStart } from "./kick.js";
import { words } from "./kirp.js";
import { warm } from "./player.js";
import { S, activeStreamers, render, vals } from "./state.js";
import { $, clock, closeSheet, count, dayName, esc, icon, mascot, oops, people, sheet, shortDay, store, weekday } from "./ui.js";

const today = () => dayOf(Date.now());
const airs = new Map();
const A = { from: today(), to: today(), q: "", shown: 24, key: "", busy: false, all: false };
const CLEAN = { sort: "odd", x: 0, only: "", size: "", len: "", roles: new Set(), cats: new Set(), noSub: false, noMature: false };
const F = { ...CLEAN, sort: store.get("airsort", "odd"), roles: new Set(), cats: new Set() };
const SORTS = [["odd", "Her zamankine göre"], ["crowd", "En çok izlenen"], ["chat", "Sohbeti en hızlı"], ["new", "En yeni"], ["long", "En uzun"]];

// ---- bir yayını yayıncının kendi olağanıyla karşılaştırma ----
export const alive = (a) => a.live && Date.now() - a.beat < 900000;
/** Aynı anda kaç kişi izledi: canlıda şu an, bitmişte görülen en yüksek sayı */
export const crowdOf = (a) => (alive(a) ? nowOf(a) : Math.max(a.peak || 0, a.last || 0)) || 0;
export const times = (x) => (x >= 10 ? String(Math.round(x)) : x.toFixed(1).replace(".", ",").replace(",0", ""));
/** Yayını olağandışı yapan şeyler, en belirgini başta: [{k, x: kaç katı, v: bu yayında, u: genelde}] */
export function signals(a) {
  const out = [], see = (k, v, u, least) => { if (u > 0 && v >= least && v / u >= 1.5) out.push({ k, x: v / u, v, u, id: a.id }); };
  if (alive(a)) see("now", nowOf(a), a.u_last, 15);
  else {
    if (a.u_dur > 0) { const fair = Math.max(1, Math.sqrt(a.dur / a.u_dur)); if (a.views / fair / a.u_views >= 1.5) see("views", a.views, a.u_views, 150); } // uzun yayın zaten daha çok izlenir
    see("last", a.last, a.u_last, 15);
  }
  see("peak", a.peak, a.u_peak, 15); see("chat", a.chat_avg, a.u_chat, 4);
  const mean = a.seen > 7 ? a.total / a.seen : 0; if (mean && a.peak >= 20 && a.peak / mean >= 2.2) out.push({ k: "jump", x: a.peak / mean, v: a.peak, u: mean });
  return out.sort((x, y) => y.x - x.x);
}
const n = (x) => count(Math.round(x));
export const SAY = {
  now: (s) => [`şu an her zamankinin ${times(s.x)} katı izleniyor`, `<span data-now="${s.id}">${people(s.v)}</span> kişi izliyor, genelde ${people(s.u)}`],
  views: (s) => [`her zamankinin ${times(s.x)} katı izlendi`, `${n(s.v)} izlenme, genelde ${n(s.u)}`],
  last: (s) => [`her zamankinden kalabalıktı`, `Biterken ${people(s.v)} kişi vardı, genelde ${people(s.u)}`],
  peak: (s) => [`en kalabalık anında ${times(s.x)} katına çıktı`, `En çok ${people(s.v)} kişi, genelde ${people(s.u)}`],
  chat: (s) => [`sohbeti ${times(s.x)} kat hızlıydı`, `Dakikada ${n(s.v)} mesaj, genelde ${n(s.u)}`],
  jump: (s) => [`bir anda ${times(s.x)} katına çıktı`, `Ortalama ${people(s.u)} kişiyken ${people(s.v)} oldu`],
};
const oddOf = (a) => signals(a)[0]?.x || 0;

// ---- veri ----
const mine = (a) => !a.gone && S.streamers.get(a.streamer_id)?.active;
const edge = () => dayStart(addDays(A.to, 1));
async function readLive() {
  const rows = await backend.list("airs", [["live", "eq", true]], LIGHT), on = new Set(rows.map((r) => r.id));
  let ended = false; for (const a of airs.values()) if (a.live && !on.has(a.id)) { a.live = false; ended = true; }
  rows.forEach((r) => airs.set(r.id, r)); render();
  return ended;
}
async function readDays() {
  const key = A.from + A.to; A.busy = A.key !== key;
  try { const rows = await backend.list("airs", [["start", "gte", dayStart(A.from) - 14 * 3600000], ["start", "lt", edge()]], LIGHT); rows.forEach((r) => airs.set(r.id, r)); A.key = key; } finally { A.busy = false; render(); }
}
// ---- anlık izleyici: sayı doğrudan Kick'ten okunur. Sunucunun sayımı iki dakikada birdir, çizelgeyi besler; Kick'e ulaşılamazsa o görünür. ----
const fresh = new Map(), nums = new Map(); let quiet = 0, misses = 0; // fresh: yayın -> {v, at}; nums: yayın -> Kick'teki sıra numarası
const ask = async (p) => { const r = await fetch("https://kick.com/" + p, { cache: "no-store", credentials: "omit", signal: AbortSignal.timeout(8000) }); if (!r.ok) throw new Error("Kick " + r.status); return r.json(); };
export const freshOf = (a) => { const f = fresh.get(a.id); return f && f.at > a.beat ? f : null; };
/** Şu an kaç kişi izliyor (gizliyse null) */
export const nowOf = (a) => { const f = freshOf(a); return f ? f.v : a.now; };
/** Canlı yayınların sayısını tazeler; değişen varsa true */
export async function freshen(list) {
  list = list.filter((a) => alive(a) && !a.hide).slice(0, 40); if (!list.length || Date.now() < quiet) return false;
  try {
    const news = list.filter((a) => !nums.has(a.id)); let lost = null;
    for (let i = 0; i < news.length; i += 6) await Promise.all(news.slice(i, i + 6).map(async (a) => { try { const d = (await ask(`api/v2/channels/${S.streamers.get(a.streamer_id).slug}/livestream`)).data; nums.set(a.id, d && Math.abs(Date.parse(d.created_at) - a.start) < 600000 ? d.id : 0); } catch (e) { lost = e; } }));
    const ids = list.map((a) => nums.get(a.id)).filter(Boolean); if (!ids.length) { if (lost) throw lost; return false; }
    const by = new Map((await ask("current-viewers?" + ids.map((x) => "ids[]=" + x).join("&"))).map((x) => [x.livestream_id, x])); let moved = false;
    for (const a of list) { const x = by.get(nums.get(a.id)); if (!x || (!x.viewers && a.now > 20)) continue; const v = x.show_view_count === false ? null : x.viewers; if (v !== nowOf(a)) moved = true; fresh.set(a.id, { v, at: Date.now() }); }
    misses = 0; return moved;
  } catch (e) { console.warn("Anlık izleyici:", e); if (++misses > 2) { misses = 0; quiet = Date.now() + 300000; } return false; }
}
/** Ekrandaki sayılar yerinde değişir; liste yeniden çizilmez, elin altından kaymaz */
export const paint = () => { for (const el of document.querySelectorAll("[data-now]")) { const v = fresh.get(el.dataset.now)?.v; if (v != null && el.textContent !== people(v)) el.textContent = people(v); } };
const open = () => S.ready && !document.hidden && ["klipler", "canli"].includes(location.hash.split("/")[1] || "klipler");
const quick = async () => { if (open() && (await freshen(liveAirs()))) paint(); };
setInterval(quick, 20000);

let asked = 0, days = 0;
/** Açık sayfada verinin tazelenmesi. Sayımı sunucudaki zamanlayıcı yapar; gecikirse buradan dürtülür. */
async function tick(now = false) {
  const page = location.hash.split("/")[1] || "klipler"; if (!open()) return;
  try {
    const ended = await readLive(); quick(); const last = Math.max(0, ...[...airs.values()].map((a) => a.beat || 0));
    if (page === "canli" && (now || ended || Date.now() - days > 300000)) { days = Date.now(); await readDays(); }
    if (last < Date.now() - 170000 && asked < Date.now() - 100000) { asked = Date.now(); const r = await backend.air("pulse"); if (!r?.fresh) { await readLive(); if (page === "canli") await readDays(); } }
  } catch (e) { console.warn("Yayınlar:", e); if (now) oops(e); }
}
setInterval(tick, 60000);
export const look = () => tick();
document.addEventListener("visibilitychange", () => { if (!document.hidden) tick(); });
export const liveAirs = () => [...airs.values()].filter((a) => alive(a) && mine(a)).sort((a, b) => (nowOf(b) || 0) - (nowOf(a) || 0) || a.start - b.start);
export const known = (id) => airs.get(id);
const finding = new Map();
/** Yayın kaydının adresi. Çoğunu sunucu önceden bulur; kalanı burada bir kez sorulur. */
export function address(a) {
  if (a.master) return Promise.resolve(a.master);
  if (!finding.has(a.id)) finding.set(a.id, backend.air("open", { id: a.id }).then((r) => { const k = airs.get(a.id); if (k) k.master = r.master; return (a.master = r.master); }).finally(() => finding.delete(a.id)));
  return finding.get(a.id);
}

// ---- küçük parçalar ----
export const thumbOf = (a) => (alive(a) ? `https://web.kick.com/api/v1/channels/${a.streamer_id}/thumbnail.jpeg?height=360` : `https://web.kick.com/api/v1/videos/${a.id}/thumbnail.jpeg`);
const bars = (list, cls = "") => { const l = list?.length > 3 ? list : null, m = l && Math.max(1, ...l); return l ? `<svg class="spark ${cls}" viewBox="0 0 ${l.length * 6 - 2} 24" preserveAspectRatio="none" aria-hidden="true">${l.map((v, i) => { const h = Math.max(1.5, (v / m) * 24); return `<rect x="${i * 6}" y="${(24 - h).toFixed(1)}" width="4" height="${h.toFixed(1)}" rx="1.5"/>`; }).join("")}</svg>` : ""; };
const shape = (a) => bars(alive(a) ? a.recent : a.mini);
const badge = (x) => (x >= 1.5 ? `<span class="odd">${icon("spark")} ${times(x)} kat</span>` : "");
const facts = (a) => [alive(a) ? (nowOf(a) === null ? "İzleyici gizli" : `<b data-now="${a.id}">${people(nowOf(a))}</b> izliyor`) : a.views ? `<b>${count(a.views)}</b> izlenme` : crowdOf(a) ? `en çok <b>${people(crowdOf(a))}</b> kişi` : "", a.chat_avg ? `dakikada ${n(a.chat_avg)} mesaj` : ""].filter(Boolean).join(" · ");
const since = (a) => { const d = dayOf(a.start), t = today(); return `${d === t ? "" : d === addDays(t, -1) ? "Dün " : dayName(d) + " "}${clock(a.start)}`; };
function airCard(a) {
  const s = S.streamers.get(a.streamer_id), on = alive(a), long = on ? (Date.now() - a.start) / 1000 : a.dur;
  return `<article class="clip air"><a class="thumb" href="#/yayin/${a.id}" aria-label="${esc(s.name)}, ${esc(a.title)}"><img src="${esc(thumbOf(a))}" alt="" loading="lazy">${on ? '<span class="tag m live">CANLI</span>' : a.open ? "" : '<span class="tag m">Abonelere özel</span>'}<span class="tag">${words(Math.max(60, Math.round(long / 60) * 60))}</span>${shape(a)}</a>
    <a class="txt" href="#/yayin/${a.id}" tabindex="-1"><h3 class="cut">${esc(s.name)} ${badge(oddOf(a))}</h3><p class="meta two2">${esc(a.title)}</p><p class="meta cut">${facts(a)}</p><p class="meta cut">${since(a)}${a.category ? " · " + esc(a.category) : ""}</p></a></article>`;
}
/** Klipler ve Canlı sayfasındaki sıra: şu an yayında olanlar, çok izlenen başta */
export const stripHtml = (link) => { const l = liveAirs(); return !l.length ? "" : (link ? `<a class="who" data-k="all" href="#/canli"><span class="ring on">${icon("live")}<span class="n">${l.length}</span></span><span class="cut">Canlı</span></a>` : "") + l.map((a) => { const s = S.streamers.get(a.streamer_id); return `<a class="who" data-k="${a.id}|${esc(s.avatar)}" href="#/yayin/${a.id}" aria-label="${esc(s.name)} canlı yayını"><span class="ring on"><b>${esc([...s.name][0].toLocaleUpperCase("tr"))}</b>${s.avatar ? `<img src="${esc(s.avatar)}" alt="" loading="lazy">` : ""}<span class="n" ${nowOf(a) === null ? ">canlı" : `data-now="${a.id}">${people(nowOf(a))}`}</span></span><span class="cut">${esc(s.name)}</span></a>`; }).join(""); };

// ---- sayfa ----
const inDays = (a) => a.start < edge() && (a.start >= dayStart(A.from) || (alive(a) && A.to === today()) || (!a.live && a.start + a.dur * 1000 > dayStart(A.from) + 1800000));
const roles = () => vals("roles").sort((a, b) => a.name.localeCompare(b.name, "tr"));
const plain = (t) => String(t).toLocaleLowerCase("tr");
function shownRows() {
  const role = F.roles.size ? new Set(roles().filter((r) => F.roles.has(r.id)).flatMap((r) => r.streamers)) : null, words0 = plain(A.q).split(/\s+/).filter(Boolean), [lo, hi] = (F.len || "0-999").split("-").map(Number);
  const size = (a) => { const u = a.u_last ?? crowdOf(a); return u < 100 ? "s" : u < 1000 ? "m" : "l"; }, long = (a) => (alive(a) ? Date.now() - a.start : a.dur * 1000) / 3600000;
  const rows = [...airs.values()].filter((a) => mine(a) && inDays(a) && (!role || role.has(a.streamer_id)) && (F.only !== "live" || alive(a)) && (F.only !== "past" || !alive(a)) && oddOf(a) >= F.x && (!F.size || size(a) === F.size) && long(a) >= lo && long(a) < hi
    && (!F.cats.size || F.cats.has(a.category)) && !(F.noSub && !a.open) && !(F.noMature && a.mature) && (!words0.length || words0.every((w) => plain(`${S.streamers.get(a.streamer_id).name} ${S.streamers.get(a.streamer_id).rp || ""} ${a.title} ${a.category}`).includes(w))));
  const by = { odd: (a) => oddOf(a) || crowdOf(a) / 1e9, crowd: crowdOf, chat: (a) => a.chat_avg || 0, new: (a) => a.start, long }[F.sort];
  return rows.sort((a, b) => by(b) - by(a) || b.start - a.start);
}
const active = () => [F.x, F.only, F.size, F.len, F.roles.size, F.cats.size, F.noSub, F.noMature].filter(Boolean).length;
const RANGES = () => { const t = today(); return [["Bugün", t, t], ["Dün", addDays(t, -1), addDays(t, -1)], ["Son 3 gün", addDays(t, -2), t], ["Son 7 gün", addDays(t, -6), t]]; };
const go = (a, b) => { const t = today(), low = addDays(t, -30); A.to = b > t ? t : b < low ? low : b; A.from = a > A.to ? A.to : a < low ? low : a; A.shown = 24; A.all = false; render(); readDays().catch(oops); };

function draw() {
  const t = today(), one = A.from === A.to, q = A.q.trim();
  part("aday", one ? `<b>${dayName(A.from)}</b><span>${A.from === t ? "Bugün, " : A.from === addDays(t, -1) ? "Dün, " : ""}${weekday(A.from)}</span>` : `<b>${A.from.slice(0, 7) === A.to.slice(0, 7) ? +A.from.slice(8) : shortDay(A.from)} – ${shortDay(A.to)}</b><span>${(Date.parse(A.to) - Date.parse(A.from)) / 86400000 + 1} gün</span>`);
  $("#anext").disabled = A.to >= t; $("#anext").style.opacity = A.to >= t ? 0.3 : 1;
  part("aquick", RANGES().map(([name, a, b]) => `<button class="chip" data-a="airRange" data-from="${a}" data-to="${b}" aria-pressed="${A.from === a && A.to === b}">${name}</button>`).join("") + `<button class="chip" data-a="airDay">Gün seç</button>`);
  const on = A.to === t && !q ? stripHtml(false) : ""; $("#alive").hidden = !on; strip("alives", on);
  const rows = shownRows(), af = active(), seen = new Set(), odd = af || q ? [] : rows.filter((a) => oddOf(a) >= 1.5).sort((a, b) => oddOf(b) - oddOf(a)).filter((a) => !seen.has(a.streamer_id) && seen.add(a.streamer_id)); // her yayıncıdan en belirgini
  part("aodd", odd.length ? `<div class="dayhead"><h2>Dikkat çekenler</h2>${odd.length > 3 ? `<button class="chip" data-a="airAll">${A.all ? "Daralt" : `Hepsi (${odd.length})`}</button>` : ""}</div><div class="odds">${odd.slice(0, A.all ? 99 : 3).map(oddCard).join("")}</div>` : "");
  part("astatus", `<span class="num">${A.busy && !rows.length ? '<i class="busy"></i> Yayınlar geliyor' : `${rows.length} yayın`}</span><span style="flex:1"></span><button data-a="airFilters" style="min-height:44px;font-weight:800;font-size:15px;color:var(--main)">${SORTS.find((s) => s[0] === F.sort)[1]}${af ? `, ${af} filtre` : ""}</button>`);
  part("agrid", !activeStreamers().length ? `<div class="empty">${mascot()}<b>Önce yayıncı ekle</b><p>Takip ettiğin yayıncıların yayınları burada listelenir.</p><button class="btn main" data-a="findStreamer">${icon("plus")} Yayıncı ekle</button></div>`
    : rows.length ? `<div class="grid">${rows.slice(0, A.shown).map(airCard).join("")}</div>${rows.length > A.shown ? `<button class="btn wide" style="margin-top:16px" data-a="airMore">Daha fazla göster (${rows.length - A.shown})</button>` : ""}`
    : A.busy ? "" : `<div class="empty">${mascot()}<b>${af || q ? "Buna uyan yayın yok" : "Bu günde yayın yok"}</b>${af || q ? `<button class="btn main" data-a="airClear">Filtreleri temizle</button>` : `<button class="btn main" data-a="airShift" data-n="-1">Bir önceki güne bak</button>`}</div>`);
}
function oddCard(a) {
  const s = S.streamers.get(a.streamer_id), [top, ...rest] = signals(a), [head, sub] = SAY[top.k](top);
  return `<a class="oddcard" href="#/yayin/${a.id}"><span class="row"><img class="ava l" src="${esc(s.avatar)}" alt=""><span class="grow"><b>${esc(s.name)}</b> ${head}<span class="small dim" style="display:block">${sub}${rest[0] ? ". " + SAY[rest[0].k](rest[0])[1] : ""}</span></span></span>${shape(a)}<span class="row small"><span class="grow cut dim">${alive(a) ? "Şu an yayında" : since(a)}${a.category ? " · " + esc(a.category) : ""}</span><b class="why">Neden? ${icon("right")}</b></span></a>`;
}
export const view = {
  html: () => `<header class="hero"><div class="day"><button class="ico" data-a="airShift" data-n="-1" aria-label="Önceki gün">${icon("left")}</button><button class="title" data-a="airDay" id="aday"></button><button class="ico" data-a="airShift" data-n="1" aria-label="Sonraki gün" id="anext">${icon("right")}</button></div><div class="chips" id="aquick"></div></header>
    <div class="in"><section id="alive" hidden><div class="dayhead" style="margin-top:4px"><h2>Şu an yayında</h2></div><div class="whos" id="alives"></div></section><div id="aodd"></div>
    <div class="searchbar"><input type="search" id="aq" placeholder="Yayıncı, başlık veya kategori ara" aria-label="Yayın ara" autocomplete="off" value="${esc(A.q)}"><button class="ico" data-a="airFilters" aria-label="Filtreler">${icon("filter")}</button></div>
    <div id="astatus" class="row small dim wrap" style="min-height:44px"></div><div id="agrid"></div></div>`,
  draw, enter: () => { warm(); return tick(true); },
};
document.addEventListener("input", (e) => { if (e.target.id === "aq") { A.q = e.target.value; A.shown = 24; render(); } });

function filters() {
  // Kliplerdeki gibi: seçimler yalnızca "göster" ile kalır, çarpı eski haline döndürür.
  const before = { ...F, roles: new Set(F.roles), cats: new Set(F.cats) }; let ok = false;
  const seg = (k, list) => `<div class="chips flow">${list.map(([v, name]) => `<button class="chip" data-k="${k}" data-v="${v}" aria-pressed="${String(v) === String(F[k])}">${name}</button>`).join("")}</div>`, box = (name, html, note = "") => `<div><b>${name}</b>${note ? `<p class="small dim">${note}</p>` : ""}<div style="height:8px"></div>${html}</div>`;
  const cats = new Map(); for (const a of airs.values()) if (mine(a) && inDays(a) && a.category) cats.set(a.category, (cats.get(a.category) || 0) + 1); for (const c of F.cats) if (!cats.has(c)) cats.set(c, 0);
  const list = [...cats].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "tr"));
  const draw = () => { $("#af").innerHTML = `${box("Sıralama", seg("sort", SORTS))}
    ${box("Yayıncının kendi normaline göre", seg("x", [[0, "Hepsi"], [1.5, "1,5 kat üstü"], [2, "2 kat üstü"], [3, "3 kat üstü"]]), "Az izlenen bir yayıncıda olan biten de böyle öne çıkar.")}
    ${box("Yayıncının büyüklüğü", seg("size", [["", "Hepsi"], ["s", "Küçük, 100 altı"], ["m", "Orta, 100–1000"], ["l", "Büyük, 1000 üstü"]]), "Genelde aynı anda kaç kişi izliyor?")}
    ${box("Hangi yayınlar?", seg("only", [["", "Hepsi"], ["live", "Şu an canlı"], ["past", "Bitmiş"]]))}
    ${box("Süre", seg("len", [["", "Hepsi"], ["0-2", "2 saatten kısa"], ["2-5", "2–5 saat"], ["5-999", "5 saatten uzun"]]))}
    ${S.roles.size ? box("Roller", `<div class="chips flow">${roles().map((r) => `<button class="chip" data-role="${r.id}" aria-pressed="${F.roles.has(r.id)}"><span class="dot" style="--c:${esc(r.color)}"></span>${esc(r.name)}</button>`).join("")}</div>`) : ""}
    ${list.length ? box("Kategori", `<div class="chips flow">${list.map(([c, x]) => `<button class="chip" data-cat="${esc(c)}" aria-pressed="${F.cats.has(c)}" style="max-width:100%"><span class="cut">${esc(c)}</span><span class="n num">${x}</span></button>`).join("")}</div>`) : ""}
    <div>${[["noSub", "Abonelere özel yayınları gizle"], ["noMature", "18+ etiketlileri gizle"]].map(([k, name]) => `<label class="toggle"><span>${name}</span><input type="checkbox" data-t="${k}" ${F[k] ? "checked" : ""}></label>`).join("")}</div>
    <div class="two stick"><button class="btn" data-clear>Temizle</button><button class="btn main" data-close data-ok>${shownRows().length} yayını göster</button></div>`; };
  sheet("Yayınları sırala ve filtrele", `<div class="stack" id="af"></div>`, { closed: () => { if (!ok) Object.assign(F, before); store.set("airsort", F.sort); render(); } }); draw();
  const flip = (set, v) => (set.has(v) ? set.delete(v) : set.add(v));
  $("#af").addEventListener("click", (e) => { if (e.target.closest("[data-ok]")) ok = true; });
  $("#af").onclick = (e) => { const k = e.target.closest("[data-k]"), r = e.target.closest("[data-role]"), c = e.target.closest("[data-cat]"); if (k) F[k.dataset.k] = k.dataset.k === "x" ? +k.dataset.v : k.dataset.v; else if (r) flip(F.roles, r.dataset.role); else if (c) flip(F.cats, c.dataset.cat); else if (e.target.closest("[data-clear]")) clear(); else return; A.shown = 24; const at = $("#sheet").scrollTop; draw(); $("#sheet").scrollTop = at; render(); };
  $("#af").onchange = (e) => { F[e.target.dataset.t] = e.target.checked; draw(); render(); };
}
const clear = () => Object.assign(F, CLEAN, { sort: F.sort, roles: new Set(), cats: new Set() });
function daySheet() {
  sheet("Hangi günün yayınları?", `<form id="ad" class="stack"><label class="f">Gün<input type="date" name="d" value="${A.to}" min="${addDays(today(), -30)}" max="${today()}" required></label><p class="small dim">Kick yayın kayıtlarını yaklaşık 30 gün tutuyor.</p><button class="btn main wide">Yayınları göster</button></form>`);
  $("#ad").onsubmit = async (e) => { e.preventDefault(); const d = e.target.d.value; await closeSheet(); go(d, d); };
}

// ---- yayıncının profilindeki liste ----
/** Yayıncının Kick'te duran bütün yayınları; her zamankinden farklı olanlar çizelgede belli olur. */
export async function streamerBox(el, sid) {
  let rows = [], open = false, busy = true;
  const draw = () => {
    if (!el.isConnected) return; const l = rows.filter((a) => !a.gone).sort((a, b) => b.start - a.start), old = l.filter((a) => !alive(a) && a.views).slice(0, 24).reverse(), most = Math.max(1, ...old.map((a) => a.views)), usual = old[0]?.u_views;
    const html = `<h3>Yayınları</h3>${!l.length ? `<p class="dim">${busy ? '<i class="busy"></i> Yayınlar geliyor' : "Kick'te duran yayın kaydı yok."}</p>` : `${old.length > 3 ? `<div class="aired"><p class="small dim">Yayın başına izlenme, eskiden yeniye. Parlak olanlar genelin en az 1,5 katı.</p><div class="cols">${old.map((a) => `<a href="#/yayin/${a.id}" data-go class="${usual && a.views >= usual * 1.5 ? "hi" : ""}" style="--h:${Math.max(4, Math.round((a.views / most) * 100))}%" title="${esc(since(a))}: ${count(a.views)} izlenme" aria-label="${esc(since(a))}, ${count(a.views)} izlenme"></a>`).join("")}${usual ? `<i style="--h:${Math.round((usual / most) * 100)}%"><span>genelde ${n(usual)}</span></i>` : ""}</div></div>` : ""}
      <div class="stack" style="gap:8px">${l.slice(0, open ? 99 : 5).map((a) => `<a class="pick airrow" href="#/yayin/${a.id}" data-go><span class="pic"><img src="${esc(thumbOf(a))}" alt="" loading="lazy">${alive(a) ? '<span class="tag m live">CANLI</span>' : ""}</span><span class="grow"><b class="cut" style="display:block">${location.hash === `#/yayin/${a.id}` ? "İzlediğin: " : ""}${alive(a) ? "Şu an yayında" : `${dayName(dayOf(a.start))} ${new Date(a.start).toLocaleDateString("tr-TR", { weekday: "short" })}`}</b><span class="small dim cut" style="display:block">${clock(a.start)} · ${words(Math.round((alive(a) ? Date.now() - a.start : a.dur * 1000) / 60000) * 60)}${a.open ? "" : " · abonelere özel"}</span><span class="small cut" style="display:block">${facts(a)}</span></span>${badge(oddOf(a))}</a>`).join("")}</div>${l.length > 5 && !open ? `<button class="btn wide" style="margin-top:10px" data-more>Bütün yayınları göster (${l.length})</button>` : ""}`}`;
    if (el.dataset.h !== html) { el.dataset.h = html; el.innerHTML = html; }
  };
  el.onclick = async (e) => { const a = e.target.closest("[data-go]"); if (e.target.closest("[data-more]")) { open = true; draw(); } else if (a) { e.preventDefault(); await closeSheet(); location.hash = a.getAttribute("href"); } };
  const read = async () => { rows = await backend.list("airs", [["streamer_id", "eq", sid]], LIGHT); rows.forEach((r) => airs.set(r.id, r)); draw(); };
  draw();
  try { await read(); await backend.air("streams", { id: sid }); busy = false; await read(); for (const a of rows.filter((a) => !a.gone && a.open && !a.master).sort((x, y) => y.start - x.start).slice(0, 4)) if (el.isConnected) await address(a).catch(() => {}); } catch (e) { busy = false; console.warn("Yayınlar:", e); draw(); } // ilk sıradakiler dokunulmadan hazırlanır
}

export const actions = {
  airShift: (d) => { const k = (Date.parse(A.to) - Date.parse(A.from)) / 86400000 + 1, b = addDays(A.to, k * d.n); go(addDays(b > today() ? today() : b, 1 - k), b); }, airRange: (d) => go(d.from, d.to), airDay: daySheet, airFilters: filters, airMore: () => { A.shown += 24; render(); }, airAll: () => { A.all = !A.all; render(); },
  airClear: () => { clear(); A.q = ""; $("#aq").value = ""; render(); },
};
