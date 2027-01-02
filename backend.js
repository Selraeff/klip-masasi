// Veri katmanı. Uygulamanın geri kalanı Supabase mi yerel mi olduğunu bilmez.
import { makeKick } from "./kick.js";
import { makeDiscord } from "./discord.js";
import { makeVod } from "./yayin.js";

const config = (await import("./config.js")).default;
export const isLocal = config.mode === "yerel";
// Yanıtsız kalan istek (telefon uyudu, internet değişti) sonsuza kadar beklenmesin; süre dolunca hata sayılır ve yeniden denenir.
const limitOf = (u) => (/\/rest\/v1\/|\/yerel\/db$/.test(u) ? 20000 : /\/(functions\/v1|yerel)\/(kick|discord|yayin)$/.test(u) ? 50000 : 0);
const steady = async (read) => { for (let i = 0; ; i++) try { return await read(); } catch (e) { if (i > 1) throw e; await new Promise((ok) => setTimeout(ok, 700)); } }; // yalnızca okumalar tekrarlanır
async function patient(input, init = {}) {
  const ms = limitOf(String(input?.url || input)); if (!ms) return fetch(input, init);
  const c = new AbortController(), t = setTimeout(() => c.abort(new Error("network timeout")), ms), stop = () => c.abort(init.signal.reason);
  if (init.signal?.aborted) stop(); init.signal?.addEventListener("abort", stop);
  try { const r = await fetch(input, { ...init, signal: c.signal }), body = [204, 205, 304].includes(r.status) ? null : await r.arrayBuffer(); return new Response(body, { status: r.status, statusText: r.statusText, headers: r.headers }); }
  finally { clearTimeout(t); init.signal?.removeEventListener("abort", stop); }
}
/** airs tablosunun listelerde gereken sütunları; çizelge verisi yalnızca yayın açılınca okunur */
export const LIGHT = "id,streamer_id,title,category,start,dur,live,open,gone,mature,hide,now,peak,peak_at,seen,total,views,last,chat_avg,chat_top,chat_at,mini,recent,beat,u_views,u_last,u_dur,u_chat,u_peak,master";
export const TABLES = ["people", "settings", "streamers", "roles", "lists", "favs", "projects", "items", "activity", "videos", "renders", "rooms", "hidden", "ends", "sounds", "packs", "layers", "jobs"];

export const backend = isLocal ? await localBackend() : await supabaseBackend();
// Profil doğrudan bu cihazdan sorulur; klip toplayan sunucunun sırasını beklemez. Olmazsa sunucudan istenir.
const near = makeKick(async (url) => { const r = await fetch(url, { credentials: "omit", signal: AbortSignal.timeout(5000) }); return { status: r.status, json: r.ok ? await r.json() : null, wait: 0 }; }, {}, 0);
backend.profile = (slug, step) => near.profile({ slug }, step).catch((e) => { if (e.gone) throw e; return backend.kick("profile", { slug }); });

async function localBackend() {
  // ?k=2 ile aynı tarayıcıda ikinci kişi denenebilir.
  const slot = "km-token" + (new URLSearchParams(location.search).get("k") || "");
  const dev = Math.random().toString(36).slice(2);
  let token = localStorage.getItem(slot) || "", project = null, onPresence = () => {}, wake = null, pc = null;
  const post = async (path, body, signal) => {
    let r;
    try { r = await patient("/yerel/" + path, { method: "POST", headers: { "Content-Type": "application/json", "X-Token": token }, body: JSON.stringify(body), signal }); }
    catch (e) { if (e.name === "AbortError") throw e; throw new Error("Bağlantı koptu. Yeniden bağlanılıyor."); }
    const j = await r.json();
    if (!r.ok) throw new Error(j.error);
    return j.data;
  };
  const db = (table, op, rest = {}) => post("db", { table, op, ...rest });
  const enter = async (name, args) => { const r = await post("rpc", { name, args }); token = r.token; localStorage.setItem(slot, token); return "active"; };
  const fresh = () => makeKick((url) => post("kick", { url }), {
    fetches: (sids, a, b) => db("fetches", "list", { where: [["streamer_id", "in", sids], ["day", "gte", a], ["day", "lte", b]] }),
    busy: async (sids, since) => [...new Set((await db("clips", "list", { where: [["streamer_id", "in", sids], ["created", "gte", since]] })).map((c) => c.streamer_id))],
    nameless: async (ids, before) => (await db("streamers", "list")).filter((s) => s.active && !s.rp_lock && (s.rp_at || 0) < before && (!ids.length || ids.includes(s.id))).sort((a, b) => (a.rp_at || 0) - (b.rp_at || 0)).slice(0, 8),
    saveName: async (id, patch) => { if (!(await db("streamers", "list", { where: [["id", "eq", id]] }))[0]?.rp_lock) await db("streamers", "update", { id, patch }); },
    saveClips: (rows) => db("clips", "upsert", { rows }), saveFetches: (rows) => db("fetches", "upsert", { rows }), saveStreamer: (row) => db("streamers", "ignore", { rows: [row] }),
  }), kick = fresh();
  const vod = makeVod((url) => post("kick", { url, text: true }), { saveStreamer: (row) => db("streamers", "ignore", { rows: [row] }), saveClips: (rows) => db("clips", "upsert", { rows }) });
  const air = (await import("./akisyerel.js")).localAir((url) => post("kick", { url }), db, vod);
  const discord = makeDiscord((path) => post("discord", { path }), {
    conf: async () => (await db("discord_auth", "list"))[0], saveConf: async (patch) => db("discord_auth", "upsert", { rows: [{ token: null, guild_id: null, ...(await db("discord_auth", "list"))[0], ...patch, id: "1" }] }),
    rooms: () => db("rooms", "list"), addRoom: (row) => db("rooms", "upsert", { rows: [row] }), dropRoom: (id) => db("rooms", "delete", { id }),
    mark: async (list, source) => { const at = new Map([...list].reverse().map((x) => [x.id, x.at])), rows = (await db("clips", "list", { where: [["id", "in", [...at.keys()]]] })).filter((c) => !c.source).map((c) => ({ ...c, source, posted: at.get(c.id) })); if (rows.length) await db("clips", "upsert", { rows }); },
    days: (ids) => db("room_days", "list", { where: [["room_id", "in", ids]] }), saveDay: (row) => db("room_days", "upsert", { rows: [row] }),
    posts: (room, a, b) => db("posts", "list", { where: [["room_id", "eq", room], ["at", "gte", a], ["at", "lt", b]] }),
    known: async (ids) => (await db("clips", "list", { where: [["id", "in", ids]] })).map((c) => c.id),
    swapPosts: async (rows, drop) => { if (rows.length) await db("posts", "upsert", { rows }); for (const id of drop) await db("posts", "delete", { id }); },
  }, (id) => kick.clip({ url: id }));
  return {
    session: () => post("rpc", { name: "me" }),
    register: (name, pass) => enter("register", { name, pass }), // deneme modunda onay beklenmez
    login: (name, pass) => enter("login", { name, pass }),
    manager: async () => { throw new Error("Yönetim paneli deneme modunda açılmaz."); },
    signOut: async () => localStorage.removeItem(slot),
    driveFiles: location.origin + "/yerel/drive/files/",
    drive: (action, args = {}) => post("drive", { action, args }),
    job: (what, args) => post("rpc", { name: "job_" + what, args }),
    helping(d) { if (d !== pc) { pc = d; wake?.abort(); } },
    dropProject: (id) => post("rpc", { name: "drop_project", args: { id } }),
    picture: async (url) => (await fetch("data:application/octet-stream;base64," + (await post("picture", { url })))).blob(),
    list: (t, where = []) => steady(() => db(t, "list", { where })),
    insert: (t, rows) => db(t, "insert", { rows: [rows].flat() }),
    upsert: (t, rows) => db(t, "upsert", { rows: [rows].flat() }),
    ignore: (t, rows) => db(t, "ignore", { rows: [rows].flat() }),
    update: (t, id, patch) => db(t, "update", { id, patch }),
    remove: (t, id) => db(t, "delete", { id }),
    kick: (action, args) => (action === "profile" || (action === "sync" && args.streamers.length <= 12) ? fresh() : kick)[action](args), // supabase/index.ts ile aynı
    discord: (action, args = {}) => discord[action](args),
    vod: (action, args) => vod[action](args),
    air: (action, args = {}) => air[action](args),
    speechOn: async () => false, // deneme modunda servis yok
    speech: async () => { throw new Error("Deneme modunda altyazı yalnızca bilgisayarda çıkar."); },
    async live(onChange, onReset, presence) {
      onPresence = presence;
      let v = 0, bad = false;
      (async () => {
        for (;;) {
          wake = new AbortController();
          try {
            const r = await post("poll", { since: v, project, dev, pc }, wake.signal);
            if (r.reset || bad) onReset();
            bad = false; v = r.v;
            r.events.forEach(onChange);
            onPresence(r.presence, r.pcs);
          } catch (e) { if (e.name !== "AbortError") { bad = true; await new Promise((r) => setTimeout(r, 2000)); } }
        }
      })();
    },
    lookAt(id) { if (id !== project) { project = id; wake?.abort(); } },
  };
}

async function supabaseBackend() {
  if (!config.url || !config.key) throw new Error("KM:Kurulum bitmemiş: config.js dosyasına Supabase adresi ve anahtarı yazılmalı.");
  const { createClient } = await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.121.0/+esm");
  const sb = createClient(config.url, config.key, { global: { fetch: patient } });
  const fix = (e) => new Error(e?.message?.includes("KM:") ? e.message.split("KM:")[1] : /fetch|network/i.test(e?.message || "") ? "Bağlantı koptu. İnternetini kontrol et." : "İşlem kaydedilemedi: " + (e?.message || "bilinmeyen hata"));
  const ok = ({ data, error }) => { if (error) throw fix(error); return data; };
  const ensure = async () => { if (!(await sb.auth.getSession()).data.session) ok(await sb.auth.signInAnonymously()); };
  const call = (name, action, args, lost) => ask(name, { body: { action, ...args } }, lost);
  const raw = async (name, opts, lost) => {
    const { data, error } = await sb.functions.invoke(name, opts);
    if (error) { let m; try { m = (await error.context.json()).error; } catch { /* gövde yok */ } throw new Error(m || lost); }
    return data;
  };
  const ask = async (...a) => (await raw(...a)).data;
  let channel = null, me = null, project = null, pc = null;
  sb.auth.onAuthStateChange((e) => { if (e === "SIGNED_OUT" && me) setTimeout(() => location.reload()); }); // başka sekmede çıkılırsa burası da giriş ekranına döner
  return {
    async session() {
      if (!(await sb.auth.getSession()).data.session) return { me: null, state: null };
      const s = ok(await sb.rpc("my_state"));
      me = s?.status === "active" ? s.id : null;
      return { me, state: s?.status || null, name: s?.name };
    },
    async register(name, pass) { await ensure(); return ok(await sb.rpc("register", { p_name: name, p_pass: pass })); },
    async login(name, pass) {
      await ensure();
      const r = ok(await sb.rpc("login", { p_name: name, p_pass: pass }));
      if (r === "wrong") throw new Error("Kullanıcı adı ya da şifre yanlış.");
      if (r === "locked") throw new Error("Çok fazla yanlış deneme oldu. 10 dakika sonra yeniden dene.");
      return r;
    },
    async manager(pass) { // yönetim panelinin bu üyeye özel anahtarı
      const r = ok(await sb.rpc("manager_login", { p_pass: pass }));
      if (r.state === "ok") return r.key;
      throw new Error({ badpass: "Yönetici şifresi yanlış.", locked: "Çok fazla yanlış deneme oldu. 10 dakika sonra yeniden dene.", none: "Ana yönetici henüz telefon için şifre belirlemedi.", banned: "Yöneticiliğin kapatılmış. Ana yöneticiyle konuş." }[r.state] || "Üyeliğin açık değil.");
    },
    async signOut() { await sb.rpc("leave"); await sb.auth.signOut(); },
    driveFiles: "https://www.googleapis.com/drive/v3/files/",
    drive: (action, args) => call("drive", action, args, "Drive bağlantısına ulaşılamadı. İnternetini kontrol et."),
    job: async (what, { id, quality, dev, part, error }) => ok(await sb.rpc("job_" + what, { send: { p_id: id, p_quality: quality, p_dev: dev }, take: { p_dev: dev }, beat: { p_id: id, p_dev: dev, p_part: part, p_error: error || null }, end: { p_id: id, p_dev: dev } }[what])),
    helping(d) { if (d !== pc) { pc = d; channel?.track({ project, pc }); } }, // bu bilgisayar video hazırlamaya açık
    async dropProject(id) { ok(await sb.rpc("drop_project", { p_id: id })); },
    async list(t, where = [], cols = "*") {
      const part = (at) => steady(async () => { // Supabase tek seferde en çok 1000 satır verir
        let q = sb.from(t).select(cols);
        for (const [c, op, v] of where) q = q[op](c, v);
        return ok(await q.order("id").range(at, at + 999));
      });
      const all = await part(0);
      for (let at = 1000; all.length === at; at += 4000) all.push(...(await Promise.all([0, 1000, 2000, 3000].map((n) => part(at + n)))).flat());
      return all;
    },
    async insert(t, rows) { ok(await sb.from(t).insert(rows)); },
    async upsert(t, rows) { ok(await sb.from(t).upsert(rows)); },
    async ignore(t, rows) { ok(await sb.from(t).upsert(rows, { ignoreDuplicates: true })); }, // varsa olduğu gibi kalır
    async update(t, id, patch) { ok(await sb.from(t).update(patch).eq("id", id)); },
    async remove(t, id) { ok(await sb.from(t).delete().eq("id", id)); },
    kick: (action, args) => call("kick", action, args, "Klip sunucusuna ulaşılamadı."),
    discord: (action, args) => call("discord", action, args, "Discord bağlantısına ulaşılamadı."),
    vod: (action, args) => call("yayin", action, args, "Yayın sunucusuna ulaşılamadı. İnternetini kontrol et."),
    air: (action, args) => call("yayin", action, args, "Yayın sunucusuna ulaşılamadı. İnternetini kontrol et."),
    picture: (url) => raw("yayin", { body: { action: "picture", url } }, "Resme ulaşılamadı. İnternetini kontrol et."), // bağlantıdaki resmin kendisi (Blob)
    speechOn: async () => (await call("yazi", "state", {}, "Altyazı servisine ulaşılamadı.")).on,
    speech: (sound, signal) => ask("yazi", { body: sound, headers: { "Content-Type": "audio/wav" }, signal }, "Altyazı servisine ulaşılamadı. İnternetini kontrol edip yeniden dene."),
    async live(onChange, onReset, onPresence) {
      let first = true;
      await sb.realtime.setAuth();
      channel = sb.channel("ekip", { config: { private: true, presence: { key: me } } });
      channel.on("postgres_changes", { event: "*", schema: "public" }, (p) => onChange({ table: p.table, type: p.eventType, row: p.eventType === "DELETE" ? p.old : p.new }));
      channel.on("presence", { event: "sync" }, () => { const now = channel.presenceState(); onPresence(Object.fromEntries(Object.entries(now).map(([k, l]) => [k, l.map((x) => x.project)])), Object.values(now).flat().map((x) => x.pc).filter(Boolean)); });
      channel.subscribe((s) => { if (s === "SUBSCRIBED") { channel.track({ project, pc }); if (!first) onReset(); first = false; } });
      document.addEventListener("visibilitychange", () => { if (!document.hidden) onReset(); }); // telefon uykudan dönünce kaçanları al
    },
    lookAt(id) { if (id !== project) { project = id; channel?.track({ project, pc }); } },
  };
}
