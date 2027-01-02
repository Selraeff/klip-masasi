// Kick yayın kaydından (VOD) aralık alma. Aynı dosya iki yerde kullanılır: Supabase'deki "yayin" fonksiyonunda (supabase/yayin.ts ile birlikte) ve tarayıcıda.
// Görüntü indirilip saklanmaz: klip, yayının oynatma listesinin yalnızca o aralığını gösterir.
// clips.playback: "https://stream.kick.com/…/master.m3u8#k=baş,son,a,b". baş-son: aralığı içine alan parçalar, a-b: istenen aralık (yayının başından saniye).
// Görüntü kalitesi seçildiyse adres "…m3u8#q=720#k=…" olur: o boydan büyüğü kullanılmaz.

export class Fail extends Error {}
const HOST = "stream.kick.com", LONGEST = 3600;

/** Kick yayın bağlantısı -> {slug, id, at: bağlantıdaki saniye} ya da null */
export function vodLink(text) {
  const m = String(text || "").match(/kick\.com\/([A-Za-z0-9_-]+)\/videos\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})/i);
  return m && { slug: m[1].toLowerCase(), id: m[2].toLowerCase(), at: Number(String(text).match(/[?&]t=(\d+)/)?.[1]) || 0 };
}
export function cutOf(playback) {
  const m = /(?:#q=(\d+))?#k=([\d.]+),([\d.]+),([\d.]+),([\d.]+)$/.exec(playback || "");
  return m && { from: +m[2], to: +m[3], a: +m[4], b: +m[5], q: +m[1] || 0 };
}
/** Klibin asıl gösterilecek bölümü [baş, son]. Yayından alınanlarda iki uçta birkaç saniye pay bulunur, düzenlerken uzatılabilir. */
export const edges = (c) => { const k = cutOf(c.playback); return k ? [Math.max(0, k.a - k.from), Math.min(c.duration, k.b - k.from)] : [0, c.duration]; };
export const inside = (at, dur, k) => at + dur > k.from + 0.05 && at < k.to - 0.05;

/** Oynatma listesindeki parçalar: [{line: adres, at: başladığı saniye, dur}] */
export function pieces(text) {
  const out = []; let tags = [], dur = 0, at = 0;
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith("#EXTINF:")) { dur = parseFloat(line.slice(8)); tags.push(line); }
    else if (/^#EXT-X-(DISCONTINUITY|BYTERANGE|MAP|KEY)\b(?!-)/.test(line)) tags.push(line);
    else if (line && !line.startsWith("#")) { out.push({ line, tags, at, dur }); at += dur; tags = []; }
  }
  return out;
}
/** Oynatma listesinden yalnızca aralığa düşen parçalar */
export function part(text, base, k) {
  const list = pieces(text).filter((p) => inside(p.at, p.dur, k));
  return `#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:${Math.ceil(Math.max(1, ...list.map((p) => p.dur)))}\n#EXT-X-PLAYLIST-TYPE:VOD\n#EXT-X-MEDIA-SEQUENCE:0\n${list.map((p) => [...p.tags, new URL(p.line, base).href].join("\n")).join("\n")}\n#EXT-X-ENDLIST\n`;
}
/** Ana listedeki kaliteler: [{info, url}] */
export function levels(text, base) {
  const L = text.split(/\r?\n/);
  return L.flatMap((l, i) => { const next = l.startsWith("#EXT-X-STREAM-INF:") && L.slice(i + 1).find((x) => x && !x.startsWith("#")); return next ? [{ info: l.replace(/,(SUBTITLES|CLOSED-CAPTIONS)=("[^"]*"|\w+)/g, ""), url: new URL(next, base).href }] : []; });
}
/** Kalitenin boyu: 1080, 720… Bilinmiyorsa 0 */
export const tall = (info) => { const m = /RESOLUTION=(\d+)x(\d+)/.exec(info); return m ? Math.min(+m[1], +m[2]) : 0; };

// Sayfadaki veri, betiklerin içinde parça parça yazılmış JSON olarak duruyor.
function details(html, id) {
  const text = [...html.matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g)].map((m) => { try { return JSON.parse(m[1]); } catch { return ""; } }).join("");
  for (let at = text.indexOf('"recording_url"'); at >= 0; at = text.indexOf('"recording_url"', at + 1)) {
    for (let from = text.lastIndexOf("{", at), n = 0; from >= 0 && n < 40; from = text.lastIndexOf("{", from - 1), n++) {
      let deep = 0, quote = false, to = from;
      for (; to < text.length; to++) { const ch = text[to]; if (quote) { if (ch === "\\") to++; else if (ch === '"') quote = false; } else if (ch === '"') quote = true; else if (ch === "{") deep++; else if (ch === "}" && !--deep) break; }
      if (to < at) continue;
      let o; try { o = JSON.parse(text.slice(from, to + 1)); } catch { continue; }
      if (o.id === id && "recording_url" in o) return { ...o, avatar: [...text.slice(0, from).matchAll(/https:\/\/files\.kick\.com\/images\/user\/\d+\/profile_image\/[^"\\\s]+/g)].at(-1)?.[0] || null };
      if (o.id !== undefined) break;
    }
  }
  return null;
}

/** page(url) -> {status, text}; db -> {saveStreamer(row), saveClips(rows)} */
export function makeVod(page, db) {
  async function read(url, lost) {
    let r = null; try { r = await page(url); } catch { /* bağlantı koptu ya da süre doldu */ }
    if (r?.status === 200 && r.text) return r.text;
    if (r?.status === 404) throw new Fail(lost);
    throw Object.assign(new Fail(!r ? "Kick'e ulaşılamadı. Biraz sonra yeniden dene." : r.status === 403 || r.status === 429 ? `Kick şu an isteği geri çevirdi (hata ${r.status}). Birkaç dakika sonra yeniden dene.` : `Kick yanıt vermedi (hata ${r.status}).`), { later: true }); // later: geçici, sonra yeniden denenir
  }
  async function find(url) {
    const link = vodLink(url); if (!link) throw new Fail("Bu bir Kick yayın bağlantısına benzemiyor.");
    const d = details(await read(`https://kick.com/${link.slug}/videos/${link.id}`, "Bu yayın Kick'te yok. Silinmiş olabilir."), link.id);
    if (!d?.channel?.id) throw Object.assign(new Fail("Kick bu yayının bilgisini vermedi. Biraz sonra yeniden dene."), { later: true });
    if (d.status && d.status !== "public") throw new Fail("Bu yayın herkese açık değil, uygulamaya eklenemez.");
    let ok = false; try { const u = new URL(d.recording_url); ok = u.protocol === "https:" && u.hostname === HOST && u.pathname.endsWith(".m3u8"); } catch { /* adres yok */ }
    if (!ok) throw new Fail("Kick bu yayının videosunu vermiyor. Yalnızca abonelere açık olabilir.");
    return d;
  }
  return {
    async info({ url }) {
      const d = await find(url);
      return { id: d.id, slug: d.channel.slug, name: d.channel.username, title: String(d.title || "").trim().slice(0, 200), start: Date.parse(d.start_time), duration: Number(d.duration) || 0,
        expires: Date.parse(d.original_expires_at) || null, mature: !!d.is_mature, live: !!d.is_live, master: d.recording_url };
    },
    async add({ url, from, to, title, thumb, q }) {
      const a = Math.floor(Number(from)), b = Math.floor(Number(to));
      if (!(a >= 0 && b > a)) throw new Fail("Bitiş, başlangıçtan sonra olmalı.");
      if (b - a > LONGEST) throw new Fail("Tek seferde en çok 1 saatlik aralık eklenebilir.");
      const d = await find(url), gone = "Kick bu yayının videosunu silmiş.", master = await read(d.recording_url, gone), all = levels(master, d.recording_url);
      const list = pieces(all.length ? await read(all.at(-1).url, gone) : master), total = list.length ? list.at(-1).at + list.at(-1).dur : 0;
      if (a >= total - 0.5 || b > total + 2) throw new Fail(`Bu yayın ${Math.floor(total / 3600)} saat ${Math.floor((total % 3600) / 60)} dakika ${Math.floor(total % 60)} saniye. Aralık bunun dışında kalıyor.`);
      const end = Math.min(b, total), need = list.filter((p) => p.at + p.dur > a + 0.05 && p.at < end - 0.05);
      if (need.slice(1).some((p) => p.tags.some((t) => t.startsWith("#EXT-X-DISCONTINUITY")))) throw new Fail("Bu aralığın içinde yayın kopup yeniden başlamış. Kopmanın öncesini ve sonrasını ayrı ayrı ekle.");
      const lo = need[0].at, hi = need.at(-1).at + need.at(-1).dur, n = (x) => +x.toFixed(3);
      const own = typeof thumb === "string" && thumb.length < 120000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(thumb);
      const cap = all.some((l) => tall(l.info) === Number(q)) ? Number(q) : 0;
      const row = { id: `vod-${d.id}-${a}-${b}${cap ? "-" + cap : ""}`, streamer_id: d.channel.id, title: String(title || d.title || "").trim().slice(0, 200) || "Yayından bölüm", creator: null, category: d.category?.name ?? null,
        duration: n(hi - lo), views: 0, created: Date.parse(d.start_time) + a * 1000, mature: !!d.is_mature, thumb: own ? thumb : `https://web.kick.com/api/v1/videos/${d.id}/thumbnail.jpeg`, playback: `${d.recording_url}${cap ? "#q=" + cap : ""}#k=${n(lo)},${n(hi)},${a},${n(end)}` };
      await db.saveStreamer({ id: d.channel.id, slug: d.channel.slug, name: d.channel.username, avatar: d.avatar, active: false, added: Date.now() }); // varsa olduğu gibi kalır
      await db.saveClips([row]);
      return row;
    },
  };
}
