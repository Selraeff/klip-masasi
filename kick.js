// Kick'ten yayıncı arama ve klip toplama.
// Aynı dosya iki yerde kullanılır: Supabase'deki "kick" fonksiyonunda (supabase/index.ts ile birlikte) ve bilgisayarda deneme modunda.
// Kick'in resmî API'sinde klip listeleme yok; sitenin girişsiz kullandığı açık adresler okunuyor.
// Kick bunları değiştirirse düzeltilecek yer yalnızca burası.

const ABC = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const DAY = 86400000;
const TR = 3 * 3600000; // Türkiye yıl boyu UTC+3
const TODAY_EVERY = 4 * 60000;
const PAST_EVERY = 12 * 3600000;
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
  const slug = (m ? m[1] : t).toLowerCase().replace(/[_\s]/g, "-");
  if (!/^[a-z0-9-]{1,60}$/.test(slug)) throw new Fail("Kick kullanıcı adını veya kanal bağlantısını yaz.");
  return slug;
}

const mediaOk = (u) => { try { const x = new URL(u); return x.protocol === "https:" && x.hostname.endsWith(".kick.com"); } catch { return false; } };

const toRow = (x) => ({
  id: x.id, streamer_id: x.channel.id, title: (x.title || "").trim().slice(0, 200) || "Adsız klip", creator: x.creator?.username ?? null,
  category: x.category?.name ?? null, duration: Number(x.duration) || 0, views: Number(x.views_count) || 0, created: Date.parse(x.created_at),
  mature: !!x.is_mature, thumb: mediaOk(x.thumbnail_url) ? x.thumbnail_url : null, playback: x.playback_url,
});

// get(url) -> {status, json}; db -> {fetches(sids, days), saveClips(rows), saveFetches(rows), saveStreamer(row)}
export function makeKick(get, db) {
  async function ask(url) {
    let r;
    try { r = await get(url); } catch { throw new Fail("Kick'e ulaşılamadı. Biraz sonra yeniden dene."); }
    if (r.status === 404) throw gone("Kick'te böyle bir kanal veya klip bulunamadı.");
    if (r.status === 403 || r.status === 429) throw new Fail("Kick şu an isteği geri çevirdi. Birkaç dakika sonra yeniden dene.");
    if (r.status !== 200 || !r.json) throw new Fail(`Kick yanıt vermedi (hata ${r.status}).`);
    return r.json;
  }

  async function syncOne(sid, first, last, deadline) {
    const lo = dayStart(first), hi = dayStart(addDays(last, 1)), startedAt = Date.now();
    const q = new URLSearchParams({ sort: "date", range: "all" });
    if (hi < Date.now()) q.set("cursor", cursorAt(hi + MARGIN));
    for (let page = 0; page < 80; page++) {
      if (Date.now() > deadline) return false;
      const { data } = await ask(`https://web.kick.com/api/v1/channels/${Number(sid)}/clips?${q}`);
      const rows = (data?.clips || []).filter((x) => mediaOk(x.playback_url)).map(toRow);
      if (rows.length) await db.saveClips(rows);
      const next = data?.cursor, at = next ? cursorTime(next) : null;
      if (!next || next === q.get("cursor") || (at !== null && at < lo - MARGIN)) break;
      q.set("cursor", next);
    }
    const done = [];
    for (let d = first; d <= last; d = addDays(d, 1)) done.push({ id: `${sid}:${d}`, streamer_id: sid, day: d, at: startedAt });
    await db.saveFetches(done);
    return true;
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
      const d = await ask(`https://kick.com/api/v2/channels/${slugOf(slug)}/info`);
      return { id: d.id, slug: d.slug, name: d.user?.username || d.slug, avatar: d.user?.profile_pic || null };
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
    // Eksik/eskimiş günleri toplar. Süre yetmezse more:true döner, istemci yeniden çağırır.
    async sync({ streamers, first, last }) {
      const today = dayOf(Date.now());
      if (![first, last].every((d) => /^\d{4}-\d\d-\d\d$/.test(d))) throw new Fail("Tarih anlaşılamadı.");
      if (last > today) last = today;
      const sids = (streamers || []).map(Number).filter(Number.isSafeInteger).slice(0, 100);
      if (first > last || !sids.length) return { more: false, errors: {} };
      if ((dayStart(last) - dayStart(first)) / DAY > 62) throw new Fail("En çok iki aylık aralık seçebilirsin.");
      const got = new Map((await db.fetches(sids, first, last)).map((r) => [r.id, r.at]));
      const jobs = [], now = Date.now();
      for (const sid of sids) {
        let run = null;
        for (let d = first; ; d = addDays(d, 1)) {
          const stale = d <= last && now - (got.get(`${sid}:${d}`) || 0) > (d === today ? TODAY_EVERY : PAST_EVERY);
          if (stale) run = run ? [run[0], d] : [d, d];
          else if (run) { jobs.push([sid, ...run]); run = null; }
          if (d > last) break;
        }
      }
      const deadline = Date.now() + 40000, errors = {};
      let more = false;
      const worker = async () => {
        for (let j; (j = jobs.shift());) {
          if (Date.now() > deadline) { more = true; return; }
          try { if (!(await syncOne(...j, deadline))) more = true; }
          catch (e) { errors[j[0]] = e instanceof Fail ? e.message : "Klipler alınamadı."; if (!(e instanceof Fail)) console.error(e); }
        }
      };
      await Promise.all([worker(), worker()]); // Kick'i yormamak için aynı anda en çok iki istek
      return { more, errors };
    },
  };
}
