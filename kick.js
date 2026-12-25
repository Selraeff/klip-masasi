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

const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

// get(url) -> {status, json, wait: Kick'in istediği bekleme (ms)}; db -> {fetches(sids, days), busy(sids, ms): o andan beri klibi olanlar, saveClips(rows), saveFetches(rows), saveStreamer(row)}
export function makeKick(get, db) {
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
      if (tries < (r ? 3 : 1) && !(r?.wait > 6000)) { // hiç yanıt gelmeyen istek uzun sürer; onu bir kez dener, sonraki tura bırakırız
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
