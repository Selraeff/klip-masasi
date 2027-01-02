import { backend, isLocal } from "./backend.js";
import { addDays, dayOf, dayStart } from "./kick.js";
import * as editor from "./editor.js";
import { packPicks, packsSheet } from "./kutuphane.js";
import { addRoomFav, forgetFaces, hide, isRoomList, roomEmoji, roomLabel, roomListId, S, KEEPS, activeStreamers, add, addClips, addFav, clipFavs, connect, del, lengthOf, favChoice, isOn, listFavs, liveFav, meP, needClips, newProject, patch, peopleIn, projectItems, projects, render, setPaint, setTarget, span, streamer, streamerName, target, total, vals, withEnds, workingOn } from "./state.js";
import { $, ago, clock, closeSheet, count, dayName, esc, face, icon, initial, left, mascot, mb, oops, photo, pics, sheet, sheetOpen, shortDay, store, time, toast, uid, weekday } from "./ui.js";
import { attach, detach } from "./player.js";
import { addMedia } from "./media.js";
import { linkSheet } from "./baglanti.js";
import * as yayinlar from "./yayinlar.js";
import * as izle from "./izle.js";
import { edges } from "./yayin.js";
import { dropOldVideos } from "./studio.js";
import { faceSheet } from "./yuz.js";

const today = () => dayOf(Date.now());
// Tarih aralığı {from, to, ta, tb}: ta ilk günün başlangıç, tb son günün bitiş saati ("20:30"); boşsa bütün gün.
const moment = (d, t) => dayStart(d) + (t ? t.split(":").reduce((h, m) => h * 60 + +m, 0) * 60000 : 0);
const overnight = (r) => r.ta && r.tb && r.from === r.to && r.tb < r.ta; // 20:00 – 02:00 ertesi güne geçer
const inTime = (r, ms) => ms >= moment(r.from, r.ta) && ms < (r.tb ? moment(overnight(r) ? addDays(r.to, 1) : r.to, r.tb) + 60000 : dayStart(addDays(r.to, 1)));
const hours = (r) => (r.ta || r.tb ? `${r.ta || "00:00"} – ${r.tb || "24:00"}` : "");
const hourChip = (r, a) => (hours(r) ? `<button class="chip" data-a="${a}" aria-pressed="true" aria-label="Saat ${hours(r)}, sıfırla">${hours(r)} ${icon("x")}</button>` : "");
const V = { from: today(), to: today(), ta: "", tb: "", roles: new Set(), sts: new Set(), q: "", min: 0, len: "", cats: new Set(), hideFav: false, hideUsed: false, hideMature: false, sort: store.get("sort", "views"), shown: 48, rows: [], rowsFor: "", posts: [], postsFor: "", busy: false, errors: {}, kick: false, rooms: new Set(), dcSts: store.get("dcs", []), dcFor: "" };
const COLORS = ["#e8365a", "#e08600", "#b59a00", "#0b9a5b", "#0893a8", "#3b6cf6", "#9a4be0", "#6b7280"];
const EMOJIS = ["❤️", "😂", "🔥", "🤯", "😱", "🥹", "💀", "🎮", "⚽", "🎤", "🏆", "⭐", "🍿", "👀", "🎬", "🫙"];
const SORTS = [["views", "En çok izlenen"], ["new", "En yeni"], ["old", "En eski"], ["long", "En uzun"], ["short", "En kısa"]];
const LENS = [["", "Hepsi"], ["0-30", "30 sn altı"], ["30-60", "30–60 sn"], ["60-999", "1 dk üstü"]];
const MINS = [0, 50, 100, 500, 1000, 5000];

// ---- çizim: her bölüm yalnızca değişince yenilenir, yazı yazılan kutular bozulmaz ----
const drawn = new Map();
export function part(id, html) {
  const el = document.getElementById(id);
  if (el && drawn.get(id) !== html) { drawn.set(id, html); el.innerHTML = html; }
}
const route = () => { const [, page = "klipler", id] = location.hash.split("/"); return { page, id }; };
let shell = "", was = null;
function frame(key, html) {
  if (shell === key) return false;
  shell = key; drawn.clear();
  $("#app").innerHTML = `<main>${html}</main><nav class="tabs" id="tabs" aria-label="Bölümler"></nav><div id="dock"></div>`;
  scrollTo(0, 0);
  return true;
}
let stq = ""; // Yayıncılar sayfasındaki arama
const TABS = [["klipler", "clip", "Klipler"], ["canli", "live", "Canlı"], ["favoriler", "heart", "Favoriler"], ["projeler", "film", "Projeler"], ["yayincilar", "user", "Yayıncılar"], ["ekip", "team", "Ekip"]];
const PARENT = { yayin: "canli", liste: "favoriler", kisi: "favoriler", proje: "projeler" };

const views = {
  klipler: { html: () => `
      <header class="hero"><div class="day"><button class="ico" data-a="shift" data-n="-1" aria-label="Önceki gün">${icon("left")}</button><button class="title" data-a="dates" id="daytitle"></button><button class="ico" data-a="shift" data-n="1" aria-label="Sonraki gün" id="nextday">${icon("right")}</button></div>
      <div class="chips" id="quick"></div></header>
      <div class="in"><div class="whos onair" id="onair" aria-label="Şu an yayında"></div><div class="whos" id="who"></div><div class="searchbar"><input type="search" id="q" placeholder="Klip, yayıncı veya oda ara" aria-label="Klip ara" value="${esc(V.q)}"><button class="ico" data-a="filters" aria-label="Filtreler">${icon("filter")}</button></div>
      <button class="btn wide" style="margin-top:10px" data-a="pasteLink">${icon("link")} Yayından bölüm ekle</button>
      <div id="status" class="row small dim wrap" style="min-height:44px"></div><div id="grid"></div></div>`, draw: drawClips, enter: () => { loadClips(); yayinlar.look(); } },
  canli: yayinlar.view,
  yayin: izle.view,
  favoriler: { html: () => `<header class="hero title"><div><h1>Favoriler</h1></div><button class="btn" data-a="editList">${icon("plus")} Liste aç</button>${mascot()}</header><div class="in" id="lists"></div>`, draw: drawLists },
  liste: { html: () => `<div id="list"></div>`, draw: (id) => drawFavs("l:" + id) },
  kisi: { html: () => `<div id="list"></div>`, draw: (id) => drawFavs("p:" + id) },
  projeler: { html: () => `<header class="hero title"><div><h1>Projeler</h1></div><button class="ico corner" data-a="packs" aria-label="Proje ayarları">${icon("gear")}</button><button class="btn" data-a="createProject">${icon("plus")} Proje oluştur</button>${mascot()}</header><div class="in" id="projs"></div>`, draw: drawProjects },
  proje: editor.view,
  yayincilar: { html: () => `<header class="hero title"><div><h1>Yayıncılar</h1></div><button class="btn" data-a="findStreamer">${icon("plus")} Yayıncı ekle</button>${mascot()}</header><div class="in stack"><div class="searchbar" id="sfind" style="margin-top:4px"><input type="search" id="sq" placeholder="Takip ettiklerinde ara" aria-label="Yayıncı ara" autocomplete="off" value="${esc(stq)}"><span id="sqb"></span></div><div id="roles"></div><div id="sts"></div></div>`, draw: drawStreamers },
  ekip: { html: () => `<header class="hero title"><div><h1>Ekip</h1></div>${mascot()}</header><div class="in stack" id="team"></div>`, draw: drawTeam },
};

function paint() {
  if (!S.ready) return;
  let { page, id } = route();
  if (!views[page]) page = "klipler";
  const v = views[page], fresh = frame(page + (id || ""), "");
  if (fresh) { was?.leave?.(); was = v; document.body.dataset.page = page; $("main").innerHTML = v.html(id); }
  part("tabs", TABS.map(([k, ic, n]) => `<a href="#/${k}" ${k === page || PARENT[page] === k ? 'aria-current="page"' : ""}>${icon(ic)}<span>${n}</span></a>`).join(""));
  v.draw(id);
  if (fresh) v.enter?.(id);
  backend.lookAt(page === "proje" ? id : null);
  const p = ["klipler", "liste", "kisi"].includes(page) ? target() : null, items = p ? projectItems(p.id) : [];
  part("dock", page === "yayin" ? izle.view.dock() : editor.jobBar(page === "proje" && id) || (p ? `<div class="dock"><a class="grow cut" href="#/proje/${p.id}"><b>${esc(p.name)}</b><br><span class="small num">${items.length} klip, ${time(items.length ? total(withEnds(p.id)) : 0)}</span></a><button class="ico" data-a="pickProject" aria-label="Projeyi değiştir">${icon("down")}</button><a class="btn sun" href="#/proje/${p.id}">Aç</a></div>` : ""));
  refreshSheet?.(); editor.watch();
}
setPaint(paint);
let refreshSheet = null; // açık pencerenin canlı kalan kısmı
const live = (fn) => { refreshSheet = fn; fn(); }; // sheet() açıldıktan sonra çağrılır
const unlive = { closed: () => { refreshSheet = null; detach($("#sheet video")); } };

// ---- klipler ----
let loadNo = 0;
const roomList = () => vals("rooms").sort((a, b) => roomLabel(a.name).localeCompare(roomLabel(b.name), "tr"));
// Takip edilenlerin Kick klipleri ile Discord odalarına atılanlar birlikte gelir.
async function loadClips() {
  const no = ++loadNo, fail = (e) => { if (no === loadNo) oops(e); };
  V.busy = Date.now(); V.calm = false; V.focus = ""; focus(); render();
  setTimeout(() => { if (no === loadNo && V.busy) { V.calm = true; render(); } }, 6000); // gerisi sessizce sürer
  await Promise.all([loadKick(no).catch(fail), loadPosts(no).catch(fail)]);
  if (no === loadNo) { V.busy = false; render(); }
}
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
/** Seçilen yayıncılar ya da rol: yalnızca onların klipleri bekleniyor. */
function focused() {
  const role = roleSet(), ids = noKick() ? [] : (V.sts.size ? [...V.sts] : role ? [...role] : []).sort();
  return ids.length && ids.every((id) => S.streamers.get(id)?.active) ? { ids, key: V.from + V.to + ids } : null;
}
// Bir yayıncı seçiliyken o en öne geçer; herkesin bitmesi beklenmez. Bitince V.sure onun için cevabın kesin olduğunu söyler.
let ahead = null;
function focus() {
  const f = focused(); if (!f || V.focus === f.key) return;
  V.focus = f.key; const mine = (ahead = go().catch(console.error).finally(() => { if (ahead === mine) ahead = null; }));
  async function go() {
    const from = V.from, to = V.to, some = new Set(f.ids), same = () => V.focus === f.key;
    const read = async () => {
      const rows = await backend.list("clips", [["streamer_id", "in", f.ids], ["created", "gte", dayStart(from)], ["created", "lt", dayStart(addDays(to, 1))]]);
      if (!same()) return;
      rows.forEach((c) => S.clips.set(c.id, c)); V.rows = [...V.rows.filter((c) => !some.has(c.streamer_id)), ...rows]; render();
    };
    const first = read().catch(console.error);
    for (let i = 0; i < 6 && same(); i++) {
      const r = await backend.kick("sync", { streamers: f.ids, first: from, last: to }).catch(() => null);
      await first; if (!same()) return;
      if (r?.done?.length) await read();
      if (r && !r.more && !Object.keys(r.errors || {}).length) { if (same()) { V.sure = f.key; render(); } return; }
      if (!r?.done?.length) await wait(r?.wait || 1500);
    }
  }
}
/** quiet: sayfa açıkken arkada yenileme; yalnızca dün ve bugüne bakar. */
async function loadKick(no, quiet = false) {
  const sids = activeStreamers().map((s) => s.id), key = V.from + V.to + sids, first = quiet ? [V.from, addDays(today(), -1)].sort()[1] : V.from;
  if (V.rowsFor !== key) V.rows = [];
  if (!sids.length) return;
  const read = async (ids) => {
    const lo = dayStart(first), some = new Set(ids), rows = await backend.list("clips", [["streamer_id", "in", ids], ["created", "gte", lo], ["created", "lt", dayStart(addDays(V.to, 1))]]);
    if (no !== loadNo) return false;
    rows.forEach((c) => S.clips.set(c.id, c));
    V.rows = [...V.rows.filter((c) => c.created < lo || !some.has(c.streamer_id)), ...rows]; V.rowsFor = key; render();
    return true;
  };
  const sync = async () => { if (ahead) await Promise.race([ahead, wait(10000)]); return no === loadNo ? backend.kick("sync", { streamers: sids, first, last: V.to }).catch((e) => ({ lost: e })) : {}; };
  let going = sync(), bad = 0; // eldekiler okunurken yenileri de istenir
  if (!(await read(sids))) return;
  for (;;) {
    const r = await going, errs = Object.keys(r.errors || {});
    if (no !== loadNo) return;
    const got = r.lost ? [] : r.done || sids;
    if (got.length && !(await read(got))) return;
    if (!r.lost && !r.more && !errs.length) { V.errors.kick = {}; V.errors.stuck = false; return; }
    if (!r.more || !got.length) { bad++; V.calm = true; render(); } // yeniden denemeler sessizce sürer
    if (bad > (r.lost || r.more ? 4 : 2)) { if (r.lost) throw r.lost; V.errors.kick = r.errors; V.errors.stuck = r.more; if (errs.length) console.warn("Kick:", r.errors); return; }
    if (r.wait || !r.more || !got.length) await wait(r.wait || bad * 3000);
    if (no !== loadNo) return;
    going = sync();
  }
}
/** quiet: sayfa açıkken arkada yenileme; yalnızca dün ve bugün yeniden okunur. */
async function loadPosts(no, quiet = false) {
  for (const id of V.rooms) if (!S.rooms.has(id)) V.rooms.delete(id); // panelden kaldırılan oda
  const ids = roomList().map((r) => r.id), key = V.from + V.to + ids, first = quiet && V.postsFor === key ? [V.from, addDays(today(), -1)].sort()[1] : V.from, lo = dayStart(first);
  if (V.postsFor !== key) V.posts = [];
  if (!ids.length) { V.dcSts = []; return; }
  const who = (rows) => rows.map((p) => S.clips.get(p.clip_id)?.streamer_id).filter(Boolean), faces = (rows) => { V.dcSts = [...new Set([...V.dcSts, ...who(rows)])]; store.set("dcs", V.dcSts); };
  const sync = () => backend.discord("sync", { first, last: V.to }).catch((e) => ({ lost: e }));
  let going = sync(), bad = 0; // Discord'a hemen sorulur; eldekiler bu sırada okunur
  // Üst sıradaki yayıncılar için son 30 günde odalara klibi atılan herkes arkada öğrenilir; kimseyi bekletmez.
  if (V.dcFor !== String(ids)) (async () => {
    const rows = await backend.list("posts", [["room_id", "in", ids], ["kind", "eq", "clip"], ["at", "gte", dayStart(addDays(today(), -29))]]);
    await needClips(rows.map((p) => p.clip_id));
    V.dcFor = String(ids); V.dcSts = []; faces(rows); render();
  })().catch(console.error);
  const read = async () => {
    const rows = await backend.list("posts", [["room_id", "in", ids], ["at", "gte", lo], ["at", "lt", dayStart(addDays(V.to, 1))]]);
    if (no !== loadNo) return false;
    const show = () => { V.posts = [...V.posts.filter((p) => p.at < lo), ...rows]; V.postsFor = key; render(); };
    if (rows.some((p) => p.clip_id && !S.clips.has(p.clip_id))) { show(); await needClips(rows.map((p) => p.clip_id).filter(Boolean)); if (no !== loadNo) return false; } // linkler klipleri beklemez
    faces(rows); show();
    return true;
  };
  if (!(await read())) return;
  for (;;) {
    let r; while (!(r = await Promise.race([going, wait(2500)]))) if (!(await read())) return; // uzun sürerse kaydedilenler arada gösterilir
    if (no !== loadNo) return;
    if (r.lost) { if (++bad > 2) throw r.lost; } else { V.errors.dc = r.errors; if (!(await read())) return; if (!r.more && (!r.late || quiet || ++bad > 2)) return; }
    if (r.lost || !r.more) await wait(3000);
    if (no !== loadNo) return;
    going = sync();
  }
}
// Kaynak seçilmediyse hepsi; seçildiyse yalnızca seçilenler (Kick klipleri ve odalar birlikte de seçilebilir).
const noKick = () => V.rooms.size > 0 && !V.kick, noRooms = () => V.kick && !V.rooms.size;
const roomPosts = () => (noRooms() ? [] : V.posts.filter((p) => inTime(V, p.at) && S.rooms.has(p.room_id) && (!V.rooms.size || V.rooms.has(p.room_id))));
const roomName = (p) => "#" + roomLabel(S.rooms.get(p.room_id)?.name);
// Kartın altına sığsın diye bütün odalarda geçen sözcükler atılır: "haftalık-ahmet-en-iyi-anlar" -> "ahmet"
function roomShort(name) {
  const cut = (x) => roomLabel(x).split(/[-_・|\s]+/), others = roomList().filter((x) => x.name !== name).map((x) => cut(x.name));
  return cut(name).filter((w) => !others.some((o) => o.includes(w))).join(" ") || roomLabel(name);
}
// Klibin odası: Klipler sayfasında bakılan oda, başka yerde ilk atıldığı oda.
const clipRoom = (c) => { const p = route().page === "klipler" ? clipPosts().get(c?.id) : null; return S.rooms.get(p?.room_id)?.name || c?.source?.slice(1) || null; };
// Aynı klip birkaç kez atıldıysa ilk atan görünür.
const clipPosts = () => new Map(roomPosts().filter((p) => p.kind === "clip" && S.clips.has(p.clip_id)).sort((a, b) => b.at - a.at).map((p) => [p.clip_id, p]));
const baseClips = () => [...new Map([...(noKick() ? [] : V.rows.filter((c) => inTime(V, c.created))), ...[...clipPosts().keys()].map((id) => S.clips.get(id))].filter((c) => !S.hidden.has(c.id)).map((c) => [c.id, c])).values()];
const watching = () => !document.hidden && S.ready && route().page === "klipler" && V.to >= today() && (!V.busy || Date.now() - V.busy > 90000);
// Sayfa açıkken yeni klipler sessizce gelir: Discord yarım dakikada bir, Kick iki dakikada bir.
const quietly = (load) => { let on = false; return async () => { if (on || !watching()) { if (!document.hidden) render(); return; } on = true; try { await load(loadNo, true); } catch { /* sıradaki turda yeniden denenir */ } finally { on = false; render(); } }; };
const freshKick = quietly(loadKick), freshPosts = quietly(loadPosts);
setInterval(freshKick, 120000);
setInterval(freshPosts, 30000);
setInterval(() => { if (S.ready && !document.hidden) render(); }, 60000); // "kim hangi projede" eskimesin
// Karakter adları arkada, Kick'i yormadan sekizer sekizer aranır; hepsine bakılınca saatte bir yoklanır.
let namesAt = Date.now() + 15000;
setInterval(async () => {
  if (document.hidden || !S.ready || V.busy || Date.now() < namesAt) return;
  namesAt = Date.now() + 3600000;
  try { if ((await backend.kick("characters", {})).more) namesAt = Date.now() + 25000; } catch { /* sonra yeniden denenir */ }
}, 5000);
document.addEventListener("visibilitychange", () => { if (document.hidden) return; if (V.busy && Date.now() - V.busy > 15000 && route().page === "klipler") loadClips(); else { freshKick(); freshPosts(); } }); // telefon uykudan dönünce hemen; yarım kalan yükleme baştan başlar

// Aramada büyük küçük harf, Türkçe harf ve tire farkı olmasın: "haftalik en iyi" = "haftalık-en-iyi"
const plain = (s) => String(s || "").toLocaleLowerCase("tr").normalize("NFKD").replace(/\p{M}/gu, "").replace(/ı/g, "i").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/** text(x): aranacak yazılar, rooms(x): atıldığı odaların adları */
function search(list, text, rooms) {
  const q = plain(V.q); if (!q) return list;
  // Tam bir oda adı yazıldıysa adı benzeyen öbür odalar karışmaz.
  if (roomList().some((r) => plain(r.name) === q)) return list.filter((x) => rooms(x).some((n) => plain(n) === q) || plain(text(x)).includes(q));
  const all = list.map((x) => [x, plain(`${text(x)} ${rooms(x).join(" ")}`)]), hit = all.filter(([, t]) => t.includes(q)), words = q.split(" ");
  return (hit.length ? hit : all.filter(([, t]) => words.every((w) => t.includes(w)))).map(([x]) => x);
}
const roleList = () => vals("roles").sort((a, b) => a.created - b.created);
/** Filtrede seçili rollerin yayıncıları; rol seçilmediyse null */
const roleSet = () => { const on = [...V.roles].map((id) => S.roles.get(id)).filter(Boolean); return on.length ? new Set(on.flatMap((r) => r.streamers)) : null; };
function filtered() {
  const role = roleSet(), [a, b] = V.len ? V.len.split("-").map(Number) : [0, 1e9];
  const here = target()?.id, used = V.hideUsed ? new Set(vals("items").filter((i) => !here || i.project_id === here).map((i) => i.clip_id)) : null; // başka projede olan klip bu projeye de eklenebilsin
  const posted = clipPosts(), at = (c) => posted.get(c.id)?.at ?? c.created, inRooms = new Map();
  for (const p of roomPosts()) if (p.clip_id) inRooms.set(p.clip_id, [...(inRooms.get(p.clip_id) || []), S.rooms.get(p.room_id).name]);
  const rows = search(baseClips().filter((c) => (V.sts.size ? V.sts.has(c.streamer_id) : !role || role.has(c.streamer_id))
    && c.views >= V.min && lengthOf(c) >= a && lengthOf(c) < b && (!V.cats.size || V.cats.has(c.category)) && !(V.hideMature && c.mature) && !(used?.has(c.id)) && !(V.hideFav && clipFavs(c.id).length)),
  (c) => `${c.title} ${streamerName(c)} ${streamer(c)?.rp || ""} ${c.category} ${c.creator} ${posted.get(c.id)?.author || ""}`, (c) => [...(inRooms.get(c.id) || []), ...(c.source ? [c.source.slice(1)] : [])]);
  const by = { views: (x, y) => y.views - x.views, new: (x, y) => at(y) - at(x), old: (x, y) => at(x) - at(y), long: (x, y) => lengthOf(y) - lengthOf(x), short: (x, y) => lengthOf(x) - lengthOf(y) }[V.sort];
  return rows.sort((x, y) => by(x, y) || y.created - x.created);
}
const activeFilters = () => [roleSet(), V.kick || V.rooms.size, V.min, V.len, V.cats.size, V.hideFav, V.hideUsed, V.hideMature].filter(Boolean).length;
const seen = new Set(store.get("seen", []));
const markSeen = (id) => { seen.delete(id); seen.add(id); store.set("seen", [...seen].slice(-1500)); };

function heart(c) {
  const fs = clipFavs(c.id), f = fs.find((x) => !x.expires) || fs.sort((a, b) => b.expires - a.expires)[0];
  const frac = f?.expires ? Math.max(0.03, (f.expires - Date.now()) / (f.expires - f.at)) : 1;
  return `<button class="round heart ${f ? "on" : ""} ${f?.expires ? "timed" : ""}" style="--left:${frac.toFixed(2)}" data-a="fav" data-id="${c.id}" aria-label="${f ? "Favori: " + (f.expires ? left(f.expires) : "sınırsız") + ". Düzenle" : "Favoriye ekle"}">${icon("heart")}</button>`;
}
const inTarget = (id) => { const t = target(); return t && vals("items").some((i) => i.project_id === t.id && i.clip_id === id); };
const goneBtn = (id, title) => `<button class="gone" data-a="gone" data-id="${esc(id)}" aria-label="${esc(title)} klibini sil"><span>${icon("x")}</span></button>`;
const isVod = (c) => c.id.startsWith("vod-"), aired = (c) => isVod(c) || (c.id.startsWith("clip_") && Date.now() - c.created < 31 * 86400000); // aired: yayının kaydı Kick'te durabilir
export function card(c, ctx = "", top = "", post = null) {
  const many = V.from !== V.to || ctx, at = post?.at ?? favTime(c, ctx);
  return `<article class="clip ${top ? "top" : ""} ${seen.has(c.id) ? "seen" : ""}"><div class="pic"><button class="thumb" data-a="watch" data-id="${c.id}" data-ctx="${ctx}" aria-label="${esc(c.title)} klibini izle"><img src="${esc(c.thumb)}" alt="" loading="lazy">${c.mature ? '<span class="tag m">18+</span>' : ""}<span class="tag">${time(lengthOf(c))}</span>${top ? `<span class="crown">${top}</span>` : ""}</button>${ctx ? "" : goneBtn(c.id, c.title)}</div>
    <div class="txt"><h3>${esc(c.title)}</h3><p class="meta cut"><b>${esc(streamerName(c))}</b></p><p class="meta cut"><span class="views">${isVod(c) ? "Yayından" : count(c.views) + " izlenme"}</span> · ${many ? dayName(dayOf(at)) + " " : ""}${clock(at)}</p>${post ? `<p class="meta cut">#${esc(roomShort(S.rooms.get(post.room_id)?.name))} · ${esc(post.author)}</p>` : c.source ? `<p class="meta cut">#${esc(roomShort(c.source.slice(1)))}</p>` : ""}</div><div class="acts">${heart(c)}<button class="round add ${inTarget(c.id) ? "on" : ""}" data-a="toProject" data-id="${c.id}" aria-label="${inTarget(c.id) ? "Projede var, yine ya da başka projeye ekle" : "Projeye ekle"}">${icon(inTarget(c.id) ? "check" : "plus")}</button></div></article>`;
}
const weekStart = (d) => addDays(d, -((new Date(d + "T00:00:00Z").getUTCDay() + 6) % 7));
const RANGES = () => { const t = today(), w = weekStart(t); return [["Bugün", t, t], ["Dün", addDays(t, -1), addDays(t, -1)], ["Bu hafta", w, t], ["Geçen hafta", addDays(w, -7), addDays(w, -1)], ["Son 30 gün", addDays(t, -29), t]]; };

// Yuvarlaklar yeniden kurulmaz, yalnızca değişen yeri güncellenir; fotoğraflar titremez, sıra kaymaz.
export function strip(id, html) {
  const el = document.getElementById(id), box = document.createElement("template"); box.innerHTML = html;
  const had = new Map([...el.children].map((x) => [x.dataset.k, x])); let at = el.firstElementChild;
  for (const fresh of [...box.content.children]) {
    const old = had.get(fresh.dataset.k);
    if (old) {
      for (const a of ["class", "aria-pressed"]) if (old.getAttribute(a) !== fresh.getAttribute(a)) old.setAttribute(a, fresh.getAttribute(a));
      const n = old.querySelector(".n"), m = fresh.querySelector(".n").textContent; if (n.textContent !== m) n.textContent = m;
    }
    if (old && old === at) at = at.nextElementSibling; else el.insertBefore(old || fresh, at);
  }
  while (at) { const next = at.nextElementSibling; at.remove(); at = next; }
}
const who = (k, attrs, on, n, ring, name, style = "") => `<button class="who ${n || k.startsWith("all") ? "" : "zero"}" data-k="${esc(k)}" data-a="who" ${attrs} aria-pressed="${on}"><span class="ring" ${style}>${ring}<span class="n">${n}</span></span><span class="cut">${esc(name)}</span></button>`;
const counts = (list) => { const n = {}; list.forEach((c) => (n[c.streamer_id] = (n[c.streamer_id] || 0) + 1)); return n; };
// Takip edilenler ve Discord odalarına klibi atılanlar; seçilen tarihte klibi çok olan başta, olmayan sonda.
const stripStreamers = (n, role) => [...activeStreamers(), ...V.dcSts.map((id) => S.streamers.get(id)).filter((s) => s && !s.active)].filter((s) => !role || role.has(s.id))
  .sort((a, b) => (n[b.id] || 0) - (n[a.id] || 0) || a.name.localeCompare(b.name, "tr"));

function drawClips() {
  if (V.busy) focus();
  const busy = V.busy && !(V.sure && V.sure === focused()?.key && (!S.rooms.size || V.postsFor === V.from + V.to + roomList().map((r) => r.id)));
  const t = today(), one = V.from === V.to, sts = activeStreamers();
  part("daytitle", one ? `<b>${dayName(V.from)}</b><span>${V.from === t ? "Bugün, " : V.from === addDays(t, -1) ? "Dün, " : ""}${hours(V) || weekday(V.from)}</span>` : `<b>${shortDay(V.from)} – ${shortDay(V.to)}</b><span>${hours(V) || (Date.parse(V.to) - Date.parse(V.from)) / 86400000 + 1 + " gün"}</span>`);
  $("#nextday").disabled = V.to >= t; $("#nextday").style.opacity = V.to >= t ? 0.3 : 1;
  part("quick", hourChip(V, "noHours") + RANGES().map(([n, a, b]) => `<button class="chip" data-a="range" data-from="${a}" data-to="${b}" aria-pressed="${V.from === a && V.to === b && !hours(V)}">${n}</button>`).join("") + `<button class="chip" data-a="dates">Tarih ve saat</button>`);
  const base = baseClips(), n = counts(base), role = roleSet(), any = sts.length || S.rooms.size, faces = stripStreamers(n, role);
  if (role) for (const id of V.sts) if (!role.has(id)) V.sts.delete(id);
  const all = role ? roleList().filter((r) => V.roles.has(r.id)).map((r) => r.name).join(", ") : "Herkes";
  strip("onair", yayinlar.stripHtml(true));
  strip("who", !any ? "" : who("all|" + all, "", !V.sts.size, role ? base.filter((c) => role.has(c.streamer_id)).length : base.length, icon("team"), all)
    + faces.map((s) => who(`s${s.id}|${s.name}|${s.avatar}`, `data-st="${s.id}"`, V.sts.has(s.id), n[s.id] || 0, `<b>${esc([...s.name][0].toLocaleUpperCase("tr"))}</b>${s.avatar ? `<img src="${esc(s.avatar)}" alt="" loading="lazy">` : ""}`, s.name)).join(""));
  const rows = filtered(), af = activeFilters(), posted = clipPosts(), late = noKick() ? [] : Object.keys(V.errors.kick || {}).map((id) => S.streamers.get(+id)?.name || id), errs = [
    ...(noRooms() ? [] : Object.entries(V.errors.dc || {}).filter(([id]) => S.rooms.has(id) && (!V.rooms.size || V.rooms.has(id))).map(([id, e]) => ["#" + roomLabel(S.rooms.get(id).name), e]))];
  // Süresi ve yayıncısı bilinmeyen videolar, bunlara göre süzülürken gösterilmez.
  const extra = V.sts.size || role || V.cats.size || V.min || V.len ? [] : search(roomPosts().filter((p) => p.kind !== "clip" && !S.hidden.has(p.id)), (p) => `${p.title} ${p.author}`, (p) => [S.rooms.get(p.room_id).name]).sort((a, b) => b.at - a.at);
  part("status", !any ? "" : `${busy && !V.calm ? `<i class="busy"></i> ` : ""}${busy && !V.calm && !rows.length && !extra.length ? "Yeni klipler toplanıyor" : `<span class="num">${rows.length} klip${extra.length ? `, ${extra.length} diğer video` : ""}</span>`}<span style="flex:1"></span><button data-a="filters" style="min-height:44px;font-weight:800;font-size:15px;color:var(--main)">${SORTS.find((s) => s[0] === V.sort)[1]}${af ? `, ${af} filtre` : ""}</button>`
    + (late.length || (V.errors.stuck && !noKick()) ? `<p class="small dim" style="width:100%">${V.errors.stuck ? "Kick şu an yanıt vermiyor." : esc(late.slice(0, 3).join(", ") + (late.length > 3 ? ` ve ${late.length - 3} yayıncı` : "")) + " için Kick'ten yanıt gelmedi."} Eldeki klipler burada, yenileri kendiliğinden yeniden denenecek.</p>` : "")
    + (errs.length ? `<p class="note warn" style="width:100%">${esc(errs.map((e) => e[0]).join(", "))}: ${esc(errs[0][1])}</p>` : ""));
  const m30 = addDays(t, -29), back = `<button class="btn" data-a="range" data-from="${addDays(V.from, -1)}" data-to="${addDays(V.from, -1)}">Bir önceki güne bak</button>`, month = V.from > m30 ? `<button class="btn main" data-a="range" data-from="${m30}" data-to="${t}">Son 30 güne bak</button>` : "";
  const whose = V.sts.size > 2 ? "Seçtiğin yayıncılar" : [...V.sts].map((id) => esc(S.streamers.get(id)?.name || "Yayıncı")).join(" ve ");
  const wide = hours(V) ? `<button class="btn main" data-a="noHours">Bütün saatlere bak</button>` : "";
  let html;
  if (!any) html = `<div class="empty">${mascot()}<b>Önce takip edeceğin yayıncıları ekle</b><p>Eklediğin her yayıncının klipleri gün gün buraya düşer.</p><button class="btn main" data-a="findStreamer">${icon("plus")} Yayıncı ekle</button></div>`;
  else if (rows.length || extra.length) html = `${rows.length ? `<div class="grid">${rows.slice(0, V.shown).map((c, i) => card(c, "", !i && V.sort === "views" && rows.length > 3 ? (one ? "Günün zirvesi" : "Zirvedeki klip") : "", posted.get(c.id))).join("")}</div>${rows.length > V.shown ? `<button class="btn wide" style="margin-top:16px" data-a="more">Daha fazla göster (${rows.length - V.shown})</button>` : ""}` : ""}
    ${extra.length ? `<div class="dayhead"><h2>Diğer videolar</h2></div><div class="grid">${extra.map(postCard).join("")}</div>` : ""}`;
  else if (busy) html = V.calm ? `<div class="empty">${mascot()}<b>${V.sts.size ? whose + " için şimdilik" : "Şimdilik"} klip yok</b><p>Bakılmaya devam ediliyor, gelen klip kendiliğinden burada görünür.</p>${wide || (V.sts.size ? month : "") + back}</div>` : `<div class="empty"><p>Klipler geliyor…</p></div>`;
  else if (V.q.trim()) html = `<div class="empty"><b>Bu tarihte “${esc(V.q.trim())}” için klip yok</b>${V.from > m30 ? `<button class="btn main" data-a="range" data-from="${m30}" data-to="${t}">Son 30 günde ara</button>` : ""}${wide.replace(" main", "")}<button class="btn" data-a="clearFilters">Aramayı temizle</button></div>`;
  else if (base.length && af) html = `<div class="empty"><b>Bu filtrelere uyan klip yok</b><button class="btn" data-a="clearFilters">Filtreleri temizle</button></div>`;
  else html = `<div class="empty">${mascot()}<b>${wide ? "Bu saatlerde klip yok" : V.sts.size ? `${whose} için bu tarihte klip yok` : noKick() ? "Bu tarihte seçtiğin odaya klip atılmamış" : one && V.from === t ? "Bugün henüz klip yok" : "Bu tarihte klip yok"}</b>${wide || (V.sts.size ? month : "") + back}</div>`;
  part("grid", html);
}

// Discord'a yüklenen video ya da başka sitedeki video bağlantısı
const siteOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return "bağlantı"; } };
const postCard = (p) => `<article class="clip"><div class="pic"><button class="thumb plain" data-a="post" data-id="${esc(p.id)}" aria-label="${esc(p.title)} videosunu aç">${p.thumb ? `<img src="${esc(p.thumb)}" alt="" loading="lazy">` : icon(p.kind === "file" ? "play" : "link")}</button>${goneBtn(p.id, p.title)}</div>
    <div class="txt"><h3>${esc(p.title)}</h3><p class="meta cut"><b>${p.kind === "file" ? "Discord'a yüklenmiş" : esc(siteOf(p.url))}</b></p><p class="meta cut">${V.from !== V.to ? dayName(dayOf(p.at)) + " " : ""}${clock(p.at)}</p><p class="meta cut">#${esc(roomShort(S.rooms.get(p.room_id)?.name))} · ${esc(p.author)}</p></div><div class="acts">${p.kind === "file" ? `<button class="round add" data-a="postToProject" data-id="${esc(p.id)}" aria-label="Projeye ekle">${icon("plus")}</button>` : ""}</div></article>`;
const postOf = (id) => V.posts.find((p) => p.id === id);
const inDiscord = (p) => `https://discord.com/channels/${S.rooms.get(p.room_id)?.guild_id}/${p.room_id}/${p.id.split(":")[0]}`;
async function openPost(id) {
  const p = postOf(id); if (!p) return;
  if (p.kind === "link") return void open(p.url, "_blank", "noopener");
  const f = await backend.discord("file", { room: p.room_id, id });
  sheet(p.title, `<video class="watch" src="${esc(f.url)}" controls autoplay playsinline></video><p class="note warn hide" id="noplay">Bu tarayıcı bu videoyu oynatamıyor.</p><p class="small dim">${esc(p.author)}, ${dayName(dayOf(p.at))} ${clock(p.at)}, ${esc(roomName(p))}. ${mb(f.size)}</p><button class="btn main wide" data-a="postToProject" data-id="${esc(id)}">${icon("plus")} Projeye ekle</button><a class="btn wide" href="${esc(inDiscord(p))}" target="_blank" rel="noopener">${icon("link")} Discord'da aç</a>`, unlive);
  $("#sheet video").onerror = () => $("#noplay")?.classList.remove("hide");
}
// Discord'a yüklenen video, kendi medyan gibi Drive'a alınıp projeye eklenir.
async function postToProject(id) {
  const p = postOf(id), t = target(); if (!p) return;
  if (!t) { toast("Önce alttan bir proje seç ya da oluştur."); return pickProject(); }
  sheet("Projeye ekleniyor", `<p>“${esc(p.title)}” Discord'dan alınıp ${esc(t.name)} projesine ekleniyor.</p><div class="prog" id="pp"><i style="--p:0"></i></div><p class="small dim">Bitene kadar bu pencere açık kalsın.</p>`);
  const bar = $("#pp"), show = (x) => bar.firstElementChild.style.setProperty("--p", x.toFixed(3));
  try {
    const f = await backend.discord("file", { room: p.room_id, id }), r = await fetch(f.url).catch(() => null);
    if (!r?.ok) throw new Error("Video Discord'dan alınamadı. Biraz sonra yeniden dene.");
    show(0.2);
    const row = await addMedia(new File([await r.blob()], f.name, { type: f.type }), { id: "m-" + uid(), title: p.title.replace(/\.\w{2,4}$/, "").slice(0, 80) || "Discord videosu", creator: p.author.slice(0, 40) }, (x) => show(0.2 + x * 0.8));
    S.clips.set(row.id, { ...row, ...(await backend.discord("tag", { clip: row.id, room: p.room_id, id }).catch(() => null)) });
    if (await addClips(t.id, [row.id])) toast(`${t.name} projesine eklendi`);
  } finally { if (bar.isConnected) closeSheet(); }
}
// ---- favoriler ----
const listSub = (l) => isRoomList(l.id) ? "Discord odası" : [l.streamer_id ? S.streamers.get(l.streamer_id)?.name : "", l.shared ? "" : "Sadece sen", l.owner !== S.me ? S.people.get(l.owner)?.name : ""].filter(Boolean).join(" · ");
const sortedLists = () => vals("lists").filter((l) => !isRoomList(l.id) || listFavs(l.id).length).sort((a, b) => (b.owner === S.me) - (a.owner === S.me) || a.created - b.created);
// Bir kişinin favorileri: görebildiğin listelere onun ekledikleri (aynı klip iki listedeyse bir kez).
const personFavs = (pid) => [...new Map(vals("favs").filter((f) => f.added_by === pid && liveFav(f) && S.clips.has(f.clip_id) && !S.hidden.has(f.clip_id)).map((f) => [f.clip_id, f])).values()];
function drawLists() {
  const ps = vals("people").filter((p) => p.status !== "blocked").sort((a, b) => (b.id === S.me) - (a.id === S.me) || a.created - b.created);
  part("lists", `${ps.length > 1 ? `<div class="whos">${ps.map((p) => { const n = personFavs(p.id).length; return `<a class="who ${n ? "" : "zero"}" href="#/kisi/${p.id}" aria-label="${esc(p.name)}, ${n} favori"><span class="ring" style="--c:${esc(p.color)}">${photo(p) || `<b>${initial(p)}</b>`}<span class="n">${n}</span></span><span class="cut">${p.id === S.me ? "Sen" : esc(p.name)}</span></a>`; }).join("")}</div><div class="dayhead"><h2>Listeler</h2></div>` : ""}<div class="cards">${sortedLists().map((l, k) => {
    const fs = listFavs(l.id).sort((a, b) => b.at - a.at), pics = fs.slice(0, 1).map((f) => `<img src="${esc(S.clips.get(f.clip_id).thumb)}" alt="" loading="lazy">`).join("");
    return `<a class="box jar" href="#/liste/${l.id}"><div class="top" style="--c:var(--${["coral", "sky", "mint", "peach", "butter"][k % 5]})">${pics}<span class="emo">${esc(l.emoji)}</span><span class="n">${fs.length} klip</span></div><h3>${esc(l.name)}</h3><p class="small dim">${esc(listSub(l)) || "&nbsp;"}</p></a>`; }).join("")}</div>`);
}
// Liste ve kişi sayfasındaki süzgeç; başka sayfaya geçince sıfırlanır.
const F = { ctx: "", from: "", to: "", ta: "", tb: "", st: null };
// Oda listelerinde gün, klibin odaya atıldığı gündür; diğerlerinde klibin çekildiği gün.
const favTime = (c, ctx) => (ctx[0] === "l" && isRoomList(ctx.slice(2)) && c.posted) || c.created;
const favClips = (ctx) => (ctx[0] === "l" ? listFavs(ctx.slice(2)) : personFavs(ctx.slice(2))).map((f) => S.clips.get(f.clip_id));
const favShown = (ctx) => favClips(ctx).filter((c) => ctx !== F.ctx || ((!F.from || inTime(F, favTime(c, ctx))) && (!F.st || c.streamer_id === F.st)))
  .sort((a, b) => dayOf(favTime(b, ctx)).localeCompare(dayOf(favTime(a, ctx))) || b.views - a.views);
function drawFavs(ctx) {
  const id = ctx.slice(2), l = ctx[0] === "l" ? S.lists.get(id) : null, who = l ? null : S.people.get(id), t = today();
  if (!l && !who) return part("list", `<div class="empty"><b>${ctx[0] === "l" ? "Bu liste artık yok" : "Bu kişi artık yok"}</b><a class="btn" href="#/favoriler">Favorilere dön</a></div>`);
  if (F.ctx !== ctx) Object.assign(F, { ctx, from: "", to: "", ta: "", tb: "", st: null });
  const all = favClips(ctx), own = who?.id === S.me, set = [...new Set(all.map((c) => dayOf(favTime(c, ctx))))].sort();
  const n = {}; all.filter((c) => !F.from || inTime(F, favTime(c, ctx))).forEach((c) => (n[c.streamer_id] = (n[c.streamer_id] || 0) + 1));
  const sts = [...new Set(all.map((c) => c.streamer_id))].map((x) => S.streamers.get(x)).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name, "tr"));
  if (F.st && !sts.some((x) => x.id === F.st)) F.st = null;
  const rows = favShown(ctx), days = {}, one = F.from && F.from === F.to, prev = set.findLast((d) => !F.from || d < F.from), next = F.from && set.find((d) => d > F.to);
  rows.forEach((c) => (days[dayOf(favTime(c, ctx))] ||= []).push(c));
  const step = (d, side, label) => `<button class="ico" data-a="favRange" data-from="${d || ""}" data-to="${d || ""}" aria-label="${label}" ${d ? "" : `disabled style="opacity:.3"`}>${icon(side)}</button>`;
  part("list", `<header class="hero"><div class="head"><a class="ico" href="#/favoriler" aria-label="Geri">${icon("left")}</a>${who && pics.has(id) ? face(who) : ""}<h1>${l ? `${esc(l.emoji)} ${esc(l.name)}` : own ? "Senin favorilerin" : `${esc(who.name)} favorileri`}</h1>${l?.owner === S.me ? `<button class="ico" data-a="editList" data-id="${id}" aria-label="Listeyi düzenle">${icon("edit")}</button>` : ""}</div>
    ${all.length ? `<div class="day favday">${step(prev, "left", "Önceki favori günü")}<button class="title" data-a="favDates">${!F.from ? `<b>Bütün günler</b><span>${set.length} günün favorileri</span>` : one ? `<b>${dayName(F.from)}</b><span>${F.from === t ? "Bugün, " : F.from === addDays(t, -1) ? "Dün, " : ""}${hours(F) || weekday(F.from)}</span>` : `<b>${shortDay(F.from)} – ${shortDay(F.to)}</b><span>${hours(F) || (Date.parse(F.to) - Date.parse(F.from)) / 86400000 + 1 + " gün"}</span>`}</button>${step(next, "right", "Sonraki favori günü")}</div>
    <div class="chips">${hourChip(F, "favNoHours")}<button class="chip" data-a="favRange" data-from="" data-to="" aria-pressed="${!F.from}">Tümü</button>${RANGES().map(([x, a, b]) => `<button class="chip" data-a="favRange" data-from="${a}" data-to="${b}" aria-pressed="${F.from === a && F.to === b && !hours(F)}">${x}</button>`).join("")}<button class="chip" data-a="favDates">Tarih ve saat</button></div>` : ""}</header><div class="in">
    ${sts.length > 1 ? `<div class="whos"><button class="who" data-a="favWho" aria-pressed="${!F.st}"><span class="ring">${icon("team")}<span class="n">${Object.values(n).reduce((x, y) => x + y, 0)}</span></span><span class="cut">Herkes</span></button>${sts.map((x) => `<button class="who ${n[x.id] ? "" : "zero"}" data-a="favWho" data-st="${x.id}" aria-pressed="${F.st === x.id}"><span class="ring"><img src="${esc(x.avatar)}" alt=""><span class="n">${n[x.id] || 0}</span></span><span class="cut">${esc(x.name)}</span></button>`).join("")}</div>` : ""}
    ${rows.length ? `<div class="row wrap" style="margin-top:14px"><button class="btn main" data-a="projectFrom" data-ctx="${ctx}">${icon("film")} ${rows.length < all.length ? "Bunlardan" : "Hepsinden"} video yap</button><span class="dim small">${rows.length} klip, ${time(rows.reduce((x, c) => x + lengthOf(c), 0))}</span></div>`
      : all.length ? `<div class="empty"><b>${hours(F) ? "Bu saatlerde" : "Bu tarihte"} favori yok</b>${hours(F) ? `<button class="btn main" data-a="favNoHours">Bütün saatlere bak</button>` : ""}<button class="btn" data-a="favRange" data-from="" data-to="">Bütün günleri göster</button></div>`
      : l || own ? `<div class="empty"><b>${l ? "Liste boş" : "Henüz favorin yok"}</b><p>Kliplerdeki kalbe dokununca hangi listeye, ne kadar süreyle ekleneceğini seçebilirsin.</p><a class="btn main" href="#/klipler">Kliplere git</a></div>` : `<div class="empty">${mascot()}<b>${esc(who.name)} henüz favori eklemedi</b><p>Eklediği klipler burada gün gün görünür.</p></div>`}
    ${Object.keys(days).map((d) => `<div class="dayhead"><h2>${dayName(d)}</h2>${Object.keys(days).length > 1 ? `<button class="btn" style="min-height:44px" data-a="projectFrom" data-ctx="${ctx}" data-day="${d}">Bu günü videoya ekle</button>` : ""}</div><div class="grid">${days[d].map((c) => card(c, ctx)).join("")}</div>`).join("")}</div>`);
}

// ---- projeler ----
function drawProjects() {
  const ps = projects();
  part("projs", ps.length ? `<div class="cards big">${ps.map((p) => {
    const its = projectItems(p.id), here = peopleIn(p.id);
    return `<div class="pj"><a class="box" href="#/proje/${p.id}"><div class="strip">${its.slice(0, 5).map((i) => `<img src="${esc(S.clips.get(i.clip_id)?.thumb)}" alt="" loading="lazy">`).join("")}</div><div class="row"><h3 class="grow">${esc(p.name)}</h3><span class="faces">${here.map((u) => face(S.people.get(u), true)).join("")}</span></div><p class="small dim num">${its.length} klip, ${time(its.length ? total(withEnds(p.id)) : 0)} · ${esc(S.people.get(p.owner)?.name)} · ${ago(p.updated)}</p></a><button class="ico" data-a="askDrop" data-id="${p.id}" aria-label="${esc(p.name)} projesini sil">${icon("x")}</button></div>`; }).join("")}</div>`
    : `<div class="empty">${mascot()}<b>Henüz proje yok</b><p>Proje, kliplerin arka arkaya dizildiği yerdir. Ekipteki herkes aynı projeyi canlı görür ve düzenler.</p><button class="btn main" data-a="createProject">İlk projeyi oluştur</button></div>`);
}

// ---- yayıncılar ve roller ----
const stFound = (list) => { const q = plain(stq).split(" "); return list.filter((s) => { const t = plain([s.name, s.slug, s.rp || "", ...roleList().filter((r) => r.streamers.includes(s.id)).map((r) => r.name)].join(" ")); return q.every((w) => t.includes(w)); }); };
function drawStreamers() {
  const all = activeStreamers(), roles = roleList(), q = stq.trim(), sts = q ? stFound(all) : all;
  $("#sfind").hidden = !all.length;
  part("sqb", `<button class="ico" data-a="stFind" aria-label="${q ? "Aramayı temizle" : "Ara"}">${icon(q ? "x" : "search")}</button>`);
  part("roles", sts.length && !q ? `<div class="dayhead" style="margin-top:4px"><h2>Roller</h2><button class="btn main" data-a="editRole">${icon("plus")} Rol aç</button></div>${roles.length ? `<div class="cards">${roles.map((r) => { const on = r.streamers.map((i) => S.streamers.get(i)).filter((s) => s?.active); return `<button class="box rolecard" style="--c:${esc(r.color)}" data-a="editRole" data-id="${r.id}"><h3 class="cut">${esc(r.name)}</h3><p class="small dim">${on.length} yayıncı</p><span class="faces">${on.slice(0, 5).map((s) => `<img class="ava" src="${esc(s.avatar)}" alt="">`).join("")}</span></button>`; }).join("")}</div>` : `<p class="dim">Yayıncıları grupla. Örneğin “İllegal” rolünü seçince yalnızca o yayıncıların klipleri gelir.</p>`}` : "");
  part("sts", sts.length ? `<div class="dayhead"><h2>${q ? "Bulunanlar" : "Takip edilenler"}</h2><span class="dim">${sts.length}</span></div><div class="stack" style="gap:8px">${sts.map((s) => `<div class="pick" data-a="profile" data-id="${s.id}"><img class="ava l" src="${esc(s.avatar)}" alt=""><div style="flex:1;min-width:0"><button class="nm cut" data-a="profile" data-id="${s.id}" aria-label="${esc(s.name)} profili">${esc(s.name)}</button>${s.rp ? `<span class="small dim cut" style="display:block">${esc(s.rp)}</span>` : ""}<button class="rolesof" data-a="giveRoles" data-id="${s.id}" aria-label="${esc(s.name)} rollerini seç">${roles.filter((r) => r.streamers.includes(s.id)).map((r) => `<span style="--c:${esc(r.color)}">${esc(r.name)}</span>`).join("")}<span class="more">${icon("plus")} Rol</span></button></div><button class="ico" data-a="dropStreamer" data-id="${s.id}" aria-label="${esc(s.name)} takibini bırak">${icon("trash")}</button></div>`).join("")}</div>` : q ? `<div class="empty"><b>“${esc(q)}” takip ettiklerinde yok</b><button class="btn main" data-a="findStreamer" data-q="${esc(q)}">Kick'te ara</button></div>` : `<div class="empty"><b>Kimse eklenmedi</b><p>Kick kullanıcı adıyla ara ya da kanal bağlantısını yapıştır.</p></div>`);
}

const SOC = { discord: ["Discord", "#5865f2"], instagram: ["Instagram", "#d62f7f"], youtube: ["YouTube", "#e02f2f", "yt"], twitter: ["X (Twitter)", "#111"], tiktok: ["TikTok", "#111"], facebook: ["Facebook", "#1877f2"], twitch: ["Twitch", "#9146ff", "link"], telegram: ["Telegram", "#2496d3", "link"], whatsapp: ["WhatsApp", "#1c9d50", "link"], steam: ["Steam", "#2a475e", "link"], spotify: ["Spotify", "#168a41", "link"] };
const linked = (t) => String(t).split(/(https?:\/\/[^\s<>"')\]]+)/).map((x, i) => (i % 2 ? `<a class="lnk" href="${esc(x)}" target="_blank" rel="noopener noreferrer">${esc(x.replace(/^https?:\/\/(www\.)?/, ""))}</a>` : esc(x))).join("");
const profiles = new Map(Object.entries(store.get("profs", {})).map(([k, v]) => [+k, v])); // bu cihazda hatırlanır: ikinci açılışta hemen görünür, beş dakikadan eskiyse arkada tazelenir
async function profile(id) {
  const s = S.streamers.get(id); if (!s) return;
  sheet(s.name, `<div class="stack prof"><div id="pt" class="stack"></div><div id="pair"></div><div id="prp"></div><div id="pf" class="stack"></div></div>`, unlive);
  const box = $("#pf"), old = profiles.get(id); yayinlar.streamerBox($("#pair"), id);
  live(() => {
    const el = $("#prp"), x = S.streamers.get(id); if (!el || !x || el.querySelector("form")) return;
    const html = `<h3>RP karakteri</h3><div class="pick" style="background:var(--card);padding-left:20px"><span style="flex:1;min-width:0"><b class="cut" style="display:block">${x.rp ? esc(x.rp) : "Bilinmiyor"}</b><span class="small dim">${x.rp_lock ? (x.rp ? "Elle yazıldı, sistem değiştirmez" : "Elle boş bırakıldı, sistem doldurmaz") : x.rp ? "Yayın başlığından bulundu" : "Yayın başlığında bulunursa kendiliğinden yazılır"}</span></span><button class="ico" data-edit aria-label="Karakter adını düzelt">${icon("edit")}</button></div>`;
    if (el.dataset.h !== html) { el.dataset.h = html; el.innerHTML = html; }
  });
  $("#prp").onclick = (e) => {
    const el = $("#prp"), x = S.streamers.get(id), done = (p) => { el.innerHTML = ""; el.dataset.h = ""; patch("streamers", id, p); render(); };
    if (e.target.closest("[data-auto]")) { done({ rp_lock: false, rp_at: 0 }); setTimeout(() => backend.kick("characters", { ids: [id] }).catch(() => {}), 1200); }
    if (!e.target.closest("[data-edit]")) return;
    el.innerHTML = `<h3>RP karakteri</h3><form class="stack" style="gap:8px"><div class="row"><input type="text" name="n" maxlength="60" autocomplete="off" aria-label="Karakter adı" placeholder="Karakter adı" value="${esc(x.rp || "")}"><button class="btn main">Kaydet</button></div>${x.rp_lock ? `<button type="button" class="btn wide" data-auto>Sistem başlıktan bulsun</button>` : `<p class="small dim">Kaydedince bu ad kilitlenir, sistem değiştirmez.</p>`}</form>`;
    el.querySelector("form").onsubmit = (ev) => { ev.preventDefault(); done({ rp: ev.target.n.value.trim() || null, rp_lock: true }); toast("Karakter adı kaydedildi"); };
    el.querySelector("input").focus();
  };
  if (!s.rp && !s.rp_lock) backend.kick("characters", { ids: [id] }).catch(() => {}); // sonuç canlı gelir
  let last = "";
  const draw = (p, bad, busy) => {
    const about = p && (p.bio || p.accounts.length || p.panels.length);
    const top = `<div><div class="ban" ${p?.banner ? `style="background-image:url('${esc(encodeURI(p.banner))}')"` : ""}></div><div class="top"><img class="ava" src="${esc(p?.avatar || s.avatar)}" alt=""><p class="grow small">${p ? `<b>${count(p.followers)} takipçi</b>${p.verified ? " · Onaylı" : ""}${p.live ? `<br><span style="color:var(--main);font-weight:800">Şu an yayında</span>${p.live.viewers ? ` · ${count(p.live.viewers)} izleyici` : ""}` : ""}` : ""}</p></div></div>
      <div class="two"><button class="btn main" data-a="clipsOf" data-id="${id}">${icon("clip")} Klipleri</button><a class="btn" href="https://kick.com/${esc(s.slug)}" target="_blank" rel="noopener noreferrer">${icon("link")} Kick'te aç</a></div>`;
    const body = `${bad ? `<p class="note warn">${esc(bad)}</p><button class="btn wide" data-a="profile" data-id="${id}">Yeniden dene</button>` : !p ? `<p class="dim"><i class="busy"></i> Profil geliyor</p>` : ""}
      ${p?.bio ? `<div><h3>Hakkında</h3><p class="about">${linked(p.bio)}</p></div>` : ""}
      ${p?.accounts.length ? `<div><h3>Hesapları</h3><div class="stack" style="gap:8px">${p.accounts.map((a) => { const [n, c, ic] = SOC[a.k], sub = [a.text, a.members ? count(a.members) + " üye" : ""].filter(Boolean).join(" · "), t = `<span class="soc" style="--c:${c}">${icon(ic || a.k)}</span><span style="flex:1;min-width:0"><b class="cut" style="display:block">${n}${a.members ? " sunucusu" : ""}</b>${sub ? `<span class="small dim cut" style="display:block">${esc(sub)}</span>` : ""}</span>`; return a.url ? `<a class="pick" href="${esc(a.url)}" target="_blank" rel="noopener noreferrer">${t}${icon("right")}</a>` : `<div class="pick">${t}</div>`; }).join("")}</div></div>` : ""}
      ${p?.panels.length ? `<div><h3>Kanal sayfasından</h3><div class="panes">${p.panels.map((x) => { const img = x.image ? `<img src="${esc(x.image)}" alt="${esc(x.title)}" loading="lazy">` : ""; return `<div class="pane">${img && x.link ? `<a href="${esc(x.link)}" target="_blank" rel="noopener noreferrer" aria-label="${esc(x.title || x.link)}">${img}</a>` : img}${x.title || x.text || (x.link && !img) ? `<div>${x.title ? `<b>${esc(x.title)}</b>` : ""}${x.text ? `<p class="small about">${linked(x.text)}</p>` : ""}${x.link && !img ? `<p class="small">${linked(x.link)}</p>` : ""}</div>` : ""}</div>`; }).join("")}</div></div>` : ""}
      ${busy ? `<p class="dim"><i class="busy"></i> Devamı geliyor</p>` : p && !about ? `<p class="dim">Kick profiline yazı veya hesap eklememiş.</p>` : ""}`;
    if (last !== top) $("#pt").innerHTML = last = top;
    if (box.dataset.h !== body) { box.dataset.h = body; box.innerHTML = body; } // aynısı yeniden çizilip titremesin
  };
  const age = old ? Date.now() - old.at : Infinity;
  draw(old ? { ...old.p, live: age < 300000 ? old.p.live : null } : null);
  if (age < 300000) return;
  try {
    const p = await backend.profile(s.slug, (part) => { if (!old && box.isConnected) draw(part, "", true); });
    profiles.set(id, { at: p.half ? 0 : Date.now(), p }); store.set("profs", Object.fromEntries([...profiles].sort((x, y) => y[1].at - x[1].at).slice(0, 60)));
    if (box.isConnected) draw(p);
  } catch (e) { if (box.isConnected && !old) draw(null, e.message); }
}

// ---- ekip ----
let installer = null;
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installer = e; render(); });
function drawTeam() {
  const yt = S.settings.get("yt_client_id")?.value, me = meP();
  part("team", `${isLocal ? `<p class="note warn"><b>Deneme modu.</b> Uygulama şu an yalnızca bu bilgisayarda çalışıyor. Telefonlar, internete kurulduktan sonra bağlanabilir.</p>` : ""}
    <button class="mine" data-a="myFace"><span class="pic">${face(me)}<i>${icon("cam")}</i></span><span class="grow"><b class="cut">${esc(me?.name)}</b><span class="small dim">Bu cihazda açık olan kişi</span><span class="do">${pics.has(S.me) ? "Fotoğrafı değiştir" : "Profil fotoğrafı ekle"}</span></span></button>
    <button class="btn main wide" data-a="invite">${icon("team")} Arkadaşını çağır</button>
    ${installer ? `<button class="btn wide" data-a="install">${icon("save")} Uygulama olarak kur</button>` : ""}
    <div><div class="dayhead"><h2>Kişiler</h2></div><div class="stack" style="gap:8px">${vals("people").filter((p) => p.status !== "blocked").sort((a, b) => a.created - b.created).map((p) => { const at = S.projects.get(workingOn(p.id)[0])?.name; return `<div class="pick"${p.id === S.me ? ` data-a="myFace" style="cursor:pointer"` : ""}>${face(p, isOn(p.id))}<div style="flex:1;min-width:0"><b>${esc(p.name)}</b><p class="small dim cut">${isOn(p.id) ? (at ? esc(at) + " projesinde" : "Çevrimiçi") : "Çevrimdışı"}</p></div></div>`; }).join("")}</div></div>
    ${editor.workerBox()}
    <div><div class="dayhead"><h2>Discord</h2></div>${S.rooms.size ? `<button class="pick" data-a="dcOpen"><span style="color:#7d8bff;padding-left:8px">${icon("chat")}</span><span style="flex:1;min-width:0"><b>${S.rooms.size} oda izleniyor</b><br><span class="small dim cut" style="display:block">${esc(roomList().map((r) => "#" + roomLabel(r.name)).join(", "))}</span></span></button>` : `<p class="dim">Henüz oda seçilmedi. Yönetici odaları yönetim panelinden seçince atılan klipler Klipler sayfasında görünür.</p>`}</div>
    <div><div class="dayhead"><h2>YouTube</h2></div><button class="pick" data-a="ytSetup"><span style="color:var(--heart);padding-left:8px">${icon("yt")}</span><span style="flex:1"><b>${yt ? "Doğrudan yükleme açık" : "Doğrudan yüklemeyi aç"}</b><br><span class="small dim">${yt ? "Yükleyen kişi kendi YouTube hesabını seçer." : "Bir kez Google istemci kimliği girilir."}</span></span></button></div>
    <div><div class="dayhead"><h2>Yönetim</h2></div><button class="pick" data-a="panelOpen"><span style="color:var(--heart);padding-left:8px">${icon("team")}</span><span style="flex:1"><b>Yönetim paneli</b><br><span class="small dim">Yöneticiler şifreyle açar, telefonuna kurar.</span></span></button></div>
    <button class="btn bad wide" data-a="signOut">Bu cihazdan çık</button>`);
}

// ---- pencereler ----
let W = { ids: [], i: 0 };
function watch() {
  const c = S.clips.get(W.ids[W.i]);
  if (!c) return closeSheet();
  markSeen(c.id);
  sheet(c.title, `<div class="vbox"><video class="watch" poster="${esc(c.thumb)}" controls autoplay playsinline></video></div><p class="note warn hide" id="noplay">Bu tarayıcı Kick kliplerini oynatamıyor. Güncel Chrome veya Safari kullan.</p>
    <div class="row"><img class="ava" src="${esc(streamer(c)?.avatar)}" alt=""><p class="grow small"><b>${esc(streamerName(c))}</b>${streamer(c)?.rp ? ` · ${esc(streamer(c).rp)}` : ""}<br><span class="dim">${dayName(dayOf(c.created))} ${clock(c.created)} · ${isVod(c) ? "yayından alındı" : count(c.views) + " izlenme"}${c.category ? " · " + esc(c.category) : ""}${c.creator ? " · klipleyen " + esc(c.creator) : ""}${c.source ? " · Discord #" + esc(roomLabel(c.source)) : ""}</span></p><a class="ico" href="https://kick.com/${esc(streamer(c)?.slug)}/${isVod(c) ? `videos/${c.id.slice(4, 40)}?t=${c.id.split("-").at(-2)}` : "clips/" + c.id}" target="_blank" rel="noopener" aria-label="Kick'te aç">${icon("link")}</a></div>
    <div id="wact"></div><div class="two"><button class="btn" data-a="step" data-n="-1" ${W.i ? "" : "disabled"}>${icon("left")} Önceki</button><button class="btn" data-a="step" data-n="1" ${W.i < W.ids.length - 1 ? "" : "disabled"}>Sonraki ${icon("right")}</button></div>`,
    unlive);
  live(() => { const el = $("#wact"); if (!el) return; const html = `<div class="row">${heart(c)}<button class="btn main" style="flex:1" data-a="toProject" data-id="${c.id}">${icon(inTarget(c.id) ? "check" : "plus")} ${inTarget(c.id) ? "Projede var, yine ekle" : target() ? esc(target().name) + " projesine ekle" : "Projeye ekle"}</button></div>${aired(c) ? `<button class="btn wide" style="margin-top:10px" data-a="clipAir" data-id="${c.id}">${icon("live")} Yayını uygulamada aç</button>` : ""}`; if (el.dataset.h !== html) { el.dataset.h = html; el.innerHTML = html; } });
  const v = $("#sheet video"), [a, b] = edges(c);
  if (isVod(c)) { v.addEventListener("loadedmetadata", () => { v.currentTime = a; }, { once: true }); let end = true; v.ontimeupdate = () => { if (end && v.currentTime >= b) { end = false; v.pause(); } else if (v.currentTime < b - 0.5) end = true; }; } // uçlardaki pay kendiliğinden oynamasın
  attach(v, c.playback, () => $("#noplay")?.classList.remove("hide"));
}

// want: liste -> eklensin mi, keep: ne kadar kalsın. İkisi de Kaydet'e basılınca yazılır.
function favSheet(clipId, want = new Map(), kept = null) {
  const c = S.clips.get(clipId), room = clipRoom(c), rid = room && roomListId(room), mine = clipFavs(clipId)[0];
  const first = mine ? (mine.expires ? KEEPS.map((k) => k[1]).find((k) => k && Math.abs(mine.expires - mine.at - k) < 1000) ?? 0 : 0) : favChoice().keep; let keep = kept ?? first;
  const fav = (id) => { const f = S.favs.get(id + ":" + clipId); return f && (!f.expires || f.expires > Date.now()) ? f : null; }, has = (id) => want.get(id) ?? !!fav(id);
  const draw = () => {
    const el = $("#fv"); if (!el) return;
    el.innerHTML = `<div><p style="font-weight:700;margin-bottom:8px">Ne kadar kalsın?</p><div class="chips flow">${KEEPS.map(([n, k]) => `<button class="chip" data-keep="${k}" aria-pressed="${k === keep}">${n}</button>`).join("")}</div></div>
      <div class="stack" style="gap:8px">${[...(room && !sortedLists().some((l) => l.id === rid) ? [{ id: rid, name: roomLabel(room), emoji: roomEmoji(room) || "💬", shared: true }] : []), ...sortedLists(), ...[...want.keys()].filter((id) => id !== rid && S.lists.has(id) && !sortedLists().some((l) => l.id === id)).map((id) => S.lists.get(id))].sort((a, b) => (b.id === rid) - (a.id === rid) || (b.streamer_id === c.streamer_id) - (a.streamer_id === c.streamer_id)).filter((l) => !l.streamer_id || l.streamer_id === c.streamer_id || fav(l.id) || want.has(l.id)).map((l) => { const f = fav(l.id), on = has(l.id); return `<button class="pick" data-list="${l.id}" aria-pressed="${on}"><span class="emo">${esc(l.emoji)}</span><span style="flex:1;min-width:0"><b class="cut" style="display:block">${esc(l.name)}</b><span class="small dim">${on ? (f && keep === first ? (f.expires ? left(f.expires) : "Sınırsız") : KEEPS.find((k) => k[1] === keep)?.[0] || "Sınırsız") : esc(listSub(l)) || listFavs(l.id).length + " klip"}</span></span><span class="mark">${icon("check")}</span></button>`; }).join("")}</div>`;
  };
  sheet("Favoriye ekle", `<div class="stack" id="fv"></div><button class="btn wide" id="fvnew">${icon("plus")} Yeni liste</button><div class="two stick"><button class="btn" data-close>Vazgeç</button><button class="btn main" id="fvok">Kaydet</button></div>`, unlive);
  live(draw);
  $("#fv").onclick = (e) => {
    const k = e.target.closest("[data-keep]"), l = e.target.closest("[data-list]");
    if (k) keep = +k.dataset.keep; else if (l) want.set(l.dataset.list, !has(l.dataset.list)); else return;
    draw();
  };
  $("#fvnew").onclick = () => editList(null, (id) => favSheet(clipId, want.set(id, true), keep));
  $("#fvok").onclick = async () => {
    const all = new Map([...clipFavs(clipId).map((f) => [f.list_id, true]), ...want]);
    await closeSheet();
    for (const [id, on] of all) {
      const f = fav(id);
      if (!on) { if (f) del("favs", f.id); } else if (!f || keep !== first) { if (id === rid) await addRoomFav(room, clipId, keep); else await addFav(id, clipId, keep); }
    }
    toast("Favoriler kaydedildi");
  };
}

function pickProject(clipIds = []) {
  const ps = projects(), suggest = `${dayName(clipIds.length ? dayOf(S.clips.get(clipIds[0]).created) : V.to)} klipleri`;
  const one = clipIds.length === 1 && clipIds[0], times = (pid) => (one ? projectItems(pid).filter((i) => i.clip_id === one).length : 0), has = one && inTarget(one);
  sheet(clipIds.length ? "Hangi projeye?" : "Proje seç", `${has ? `<p class="small dim">Bu klip ${esc(target().name)} projesinde var. Aynı projeye yeniden ya da başka bir projeye ekleyebilirsin.</p>` : ""}<form class="row" id="np"><input type="text" name="n" maxlength="80" aria-label="Yeni proje adı" value="${esc(suggest)}"><button class="btn main">Oluştur</button></form>${ps.length ? `<div class="stack" style="gap:8px">${ps.map((p) => `<button class="pick" data-p="${p.id}" aria-pressed="${!clipIds.length && p.id === target()?.id}">${icon("film")}<span style="flex:1;min-width:0"><b class="cut" style="display:block">${esc(p.name)}</b><span class="small dim">${projectItems(p.id).length} klip${times(p.id) ? `, bu klip ${times(p.id) > 1 ? times(p.id) + " kez " : ""}içinde` : ""}</span></span>${clipIds.length ? icon("plus") : `<span class="mark">${icon("check")}</span>`}</button>`).join("")}</div>` : ""}`);
  const finish = async (id) => { await closeSheet(); setTarget(id); if (clipIds.length) { const n = await addClips(id, clipIds); if (n) toast(one ? `${S.projects.get(id)?.name} projesine eklendi` : `${n} klip eklendi`, "Projeyi aç", () => (location.hash = "#/proje/" + id)); } };
  $("#np").onsubmit = async (e) => { e.preventDefault(); e.submitter.disabled = true; const p = await newProject(e.target.n.value); if (p) finish(p.id); };
  $("#sheet").querySelectorAll("[data-p]").forEach((b) => (b.onclick = () => finish(b.dataset.p)));
}

let searchNo = 0;
function findStreamer({ q: ready = "" } = {}) {
  sheet("Yayıncı ekle", `<form id="fs" class="row"><input type="search" name="q" placeholder="Kick kullanıcı adı veya bağlantı" aria-label="Yayıncı ara" autocomplete="off" autocapitalize="none"><button class="btn main">Ara</button></form><div id="fr" class="stack" style="gap:8px"></div>`);
  const box = $("#fr"), input = $("#fs").q; let t, found = [];
  const show = () => { box.innerHTML = found.map((s) => { const on = S.streamers.get(s.id)?.active; return `<button class="pick" data-id="${s.id}" aria-pressed="${!!on}"><img class="ava l" src="${esc(s.avatar)}" alt=""><span style="flex:1;min-width:0"><b class="cut" style="display:block">${esc(s.name)}</b><span class="small dim">${s.live ? "Şu an yayında · " : ""}${count(s.followers)} takipçi</span></span><span class="mark">${icon("check")}</span></button>`; }).join("") || `<p class="dim">Sonuç yok. Kanal bağlantısını yapıştırmayı dene.</p>`; };
  const go = async () => {
    const q = input.value.trim(), no = ++searchNo;
    if (q.length < 2) return (box.innerHTML = "");
    box.innerHTML = `<p class="dim"><i class="busy"></i> Aranıyor</p>`;
    try {
      const r = /kick\.com\//.test(q) ? [{ followers: 0, ...(await backend.kick("channel", { slug: q })) }] : await backend.kick("search", { q });
      if (no === searchNo && box.isConnected) { found = r; show(); }
    } catch (e) { if (no === searchNo) box.innerHTML = `<p class="note warn">${esc(e.message)}</p>`; }
  };
  input.oninput = () => { clearTimeout(t); t = setTimeout(go, 450); };
  $("#fs").onsubmit = (e) => { e.preventDefault(); clearTimeout(t); go(); };
  box.onclick = async (e) => {
    const b = e.target.closest("[data-id]"), s = b && found.find((x) => x.id === +b.dataset.id);
    if (!s) return;
    const old = S.streamers.get(s.id), row = { rp: null, rp_lock: false, rp_at: 0, ...old, id: s.id, slug: s.slug, name: s.name, avatar: s.avatar, added: old?.added || Date.now() };
    // Eklerken karakter adı da sorulur; boş bırakılabilir. Takipteki birine dokununca aynı form açılır, hiçbir şey kendiliğinden değişmez.
    box.innerHTML = `<form class="stack"><div class="row"><img class="ava l" src="${esc(s.avatar)}" alt=""><b class="grow cut">${esc(s.name)}</b></div><label class="f">RP karakterinin adı<input type="text" name="n" maxlength="60" autocomplete="off" placeholder="İsteğe bağlı" value="${esc(old?.rp || "")}"></label><div class="two"><button type="button" class="btn" data-back>Vazgeç</button><button class="btn main">Kaydet</button></div>${old?.active ? `<button type="button" class="btn bad wide" data-off>Takibi bırak</button>` : ""}</form>`;
    const f = box.querySelector("form"); if (old?.active) f.querySelector("[data-off]").onclick = async (ev) => { ev.stopPropagation(); await add("streamers", { ...row, active: false }); show(); toast(`${s.name} takipten çıkarıldı`); };
    f.n.focus(); f.querySelector("[data-back]").onclick = (ev) => { ev.stopPropagation(); show(); };
    f.onsubmit = async (ev) => {
      ev.preventDefault(); const rp = f.n.value.trim(); f.querySelector(".main").disabled = true;
      if (await add("streamers", { ...row, active: true, ...(rp !== (old?.rp || "") ? { rp: rp || null, rp_lock: true } : {}) })) toast(`${s.name} ${old?.active ? "kaydedildi" : "eklendi"}`);
      show();
    };
  };
  input.focus();
  if (ready) { input.value = ready; go(); }
}

// Bir yayıncıya istenen kadar rol verilir. want: rol -> verilsin mi; yalnızca dokunulanlar durur ve Kaydet'e basılınca yazılır.
function giveRoles(id, want = new Map()) {
  const s = S.streamers.get(id), has = (r) => want.get(r.id) ?? r.streamers.includes(id);
  sheet(`${s.name} rolleri`, `<p class="dim">İstediğin kadar rol seç, sonra Kaydet'e bas.</p><div class="stack" id="gr" style="gap:8px"></div><button class="btn wide" id="grnew">${icon("plus")} Yeni rol aç</button><div class="two stick"><button class="btn" data-close>Vazgeç</button><button class="btn main" id="grok">Kaydet</button></div>`, unlive);
  live(() => { const el = $("#gr"); if (el) el.innerHTML = roleList().map((r) => `<button class="pick" data-r="${r.id}" aria-pressed="${has(r)}"><span class="dot" style="--c:${esc(r.color)}"></span><span style="flex:1;min-width:0"><b class="cut" style="display:block">${esc(r.name)}</b><span class="small dim">${r.streamers.length} yayıncı</span></span><span class="mark">${icon("check")}</span></button>`).join("") || `<p class="dim">Henüz rol yok.</p>`; });
  $("#gr").onclick = (e) => { const r = S.roles.get(e.target.closest("[data-r]")?.dataset.r); if (r) { want.set(r.id, !has(r)); refreshSheet?.(); } };
  $("#grnew").onclick = () => editRole(null, id, () => giveRoles(id, want));
  $("#grok").onclick = async () => {
    for (const [rid, on] of want) { const r = S.roles.get(rid); if (r && r.streamers.includes(id) !== on) patch("roles", rid, { streamers: on ? [...r.streamers, id] : r.streamers.filter((x) => x !== id) }); }
    await closeSheet(); toast("Roller kaydedildi");
  };
}

function editRole(id, st, then) {
  const r = S.roles.get(id), on = new Set(r?.streamers || (st ? [st] : [])); let color = r?.color || COLORS[S.roles.size % COLORS.length];
  sheet(r ? "Rolü düzenle" : "Rol aç", `<form id="rf" class="stack"><label class="f">Rolün adı<input type="text" name="n" required maxlength="40" value="${esc(r?.name)}" placeholder="Örneğin: İllegal"></label><div class="colors">${COLORS.map((c) => `<button type="button" data-c="${c}" style="--c:${c}" aria-pressed="${c === color}" aria-label="Renk ${c}"></button>`).join("")}</div>
    <p style="font-weight:700">Yayıncılara dokunarak seç</p><div class="tap">${activeStreamers().map((s) => `<button type="button" data-s="${s.id}" aria-pressed="${on.has(s.id)}"><img class="ava l" src="${esc(s.avatar)}" alt=""><span class="cut">${esc(s.name)}</span></button>`).join("")}</div>
    <button class="btn main wide" style="position:sticky;bottom:12px">Kaydet</button>${r ? `<button type="button" class="btn bad wide" data-del>Rolü sil</button>` : ""}</form>`);
  $("#rf").onclick = async (e) => {
    const c = e.target.closest("[data-c]"), s = e.target.closest("[data-s]");
    if (c) { color = c.dataset.c; $("#rf").querySelectorAll("[data-c]").forEach((b) => b.setAttribute("aria-pressed", b === c)); }
    if (s) { const v = +s.dataset.s, now = !on.has(v); now ? on.add(v) : on.delete(v); s.setAttribute("aria-pressed", now); }
    if (e.target.closest("[data-del]")) { await closeSheet(); V.roles.delete(id); del("roles", id); toast("Rol silindi", "Geri al", () => add("roles", r)); }
  };
  $("#rf").onsubmit = async (e) => { e.preventDefault(); const n = e.target.n.value.trim(); if (!n) return; await add("roles", { id: r?.id || uid(), name: n, color, streamers: [...on], created: r?.created || Date.now() }); if (then) then(); else await closeSheet(); toast("Rol kaydedildi"); };
}

function editList(id, then) {
  const l = S.lists.get(id); let emoji = l?.emoji || "😂";
  sheet(l ? "Listeyi düzenle" : "Yeni favori listesi", `<form id="lf" class="stack"><label class="f">Listenin adı<input type="text" name="n" required maxlength="60" value="${esc(l?.name)}" placeholder="Örneğin: Komik anlar"></label><div class="emos">${EMOJIS.map((x) => `<button type="button" data-e="${x}" aria-pressed="${x === emoji}">${x}</button>`).join("")}</div>
    <label class="f">Yayıncıya özel mi?<select name="s"><option value="">Hayır, herkesin klipleri</option>${activeStreamers().map((s) => `<option value="${s.id}" ${l?.streamer_id === s.id ? "selected" : ""}>Yalnızca ${esc(s.name)}</option>`).join("")}</select><small>Seçersen liste, o yayıncının klibini favorilerken en üstte çıkar.</small></label>
    <label class="toggle"><span><b>Ekip de görsün</b><br><small class="dim">Açıkken herkes görür ve klip ekleyebilir. Kapalıysa yalnızca sen görürsün.</small></span><input type="checkbox" name="sh" ${l?.shared === false ? "" : "checked"}></label>
    <button class="btn main wide">Kaydet</button>${l ? `<button type="button" class="btn bad wide" data-del>Listeyi sil</button>` : ""}</form>`);
  $("#lf").onclick = (e) => {
    const b = e.target.closest("[data-e]");
    if (b) { emoji = b.dataset.e; $("#lf").querySelectorAll("[data-e]").forEach((x) => x.setAttribute("aria-pressed", x === b)); }
    if (e.target.closest("[data-del]")) confirmSheet("Liste silinsin mi?", `“${l.name}” ve içindeki ${listFavs(id).length} favori silinir. Bu geri alınamaz.`, "Listeyi sil", () => { del("lists", id); location.hash = "#/favoriler"; });
  };
  $("#lf").onsubmit = async (e) => {
    e.preventDefault(); const f = e.target, n = f.n.value.trim(); if (!n) return;
    const row = { id: l?.id || uid(), name: n, emoji, owner: S.me, shared: f.sh.checked, streamer_id: +f.s.value || null, created: l?.created || Date.now() };
    if (!(await add("lists", row))) return;
    if (then) then(row.id); else { await closeSheet(); if (!l) location.hash = "#/liste/" + row.id; }
  };
}

export function confirmSheet(title, text, yes, fn) {
  sheet(title, `<p>${esc(text)}</p><div class="two"><button class="btn" data-close>Vazgeç</button><button class="btn bad" id="yes">${esc(yes)}</button></div>`);
  $("#yes").onclick = async () => { await closeSheet(); fn(); };
}

function filters() {
  // Çok klibi olan başta. Sıra ve en, pencere açıkken değişmez; seçim yaparken düğmeler yer değiştirmesin.
  const order = new Map();
  const cats = () => {
    const n = Object.fromEntries([...order.keys(), ...V.cats].map((c) => [c, 0])); baseClips().forEach((c) => { if (c.category) n[c.category] = (n[c.category] || 0) + 1; });
    Object.entries(n).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "tr")).forEach(([c, x]) => order.set(c, Math.max(order.get(c) || 0, String(x).length)));
    return [...order].map(([c, w]) => [c, n[c], w]);
  };
  const seg = (k, list, cur) => `<div class="chips flow">${list.map(([v, n]) => `<button class="chip" data-k="${k}" data-v="${v}" aria-pressed="${String(v) === String(cur)}">${n}</button>`).join("")}</div>`;
  const roles = () => { const n = counts(baseClips()); return roleList().map((r) => `<button class="who" data-role="${r.id}" aria-pressed="${V.roles.has(r.id)}"><span class="ring" style="--c:${esc(r.color)}"><span class="duo">${r.streamers.slice(0, 2).map((x) => `<img src="${esc(S.streamers.get(x)?.avatar)}" alt="">`).join("")}</span><span class="n">${r.streamers.reduce((x, y) => x + (n[y] || 0), 0)}</span></span><span class="cut">${esc(r.name)}</span></button>`).join(""); };
  const draw = () => { $("#ff").innerHTML = `${S.roles.size ? `<div><b>Roller</b><div class="whos flow">${roles()}</div></div>` : ""}${S.rooms.size ? `<div><b>Nereden?</b><div style="height:8px"></div><div class="chips flow">${[["", "Hepsi", !V.kick && !V.rooms.size], ["kick", "Kick klipleri", V.kick], ...(S.rooms.size > 1 ? [["*", "Bütün odalar", V.rooms.size === S.rooms.size]] : []), ...roomList().map((r) => [r.id, "#" + roomLabel(r.name), V.rooms.has(r.id)])].map(([id, name, on]) => `<button class="chip" data-room="${id}" aria-pressed="${on}">${esc(name)}</button>`).join("")}</div></div>` : ""}<div><b>Sıralama</b><div style="height:8px"></div>${seg("sort", SORTS, V.sort)}</div><div><b>En az izlenme</b><div style="height:8px"></div>${seg("min", MINS.map((m) => [m, m ? count(m) + "+" : "Hepsi"]), V.min)}</div><div><b>Klip süresi</b><div style="height:8px"></div>${seg("len", LENS, V.len)}</div>
    <div><b>Kategori</b><div class="chips flow" style="margin-top:8px"><button class="chip" data-cat="" aria-pressed="${!V.cats.size}">Hepsi</button>${cats().map(([c, n, w]) => `<button class="chip" data-cat="${esc(c)}" aria-pressed="${V.cats.has(c)}" style="max-width:100%"><span class="cut">${esc(c)}</span><span class="n num" style="min-width:${w}ch">${n}</span></button>`).join("")}</div></div>
    <div>${[["hideUsed", target() ? `${esc(target().name)} projesinde olanları gizle` : "Projeye eklenenleri gizle"], ["hideFav", "Favorileri gizle"], ["hideMature", "18+ etiketlileri gizle"]].map(([k, n]) => `<label class="toggle"><span>${n}</span><input type="checkbox" data-t="${k}" ${V[k] ? "checked" : ""}></label>`).join("")}</div>
    <div class="two"><button class="btn" data-clear>Temizle</button><button class="btn main" data-close data-ok>${filtered().length} klibi göster</button></div>`; };
  // Seçimler yalnızca "göster" ile kalır; çarpı, geri tuşu ya da dışarı dokunmak pencere açılmadan önceki haline döndürür.
  const keys = ["sort", "kick", "rooms", "roles", "sts", "min", "len", "cats", "hideFav", "hideUsed", "hideMature", "shown"];
  const before = Object.fromEntries(keys.map((k) => [k, V[k] instanceof Set ? new Set(V[k]) : V[k]])); let ok = false;
  sheet("Sırala ve filtrele", `<div class="stack" id="ff"></div>`, { closed: () => { if (ok) return; Object.assign(V, before); store.set("sort", V.sort); render(); } }); draw();
  $("#ff").addEventListener("click", (e) => { if (e.target.closest("[data-ok]")) ok = true; });
  $("#ff").onclick = (e) => { const b = e.target.closest("[data-k]"), o = e.target.closest("[data-room]"), r = e.target.closest("[data-role]"), k = e.target.closest("[data-cat]"); if (k) { const c = k.dataset.cat; if (!c) V.cats.clear(); else V.cats.has(c) ? V.cats.delete(c) : V.cats.add(c); } else if (r) V.roles.has(r.dataset.role) ? V.roles.delete(r.dataset.role) : V.roles.add(r.dataset.role); else if (o) pickRoom(o.dataset.room); else if (b) { V[b.dataset.k] = b.dataset.k === "min" ? +b.dataset.v : b.dataset.v; if (b.dataset.k === "sort") store.set("sort", V.sort); } else if (e.target.closest("[data-clear]")) clearFilters(); else return; V.shown = 48; draw(); render(); };
  $("#ff").onchange = (e) => { V[e.target.dataset.t] = e.target.checked; draw(); render(); };
}
// Kaynak: "" hepsi, "kick" takip edilenler, "*" bütün odalar, oda kimliği o oda. Her dokunuş yalnızca kendisini açar ya da kapatır.
function pickRoom(id) {
  const had = V.rooms.size === S.rooms.size;
  V.shown = 48;
  if (!id) { V.kick = false; V.rooms.clear(); } else if (id === "kick") V.kick = !V.kick; else if (id === "*") V.rooms = new Set(had ? [] : S.rooms.keys()); else V.rooms.has(id) ? V.rooms.delete(id) : V.rooms.add(id);
}
const clearFilters = () => Object.assign(V, { kick: false, rooms: new Set(), roles: new Set(), min: 0, len: "", cats: new Set(), hideFav: false, hideUsed: false, hideMature: false });

function setRange(a, b, ta = "", tb = "") {
  if (a > b) [a, b] = [b, a]; if (overnight({ from: a, to: b, ta, tb }) && b < today()) b = addDays(b, 1); // ertesi günün klipleri de yüklensin
  Object.assign(V, { from: a, to: b > today() ? today() : b, ta, tb, shown: 48, errors: {} }); loadClips();
}
function dates({ from, to, ta, tb }, yes, go, most = 0) {
  sheet("Tarih ve saat", `<form id="df" class="stack"><div class="two"><label class="f">Başlangıç<input type="date" name="a" value="${from}" max="${today()}" required></label><label class="f">Bitiş<input type="date" name="b" value="${to}" max="${today()}" required></label><label class="f">Başlangıç saati<input type="time" name="ta" value="${ta}"></label><label class="f">Bitiş saati<input type="time" name="tb" value="${tb}"></label></div>
    <div class="row wrap" style="min-height:44px"><p class="small grow" id="dsum" aria-live="polite"></p><button type="button" class="chip" id="dreset">${icon("undo")} Saati sıfırla</button></div><p class="small dim">Tek gün için iki tarihi aynı seç. Saatleri boş bırakırsan bütün gün gelir.${most ? " En çok iki ay seçilebilir." : ""}</p><button class="btn main wide">${yes}</button></form>`);
  const f = $("#df");
  const say = () => {
    const r = { from: f.a.value, to: f.b.value, ta: f.ta.value, tb: f.tb.value }; $("#dreset").style.visibility = hours(r) ? "" : "hidden"; if (!r.from || !r.to) return ($("#dsum").textContent = "");
    const end = overnight(r) ? addDays(r.to, 1) : r.to; $("#dsum").textContent = hours(r) ? `${dayName(r.from)} ${r.ta || "00:00"} ile ${end === r.from ? "" : dayName(end) + " "}${r.tb || "24:00"} arası` : r.from === r.to ? `${dayName(r.from)}, bütün gün` : `${dayName(r.from)} ile ${dayName(r.to)} arası`;
  };
  f.a.onchange = () => { if (f.a.value && (from === to || f.b.value < f.a.value)) f.b.value = f.a.value; say(); };
  f.oninput = say; $("#dreset").onclick = () => { f.ta.value = f.tb.value = ""; say(); }; say();
  f.onsubmit = async (e) => { e.preventDefault(); const [a, b] = [f.a.value, f.b.value].sort(), t = [f.ta.value, f.tb.value]; if (a !== f.a.value) t.reverse(); if (most && Date.parse(b) - Date.parse(a) > most * 86400000) return toast("En çok iki aylık aralık seçebilirsin."); await closeSheet(); go(a, b, ...t); };
}

async function inviteSheet() {
  const link = location.origin + location.pathname;
  sheet("Arkadaşını çağır", `<p>Arkadaşın bu kareyi telefonunun kamerasıyla okutsun ya da bağlantıyı ona gönder. Kullanıcı adı ve şifreyle üye olur, yönetici onaylayınca girer.</p><div class="qr" id="qr"></div><p class="code" style="font-size:18px">${esc(link)}</p>
    <button class="btn main wide" id="sharelink">${icon("share")} Bağlantıyı gönder</button><p class="small dim">Kendi telefonunda da aynı bağlantıyı aç ve aynı kullanıcı adı ve şifreyle giriş yap.</p>`);
  $("#sharelink").onclick = async () => { try { if (navigator.share) await navigator.share({ title: "Klip Masası", url: link }); else { await navigator.clipboard.writeText(link); toast("Bağlantı kopyalandı"); } } catch (e) { if (e.name !== "AbortError") toast("Bağlantı paylaşılamadı."); } };
  try { const qr = (await import("https://cdn.jsdelivr.net/npm/qrcode-generator@2.0.4/+esm")).default(0, "M"); qr.addData(link); qr.make(); $("#qr").innerHTML = qr.createSvgTag({ scalable: true, margin: 0 }); } catch { $("#qr")?.remove(); }
}

function ytSetup() {
  const v = S.settings.get("yt_client_id")?.value || "";
  sheet("YouTube bağlantısı", `<p>Videoyu uygulamadan tek tuşla liste dışı yüklemek için ekipten bir kişi bunu bir kez yapar:</p><ol style="padding-left:20px;display:grid;gap:8px"><li><a href="https://console.cloud.google.com/apis/library/youtube.googleapis.com" target="_blank" rel="noopener">Google Cloud</a>'da bir proje aç, <b>YouTube Data API v3</b>'ü etkinleştir.</li><li>İzin ekranını oluştur ve yükleme yapacak hesapları <b>test kullanıcısı</b> olarak ekle.</li><li><b>Web uygulaması</b> türünde OAuth istemcisi oluştur. Yetkili JavaScript kaynağı olarak şunu yaz: <code style="user-select:all;overflow-wrap:anywhere">${esc(location.origin)}</code></li><li>Çıkan istemci kimliğini buraya yapıştır.</li></ol>
    <form id="yf" class="stack"><label class="f">İstemci kimliği<input type="text" name="v" value="${esc(v)}" placeholder="….apps.googleusercontent.com" autocomplete="off"></label><button class="btn main wide">Kaydet</button></form><p class="small dim">Bunu yapmadan da videoyu hazırlayıp Paylaş ile YouTube uygulamasına gönderebilirsin.</p>`);
  $("#yf").onsubmit = async (e) => { e.preventDefault(); const x = e.target.v.value.trim(); if (x && !/^[\w-]+\.apps\.googleusercontent\.com$/.test(x)) return toast("Bu bir istemci kimliğine benzemiyor."); if (x) await add("settings", { id: "yt_client_id", value: x }); else await del("settings", "yt_client_id"); await closeSheet(); toast("Kaydedildi"); };
}

// Panel ayrı bir uygulama olarak kurulur; şifre doğruysa bu üyeye özel anahtar aynı telefonda ona geçer.
function panelOpen() {
  const link = `<a class="btn main wide" href="${esc(new URL("../klip-masasi-yonetim/", location.href).href)}" target="_blank" rel="noopener">Paneli aç</a><p class="small dim">Telefonuna kurmak için gereken adım panelin üst kısmında yazar.</p>`;
  if (localStorage.getItem("km-yonetim")) return sheet("Yönetim paneli", link);
  sheet("Yönetim paneli", `<form id="pf" class="stack"><p>Ana yöneticinin verdiği şifreyi yaz.</p><label class="f">Yönetici şifresi<input type="password" name="v" required maxlength="64" autocomplete="off"></label><button class="btn main wide">Devam</button><p class="note warn hide" id="pferr"></p></form>`);
  $("#pf").onsubmit = async (e) => {
    e.preventDefault(); const f = e.target, b = f.querySelector("button"); b.disabled = true;
    try { localStorage.setItem("km-yonetim", await backend.manager(f.v.value)); f.outerHTML = `<div class="stack">${link}</div>`; }
    catch (x) { b.disabled = false; $("#pferr").textContent = x.message; $("#pferr").classList.remove("hide"); }
  };
}

// ---- eylemler ---- (editor.js ve ust.js'teki adlar da buraya eklenir; aynı ad iki yerde kullanılamaz)
const actions = {
  shift: (d) => { const n = (Date.parse(V.to) - Date.parse(V.from)) / 86400000 + 1, night = n > 1 && V.ta && V.tb && V.tb < V.ta, b = addDays(V.to, (night ? n - 1 : n) * d.n); setRange(addDays(b > today() ? today() : b, 1 - n), b, V.ta, V.tb); }, // geceyi aşan saatlerde bir sonraki gece atlanmasın
  noHours: () => { V.ta = V.tb = ""; V.shown = 48; render(); }, favNoHours: () => { F.ta = F.tb = ""; render(); },
  range: (d) => setRange(d.from, d.to), dates: () => dates(V, "Klipleri getir", setRange, 61), filters, clearFilters: () => { clearFilters(); V.q = ""; $("#q").value = ""; render(); },
  who: (d) => { if (d.st) { const s = +d.st; V.sts.has(s) ? V.sts.delete(s) : V.sts.add(s); } else { V.sts.clear(); if (!roleSet()) pickRoom(""); } V.shown = 48; render(); },
  more: () => { V.shown += 48; render(); }, post: (d) => openPost(d.id), postToProject: (d) => postToProject(d.id), dcOpen: () => { V.kick = false; V.rooms = new Set(S.rooms.keys()); location.hash = "#/klipler"; },
  watch: (d) => { W = { ids: (d.ctx ? favShown(d.ctx) : filtered()).map((c) => c.id) }; W.i = Math.max(0, W.ids.indexOf(d.id)); watch(); },
  favRange: (d) => { Object.assign(F, { from: d.from, to: d.to, ta: "", tb: "" }); render(); }, favWho: (d) => { F.st = +d.st || null; render(); },
  favDates: () => dates({ from: F.from || today(), to: F.to || today(), ta: F.ta, tb: F.tb }, "Favorileri göster", (a, b, ta, tb) => { Object.assign(F, { from: a, to: b, ta, tb }); render(); }),
  step: (d) => { W.i += +d.n; watch(); },
  gone: (d) => {
    const c = S.clips.get(d.id), n = c ? new Set(vals("items").filter((i) => i.clip_id === c.id).map((i) => i.project_id)).size : 0, title = (c || postOf(d.id))?.title || "Bu klip";
    confirmSheet("Bu klip silinsin mi?", `“${title}” ekipteki herkesten kalkar ve bir daha gelmez.${c && clipFavs(c.id).length ? " Favorilerde de görünmez." : ""}${n ? ` Eklendiği ${n > 1 ? n + " projede" : "projede"} durmaya devam eder.` : ""}`, "Evet, sil",
      async () => { if (await hide(d.id)) toast("Klip silindi", "Geri al", () => del("hidden", d.id)); });
  },
  fav: async (d) => {
    if (clipFavs(d.id).length) return favSheet(d.id);
    const c = favChoice(), keep = c.keep, room = clipRoom(S.clips.get(d.id));
    if (!room && !c.list) return favSheet(d.id);
    // Discord'dan gelen klip, odasının ortak listesine gider.
    const list = room ? await addRoomFav(room, d.id, keep) : (await addFav(c.list.id, d.id, keep)) && c.list;
    if (list) toast(`${list.name}: ${keep ? KEEPS.find((k) => k[1] === keep)[0].toLowerCase() : "süresiz"}`, "Değiştir", () => favSheet(d.id));
  },
  clipAir: async (d, el) => { // yayının kaydı, klibin alındığı andan
    const was = el.innerHTML; el.disabled = true; el.innerHTML = '<i class="busy"></i> Yayın bulunuyor';
    try { const to = isVod(S.clips.get(d.id)) ? { id: d.id.slice(4, 40), at: +d.id.split("-").at(-2) } : await backend.air("where", { id: d.id }); if (!el.isConnected) return; await closeSheet(); izle.openAt(to.id, to.at); toast("Klibin alındığı andan başlıyor"); }
    catch (e) { el.disabled = false; el.innerHTML = was; oops(e); }
  },
  toProject: async (d) => { const t = target(); if (!t) return pickProject([d.id]); if (inTarget(d.id)) return pickProject([d.id]); if (await addClips(t.id, [d.id])) toast(`${t.name} projesine eklendi`); },
  pickProject: () => pickProject(), findStreamer, editRole: (d) => editRole(d.id, +d.st), giveRoles: (d) => giveRoles(+d.id), profile: (d) => profile(+d.id),
  clipsOf: async (d) => { await closeSheet(); clearFilters(); V.q = ""; V.sts.clear(); V.sts.add(+d.id); V.shown = 48; location.hash = "#/klipler"; setTimeout(() => $(`#who [data-st="${d.id}"]`)?.scrollIntoView({ inline: "center", block: "nearest" }), 150); }, // kimin seçili olduğu görünsün
  stFind: () => { if (stq) { stq = $("#sq").value = ""; render(); } $("#sq").focus(); }, editList: (d) => editList(d.id),
  projectFrom: (d) => pickProject(favShown(d.ctx).filter((c) => !d.day || dayOf(favTime(c, d.ctx)) === d.day).sort((a, b) => a.created - b.created).map((c) => c.id)),
  packs: () => packsSheet((id) => actions.createProject({ pack: id })),
  createProject: (d) => {
    let pack = d?.pack || "";
    const favs = [...new Set(vals("favs").filter((f) => (!f.expires || f.expires > Date.now()) && !S.hidden.has(f.clip_id) && dayOf(S.clips.get(f.clip_id)?.created || 0) === today()).map((f) => f.clip_id))];
    sheet("Proje oluştur", `<form id="cp" class="stack"><label class="f">Projenin adı<input type="text" name="n" maxlength="80" required value="${esc(dayName(today()) + " klipleri")}"></label>${favs.length ? `<label class="toggle"><span><b>Bugünün favorileriyle başla</b><br><small class="dim">${favs.length} klip eklenir.</small></span><input type="checkbox" name="fv" checked></label>` : ""}${S.packs.size ? `<div><p style="font-weight:800;font-size:15px;margin-bottom:8px">Intro ve outro</p><div class="stack" style="gap:8px" id="cpp">${packPicks(pack)}</div></div>` : ""}<button class="btn main wide">Oluştur</button></form>`);
    if (S.packs.size) $("#cpp").onclick = (e) => { const b = e.target.closest("[data-pack]"); if (b) { pack = b.dataset.pack; $("#cpp").innerHTML = packPicks(pack); } };
    $("#cp").onsubmit = async (e) => { e.preventDefault(); const b = $("#cp .btn.main"); if (b.disabled) return; b.disabled = true; const p = await newProject(e.target.n.value, e.target.fv?.checked ? favs : [], S.packs.get(pack)); await closeSheet(); if (p) location.hash = "#/proje/" + p.id; };
  },
  dropStreamer: (d) => { const s = S.streamers.get(+d.id); patch("streamers", s.id, { active: false }); V.sts.delete(s.id); toast(`${s.name} takipten çıkarıldı`, "Geri al", () => patch("streamers", s.id, { active: true })); },
  invite: inviteSheet, myFace: faceSheet, ytSetup, panelOpen, install: async () => { await installer.prompt(); installer = null; render(); },
  pasteLink: () => linkSheet({ done: async (c, open) => { loadClips(); if (!open) return; W = { ids: [c.id], i: 0 }; watch(); toast("Klip olarak eklendi"); } }),
  askDrop: (d) => editor.askDrop(d.id), airClip: (d) => { W = { ids: [d.id], i: 0 }; watch(); },
  signOut: () => confirmSheet("Çıkılsın mı?", "Kullanıcı adın ve şifrenle yeniden girebilirsin. Projeler ve favoriler silinmez.", "Çık", async () => { await backend.signOut(); forgetFaces(); location.hash = ""; location.reload(); }),
  ...editor.actions, ...yayinlar.actions, ...izle.actions,
};
document.addEventListener("click", async (e) => {
  const el = e.target.closest("[data-a]");
  if (!el || el.disabled) return;
  try { await actions[el.dataset.a](el.dataset, el, e); } catch (err) { oops(err); }
});
document.addEventListener("input", (e) => { if (e.target.id === "q") { V.q = e.target.value; V.shown = 48; render(); } else if (e.target.id === "sq") { stq = e.target.value; render(); } });
document.addEventListener("error", (e) => { if (e.target.tagName === "IMG") e.target.style.visibility = "hidden"; }, true);
addEventListener("hashchange", () => render());

// ---- giriş ----
const enterFrame = (html) => { $("#app").innerHTML = `<div class="enter"><header class="hero"><h1>Klip <br>Masası</h1>${mascot()}</header>${html}</div>`; };
function enterScreen(joining = false) {
  enterFrame(`<form id="en"><div class="chips flow" style="justify-content:center"><button type="button" class="chip" data-m="0" aria-pressed="${!joining}">Giriş yap</button><button type="button" class="chip" data-m="1" aria-pressed="${joining}">Üye ol</button></div>
    <label class="f">Kullanıcı adı<input type="text" name="username" required minlength="2" maxlength="24" autocomplete="username" autocapitalize="none" spellcheck="false"></label>
    <label class="f">Şifre<input type="password" name="password" required minlength="${joining ? 8 : 1}" maxlength="64" autocomplete="${joining ? "new-password" : "current-password"}">${joining ? `<small>En az 8 karakter. Başka sitede kullandığın şifreyi yazma.</small>` : ""}</label>
    <button class="btn main wide">${joining ? "Üyelik iste" : "Giriş yap"}</button><p class="note warn hide" id="enerr"></p>${joining ? `<p class="small dim">Yönetici onaylayınca girebilirsin.</p>` : ""}</form>`);
  const f = $("#en");
  f.querySelectorAll("[data-m]").forEach((b) => (b.onclick = () => { const n = f.username.value; enterScreen(b.dataset.m === "1"); $("#en").username.value = n; }));
  f.onsubmit = async (e) => {
    e.preventDefault(); e.submitter.disabled = true;
    try { await (joining ? backend.register : backend.login)(f.username.value.trim(), f.password.value); await start(); }
    catch (err) { $("#enerr").textContent = err.message; $("#enerr").classList.remove("hide"); e.submitter.disabled = false; }
  };
}
function waitScreen(s) {
  const blocked = s.state === "blocked";
  enterFrame(`<div class="in stack" style="text-align:center;max-width:420px;margin:0 auto;padding-top:34px;align-content:start;gap:12px"><h2>${blocked ? "Üyeliğin kapatılmış" : `Üyeliğin onay bekliyor`}</h2><p class="dim">${blocked ? "Yeniden girmek için yöneticiyle konuş." : `${esc(s.name)}, yönetici onayladığı an burası kendiliğinden açılır.`}</p><button class="btn" style="justify-self:center;margin-top:10px" id="other">Başka hesapla gir</button></div>`);
  const stop = () => { clearInterval(t); removeEventListener("focus", check); document.removeEventListener("visibilitychange", check); };
  $("#other").onclick = async () => { stop(); busy = true; await backend.signOut(); enterScreen(); };
  let busy = false;
  async function check() {
    if (busy || document.hidden) return;
    busy = true;
    try { const n = await backend.session(); if (n.state !== s.state) { stop(); return await start(); } } catch { /* yeniden denenecek */ }
    busy = false;
  }
  const t = setInterval(check, 5000);
  addEventListener("focus", check); document.addEventListener("visibilitychange", check); // panelden dönünce beklemeden bak
}
async function start() {
  const s = await backend.session();
  S.me = s.me;
  if (s.me) await begin(); else if (s.state) waitScreen(s); else enterScreen();
}
// Üyelik kapatılırsa açık ekran da kapanır (veriye erişim zaten o an kesilir).
setInterval(async () => { if (!S.ready || document.hidden) return; try { if (!(await backend.session()).me) location.reload(); } catch { /* bağlantı yok */ } }, 60000);
async function begin() { await connect(); shell = ""; render(); editor.begin(); editor.ytBack(); dropOldVideos(); navigator.storage?.persist?.(); }

try {
  await start();
} catch (e) { console.error(e); if (location.search.includes("arka")) setTimeout(() => location.reload(), 60000); $("#app").innerHTML = `<div class="empty" style="padding-top:35vh"><b>Açılamadı</b><p>${esc(e.message)}</p><button class="btn main" onclick="location.reload()">Yeniden dene</button></div>`; }

