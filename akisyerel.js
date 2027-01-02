// Yayın takibinin deneme karşılığı: canlıda supabase/akis.sql ile supabase/yayin.ts'in yaptığı işler. Yalnızca bu bilgisayarda yüklenir.
import { makeAir, middle } from "./akis.js";

export function localAir(get, db, vod) {
  const marks = new Map(), list = (where = []) => db("airs", "list", { where }), put = (rows) => (rows.length ? db("airs", "upsert", { rows }) : null), one = async (id) => (await list([["id", "eq", id]]))[0];
  const usual = (rows, k) => { const l = rows.map((r) => r[k]).filter((x) => x !== null && x !== undefined); return l.length >= 3 ? middle(l) : null; };
  return makeAir(get, {
    claim: async (k, gap) => { if ((marks.get(k) || 0) > Date.now() - gap) return false; marks.set(k, Date.now()); return true; }, free: async (k) => marks.delete(k),
    team: async () => (await db("streamers", "list")).filter((s) => s.active).map((s) => ({ id: s.id, slug: s.slug, at: marks.get("s:" + s.id) || 0 })).sort((a, b) => a.at - b.at),
    slug: async (id) => (await db("streamers", "list", { where: [["id", "eq", id]] }))[0]?.slug,
    open: () => list([["live", "eq", true]]), one,
    bare: async (n) => (await list()).filter((a) => a.chat_avg === null && !a.live && !a.gone && a.dur >= 600).sort((a, b) => b.start - a.start).slice(0, n),
    loud: async (id) => (await db("air_loud", "list", { where: [["id", "eq", id]] }))[0], saveLoud: async (row) => db("air_loud", "upsert", { rows: [row] }),
    laugh: async (id) => (await db("air_laugh", "list", { where: [["id", "eq", id]] }))[0], saveLaugh: async (row) => db("air_laugh", "upsert", { rows: [row] }), waiting: async (n) => (await db("air_laugh", "list", { where: [["done", "eq", false]] })).slice(0, n),
    unfound: async (n) => (await list()).filter((a) => (a.master ?? null) === null && a.open && !a.gone).sort((a, b) => b.live - a.live || b.start - a.start).slice(0, n),
    save: async (id, patch) => { const a = await one(id); if (a) await put([{ ...a, ...patch }]); },
    beat: async (rows) => put(await Promise.all(rows.map(async ({ at, ...r }) => { const a = (await one(r.id)) || { dur: 0, seen: 0, total: 0, crowd: [], recent: [], chat: [] }, top = r.now !== null && r.now > (a.peak ?? -1);
      return { ...a, ...r, live: true, open: true, gone: false, dur: Math.max(a.dur, at), peak: top ? r.now : a.peak, peak_at: top ? at : a.peak_at, seen: a.seen + (r.now === null ? 0 : 1), total: a.total + (r.now || 0), crowd: [...(a.crowd || []), ...r.crowd], recent: [...(a.recent || []), ...(r.now === null ? [] : [r.now])].slice(-30) }; }))),
    history: async (sid, rows) => {
      const old = new Map((await list([["streamer_id", "eq", sid]])).map((a) => [a.id, a]));
      for (const r of rows) old.set(r.id, { seen: 0, total: 0, crowd: [], recent: [], chat: [], beat: 0, done: false, ...old.get(r.id), ...r, dur: r.live ? old.get(r.id)?.dur || 0 : r.dur, gone: false });
      const all = [...old.values()]; for (const a of all) if (!rows.some((r) => r.id === a.id) && a.beat < Date.now() - 600000) Object.assign(a, { gone: true, live: false });
      for (const a of all) { const o = all.filter((b) => b.id !== a.id && !b.live && !b.gone && b.dur >= 1200); Object.assign(a, { u_views: usual(o, "views"), u_last: usual(o, "last"), u_dur: usual(o, "dur"), u_chat: usual(o, "chat_avg"), u_peak: usual(o.filter((b) => b.seen >= 15), "peak") }); }
      await put(all);
    },
    sweep: async (before) => { for (const a of await list([["start", "lt", before]])) await db("airs", "delete", { id: a.id }); },
  }, vod, async (url) => { const r = await fetch(url, { signal: AbortSignal.timeout(15000) }); if ([403, 404].includes(r.status)) return null; if (!r.ok) throw new Error("parça " + r.status); return new Uint8Array(await r.arrayBuffer()); });
}
