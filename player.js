// Kick klipleri HLS biçiminde. Safari kendisi oynatır; diğerlerinde hls.js kullanılır.
const URL_HLS = "https://cdn.jsdelivr.net/npm/hls.js@1.7.5/dist/hls.light.min.mjs";
import { cutOf, levels, part } from "./yayin.js";
const native = (v) => /^((?!chrome|android|crios|fxios).)*safari/i.test(navigator.userAgent) && !!v.canPlayType("application/vnd.apple.mpegurl");
let lib = null;
// Yayından alınan bölüm: yayının listesi okunur, yalnızca o aralığın parçaları kalır.
const cuts = new Map();
const readList = async (u) => { const r = await fetch(u, { signal: AbortSignal.timeout(20000) }); if (!r.ok) throw new Error("liste " + r.status); return r.text(); };
const blobOf = (t) => URL.createObjectURL(new Blob([t], { type: "application/vnd.apple.mpegurl" }));
function clipped(url, k) {
  if (!cuts.has(url)) cuts.set(url, (async () => {
    const src = url.split("#")[0], text = await readList(src), all = levels(text, src); if (!all.length) return part(text, src, k);
    const lists = await Promise.all(all.map(async (l) => `${l.info}\n${blobOf(part(await readList(l.url), l.url, k))}`));
    return `#EXTM3U\n#EXT-X-VERSION:3\n${lists.join("\n")}\n`;
  })().catch((e) => { cuts.delete(url); throw e; }));
  return cuts.get(url);
}
// Süren yayının kaydı: Kick listeyi her an "bitti" diye işaretler ama 30 saniyede bir uzatır. İşaret silinir ki oynatıcı listeyi tazelesin.
const growing = (Base) => class extends Base { load(ctx, cfg, cb) { super.load(ctx, cfg, { ...cb, onSuccess: (r, ...more) => { if (typeof r.data === "string") r.data = r.data.replace(/#EXT-X-ENDLIST\s*$/, ""); cb.onSuccess(r, ...more); } }); } };
export const BEHIND = 36; // canlı izlerken kaydın ucundan bu kadar geride durulur; parçalar 30 saniyede bir geldiği için daha yakını takılır
const players = new WeakMap(), guards = new WeakMap(), dates = new WeakMap();
/** Videodaki yer ile gerçek saat: [[videodaki saniye, ms], …]. Yayın kopup döndüyse araya yeni satır girer. Değişince videoda "dated" olayı çıkar. */
export const datesOf = (v) => { const d = dates.get(v); if (d) return d; const t = v.getStartDate?.()?.getTime?.(); return t ? [[0, t]] : null; };
function readDates(video, frags) {
  const out = []; for (const f of frags) if (f.programDateTime) { const l = out.at(-1); if (!l || Math.abs(f.programDateTime - l[1] - (f.start - l[0]) * 1000) > 2000) out.push([f.start, f.programDateTime]); }
  if (out.length) { dates.set(video, out); video.dispatchEvent(new Event("dated")); }
}

/** Telefonda bir parçanın isteği takılırsa görüntü donar ve elle ileri geri sarana kadar öyle kalırdı.
 *  Bekleme varken ekranda işaret döner; veri gelmiyorsa takılan istek kendiliğinden yenilenir.
 *  loaded(): inen bayt sayısı (bilinmiyorsa null), retry(kaçıncı): yeniden dene. */
function guard(video, limit, loaded, retry) {
  const box = video.parentElement;
  let pos = -1, bytes = -1, moved = Date.now(), alive = moved, tries = 0;
  const live = () => { alive = Date.now(); };
  video.addEventListener("progress", live); video.addEventListener("seeking", live);
  const timer = setInterval(() => {
    if (!video.isConnected) return stop();
    const t = Date.now(), at = video.currentTime, n = loaded();
    const waiting = !video.ended && !video.error && (video.seeking || (!video.paused && at === pos));
    if (n !== null && n !== bytes) { bytes = n; alive = t; }
    if (!waiting) { moved = alive = t; tries = 0; }
    pos = at;
    box?.classList.toggle("loading", waiting && t - moved > 350);
    if (waiting && !document.hidden && tries < 6 && (t - alive > limit || (n === null && t - moved > 3 * limit * (tries + 1)))) { alive = t; retry(++tries); }
  }, 200);
  const stop = () => { clearInterval(timer); video.removeEventListener("progress", live); video.removeEventListener("seeking", live); box?.classList.remove("loading"); };
  guards.set(video, stop);
}
const inBuffer = (v) => { for (let i = 0; i < v.buffered.length; i++) if (v.buffered.start(i) <= v.currentTime + 0.05 && v.buffered.end(i) > v.currentTime + 0.5) return true; return false; };
const nudge = (v) => { v.currentTime = Math.max(0, Math.min(v.currentTime + 0.05, (v.duration || Infinity) - 0.1)); };

// own: kendi videon, {text: oynatma listesi, auth: okuma izni}. Dosya Drive'da kapalı durduğu için her istek izinle gider.
// how: {grow: yayın hâlâ sürüyor, at: kaçıncı saniyeden başlasın}
export async function attach(video, url, onError = () => {}, own = null, how = {}) {
  detach(video);
  video.dataset.src = url; video.onerror = null;
  const cut = own ? null : cutOf(url), begin = () => { if (how.at !== undefined) video.addEventListener("loadedmetadata", () => { video.currentTime = how.at; }, { once: true }); };
  if (native(video) && !own && !cut && !how.grow) {
    begin();
    video.onerror = onError; video.src = url;
    // Video asla baştan açılmaz: önce dürtülür, yetmezse biraz geri gidip sarılan yere dönülür.
    let goal = null;
    guard(video, 4000, () => null, (n) => {
      if (!video.duration) return video.load(); // daha hiç açılmamış
      if (n % 2) return nudge(video);
      if (goal === null) goal = video.currentTime;
      const at = goal; video.currentTime = Math.max(0, at - 3);
      setTimeout(() => { if (video.dataset.src === url && goal === at && Math.abs(video.currentTime - Math.max(0, at - 3)) < 1) video.currentTime = at; goal = null; }, 300);
    });
    return;
  }
  try {
    const Hls = (await (lib ||= import(URL_HLS))).default;
    if (video.dataset.src !== url || !video.isConnected) return; // bu arada başka klibe geçildi
    if (cut) { own = { text: await clipped(url, cut) }; if (video.dataset.src !== url || !video.isConnected) return; }
    if (!Hls.isSupported()) { if (own) return onError(); video.onerror = onError; begin(); video.src = url; return; }
    const policy = structuredClone(Hls.DefaultConfig.fragLoadPolicy); policy.default.maxTimeToFirstByteMs = own?.auth ? 10000 : 5000;
    const h = new Hls({ maxBufferLength: 30, backBufferLength: 60, fragLoadPolicy: policy, ...(how.at !== undefined && { startPosition: how.at }), ...(how.grow && { liveSyncDuration: BEHIND, pLoader: growing(Hls.DefaultConfig.loader) }), ...(own?.auth && { xhrSetup: async (x, to) => { if (to.startsWith("blob:")) return; const h = await own.auth(); if (!x.readyState) x.open("GET", to, true); for (const k in h) x.setRequestHeader(k, h[k]); } }) });
    players.set(video, h);
    let healed = false, frag = null, done = 0, lost = 0;
    if (how.at !== undefined || how.grow) h.on(Hls.Events.LEVEL_LOADED, (_, e) => readDates(video, e.details.fragments));
    h.on(Hls.Events.FRAG_LOADING, (_, e) => { frag = e.frag; });
    h.on(Hls.Events.FRAG_LOADED, (_, e) => { done += e.frag.stats.loaded; frag = null; lost = 0; });
    h.on(Hls.Events.ERROR, (_, e) => {
      if (!e.fatal) return;
      if (e.type === Hls.ErrorTypes.MEDIA_ERROR && !healed) { healed = true; const on = !video.paused; h.recoverMediaError(); if (on) video.play().catch(() => {}); }
      else if (e.type === Hls.ErrorTypes.NETWORK_ERROR && e.frag && lost++ < 3) setTimeout(() => { if (players.get(video) === h) h.startLoad(video.currentTime); }, 1000 * lost); // internet kısa süre gitti
      else { detach(video); onError(); }
    });
    h.loadSource(own ? blobOf(own.text) : url); h.attachMedia(video);
    guard(video, own?.auth ? 9000 : 3000, () => done + (frag?.stats.loaded || 0), () => { if (inBuffer(video)) nudge(video); else if (h.levels.length) { h.stopLoad(); h.startLoad(video.currentTime); } });
  } catch { lib = null; onError(); }
}
export function detach(video) { if (!video) return; guards.get(video)?.(); guards.delete(video); players.get(video)?.destroy(); players.delete(video); dates.delete(video); }
