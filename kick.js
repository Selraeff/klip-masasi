// Kick'ten yayıncı arama ve klip toplama.
// Aynı dosya iki yerde kullanılır: Supabase'deki "kick" fonksiyonunda (supabase/index.ts ile birlikte) ve bilgisayarda deneme modunda.
// Kick'in resmî API'sinde klip listeleme yok; sitenin girişsiz kullandığı açık adresler okunuyor.
// Kick bunları değiştirirse düzeltilecek yer yalnızca burası.

const ABC = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const DAY = 86400000;
const TR = 3 * 3600000; // Türkiye yıl boyu UTC+3
const TODAY_EVERY = 100000; // son saatlerde klibi olan yayıncı
const CALM_EVERY = 5 * 60000; // diğerleri; Kick'in istek sınırı boşa harcanmasın
const PAST_EVERY = 12 * 3600000;
const LATE = 30 * 60000; // bir gün, bittikten bu kadar sonra okunmadıysa son klipleri eksik kalmış olabilir
const TEAM = 6; // Kick'e aynı anda giden istek
const MARGIN = 15 * 60000; // klip kimliğindeki saat ile oluşturma saati birkaç dakika oynayabiliyor

export class Fail extends Error {}
const gone = (m) => Object.assign(new Fail(m), { gone: true }); // aranan şey Kick'te yok

export const dayStart = (d) => Date.parse(d + "T00:00:00Z") - TR;
export const dayOf = (ms) => new Date(ms + TR).toISOString().slice(0, 10);
export const addDays = (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * DAY).toISOString().slice(0, 10);

// Klip kimlikleri zaman sıralı (ULID); istenen ana ait bir sayfa imleci üretilebiliyor.
export function cursorAt(ms) {
  let s = "";
  for (let i = 0; i < 10; i++) { s = ABC[ms % 32] + s; ms = Math.floor(ms / 32); }
  return btoa(JSON.stringify({ id: "clip_" + s + "0".repeat(16) }));
}
export function cursorTime(cursor) {
  try {
    return [...JSON.parse(atob(cursor)).id.slice(5, 15)].reduce((n, ch) => n * 32 + ABC.indexOf(ch), 0);
  } catch { return null; }
}

export function slugOf(text) {
  const t = String(text || "").trim().replace(/^@/, "");
  const m = t.match(/kick\.com\/([A-Za-z0-9_-]+)/);
  const slug = (m ? m[1] : t).toLowerCase().replace(/\s/g, "-"); // alt çizgi adresin parçası: mir_moon ile mir-moon ayrı kanallar
  if (!/^[a-z0-9_-]{1,60}$/.test(slug)) throw new Fail("Kick kullanıcı adını veya kanal bağlantısını yaz.");
  return slug;
}

const mediaOk = (u) => { try { const x = new URL(u); return x.protocol === "https:" && x.hostname.endsWith(".kick.com"); } catch { return false; } };

// ---- profil: hesap adları ve panolardaki bağlantılar tek biçime çevrilir ----
const BASE = { instagram: "instagram.com/", youtube: "youtube.com/", twitter: "x.com/", tiktok: "tiktok.com/@", facebook: "facebook.com/" };
const SITES = { "instagram.com": "instagram", "youtube.com": "youtube", "youtu.be": "youtube", "twitter.com": "twitter", "x.com": "twitter", "tiktok.com": "tiktok", "facebook.com": "facebook", "twitch.tv": "twitch", "t.me": "telegram", "whatsapp.com": "whatsapp", "chat.whatsapp.com": "whatsapp", "steamcommunity.com": "steam", "open.spotify.com": "spotify", "discord.gg": "discord" };
const web = (u) => { try { const x = new URL(String(u).trim()); return /^https?:$/.test(x.protocol) && !x.username ? x : null; } catch { return null; } };
/** Bağlantı -> {k: hesap türü, url, text} ya da null (tanınan bir hesap değilse) */
function account(raw) {
  const u = web(raw); if (!u) return null;
  const host = u.hostname.toLowerCase().replace(/^(www|m)\./, ""), path = u.pathname.replace(/^\/+|\/+$/g, "");
  const code = host === "discord.gg" ? path : /^discord(app)?\.com$/.test(host) && path.match(/^invite\/(.+)/)?.[1];
  if (code) return { k: "discord", code: code.split("/").pop() };
  const k = SITES[host]; if (!k || k === "discord" || !path) return null;
  if (k === "youtube" && (host === "youtu.be" || /^(watch|shorts|live|playlist|clip)/.test(path))) return null; // kanal değil, tek video
  const name = decode(path.replace(/^(channel|c|user|id|profiles)\//, "").replace(/^@/, "").split("/")[0]);
  return { k, url: "https://" + host + "/" + path, text: /^UC[\w-]{22}$/.test(name) || /^(telegram|whatsapp|spotify|steam)$/.test(k) ? "" : name };
}
const decode = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
/** Kick'teki hesap kutusu: "xqcow1/", "@ad", "channel/UC…" ya da tam adres olabilir. */
function ownAccount(k, v) {
  v = String(v || "").trim(); if (!v) return null;
  if (/^https?:/i.test(v) || /^(www\.)?[\w-]+\.(com|gg|tv|be)\//i.test(v)) return account(v.replace(/^(?!https?:)/i, "https://"));
  v = v.replace(/^[@/\s]+|[/\s]+$/g, "");
  if (!/^[\w.%/@-]+$/.test(v)) return v ? { k, url: null, text: v.slice(0, 80) } : null;
  return k === "discord" ? { k, code: v, bare: true } : account("https://" + BASE[k] + v);
}

// ---- RP karakterinin adı, yayın başlıklarından ----
// Başlıklar "Bölüm adı | Karakter Adı | EightbornV | !dc" gibi yazılıyor: karakterin adı başlıktan başlığa aynı kalır, gerisi değişir.
const SERVER = /[eE][iİıI][gG][hH][tT]\s?[bB][oO][rR][nN]\s*[vV]?(?![\p{L}])(\s+(next|rp|talks|s\d)(?![\p{L}]))?/giu;
const fold = (t) => String(t).normalize("NFKD").replace(/\p{M}/gu, "").replace(/[ıİ]/g, "i").toLowerCase().replace(/ø/g, "o");
const NOT_NAME = new Set(("ben sen o biz siz bu su ve ile ya mi mu de da ki ne nasil neden nerede hangi kim bir iki uc yeni eski ilk son bugun yarin dun gun gunu gece sabah aksam ogle hafta ay yil saat " +
  "yayin yayini yayinda yayinci stream live online offline chill sohbet muhabbet selam merhaba merabba sa as slm hosgeldiniz hg naber gunaydin iyi geceler aksamlar hayirli cumalar gel gelsene geldim geldi geliyor geliyorum basliyoruz basladik devam kisa uzun kamerali " +
  "rp rol role roleplay pov gta ped sezon bolum part vol wipe run rob robrun valorant pc test etkinlik etkinligi yilbasi mac macera hikaye hikayesi hikayeleri gunlukleri gunluk illegal illegale legal polis lspd ems akademi akademisi egitimi hastane cenaze elveda karakter karakteri " +
  "on off yok var evet hayir tamam nolmus noluyor neler oluyor simdi sonra once biraz hep cok az en her sey bisey abi abla kanka dostum eyy ey yo yooo yoo hey lore ders dersi sekeri talks online babolar baba anne deneme gelsin bakalim intikam operasyon the of in from and to is my day merry christmas happy xmas drops").split(" "));
const RANK = new Set("memur memuru sef sefi stajyer stajer doktor dr uzm prof komiser amir mudur baskan aday adayi caylak ogrenci mekanik kumarbaz sherif sheriff officer".split(" ")); // adın önündeki unvan ada katılmaz
const LINK = new Set("de la del da van von der bin ibn di el al".split(" "));
const bigWord = (w) => /^["“'’]?\p{Lu}/u.test(w) && /\p{L}{2}|^\p{L}\.$/u.test(w);
/** titles: [{title, category}] yeniden eskiye; skip: yayıncının kendi adları. Emin olunamıyorsa null. */
export function characterFrom(titles, skip = []) {
  const all = [...new Map(titles.map((t) => [String(t.title || "").normalize("NFKC").replace(/\s+/g, " ").trim(), t])).entries()].filter(([t]) => t);
  const has = (t) => { SERVER.lastIndex = 0; return SERVER.test(t); };
  let use = all.filter(([t]) => has(t)); if (!use.length) use = all.filter(([, t]) => /grand theft auto v\b|gta v\b/i.test(t.category || ""));
  const own = new Set(skip.map((x) => fold(x).replace(/[^a-z0-9]/g, ""))), seen = new Map();
  use.slice(0, 15).forEach(([title], age) => {
    const parts = title.replace(SERVER, " | \u0001 | ").replace(/[!#@][\p{L}\p{N}_-]+/gu, " | ").replace(/\p{Extended_Pictographic}|\uFE0F/gu, " | ")
      .replace(/(^|\s)(l{1,4}|I{1,4})(?=\s|$)/g, " | ").replace(/\b[\p{L}]{0,2}\d[\p{L}\d.:/]*|(^|\s)[SB]:?\d+/gu, " | ").replace(/\s-+|-+\s|^-+|-+$|[|/\\<>()[\]{}⪢•·!?:;,…=+~]|\.{2,}/g, " | ").split("|");
    const mine = new Set();
    parts.forEach((part, at) => {
      const next = parts.slice(at + 1).find((x) => x.trim()), core = part.trim().split(/\s+/).filter((w) => { const f = fold(w).replace(/[^a-z0-9]/g, ""); return f && f !== "ben" && !RANK.has(f); }).length;
      let run = []; const runs = [];
      const end = () => { while (run.length && LINK.has(fold(run.at(-1)))) run.pop(); if (run.length) runs.push(run); run = []; };
      for (const raw of part.trim().split(/\s+/)) {
        const w = raw.replace(/['’]([ınuüiea]|[nyds]?[ıiuüae]n?|[dt][ae]n?|l[ae])$/iu, "").replace(/^[.*_]+|[*_]+$/g, "").replace(/(\p{L}{2})\.$/u, "$1"), f = fold(w).replace(/[^a-z0-9]/g, "");
        if (!w || !f) continue;
        if (run.length && LINK.has(f)) run.push(w); else if (NOT_NAME.has(f) || RANK.has(f)) end(); else if (bigWord(w)) run.push(w); else end();
      }
      end();
      for (const r of runs) for (let i = 0; i < r.length; i++) for (let j = i + 1; j <= Math.min(r.length, i + 5); j++) {
        const words = r.slice(i, j); if (LINK.has(fold(words[0])) && words.length === 1) continue; if (words.length > 1 && LINK.has(fold(words.at(-1)))) continue;
        const text = words.join(" "), key = fold(text).replace(/[^a-z0-9 ]/g, ""); if (key.length < 3 || own.has(key.replace(/ /g, ""))) continue;
        const x = seen.get(key) || { n: 0, len: words.length, forms: [], age, whole: 0, near: 0, run: 0 }; seen.set(key, x);
        if (!mine.has(key)) { mine.add(key); x.n++; x.forms.push(text); }
        if (words.length === r.length) { x.run++; if (words.length === core) { x.whole++; if (next?.trim() === "\u0001") x.near++; } }
      }
    });
  });
  // Son yayınlarda karakter değiştiyse yenisi alınır: en yeni iki başlıkta geçmeyen ad eskidir.
  let list = [...seen.entries()].map(([key, x]) => ({ key, ...x })); const fresh = list.filter((x) => x.age < 2); if (fresh.length) list = fresh;
  if (!list.length) return null;
  // Tek kelimelik ad ancak kendi bölümünde yalnız duruyorsa sayılır. Önce en sık geçen, eşitse "EightbornV"nin hemen önünde duran.
  const inside = (a, b) => a !== b && (" " + a.key + " ").includes(" " + b.key + " "), ok = list.filter((x) => x.run && (x.len > 1 || x.whole));
  ok.sort((a, b) => b.n - a.n || b.near - a.near || b.whole - a.whole || b.len - a.len);
  let best = ok[0]; if (!best) return null;
  best = ok.filter((x) => inside(x, best) && x.n >= best.n * 0.6).sort((a, b) => b.len - a.len)[0] || best; // "Maria" değil "Maria Stein"
  const words = new Set(best.key.split(" "));
  // Aynı sıklıkta ve aynı yerde duran başka bir aday varsa hangisinin ad olduğu bilinemez.
  if (ok.some((x) => x !== best && x.n >= best.n && x.near >= best.near && x.whole >= best.whole && (x.len > 1 || best.len === 1) && !x.key.split(" ").some((w) => words.has(w)))) return null;
  if (use.length > 3 && best.n < 2) return null;
  const forms = best.forms.sort((a, b) => /\p{Ll}/u.test(b) - /\p{Ll}/u.test(a)), name = forms[0].replace(/^[.,'’]+|[.,'’]+$/g, "");
  return (/\p{Ll}/u.test(name) ? name : name.split(" ").map((w) => { const lang = /[İĞŞÇÖÜ]/.test(name) ? "tr" : "en"; return w[0] + w.slice(1).toLocaleLowerCase(lang); }).join(" ")).slice(0, 60);
}

const toRow = (x) => ({
  id: x.id, streamer_id: x.channel.id, title: (x.title || "").trim().slice(0, 200) || "Adsız klip", creator: x.creator?.username ?? null,
  category: x.category?.name ?? null, duration: Number(x.duration) || 0, views: Number(x.views_count) || 0, created: Date.parse(x.created_at),
  mature: !!x.is_mature, thumb: mediaOk(x.thumbnail_url) ? x.thumbnail_url : null, playback: x.playback_url,
});

const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

// get(url) -> {status, json, wait: Kick'in istediği bekleme (ms)}; db -> {fetches(sids, days), busy(sids, ms): o andan beri klibi olanlar, nameless(ids, ms): karakter adına o andan beri bakılmamış ve kilitlenmemiş en çok 8 yayıncı, saveName(id, {rp, rp_at}): kilitliyse dokunmaz, saveClips(rows), saveFetches(rows), saveStreamer(row)}
/** most: geri çevrilen istek kaç kez daha denensin */
export function makeKick(get, db, most = 3) {
  const refused = new Set(); // son başarılı yanıttan beri geri çevrilen adresler
  let quietUntil = 0, strict = false, lane = Promise.resolve();
  // Kick kısa sürede çok istek gelince hepsini geri çeviriyor (403/429). O zaman herkes bekler, sonra tek tek yoklanır.
  async function once(url) {
    const rest = quietUntil - Date.now(); if (rest > 0) await sleep(rest + Math.random() * 300);
    if (!strict) return get(url);
    const before = lane; let free; lane = new Promise((ok) => (free = ok)); await before;
    try { const left = quietUntil - Date.now(); if (left > 0) await sleep(left); return await get(url); } finally { free(); }
  }
  async function ask(url) {
    for (let tries = 0; ; tries++) {
      let r = null; try { r = await once(url); } catch { /* bağlantı koptu ya da süre doldu */ }
      if (r?.status === 200 && r.json) { refused.clear(); strict = false; return r.json; }
      if (r?.status === 404) throw gone("Kick'te böyle bir kanal veya klip bulunamadı.");
      const slow = r?.status === 403 || r?.status === 429;
      if (slow) { strict = true; refused.add(url); }
      if (tries < (r ? most : Math.min(most, 1)) && !(r?.wait > 6000)) { // hiç yanıt gelmeyen istek uzun sürer; onu bir kez dener, sonraki tura bırakırız
        const ms = r?.wait || (slow ? 900 : 400) * 2 ** tries + Math.random() * 400;
        if (slow) quietUntil = Math.max(quietUntil, Date.now() + ms); else await sleep(ms);
        continue;
      }
      const e = new Fail(!r ? "Kick'e ulaşılamadı. Biraz sonra yeniden dene." : slow ? `Kick şu an isteği geri çevirdi (hata ${r.status}). Birkaç dakika sonra yeniden dene.` : `Kick yanıt vermedi (hata ${r.status}).`);
      if (slow && refused.size > 1) Object.assign(e, { limit: Math.min(Math.max(r.wait, 8000), 60000) || 8000 }); // bu yayıncıya özel değil, sınır dolmuş
      throw e;
    }
  }

  // Yeniden eskiye okur; biten günler kaydedilir, yarıda kalırsa oradan sürer.
  async function syncOne(sid, first, last, deadline) {
    const lo = dayStart(first) - MARGIN, hi = dayStart(addDays(last, 1)) + MARGIN, startedAt = Date.now(), done = [];
    const q = new URLSearchParams({ sort: "date", range: "all" });
    if (hi - MARGIN < Date.now()) q.set("cursor", cursorAt(hi));
    let day = last;
    const passed = (at) => { for (; day >= first && at < dayStart(day) - MARGIN; day = addDays(day, -1)) done.push({ id: `${sid}:${day}`, streamer_id: sid, day, at: startedAt }); };
    try {
      for (let page = 0; page < 80; page++) {
        if (Date.now() > deadline) return false;
        let data; try { ({ data } = await ask(`https://web.kick.com/api/v1/channels/${Number(sid)}/clips?${q}`)); } catch (e) { if (!e.gone) throw e; } // kapanmış kanal: klibi yok
        const rows = (data?.clips || []).filter((x) => mediaOk(x.playback_url)).map(toRow).filter((r) => r.created >= lo && r.created < hi);
        if (rows.length) await db.saveClips(rows);
        const next = data?.cursor, at = next ? cursorTime(next) : null;
        if (!next || next === q.get("cursor")) break;
        if (at !== null) passed(at);
        if (day < first) return true;
        q.set("cursor", next);
      }
      passed(-Infinity);
      return true;
    } finally { if (done.length) await db.saveFetches(done); }
  }

  return {
    async search({ q }) {
      q = String(q || "").trim().slice(0, 60);
      if (q.length < 2) return [];
      const d = await ask("https://kick.com/api/search?" + new URLSearchParams({ searched_word: q }));
      return (d.channels || []).filter((c) => !c.is_banned).slice(0, 12).map((c) => ({
        id: c.id, slug: c.slug, name: c.user?.username || c.slug, avatar: c.user?.profilePic || null, followers: c.followers_count || 0, verified: !!c.verified, live: !!c.isLive }));
    },
    async channel({ slug }) {
      slug = slugOf(slug);
      const at = (x) => ask(`https://kick.com/api/v2/channels/${x}/info`);
      // Eski kanallarda addaki alt çizgi adreste tire olabiliyor; elle yazılan ad bulunmazsa o da denenir.
      const d = await at(slug).catch((e) => { if (e.gone && slug.includes("_")) return at(slug.replace(/_/g, "-")); throw e; });
      return { id: d.id, slug: d.slug, name: d.user?.username || d.slug, avatar: d.user?.profile_pic || null };
    },
    /** Kick profili: hakkında yazısı, sosyal hesaplar, kanal sayfasındaki panolar. Yayıncının koymadığı hiç dönmez. */
    async profile({ slug }, step = () => {}) { // step: hazır olan kısım beklemeden gösterilsin
      slug = slugOf(slug);
      const more = ask(`https://kick.com/api/v2/channels/${slug}/links`).catch(() => null), d = await ask(`https://kick.com/api/v2/channels/${slug}/info`);
      step(await this.card(d, [], false));
      const links = await more;
      if (links?.length) step(await this.card(d, links, false));
      return { ...(await this.card(d, links, true)), half: !links };
    },
    async card(d, links, names) {
      const u = d.user || {}, bio = String(u.bio || "").trim().slice(0, 2000);
      const panels = (Array.isArray(links) ? links : []).sort((a, b) => a.order - b.order).slice(0, 30).map((p) => ({
        title: String(p.title || "").trim().slice(0, 120), text: String(p.description || "").replace(/\[([^\]]*)\]\((https?:[^)\s]+)\)/g, "$1 $2").replace(/^#+\s*|\*\*|__/gm, "").trim().slice(0, 2000),
        link: web(p.link)?.href || null, image: mediaOk(p.image?.url) ? p.image.url : null })).filter((p) => p.title || p.text || p.link || p.image);
      const found = [...["discord", "instagram", "youtube", "twitter", "tiktok", "facebook"].map((k) => ownAccount(k, u[k])),
        ...[bio, ...panels.flatMap((p) => [p.link, p.text])].flatMap((t) => String(t || "").match(/https?:\/\/[^\s<>"')\]]+/g) || []).map(account)].filter(Boolean);
      const had = new Set(), accounts = [];
      for (const a of found) { const key = a.k + ":" + String(a.code || a.url || a.text).toLowerCase().replace(/^https:\/\/|@|twitter\.com\/|x\.com\//g, ""); if (!had.has(key)) { had.add(key); accounts.push(a); } }
      // Discord davetinin hangi sunucuya gittiğini Discord'un açık adresi söyler; süresi geçmiş davet gösterilmez.
      const servers = new Set(), real = await Promise.all(accounts.slice(0, 20).map(async (a) => {
        if (a.k !== "discord" || !a.code) return a;
        if (!names) return { k: a.k, url: "https://discord.gg/" + encodeURIComponent(a.code), text: "" };
        const r = await get(`https://discord.com/api/v10/invites/${encodeURIComponent(a.code)}?with_counts=true`).catch(() => null), g = r?.json?.guild;
        if (g) return { k: a.k, url: "https://discord.gg/" + encodeURIComponent(a.code), text: g.name, members: r.json.approximate_member_count || 0, server: g.id };
        return r?.status === 404 ? (a.bare ? { k: a.k, url: null, text: a.code } : null) : { k: a.k, url: "https://discord.gg/" + encodeURIComponent(a.code), text: a.bare ? a.code : "" };
      }));
      return { id: d.id, slug: d.slug, name: u.username || d.slug, avatar: u.profile_pic || null, banner: [d.banner_image?.src, d.banner_image?.url].find(mediaOk) || null, followers: d.followers_count || 0, verified: !!d.verified,
        live: d.livestream ? { title: String(d.livestream.session_title || "").slice(0, 200), viewers: d.livestream.viewer_count ?? d.livestream.viewers ?? 0 } : null, bio, panels,
        accounts: real.filter((a) => a && !(a.server && (servers.has(a.server) || !servers.add(a.server)))) };
    },
    /** Karakter adlarını son yayın başlıklarından bulur. Az az çalışır; more dönerse biraz sonra yeniden çağrılır. Bulunamazsa eldeki ad (ya da boşluk) kalır. */
    async characters({ ids = [] } = {}) {
      const now = Date.now(), few = (Array.isArray(ids) ? ids : []).map(Number).filter(Number.isSafeInteger).slice(0, 8);
      const rows = await db.nameless(few, now - (few.length ? 600000 : DAY)), jobs = [...rows]; let limited = false;
      await Promise.all(rows.map((r) => db.saveName(r.id, { rp_at: now }))); // başkası aynı anda aynı kişilere bakmasın
      const worker = async () => {
        for (let r; (r = jobs.shift());) {
          if (limited) { await db.saveName(r.id, { rp_at: 0 }); continue; }
          try {
            const d = await ask(`https://kick.com/api/v2/channels/${slugOf(r.slug)}/videos`);
            const name = characterFrom((Array.isArray(d) ? d : d.data || []).map((v) => ({ title: v.session_title, category: v.categories?.[0]?.name })), [r.slug, r.name]);
            if (name && name !== r.rp) await db.saveName(r.id, { rp: name });
          } catch (e) { if (!(e instanceof Fail)) throw e; if (e.limit) limited = true; if (!e.gone) await db.saveName(r.id, { rp_at: e.limit ? 0 : now - DAY + 3600000 }); }
        }
      };
      await Promise.all([worker(), worker(), worker()]);
      return { more: limited || rows.length === 8 };
    },
    async clip({ url }) {
      const id = String(url || "").match(/clip_[0-9A-Z]{26}/)?.[0];
      if (!id) throw new Fail("Bu bir Kick klip bağlantısına benzemiyor.");
      const { data } = await ask("https://web.kick.com/api/v1/clips/" + id);
      const x = data?.clip || data;
      if (!mediaOk(x?.playback_url)) throw gone("Bu klibin videosuna ulaşılamıyor.");
      await db.saveStreamer({ id: x.channel.id, slug: x.channel.slug, name: x.channel.username, avatar: x.channel.profile_picture || null, active: false, added: Date.now() });
      const row = toRow(x);
      await db.saveClips([row]);
      return row;
    },
    // Eksik/eskimiş günleri toplar. Süre yetmezse more:true döner, istemci yeniden çağırır. done: yeni okunan yayıncılar.
    async sync({ streamers, first, last }) {
      const today = dayOf(Date.now());
      if (![first, last].every((d) => /^\d{4}-\d\d-\d\d$/.test(d))) throw new Fail("Tarih anlaşılamadı.");
      if (last > today) last = today;
      const sids = (streamers || []).map(Number).filter(Number.isSafeInteger).slice(0, 1000);
      if (first > last || !sids.length) return { more: false, errors: {}, done: [] };
      if ((dayStart(last) - dayStart(first)) / DAY > 62) throw new Fail("En çok iki aylık aralık seçebilirsin.");
      const got = new Map((await db.fetches(sids, first, last)).map((r) => [r.id, r.at]));
      const now = Date.now(), busy = new Set(last === today ? (await db.busy?.(sids, now - 3 * 3600000)) || [] : []); let jobs = [];
      const every = (sid, d, at) => (d === today ? (busy.has(sid) ? TODAY_EVERY : CALM_EVERY) : at < dayStart(addDays(d, 1)) + LATE ? 6 * TODAY_EVERY : PAST_EVERY);
      for (const sid of sids) {
        let run = null;
        for (let d = first; ; d = addDays(d, 1)) {
          const at = got.get(`${sid}:${d}`) || 0, stale = d <= last && now - at > every(sid, d, at);
          if (stale) run = run ? [run[0], d] : [d, d];
          else if (run) { jobs.push([sid, ...run]); run = null; }
          if (d > last) break;
        }
      }
      // Önce klibi gelen yayıncılar, sonra en uzun süredir bakılmayanlar.
      const age = (j) => got.get(`${j[0]}:${j[2]}`) || 0;
      jobs.sort((a, b) => busy.has(b[0]) - busy.has(a[0]) || age(a) - age(b));
      // Birkaç saniyede bir ara sonuç dönsün ki gelenler hemen ekrana düşsün; başlamış olan yayıncı yarım bırakılmaz.
      const soft = now + 4000, hard = now + 35000, errors = {}, done = new Set();
      let more = false, wait = 0;
      const worker = async () => {
        for (let j; (j = jobs.shift());) {
          if (wait || Date.now() > soft) { more = true; return; }
          try { if (!(await syncOne(...j.slice(0, 3), hard))) more = true; done.add(j[0]); delete errors[j[0]]; }
          catch (e) {
            if (e.limit) { wait = e.limit; more = true; return; }
            if (!j[3] && Date.now() < soft) { jobs.push([...j.slice(0, 3), true]); continue; } // en sona bir hak daha
            errors[j[0]] = e instanceof Fail ? e.message : "Klipler alınamadı."; if (!(e instanceof Fail)) console.error(e);
          }
        }
      };
      await Promise.all(Array.from({ length: TEAM }, worker));
      return { more, wait, errors, done: [...done] };
    },
  };
}
