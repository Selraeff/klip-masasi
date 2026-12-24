// Veri katmanı. Uygulamanın geri kalanı Supabase mi yerel mi olduğunu bilmez.
import { makeKick } from "./kick.js";

const config = (await import("./config.js")).default;
export const isLocal = config.mode === "yerel";
export const TABLES = ["people", "settings", "streamers", "roles", "lists", "favs", "projects", "items", "activity", "videos"];

export const backend = isLocal ? await localBackend() : await supabaseBackend();

async function localBackend() {
  // ?k=2 ile aynı tarayıcıda ikinci kişi denenebilir.
  const slot = "km-token" + (new URLSearchParams(location.search).get("k") || "");
  const dev = Math.random().toString(36).slice(2);
  let token = localStorage.getItem(slot) || "", project = null, onPresence = () => {}, wake = null;
  const post = async (path, body, signal) => {
    let r;
    try { r = await fetch("/yerel/" + path, { method: "POST", headers: { "Content-Type": "application/json", "X-Token": token }, body: JSON.stringify(body), signal }); }
    catch (e) { if (e.name === "AbortError") throw e; throw new Error("Bağlantı koptu. Yeniden bağlanılıyor."); }
    const j = await r.json();
    if (!r.ok) throw new Error(j.error);
    return j.data;
  };
  const db = (table, op, rest = {}) => post("db", { table, op, ...rest });
  const enter = async (name, args) => { const r = await post("rpc", { name, args }); token = r.token; localStorage.setItem(slot, token); return "active"; };
  const kick = makeKick((url) => post("kick", { url }), {
    fetches: (sids, a, b) => db("fetches", "list", { where: [["streamer_id", "in", sids], ["day", "gte", a], ["day", "lte", b]] }),
    saveClips: (rows) => db("clips", "upsert", { rows }), saveFetches: (rows) => db("fetches", "upsert", { rows }), saveStreamer: (row) => db("streamers", "ignore", { rows: [row] }),
  });
  return {
    session: () => post("rpc", { name: "me" }),
    register: (name, pass) => enter("register", { name, pass }), // deneme modunda onay beklenmez
    login: (name, pass) => enter("login", { name, pass }),
    signOut: async () => localStorage.removeItem(slot),
    async putMedia(path, blob) { const r = await fetch("/yerel/medya/" + path, { method: "PUT", headers: { "X-Token": token }, body: blob }); if (!r.ok) throw new Error("Dosya yüklenemedi."); },
    mediaUrls: async (paths) => paths.map((p) => location.origin + "/yerel/medya/" + p),
    dropMedia: (paths) => post("rpc", { name: "drop_media", args: { paths } }),
    list: (t, where = []) => db(t, "list", { where }),
    insert: (t, rows) => db(t, "insert", { rows: [rows].flat() }),
    upsert: (t, rows) => db(t, "upsert", { rows: [rows].flat() }),
    update: (t, id, patch) => db(t, "update", { id, patch }),
    remove: (t, id) => db(t, "delete", { id }),
    kick: (action, args) => kick[action](args),
    async live(onChange, onReset, presence) {
      onPresence = presence;
      let v = 0, bad = false;
      (async () => {
        for (;;) {
          wake = new AbortController();
          try {
            const r = await post("poll", { since: v, project, dev }, wake.signal);
            if (r.reset || bad) onReset();
            bad = false; v = r.v;
            r.events.forEach(onChange);
            onPresence(r.presence);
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
  const sb = createClient(config.url, config.key);
  const fix = (e) => new Error(e?.message?.includes("KM:") ? e.message.split("KM:")[1] : /fetch|network/i.test(e?.message || "") ? "Bağlantı koptu. İnternetini kontrol et." : "İşlem kaydedilemedi: " + (e?.message || "bilinmeyen hata"));
  const ok = ({ data, error }) => { if (error) throw fix(error); return data; };
  const ensure = async () => { if (!(await sb.auth.getSession()).data.session) ok(await sb.auth.signInAnonymously()); };
  const urls = new Map();
  let channel = null, me = null, project = null;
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
    async signOut() { await sb.rpc("leave"); await sb.auth.signOut(); },
    async putMedia(path, blob) {
      for (let n = 0; ; n++) { // uzun yüklemede kısa kopmalar bütün işi bozmasın
        const { error } = await sb.storage.from("medya").upload(path, blob, { contentType: blob.type, cacheControl: "31536000", upsert: false });
        if (!error || (n && /exists|duplicate/i.test(error.message))) return;
        if (/exceed|quota|size/i.test(error.message)) throw new Error("Ortak alan dolu. Eski medyalardan silip yeniden dene.");
        if (n >= 4 || /security|unauthorized|jwt/i.test(error.message)) throw new Error("Dosya yüklenemedi. İnternetini kontrol edip yeniden dene.");
        await new Promise((r) => setTimeout(r, 1000 * 2 ** n));
      }
    },
    async mediaUrls(paths) { // özel adresler 1 saat geçerli; süresi dolmadan yenilenir
      const old = urls.get(paths[0]); if (old && old.until > Date.now()) return old.list;
      const list = [];
      for (let k = 0; k < paths.length; k += 500) {
        const { data, error } = await sb.storage.from("medya").createSignedUrls(paths.slice(k, k + 500), 3600);
        if (error || data.some((d) => !d.signedUrl)) throw new Error("Bu medya artık yok.");
        list.push(...data.map((d) => d.signedUrl));
      }
      urls.set(paths[0], { list, until: Date.now() + 3000000 });
      return list;
    },
    async dropMedia(paths) { for (let k = 0; k < paths.length; k += 500) { const { error } = await sb.storage.from("medya").remove(paths.slice(k, k + 500)); if (error) throw new Error("Dosya silinemedi."); } },
    async list(t, where = []) {
      const all = [];
      for (let at = 0; ; at += 1000) { // Supabase tek seferde en çok 1000 satır verir
        let q = sb.from(t).select("*");
        for (const [c, op, v] of where) q = q[op](c, v);
        const rows = ok(await q.order("id").range(at, at + 999));
        all.push(...rows);
        if (rows.length < 1000) return all;
      }
    },
    async insert(t, rows) { ok(await sb.from(t).insert(rows)); },
    async upsert(t, rows) { ok(await sb.from(t).upsert(rows)); },
    async update(t, id, patch) { ok(await sb.from(t).update(patch).eq("id", id)); },
    async remove(t, id) { ok(await sb.from(t).delete().eq("id", id)); },
    async kick(action, args) {
      const { data, error } = await sb.functions.invoke("kick", { body: { action, ...args } });
      if (error) { let m; try { m = (await error.context.json()).error; } catch { /* gövde yok */ } throw new Error(m || "Klip sunucusuna ulaşılamadı."); }
      return data.data;
    },
    async live(onChange, onReset, onPresence) {
      let first = true;
      await sb.realtime.setAuth();
      channel = sb.channel("ekip", { config: { private: true, presence: { key: me } } });
      channel.on("postgres_changes", { event: "*", schema: "public" }, (p) => onChange({ table: p.table, type: p.eventType, row: p.eventType === "DELETE" ? p.old : p.new }));
      channel.on("presence", { event: "sync" }, () => onPresence(Object.fromEntries(Object.entries(channel.presenceState()).map(([k, l]) => [k, l.map((x) => x.project)]))));
      channel.subscribe((s) => { if (s === "SUBSCRIBED") { channel.track({ project }); if (!first) onReset(); first = false; } });
      document.addEventListener("visibilitychange", () => { if (!document.hidden) onReset(); }); // telefon uykudan dönünce kaçanları al
    },
    lookAt(id) { if (id !== project) { project = id; channel?.track({ project }); } },
  };
}
