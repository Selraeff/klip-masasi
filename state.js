// Uygulamanın bellekteki hali, sunucuyla eşitleme ve ortak işlemler.
import { backend, TABLES } from "./backend.js";
import { span } from "./arac.js";
import { sweep } from "./drive.js";
import { edges } from "./yayin.js";
import { oops, pics, setPic, store, uid } from "./ui.js";

export { span };
export const S = { me: null, clips: new Map(), presence: {}, pcs: [], ready: false }; // pcs: video hazırlamaya açık bilgisayarlar
for (const t of TABLES) S[t] = new Map();

let paint = () => {}, queued = false;
export const setPaint = (fn) => (paint = fn);
export const render = () => { if (!queued) { queued = true; queueMicrotask(() => { queued = false; paint(); }); } };

const CHILD = { lists: [["favs", "list_id"]], projects: [["items", "project_id"], ["activity", "project_id"], ["videos", "project_id"], ["renders", "id"], ["jobs", "id"], ["sounds", "project_id"], ["layers", "project_id"]] };
const hot = new Map(); // az önce burada değişen alanlar; sunucudan dönen eski yankı üstüne yazmasın

function dropLocal(table, id) {
  for (const [child, fk] of CHILD[table] || []) for (const r of [...S[child].values()]) if (r[fk] === id) S[child].delete(r.id);
  S[table].delete(id);
}

const ownEnds = (p) => [p.intro, p.outro, p.intro_ses, p.outro_ses].filter(Boolean); // yalnızca bu projeye seçilenler
const wanted = new Set();
let fetching = null;
export function needClips(ids) {
  for (const id of ids) if (!S.clips.has(id)) wanted.add(id);
  if (!wanted.size) return fetching || Promise.resolve();
  return (fetching ||= (async () => {
    try {
      while (wanted.size) {
        const part = [...wanted].slice(0, 100);
        part.forEach((id) => wanted.delete(id));
        for (const c of await backend.list("clips", [["id", "in", part]])) S.clips.set(c.id, c);
      }
    } finally { fetching = null; }
    render();
  })());
}

// Profil fotoğrafları: sunucuya yalnızca tarihleri sorulur, resimler bu cihazda durur ve değişince yeniden iner.
for (const [id, f] of Object.entries(store.get("yuz", {}))) setPic(id, f);
const keepFaces = () => store.set("yuz", Object.fromEntries([...pics].map(([id, { at, pic }]) => [id, { at, pic }])));
export const forgetFaces = () => { pics.clear(); keepFaces(); };
async function loadFaces() {
  const rows = await backend.list("faces", [], "id,at"), need = rows.filter((r) => pics.get(r.id)?.at !== r.at).map((r) => r.id);
  const fresh = need.length ? await backend.list("faces", [["id", "in", need]]) : [], gone = [...pics.keys()].filter((id) => !rows.some((r) => r.id === id));
  if (!fresh.length && !gone.length) return;
  fresh.forEach((r) => setPic(r.id, r)); gone.forEach((id) => pics.delete(id)); keepFaces(); render();
}
const facesLater = () => loadFaces().catch((e) => console.warn("Fotoğraflar:", e)); // fotoğraf gelmezse uygulama yine açılır
/** Kendi fotoğrafını koyar; pic boşsa kaldırır. Olmazsa hata verir, eskisi kalır. */
export async function saveFace(pic) {
  const row = { id: S.me, pic, at: Date.now() };
  if (pic) await backend.upsert("faces", row); else await backend.remove("faces", S.me);
  setPic(S.me, row); keepFaces(); render();
}

export async function loadAll() {
  facesLater();
  const all = await Promise.all(TABLES.map((t) => backend.list(t, t === "activity" ? [["at", "gte", Date.now() - 14 * 86400000]] : [])));
  TABLES.forEach((t, i) => (S[t] = new Map(all[i].map((r) => [r.id, r]))));
  await needClips([...[...S.favs.values(), ...S.items.values(), ...S.ends.values(), ...S.sounds.values(), ...[...S.layers.values()].filter((l) => l.clip_id)].map((r) => r.clip_id), ...[...S.projects.values()].flatMap(ownEnds), ...[...S.packs.values()].flatMap(ownEnds)]);
  S.ready = true;
  render();
}

function onChange({ table, type, row }) {
  if (table === "faces") { if (type !== "DELETE" && !row.pic) return facesLater(); if (pics.get(row.id)?.at !== row.at) { setPic(row.id, row); keepFaces(); render(); } return; }
  if (!S[table] || !TABLES.includes(table)) return;
  if (type === "DELETE") dropLocal(table, row.id);
  else {
    const h = hot.get(table + row.id);
    if (h && h.until > Date.now()) {
      const clash = Object.keys(h.patch).some((k) => row[k] !== h.patch[k]);
      row = { ...row, ...h.patch };
      if (clash) { clearTimeout(h.t); h.t = setTimeout(() => refetch(table, row.id), 1800); } // son sözü sunucu söylesin
    }
    S[table].set(row.id, row);
    const ids = table === "projects" || table === "packs" ? ownEnds(row) : row.clip_id ? [row.clip_id] : [];
    if (ids.length) needClips(ids).catch(oops);
  }
  render();
}
async function refetch(table, id) {
  hot.delete(table + id);
  try { const [r] = await backend.list(table, [["id", "eq", id]]); if (r) S[table].set(id, r); else dropLocal(table, id); render(); } catch { /* bağlantı dönünce hepsi yenilenir */ }
}

export async function connect() {
  await loadAll();
  await backend.live(onChange, () => loadAll().catch(oops), (p, pcs = []) => { pcs.sort(); if (JSON.stringify([p, pcs]) !== JSON.stringify([S.presence, S.pcs])) { S.presence = p; S.pcs = pcs; render(); } });
}

// Önce ekranda göster, sonra kaydet; olmazsa geri al.
export async function add(table, row) {
  S[table].set(row.id, row); render();
  try { await backend.upsert(table, row); return true; } catch (e) { S[table].delete(row.id); render(); oops(e); return false; }
}
const timers = new Map();
export function patch(table, id, p, delay = 0) {
  const old = S[table].get(id);
  if (!old) return Promise.resolve();
  S[table].set(id, { ...old, ...p });
  const key = table + id, h = hot.get(key), t = timers.get(key) || { patch: {} };
  hot.set(key, { patch: { ...(h?.until > Date.now() ? h.patch : {}), ...p }, until: Date.now() + delay + 1500 });
  Object.assign(t.patch, p);
  clearTimeout(t.id);
  timers.set(key, t);
  render();
  return new Promise((done) => {
    t.id = setTimeout(async () => {
      timers.delete(key);
      try { await backend.update(table, id, t.patch); } catch (e) { oops(e); refetch(table, id); }
      done();
    }, delay);
  });
}
export async function del(table, id) {
  const old = S[table].get(id);
  dropLocal(table, id); render();
  try { await backend.remove(table, id); } catch (e) { if (old) S[table].set(id, old); render(); oops(e); }
}

/** Klibi (ya da Discord videosunu) herkesten kaldırır; yeniden toplansa da görünmez. */
export async function hide(id) {
  const row = { id, person_id: S.me, at: Date.now() };
  S.hidden.set(id, row); render();
  try { await backend.ignore("hidden", row); return true; } catch (e) { S.hidden.delete(id); render(); oops(e); return false; }
}

// Projeyle birlikte Drive'daki videosu ve yalnızca onda kullanılan kendi medyası da silinir.
export async function delProject(id) {
  const old = S.projects.get(id);
  S.projects.delete(id); render();
  try { await backend.dropProject(id); dropLocal("projects", id); sweep(); return true; } catch (e) { S.projects.set(id, old); oops(e); }
  render();
}

// ---- seçiciler ----
export const vals = (t) => [...S[t].values()];
export const meP = () => S.people.get(S.me);
export const isOn = (pid) => pid in S.presence;
/** Çevrimiçi kişinin uğraştığı projeler: sayfası açık olan; açık proje yoksa son 10 dakikada bir şey yaptığı (Klipler sayfasından ekleyenler için). */
export function workingOn(who) {
  const open = (S.presence[who] || []).filter((id) => S.projects.has(id)); if (open.length || !isOn(who)) return open;
  const last = vals("activity").reduce((a, b) => (b.person_id === who && b.at > (a?.at ?? Date.now() - 600000) ? b : a), null);
  return last && S.projects.has(last.project_id) ? [last.project_id] : [];
}
export const peopleIn = (pid) => Object.keys(S.presence).filter((who) => workingOn(who).includes(pid));
export const streamer = (c) => S.streamers.get(c?.streamer_id);
export const isMedia = (c) => !!c?.kind && c.kind !== "kick"; // kullanıcının kendi videosu veya görseli
// Discord oda adlarının başındaki ve sonundaki süsler: "💬genel-sohbet" -> "genel-sohbet"
export const roomLabel = (n) => String(n || "").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "") || String(n || "oda");
export const streamerName = (c) => (isMedia(c) ? `${{ image: "Görsel", audio: "Ses" }[c.kind] || "Video"}, ${S.people.get(c.added_by)?.name || c.creator || "ekip"}` : streamer(c)?.name || "Yayıncı");
export const activeStreamers = () => vals("streamers").filter((s) => s.active).sort((a, b) => a.name.localeCompare(b.name, "tr"));
export const liveFav = (f) => !f.expires || f.expires > Date.now();
export const listFavs = (id) => vals("favs").filter((f) => f.list_id === id && liveFav(f) && S.clips.has(f.clip_id) && !S.hidden.has(f.clip_id));
export const clipFavs = (cid) => vals("favs").filter((f) => f.clip_id === cid && liveFav(f));
/** Klibin gösterilecek süresi (yayından alınan bölümde iki uçtaki pay sayılmaz) */
export const lengthOf = (c) => { const [a, b] = edges(c); return b - a; };
export const projectItems = (pid) => vals("items").filter((i) => i.project_id === pid).sort((a, b) => a.pos - b.pos || (a.id < b.id ? -1 : 1));
/** Projenin introsu ya da outrosu: projeye özel seçilmişse o, yoksa yönetim panelindeki ortak olan. Projenin parçalarına yazılmaz. */
export const endClip = (p, which) => S.clips.get(p?.[which] || S.ends.get(which)?.clip_id);
/** İntronun ya da outronun kendi sesi: projede ayarlanan, yoksa ortak olanınki. */
export const ownVolume = (p, which) => p.ses?.[which]?.own ?? (p[which] ? 1 : S.ends.get(which)?.volume ?? 1);
/** İntroya ya da outroya eklenen ses: projeye özel olan, yoksa ortak olan; projede kapatıldıysa yok. */
export function endSound(p, which) {
  const own = p[which + "_ses"], set = p.ses?.[which] || {}, shared = S.ends.get(which + "_ses"), clip = set.off ? null : S.clips.get(own || shared?.clip_id);
  return clip ? { clip, volume: set.volume ?? (own ? 1 : shared.volume ?? 1) } : null;
}
const endItem = (p, which) => { const c = endClip(p, which); return c && { id: which, end: true, project_id: p.id, clip_id: c.id, start_s: 0, end_s: c.kind === "image" ? 5 : c.duration, volume: ownVolume(p, which), note: "", card: { on: false }, zoom: false }; };
export const withEnds = (pid) => { const p = S.projects.get(pid); return p ? [endItem(p, "intro"), ...projectItems(pid), endItem(p, "outro")].filter(Boolean) : []; };
/** Sıradaki k. parçaya girerken oynayan geçiş {k, s}: parçanın kendi seçimi, yoksa projenin bütün aralar için seçileni. */
export function joinOf(p, every, k) { const i = every[k], t = k > 0 && i && ((i.end ? p.trans?.outro : i.trans) ?? p.trans?.all); return t && t.k !== "yok" ? t : null; }
/** Videonun üstüne eklenen sesler: at videodaki yeri, start ve end dosyanın çalınan bölümü. Videonun sonunu aşan kısım kesilir; tümü aşıyorsa end, start'a eşit olur. */
export function mixOf(pid) {
  const p = S.projects.get(pid), every = withEnds(pid), sum = total(every), lead = every[0]?.id === "intro" ? span(every[0]) : 0;
  const own = vals("sounds").filter((s) => s.project_id === pid).map((s) => ({ id: s.id, row: s, clip: S.clips.get(s.clip_id), at: Math.max(0, lead + s.at_s), start: s.start_s, end: s.end_s, volume: s.volume }));
  const ends = every.filter((i) => i.end).map((i) => ({ id: i.id + "_ses", which: i.id, at: i.id === "intro" ? 0 : sum - span(i), start: 0, end: span(i), ...endSound(p, i.id) }));
  return [...own, ...ends].filter((m) => m.clip).map((m) => { const end = Math.max(m.start, Math.min(m.end, m.clip.duration, m.start + sum - m.at)); return { ...m, end, tail: end < m.clip.duration - 0.05 ? 0.4 : 0.02 }; }).sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1)); // kesilen ses birden susmasın
}
const RANK = { media: 1, blur: 2, emoji: 3, text: 4 };
// Sesi duyulan her yer: sıradaki klipler ve bindirmeler, videodaki yerleriyle.
function voices(pid, every) {
  const lead = every[0]?.id === "intro" ? span(every[0]) : 0, out = []; let at = 0;
  for (const i of every) { if (i.volume > 0 && !i.fx?.rv && !i.fx?.fz) out.push({ clip: i.clip_id, end: i.end, start: i.start_s, stop: i.end_s, at, sp: i.fx?.sp || 1 }); at += span(i); }
  for (const l of S.layers.values()) if (l.project_id === pid && l.kind === "media" && l.volume > 0) out.push({ clip: l.clip_id, start: l.start_s, stop: l.end_s, at: Math.max(0, lead + l.at_s), sp: l.look?.sp || 1 });
  return out;
}
/** Altyazısı çıkarılacak klipler: [{clip, start, end}]; kenarlardan biraz fazlası da dinlenir ki klip uzatılınca yazısı olsun. */
export function spoken(pid) {
  const by = new Map(); for (const v of voices(pid, withEnds(pid))) { const c = S.clips.get(v.clip); if (v.end || !c || c.kind === "image") continue; const o = by.get(v.clip) || { clip: c, start: Infinity, end: 0 }; o.start = Math.min(o.start, Math.max(0, v.start - 5)); o.end = Math.max(o.end, Math.min(c.duration, v.stop + 5)); by.set(v.clip, o); }
  return [...by.values()];
}
const captions = (cs, pid, every) => voices(pid, every).flatMap((v) => (cs[v.clip] || []).flatMap(([s, e, t], n) => { const a = Math.max(s, v.start), b = Math.min(e, v.stop); return t && b - a > 0.15 ? [{ a: v.at + (a - v.start) / v.sp, b: v.at + (b - v.start) / v.sp, t, clip: v.clip, n }] : []; })).sort((x, y) => x.a - y.a);
/** Videonun üstündeki katmanlar, alttan üste: at videodaki yeri, len süresi (videonun sonunu aşan kısım kesilir), start dosyanın çalmaya başladığı yer. */
export function layersOf(pid, every = withEnds(pid)) {
  const own = vals("layers").filter((l) => l.project_id === pid); if (!own.length) return own;
  const sum = total(every), lead = every[0]?.id === "intro" ? span(every[0]) : 0, rank = (l) => (l.kind === "media" && l.look.m ? 0 : RANK[l.kind]);
  return own.map((row) => { if (row.look?.cs) return { id: row.id, row, kind: row.kind, look: row.look, at: 0, len: sum, start: 0, volume: 1, caps: captions(row.look.cs, pid, every) }; const look = row.look || {}, at = Math.max(0, lead + row.at_s); return { id: row.id, row, kind: row.kind, look, clip: S.clips.get(row.clip_id), at, len: Math.max(0, Math.min((row.end_s - row.start_s) / (look.sp || 1), sum - at)), start: row.start_s, volume: row.volume }; })
    .filter((l) => l.kind !== "media" || l.clip).sort((a, b) => rank(a) - rank(b) || a.at - b.at || (a.id < b.id ? -1 : 1));
}
export const total = (items) => items.reduce((s, i) => s + span(i), 0);
export const projects = () => vals("projects").sort((a, b) => b.updated - a.updated);
export const target = () => S.projects.get(store.get("target"));
export const setTarget = (id) => { store.set("target", id); render(); };

// ---- ortak işlemler ----
export function note(pid, text) {
  backend.upsert("activity", { id: uid(), project_id: pid, person_id: S.me, text, at: Date.now() }).catch(() => {});
  patch("projects", pid, { updated: Date.now() });
}
// Kişinin yeni projelerinde klip başındaki isimlerin tasarımı, boyutu ve yeri. Ekranlarında "Yeni projelerim de böyle başlasın" açıkken kaydedilir.
const habitId = () => "isim:" + S.me;
export const nameHabit = () => { try { const { tpl, secs, logo, size, x, y } = JSON.parse(S.settings.get(habitId()).value); return JSON.parse(JSON.stringify({ tpl, secs, logo, size, x, y })); } catch { return null; } };
export const saveNameHabit = (card) => add("settings", { id: habitId(), value: JSON.stringify(card) });
// Kişinin yayın ekranında görmek istemediği veriler; hesabına kaydolur, her yayında ve her cihazında geçer.
const hideId = () => "veri:" + S.me;
export const unseen = () => { try { return new Set(JSON.parse(S.settings.get(hideId()).value).off); } catch { return new Set(); } };
export const saveUnseen = (off) => add("settings", { id: hideId(), value: JSON.stringify({ off: [...off] }) });
// pack: kütüphaneden seçilen intro ve outro. Kendi introsu varken ortak introya eklenen ses çalmaz.
export async function newProject(name, clipIds = [], pack = null) {
  const now = Date.now(), p = { id: uid(), name: name.trim().slice(0, 80) || "Yeni proje", owner: S.me, created: now, updated: now, format: "16:9", card: nameHabit(), fade: false, level: true };
  if (pack) { const own = ["intro", "outro"].filter((k) => pack[k] && S.clips.has(pack[k])); for (const k of own) p[k] = pack[k]; if (own.length) p.ses = Object.fromEntries(own.map((k) => [k, { off: true }])); }
  if (!(await add("projects", p))) return null;
  setTarget(p.id);
  if (clipIds.length) await addClips(p.id, clipIds);
  return p;
}
export async function addClips(pid, ids) {
  await needClips(ids);
  let pos = projectItems(pid).at(-1)?.pos ?? 0;
  const rows = ids.map((id) => S.clips.get(id)).filter((c) => c?.duration > 0).map((c) => ({ id: uid(), project_id: pid, clip_id: c.id, pos: ++pos, start_s: edges(c)[0], end_s: c.kind === "image" ? 5 : edges(c)[1], volume: 1, note: "", card: isMedia(c) ? { on: false } : null, zoom: c.kind === "image", added_by: S.me }));
  if (!rows.length) return 0;
  rows.forEach((r) => S.items.set(r.id, r)); render();
  try { await backend.insert("items", rows); } catch (e) { rows.forEach((r) => S.items.delete(r.id)); render(); oops(e); return 0; }
  note(pid, rows.length === 1 ? `“${S.clips.get(rows[0].clip_id).title}” ekledi` : `${rows.length} parça ekledi`);
  return rows.length;
}

export const KEEPS = [["1 gün", 86400000], ["1 hafta", 7 * 86400000], ["1 ay", 30 * 86400000], ["Sınırsız", 0]];
// Her Discord odasının tek bir ortak listesi olur. Kimliği odanın adından hesaplanır; iki kişi aynı anda açsa da aynı listedir.
const ROOM = "d15c0de0-";
export const isRoomList = (id) => String(id).startsWith(ROOM);
export function roomListId(name) {
  const part = (seed) => { let h = 2166136261 ^ seed; for (const x of new TextEncoder().encode(name)) h = Math.imul(h ^ x, 16777619); h = Math.imul(h ^ (h >>> 15), 2246822507); return ((h ^ (h >>> 13)) >>> 0).toString(16).padStart(8, "0"); };
  const h = part(1) + part(2) + part(3);
  return `${ROOM}${h.slice(0, 4)}-4${h.slice(4, 7)}-8${h.slice(7, 10)}-${h.slice(10, 22)}`;
}
export const roomEmoji = (n) => String(n || "").match(/^\p{Extended_Pictographic}\uFE0F?/u)?.[0];
/** Odanın listesine ekler; liste yoksa ilk favoriyle açılır. */
export async function addRoomFav(name, clipId, keep) {
  const id = roomListId(name);
  if (!S.lists.has(id)) {
    const row = { id, name: roomLabel(name).slice(0, 60), emoji: roomEmoji(name) || "💬", owner: S.me, shared: true, streamer_id: null, created: Date.now() };
    try { await backend.ignore("lists", row); } catch (e) { oops(e); return null; }
    if (!S.lists.has(id)) S.lists.set(id, row);
    refetch("lists", id); // başkası önce açtıysa onun açtığı görünsün
  }
  return (await addFav(id, clipId, keep)) ? S.lists.get(id) : null;
}
export const favChoice = () => {
  const c = store.get("fav", {}), own = vals("lists").filter((l) => !isRoomList(l.id)), mine = own.filter((l) => l.owner === S.me).sort((a, b) => a.created - b.created)[0];
  return { list: S.lists.get(c.list) || mine || own[0], keep: c.keep ?? 0 };
};
export function addFav(listId, clipId, keep) {
  store.set("fav", { list: isRoomList(listId) ? store.get("fav", {}).list : listId, keep });
  const now = Date.now();
  return add("favs", { id: `${listId}:${clipId}`, list_id: listId, clip_id: clipId, added_by: S.me, at: now, expires: keep ? now + keep : null });
}
