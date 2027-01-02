// Yayın takibi: kim canlı, kaç kişi izliyor, sohbet ne hızda akıyor. Aynı dosya iki yerde kullanılır: Supabase'deki "yayin" fonksiyonunda (yayin.js ile birlikte) ve deneme modunda tarayıcıda.
// İzleyici sayısının geçmişini Kick vermez; canlı yayınlar iki dakikada bir sayılıp saklanır. Sohbetin geçmişi Kick'te durur; eski yayınlarda da örnek alınarak bulunur.
// airs.crowd: [saniye, izleyici (-1: gizli), dakikadaki mesaj (-1: bilinmiyor), kaç saniyeyi kapsadığı, …]. airs.chat: [saniye, dakikadaki mesaj, kaç saniyeyi kapsadığı, …]. Saniyeler yayının başından.
import { Fail, levels, pieces, tall } from "./yayin.js";
import { seconds } from "./gurultu.js";
import { laughs, sign, SPAN, STRIDE } from "./gulme.js";

export const BEAT = 120000;
const WEB = "https://web.kick.com/api/v1/", V2 = "https://kick.com/api/v2/channels/", MOST = 260, SCAN = 90 * 60000, EARS = 150; // EARS: bir çağrıda dinlenen parça; sunucunun işlem süresi sınırlı
const nap = (ms) => new Promise((ok) => setTimeout(ok, ms));
const when = (s) => Date.parse(/(Z|[+-]\d\d:?\d\d)$/.test(s || "") ? s : String(s).replace(" ", "T") + "Z");
const text = (s, n) => String(s || "").trim().slice(0, n) || null;
export const middle = (list) => { const s = [...list].sort((a, b) => a - b), m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : 0; };
export const chunk = (list, n) => { const out = []; for (let i = 0; i + n <= (list?.length || 0); i += n) out.push(list.slice(i, i + n)); return out; };
/** Sohbet örnekleri, sıralı: [saniye, dakikadaki mesaj, kapsadığı süre]. Canlıyken sayılanlar ile sonradan alınanlar birlikte. */
export const talk = (a) => [...chunk(a.chat, 3), ...chunk(a.crowd, 4).filter((x) => x[2] >= 0).map(([t, , r, w]) => [t, r, w])].sort((x, y) => x[0] - y[0]);

async function pool(list, n, fn) {
  const out = []; let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (i < list.length) { const k = i++; out[k] = await fn(list[k]); } }));
  return out;
}

/** Sıradaki örnek anları: önce bütün yayına seyrek, sonra en büyük boşluklara; sohbetin hızlandığı yerlerde daha sık. */
export function plan(list, dur) {
  if (!list.length) { const n = Math.max(6, Math.min(18, Math.round(dur / 120))); return Array.from({ length: n }, (_, i) => Math.round(((i + 1) * dur) / n)); }
  const mid = middle(list.map((x) => x[1])), loose = Math.max(75, dur / 170), out = []; let at = 0, prev = 0;
  for (const [t, r, w] of list) {
    const gap = t - w - at, least = mid > 0 && Math.max(r, prev) > 2.2 * mid ? Math.max(20, loose / 4) : loose;
    if (gap > least) out.push([Math.round(at + gap / 2), gap / least]);
    at = Math.max(at, t); prev = r;
  }
  if (dur - at > loose) out.push([Math.round(dur), (dur - at) / loose]);
  return out.sort((a, b) => b[1] - a[1]).map((x) => x[0]);
}
/** Kartlarda ve karşılaştırmada kullanılan özet */
export function sums(list, dur) {
  if (!list.length) return {};
  let all = 0, mass = 0, top = list[0]; const n = Math.min(32, list.length), bars = Array.from({ length: n }, () => []);
  list.forEach((x, i) => { const w = ((list[i + 1]?.[0] ?? dur) - (list[i - 1]?.[0] ?? 0)) / 2; all += Math.max(0, w); mass += x[1] * Math.max(0, w); if (x[1] > top[1]) top = x; bars[Math.min(n - 1, Math.floor((x[0] / (dur + 1)) * n))].push(x[1]); });
  const tall = bars.map((b) => (b.length ? b.reduce((p, q) => p + q) / b.length : null)), most = Math.max(...tall, 1);
  return { chat_avg: +(mass / (all || 1)).toFixed(2), chat_top: +top[1].toFixed(1), chat_at: Math.round(top[0]), mini: tall.map((v, i) => Math.round(((v ?? tall.slice(0, i).findLast((x) => x !== null) ?? 0) / most) * 99)) };
}

/** get(url) -> {status, json}; db: aşağıda çağrılan işler (canlıda supabase/yayin.ts, denemede akisyerel.js); vod: yayin.js; load(url) -> baytlar, dosya yoksa null */
export function makeAir(get, db, vod, load) {
  async function ask(url, tries = 3) {
    for (let i = 0; ; i++) {
      let r = null; try { r = await get(url); } catch { /* bağlantı koptu ya da süre doldu */ }
      if (r?.status === 200) return r.json;
      if (r?.status === 404 || i >= tries - 1) return null;
      await nap(r?.status === 429 || r?.status === 403 ? 1100 * (i + 1) : 350);
    }
  }
  /** Türkçe canlı yayınların tamamı: kanal -> yayın. whole: liste eksiksiz okundu. */
  async function liveNow() {
    const live = new Map(); let whole = true;
    const page = async (o) => { const l = (await ask(`${WEB}livestreams?limit=100&sort=viewer_count_desc&language=tr${o ? "&after=" + btoa(JSON.stringify({ o })) : ""}`))?.data?.livestreams; if (!Array.isArray(l)) { whole = false; return 0; } for (const x of l) if (x?.channel?.id && !live.has(x.channel.id)) live.set(x.channel.id, x); return l.length; };
    if ((await page(0)) === 100) for (let o = 100; o < 8000; o += 400) if ((await Promise.all([0, 100, 200, 300].map((n) => page(o + n)))).some((n) => n < 100)) break;
    return { live, whole };
  }
  /** Verilen andan önceki 25 mesajın ne kadar sürede yazıldığı */
  async function rate(channel, start, t) {
    t = Math.max(1, Math.round(t)); const end = start + t * 1000, j = await ask(`${WEB}chat/${channel}/history?cursor=${end * 1000}`);
    if (!Array.isArray(j?.data?.messages)) return null;
    const own = j.data.messages.filter((m) => when(m.created_at) >= start - 1000).length, old = Number(j.data.cursor) / 1000 || 0;
    const secs = Math.max(1, Math.min(t, (end - Math.max(old, start)) / 1000));
    return [t, +((own * 60) / secs).toFixed(1), Math.round(secs)];
  }
  /** Yayıncının Kick'te duran bütün yayınları */
  async function history(s, only) {
    const list = await ask(`${V2}${s.slug}/videos`); if (!Array.isArray(list)) return null;
    const rows = list.filter((v) => v.video?.uuid && when(v.start_time) && (!only || v.video.uuid === only)).map((v) => ({
      id: v.video.uuid, streamer_id: s.id, title: text(v.session_title, 200), category: text(v.categories?.[0]?.name, 80), lang: /turk/i.test(v.language || "") ? "tr" : text(v.language, 20), start: when(v.start_time),
      dur: Math.round((v.duration || 0) / 1000), live: !!v.is_live, open: v.video.status === "public" && !v.video.is_private, mature: !!v.is_mature, views: v.is_live ? null : v.views ?? null, last: v.is_live ? null : v.viewer_count ?? null,
    }));
    await db.history(s.id, rows); const now = new Map(list.map((v) => [v.video?.uuid, v.viewer_count]));
    return rows.filter((r) => r.live).map((r) => ({ ...r, count: now.get(r.id) }));
  }
  const beatOf = async (sid, x) => { // canlı yayının bu andaki hali
    const at = Math.max(1, Math.round((Date.now() - x.start) / 1000)), r = await rate(sid, x.start, at - 2), v = x.hide ? null : x.count ?? null;
    return { id: x.id, streamer_id: sid, title: x.title, category: x.category, lang: x.lang, start: x.start, mature: x.mature, hide: !!x.hide, now: v, at, beat: Date.now(), crowd: [at, v ?? -1, r ? r[1] : -1, r ? r[2] : 0] };
  };
  async function fill(a, most) { // sohbet örnekleri; Kick geri çevirmeye başlarsa eldekiyle yetinir
    const dur = a.live ? Math.max(a.dur || 0, (Date.now() - a.start) / 1000 - 5) : a.dur; let mine = chunk(a.chat, 3), over = false, left = most;
    const all = () => talk({ chat: mine.flat(), crowd: a.crowd });
    while (left > 0) {
      const ts = mine.length >= MOST ? [] : plan(all(), dur).slice(0, Math.min(left, 30)); if (!ts.length) { over = true; break; }
      const got = (await pool(ts, 5, (t) => rate(a.streamer_id, a.start, t))).filter(Boolean);
      mine = [...new Map([...mine, ...got].map((x) => [x[0], x])).values()].sort((x, y) => x[0] - y[0]); left -= ts.length;
      if (got.length < ts.length * 0.6) break;
    }
    const row = { chat: mine.flat(), done: over && !a.live, ...sums(all(), dur) };
    await db.save(a.id, row);
    return row;
  }
  /** Sohbette gülenler (gulme.js). Gülme 10-20 saniye sürer, örnek almak kaçırırdı: sohbetin bütün mesajları okunur. Her çağrıda ms kadar sıradaki bölümler sayılır; bir kez sayılan saklanır. look: saymadan eldekini ver, sayılacaklara ekle. */
  async function giggle(id, ms, look) {
    const a = await db.one(id); let has = await db.laugh(id); if (!a || a.gone) { if (has && !has.done) await db.saveLaugh({ id, ...has, done: true }); throw new Fail("Bu yayın artık yok."); }
    const send = (busy) => ({ curve: has?.curve || "", done: !!has?.done, busy });
    if (look && !has) await db.saveLaugh({ id, curve: "", done: false }); if (look) return send(false);
    if (has?.done || !(await db.claim("g:" + id, 60000))) return send(!has?.done);
    try {
      has = await db.laugh(id); const t0 = Date.now(), total = Math.max(0, a.live ? Math.floor(((t0 - a.start) / 1000 - 6 - SPAN) / STRIDE) + 1 : Math.floor(a.dur / STRIDE)), curve = Array.from((has?.curve || "").slice(0, total).padEnd(total, " "));
      const todo = []; for (let i = 0; i < total; i += 12) { const gap = curve.slice(i, i + 12), lo = gap.indexOf(" "); if (lo >= 0) todo.push([i + lo, i + gap.lastIndexOf(" ") + 1]); } if (a.live) todo.reverse(); // iki dakikalık bölümler; süren yayında son dakikalar önce
      const keep = async (done) => { has = { id, curve: curve.join(""), done }; await db.saveLaugh(has); }, late = () => Date.now() - t0 > ms; let bad = 0, n = 0;
      await pool(todo, 6, async ([lo, hi]) => {
        if (bad > 5 || late()) return; const from = a.start + lo * STRIDE * 1000, who = Array.from({ length: hi - lo + SPAN / STRIDE - 1 }, () => new Set()); let end = (from + who.length * STRIDE * 1000) * 1000; // Kick sondan başa 25'er mesaj verir
        while (end > from * 1000) {
          if (late()) break; const d = (await ask(`${WEB}chat/${a.streamer_id}/history?cursor=${end}`))?.data; if (!Array.isArray(d?.messages)) { bad++; break; }
          for (const m of d.messages) { const k = Math.floor((when(m.created_at) - from) / (STRIDE * 1000)); if (who[k] && laughs(m.content)) who[k].add(m.user_id ?? m.sender?.id); }
          const old = Number(d.cursor); end = d.messages.length && old < end ? old : 0; // 0: daha eski mesaj yok
        }
        // süre dolduysa bölümün okunan sonu kalır, başı sonraki çağrıya
        for (let i = lo + Math.max(0, Math.ceil((end / 1000 - from) / (STRIDE * 1000))); i < hi; i++) curve[i] = sign(new Set(who.slice(i - lo, i - lo + SPAN / STRIDE).flatMap((s) => [...s])).size); if (++n % 25 === 0) await keep(false);
      });
      await keep(!curve.includes(" ") && !a.live && Date.now() > a.start + (a.dur + 900) * 1000); return send(false);
    } finally { await db.free("g:" + id); }
  }

  return {
    /** İki dakikada bir: canlıları say, bitenleri kapat, sırası gelen yayıncıların listesini tazele, yeni biten yayınların sohbetine bak, kayıt adreslerini hazırla, yarım kalan sayımları sürdür. */
    async pulse() {
      if (!(await db.claim("beat", BEAT - 15000))) return { fresh: true };
      const t0 = Date.now(), team = await db.team(), [{ live, whole }, was] = await Promise.all([liveNow(), db.open()]), by = new Map(team.map((s) => [s.id, s]));
      const on = team.filter((s) => live.has(s.id)), now = new Map(on.map((s) => { const x = live.get(s.id); return [s.id, { id: x.id, title: text(x.title, 200), category: text(x.category?.name, 80), lang: x.language, start: when(x.start_time), mature: !!x.is_mature, hide: x.show_view_count === false, count: x.viewer_count }]; }));
      if (now.size) await db.beat(await pool([...now], 5, ([sid, x]) => beatOf(sid, x)));
      const lost = was.filter((a) => now.get(a.streamer_id)?.id !== a.id), turn = new Map();
      for (const a of lost) { if (!by.has(a.streamer_id)) await db.save(a.id, { live: false }); else if (whole) turn.set(a.streamer_id, by.get(a.streamer_id)); }
      for (const s of team.filter((s) => s.at < t0 - SCAN).slice(0, team.some((s) => !s.at) ? 12 : 4)) turn.set(s.id, s); // hiç bakılmamış yayıncı varken daha hızlı
      const extra = (await pool([...turn.values()].slice(0, 16), 4, async (s) => { await db.claim("s:" + s.id, 0); return ((await history(s)) || []).map((r) => [s.id, r]); })).flat().filter(([sid, r]) => now.get(sid)?.id !== r.id);
      if (extra.length) await db.beat(await pool(extra, 5, ([sid, x]) => beatOf(sid, x))); // Türkçe listede görünmeyen canlılar
      // Kaydın adresi Kick'in sayfasından 2-3 saniyede bulunuyor; önceden bulunur ki yayın dokununca beklemeden açılsın. "": Kick vermiyor, yeniden bakılmaz. Sohbetten önce yapılır, yoksa sıra gelmez.
      const need = await db.unfound(40), pick = [...need.splice(0, 4), ...need.sort(() => Math.random() - 0.5).slice(0, 4)]; let bad = 0; // en yeniler, yanında rastgele birkaçı: takılan biri sırayı kesmesin
      await pool(pick, 4, async (a) => { if (bad > 2 || Date.now() - t0 > 25000) return; if (!by.has(a.streamer_id)) return db.save(a.id, { master: "" }); try { await db.save(a.id, { master: (await vod.info({ url: `https://kick.com/${by.get(a.streamer_id).slug}/videos/${a.id}` })).master }); } catch (e) { if (!(e instanceof Fail) || e.later) bad++; else if (!a.live) await db.save(a.id, { master: "" }); } });
      if (Date.now() - t0 < 35000) for (const a of await db.bare(5)) if (Date.now() - t0 < 45000) await fill({ chat: [], crowd: [], ...a }, 18);
      for (const x of await db.waiting(6)) if (Date.now() - t0 < 30000) await giggle(x.id, 8000).catch(() => {}); // açılan yayının yarım kalan gülme sayımı kendiliğinden tamamlanır
      if (await db.claim("sweep", 86400000)) await db.sweep(t0 - 31 * 86400000);
      return { live: now.size + extra.length, scanned: turn.size, ready: pick.length - bad, took: Date.now() - t0 };
    },
    /** Yayıncının listesini hemen tazeler (profili açılınca) */
    async streams({ id }) {
      const s = (await db.team()).find((x) => x.id === Number(id)); if (!s) throw new Fail("Bu yayıncı takip edilmiyor.");
      if (await db.claim("s:" + s.id, 600000)) await history(s);
      return true;
    },
    /** Yayının sohbet çizelgesi; her çağrıda biraz daha ayrıntılanır. */
    async chat({ id }) {
      const a = await db.one(id); if (!a) throw new Fail("Bu yayın artık yok.");
      if (a.done || !(await db.claim("c:" + id, 30000))) return { chat: a.chat || [], done: !!a.done };
      try { const r = await fill(a, 90); return { chat: r.chat, done: r.done }; } finally { await db.free("c:" + id); }
    },
    /** Yayın kaydının adresi */
    async open({ id }) {
      const a = await db.one(id), s = a && (await db.slug(a.streamer_id)); if (!s) throw new Fail("Bu yayın artık yok.");
      const d = await vod.info({ url: `https://kick.com/${s}/videos/${id}` }); await db.save(id, { master: d.master });
      return { master: d.master, live: d.live, duration: d.duration };
    },
    /** Saniye saniye ses yüksekliği (gurultu.js). Her çağrıda sıradaki parçalar ölçülür; bir kez ölçülen saklanır, sonra herkes hazır bulur. from: çağıranın elinde baştan eksiksiz olan saniye sayısı */
    async loud({ id, from = 0 }) {
      const a = await db.one(id); if (!a || a.gone) throw new Fail("Bu yayın artık yok."); let has = await db.loud(id); from = Math.max(0, Math.round(Number(from)) || 0);
      const send = (busy) => ({ from, curve: (has?.curve || "").slice(from), done: !!has?.done, busy });
      if (has?.done || !(await db.claim("l:" + id, 60000))) return send(!has?.done);
      try {
        has = await db.loud(id); const t0 = Date.now(), word = async (u) => { const b = await load(u); if (!b) throw new Fail("Kick bu yayının kaydını vermiyor."); return new TextDecoder().decode(b); };
        const master = a.master || (await vod.info({ url: `https://kick.com/${await db.slug(a.streamer_id)}/videos/${id}` })).master, all = levels(await word(master), master).sort((x, y) => tall(x.info) - tall(y.info)), base = all[0]?.url || master; // ses her kalitede aynı, en küçüğü indirilir
        const list = pieces(await word(base)), total = Math.round(list.length ? list.at(-1).at + list.at(-1).dur : 0), curve = Array.from((has?.curve || "").padEnd(total, " ")), first = (p) => Math.max(0, Math.ceil(p.at - 0.5));
        const todo = list.filter((p) => first(p) < curve.length && curve[first(p)] === " "), part = (a.live ? todo.reverse() : todo).slice(0, EARS); let bad = 0, n = 0; // süren yayında son dakikalar önce
        const keep = async (done) => { has = { id, curve: curve.join(""), done }; await db.saveLoud(has); };
        await pool(part, 12, async (p) => {
          if (bad > 5 || Date.now() - t0 > 20000) return; let b; try { b = await load(new URL(p.line, base).href); } catch { bad++; return; } // b null: parça Kick'te yok, sessiz sayılır
          for (const [s, c] of seconds(b, p.at, p.dur)) if (s < curve.length) curve[s] = c; if (++n % 60 === 0) await keep(false);
        });
        await keep(!curve.includes(" ") && !a.live && Date.now() > a.start + (a.dur + 900) * 1000); return send(false);
      } finally { await db.free("l:" + id); }
    },
    laugh: ({ id, look }) => giggle(id, 20000, look),
    /** Klibin alındığı yayın ve klibin oradaki saniyesi */
    async where({ id }) {
      if (!/^clip_\w{10,40}$/.test(id || "")) throw new Fail("Bu klibin yayını bilinmiyor.");
      const c = (await ask(`${WEB}clips/${id}`))?.data, v = c?.video; if (!c) throw new Fail("Kick bu klibin bilgisini vermedi. Biraz sonra yeniden dene.");
      let a = v?.id && (await db.one(v.id)); if (v?.id && !a && c.channel?.slug) { const ours = (await db.team()).some((x) => x.id === c.channel.id); await history({ id: c.channel.id, slug: c.channel.slug }, ours ? null : v.id); a = await db.one(v.id); }
      if (!a || a.gone) throw new Fail("Bu klibin yayın kaydı Kick'te artık yok.");
      return { id: a.id, at: Math.max(0, Math.floor(v.offset) || 0) };
    },
  };
}
