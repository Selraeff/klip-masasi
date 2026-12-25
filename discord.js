// Discord odalarına atılan klipleri toplar. Mesaj yazmaz, yalnızca okur.
// kick.js gibi iki yerde kullanılır: Supabase'deki "discord" fonksiyonunda (supabase/discord.ts ile) ve bilgisayarda deneme modunda.
import { Fail, addDays, dayOf, dayStart } from "./kick.js";

const EPOCH = 1420070400000, DAY = 86400000;
const TODAY_EVERY = 25000, PAST_EVERY = 12 * 3600000;
const READ = 1024 + 65536; // odaları görme + mesaj geçmişini okuma
const isId = (x) => /^\d{15,21}$/.test(String(x));

// Mesaj kimlikleri zaman sıralı; bir ana karşılık gelen kimlik hesaplanabiliyor.
export const idAt = (ms) => String(BigInt(Math.max(0, ms - EPOCH)) << 22n);
export const timeOf = (id) => Number(BigInt(id) >> 22n) + EPOCH;

const HOSTS = { "youtube.com": /^\/(watch|shorts|live|clip)/, "youtu.be": /^\/./, "twitch.tv": /\/(clip|videos)\//, "clips.twitch.tv": /^\/./, "streamable.com": /^\/./, "medal.tv": /clips/,
  "tiktok.com": /^\/(@[^/]+\/video|t)\//, "vm.tiktok.com": /^\/./, "vt.tiktok.com": /^\/./, "x.com": /\/status\//, "twitter.com": /\/status\//, "instagram.com": /^\/([^/]+\/)?(reels?|p|tv)\//, "kick.com": /\/videos?\// };
const VIDEO = /\.(mp4|webm|mov|m4v|mkv)$/i;
const https = (u) => { try { const x = new URL(u); return x.protocol === "https:" ? x.href : null; } catch { return null; } };

/** Bir mesajdaki videolar -> [{kind, clip | url | n, title, thumb}] */
export function videosIn(m) {
  const out = [], had = new Set(), parts = [m, ...(m.message_snapshots || []).map((s) => s.message).filter(Boolean)]; // iletilen mesajın içi de sayılır
  const push = (key, x) => { if (!had.has(key)) { had.add(key); out.push(x); } };
  for (const p of parts) {
    const embeds = p.embeds || [];
    for (const raw of [...(String(p.content || "").match(/https?:\/\/[^\s<>|"')\]]+/g) || []), ...embeds.map((e) => e.url).filter(Boolean)]) {
      let u; try { u = new URL(raw); } catch { continue; }
      const host = u.hostname.replace(/^(www|m)\./, ""), clip = host === "kick.com" && raw.match(/clip_[0-9A-Z]{26}/)?.[0], url = https(raw.replace(/^http:/, "https:"));
      if (!url) continue;
      if (clip) push(clip, { kind: "clip", clip, url });
      else if (HOSTS[host]?.test(u.pathname) || (VIDEO.test(u.pathname) && !/(^|\.)discord(app)?\.(com|net)$/.test(host))) {
        const e = embeds.find((x) => x.url === raw);
        push(url, { kind: "link", url: url.slice(0, 500), title: String(e?.title || e?.description || u.hostname.replace(/^www\./, "") + u.pathname).slice(0, 200), thumb: https(e?.thumbnail?.proxy_url || e?.thumbnail?.url) });
      }
    }
  }
  (m.attachments || []).forEach((a, n) => { if (/^video\//.test(a.content_type || "") || VIDEO.test(a.filename || "")) push("f" + n, { kind: "file", n, title: String(a.title || a.filename || "Video").slice(0, 200) }); });
  return out;
}
const blank = (m) => [0, 19].includes(m.type) && !m.content && !["attachments", "embeds", "sticker_items", "components", "message_snapshots"].some((k) => m[k]?.length) && !m.poll;

// get(yol, anahtar) -> {status, json}; clip(id) -> klibi Kick'ten alıp kaydeder;
// db -> {conf(), saveConf(patch), rooms(), addRoom(row), dropRoom(id), mark([{id, at}], oda), days(ids), saveDay(row), posts(room, from, to), swapPosts(rows, dropIds), known(klip kimlikleri) -> kayıtlı olanlar}
export function makeDiscord(get, db, clip) {
  let conf = {};
  const load = async () => (conf = (await db.conf()) || {});
  async function ask(path, gone = "Bu Discord odası artık yok.", token = conf.token) {
    if (!token) throw new Fail("Discord henüz bağlanmadı. Yönetim panelinden bağlanması gerekiyor.");
    for (let tries = 0; ; tries++) {
      let r;
      try { r = await get(path, token); } catch { throw new Fail("Discord'a ulaşılamadı. Biraz sonra yeniden dene."); }
      if (r.status === 200) return r.json;
      const wait = (Number(r.json?.retry_after) || 1) * 1000;
      if (r.status === 429 && tries < 4 && wait <= 6000) { await new Promise((ok) => setTimeout(ok, wait + 100)); continue; }
      throw new Fail(r.status === 401 ? "Discord botun anahtarını kabul etmedi. Yönetim panelinden yeni anahtar girmek gerekiyor." : r.status === 403 ? "Botun bu odayı görme izni yok." : r.status === 404 ? gone
        : r.status === 429 ? "Discord şu an çok meşgul. Biraz sonra yeniden dene." : `Discord yanıt vermedi (hata ${r.status}).`);
    }
  }

  // Linkler, dosyalar ve bilinen klipler hemen kaydedilir; yeni klipler Kick'ten geldikçe eklenir. Dönen: Kick'ten henüz alınamayan klip sayısı.
  async function savePosts(room, name, msgs, old, now, soft) {
    const jobs = [], later = [], keep = new Set(); let missing = 0, got = 0, cut = false;
    const put = async (rows, drop = []) => {
      const fresh = rows.filter((r) => r.clip_id && !old.has(r.id)).sort((a, b) => a.at - b.at).map((r) => ({ id: r.clip_id, at: r.at }));
      if (fresh.length) await db.mark(fresh, "#" + name); // klip hangi odaya, ne zaman atıldığını hep hatırlasın
      rows = rows.filter((r) => { const b = old.get(r.id); return !b || b.kind !== r.kind || (b.title || null) !== r.title; }); // değişmeyen yeniden yazılmaz
      if (rows.length || drop.length) await db.swapPosts(rows, drop);
    };
    for (const m of msgs) for (const [n, v] of videosIn(m).entries()) jobs.push({ m, v, id: `${m.id}:${v.kind === "file" ? "f" + v.n : n}` });
    const clips = [...new Set(jobs.map((j) => j.v.clip).filter(Boolean))], known = new Set(clips.length ? await db.known(clips) : []), ready = [];
    for (const { m, v, id } of jobs) {
      const at = timeOf(m.id), before = old.get(id); keep.add(id);
      const row = { id, room_id: room, author: String(m.member?.nick || m.author?.global_name || m.author?.username || "Discord").slice(0, 80), at, kind: v.kind, clip_id: null, url: v.url || null, title: v.title || null, thumb: v.thumb || null };
      if (v.kind === "clip") {
        // Silinmiş klip bağlantı olarak kalır; yeni atılmışsa Kick'te hazır olana kadar yeniden denenir.
        if (before?.kind === "link" && now - at > 3600000) Object.assign(row, { kind: "link", title: before.title });
        else if (known.has(v.clip)) Object.assign(row, { clip_id: v.clip, url: null });
        else { later.push({ row, id: v.clip }); continue; }
      }
      ready.push(row);
    }
    await put(ready, [...old.keys()].filter((id) => !keep.has(id)));
    const work = async () => {
      for (let j; (j = later.shift());) {
        if (Date.now() > soft) { missing += later.splice(0).length + 1; cut = true; return; }
        const { row } = j;
        try { await clip(j.id); Object.assign(row, { clip_id: j.id, url: null }); }
        catch (e) {
          if (!(e instanceof Fail)) throw e;
          if (!e.gone) { missing++; if (e.limit) missing += later.splice(0).length; continue; } // Kick şu an vermiyor; gün bitmiş sayılmaz, sonraki turda yeniden istenir
          Object.assign(row, { kind: "link", title: "Kick'ten silinmiş klip" });
        }
        await put([row]); got++;
      }
    };
    await Promise.all([work(), work(), work(), work()]);
    return { missing, more: cut && got > 0 }; // süre bittiyse kalanı hemen sonraki çağrıda sürer
  }

  // Yeniden eskiye okur; biten her gün hemen kaydedilir, yarıda kalırsa oradan sürer.
  async function syncRoom(room, name, first, last, soft, deadline) {
    const now = Date.now(); let missing = 0, more = false, day = last, held = [], before = idAt(dayStart(addDays(last, 1))), read = 0, empty = 0;
    for (;;) {
      if (Date.now() > deadline) return { done: false, missing };
      const page = await ask(`/channels/${room}/messages?limit=100&before=${before}`);
      held.push(...page); read += page.length; empty += page.filter(blank).length;
      if (read && read === empty) throw new Fail("Bot mesajların içini okuyamıyor. Discord'da “Message Content Intent” ayarını aç.");
      const end = page.length < 100, oldest = page.length ? timeOf(page.at(-1).id) : 0;
      while (day >= first && (end || oldest < dayStart(day))) {
        const lo = dayStart(day), hi = dayStart(addDays(day, 1)), old = new Map((await db.posts(room, lo, hi)).map((p) => [p.id, p]));
        const r = await savePosts(room, name, held.filter((m) => { const t = timeOf(m.id); return t >= lo && t < hi; }), old, now, soft); missing += r.missing; more ||= r.more;
        if (!r.missing) await db.saveDay({ id: `${room}:${day}`, room_id: room, at: now });
        held = held.filter((m) => timeOf(m.id) < lo); day = addDays(day, -1);
        if (Date.now() > deadline && day >= first) return { done: false, missing };
      }
      if (end || day < first) return { done: !more, missing };
      before = page.at(-1).id;
    }
  }

  const invite = (id) => `https://discord.com/oauth2/authorize?client_id=${id}&scope=bot&permissions=${READ}`;
  // Panelin gördüğü: bot, sunucu ve seçilebilecek odalar. Botun anahtarı hiçbir zaman geri verilmez.
  async function status() {
    if (!conf.token) return { on: false };
    const [me, app, guilds] = await Promise.all([ask("/users/@me"), ask("/applications/@me"), ask("/users/@me/guilds")]);
    if (!conf.guild_id && guilds.length === 1) { await db.saveConf({ guild_id: guilds[0].id }); await load(); }
    const g = guilds.find((x) => x.id === conf.guild_id), out = { on: true, bot: me.username, app: app.id, invite: invite(app.id), reads: !!(app.flags & (3 << 18)), servers: guilds.map(({ id, name }) => ({ id, name })), guild: g?.id || null, lost: !!conf.guild_id && !g, rooms: [] };
    if (!g) return out;
    const all = await ask(`/guilds/${g.id}/channels`), top = new Map(all.filter((c) => c.type === 4).map((c) => [c.id, c])), chosen = new Map((await db.rooms()).map((r) => [r.id, r.name]));
    out.rooms = all.filter((c) => c.type === 0 || c.type === 5).map((c) => ({ id: c.id, name: c.name, group: top.get(c.parent_id)?.name || "", on: chosen.delete(c.id), at: [top.get(c.parent_id)?.position ?? -1, c.position] }))
      .sort((a, b) => a.at[0] - b.at[0] || a.at[1] - b.at[1]).map(({ at: _, ...c }) => c);
    for (const [id, name] of chosen) out.rooms.push({ id, name, group: "Discord'dan silinmiş", on: true });
    return out;
  }
  const steps = {
    async status() {},
    async connect({ token }) {
      token = String(token || "").trim().replace(/^Bot\s+/i, "");
      if (!/^[\w-]{20,}\.[\w-]{4,}\.[\w-]{20,}$/.test(token)) throw new Fail("Bu bir bot anahtarına benzemiyor. Discord'daki Bot bölümünde “Reset Token” deyince çıkan anahtarı yapıştır.");
      await ask("/applications/@me", undefined, token);
      await db.saveConf({ token });
    },
    // Tek sunucu izlenir; sunucu değişince eskisinin odaları kalkar.
    async guild({ id }) {
      if (!(await ask("/users/@me/guilds")).some((g) => g.id === id)) throw new Fail("Bot bu sunucuda değil.");
      await db.saveConf({ guild_id: id });
      for (const r of await db.rooms()) if (r.guild_id !== id) await db.dropRoom(r.id);
    },
    async room({ id, on }) {
      if (!isId(id)) throw new Fail("Oda anlaşılamadı.");
      if (!on) return db.dropRoom(String(id));
      const c = await ask(`/channels/${id}`);
      if (c.guild_id !== conf.guild_id || (c.type !== 0 && c.type !== 5)) throw new Fail("Bu oda seçilemez.");
      await ask(`/channels/${id}/messages?limit=1`); // bot okuyamıyorsa seçerken söylensin
      await db.addRoom({ id: c.id, guild_id: c.guild_id, guild: c.guild_id, name: c.name, added: Date.now() });
    },
  };
  return {
    /** Yalnızca yönetim paneli: do = status | connect | guild | room */
    async panel({ do: what = "status", ...a }) {
      if (!Object.hasOwn(steps, what)) throw new Fail("Bilinmeyen istek.");
      await load(); await steps[what](a);
      if (what === "room") return null; // Discord'u yormamak için liste yeniden istenmez; panel işareti kendisi günceller
      await load();
      return status();
    },
    async sync({ first, last }) {
      await load();
      const today = dayOf(Date.now());
      if (![first, last].every((d) => /^\d{4}-\d\d-\d\d$/.test(d))) throw new Fail("Tarih anlaşılamadı.");
      if (last > today) last = today;
      if (first > last) return { more: false, errors: {} };
      if ((dayStart(last) - dayStart(first)) / DAY > 62) throw new Fail("En çok iki aylık aralık seçebilirsin.");
      const rooms = await db.rooms(), got = new Map((await db.days(rooms.map((r) => r.id))).map((r) => [r.id, r.at])), jobs = [], now = Date.now();
      for (const { id, name } of rooms) {
        let run = null;
        for (let d = first; ; d = addDays(d, 1)) {
          const stale = d <= last && now - (got.get(`${id}:${d}`) || 0) > (d === today ? TODAY_EVERY : PAST_EVERY);
          if (stale) run = run ? [run[0], d] : [d, d];
          else if (run) { jobs.push([id, name, ...run]); run = null; }
          if (d > last) break;
        }
      }
      // Bugün önce okunur; birkaç saniyede bir ara sonuç dönsün ki gelenler ekrana düşsün.
      jobs.sort((a, b) => (b[3] === today) - (a[3] === today));
      const soft = now + 5000, deadline = now + 25000, errors = {}; let more = false, late = 0;
      const worker = async () => {
        for (let j; (j = jobs.shift());) {
          if (Date.now() > soft) { more = true; return; }
          try { const r = await syncRoom(...j, soft, deadline); late += r.missing; if (!r.done) more = true; }
          catch (e) { errors[j[0]] = e instanceof Fail ? e.message : "Discord klipleri alınamadı."; if (!(e instanceof Fail)) console.error(e); }
        }
      };
      await Promise.all(Array.from({ length: 6 }, worker));
      return { more, late, errors }; // late: Kick'ten henüz alınamayan klip sayısı
    },
    /** Discord'dan projeye alınan videoya odasını yazar */
    async tag({ clip: id, room, id: post }) {
      const r = (await db.rooms()).find((x) => x.id === String(room));
      const msg = String(post || "").split(":")[0];
      if (!r || !isId(msg) || !/^m-[0-9a-f-]{36}$/.test(id)) throw new Fail("Video anlaşılamadı.");
      await db.mark([{ id, at: timeOf(msg) }], "#" + r.name);
      return { source: "#" + r.name, posted: timeOf(msg) };
    },
    /** Discord'a yüklenen videonun güncel adresi (Discord adresleri bir günde eskitiyor) */
    async file({ room, id }) {
      const [msg, n] = String(id || "").split(":f");
      if (!isId(msg) || !isId(room) || !/^\d$/.test(n || "") || !(await db.rooms()).some((r) => r.id === String(room))) throw new Fail("Video anlaşılamadı.");
      await load();
      const a = (await ask(`/channels/${room}/messages/${msg}`, "Bu mesaj Discord'dan silinmiş.")).attachments?.[+n];
      if (!https(a?.url)) throw new Fail("Bu video Discord'dan silinmiş.");
      return { url: a.url, name: a.filename, size: a.size, type: a.content_type || "video/mp4" };
    },
  };
}
