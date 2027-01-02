// Kick klipleri HLS biçiminde. Klipleri Safari kendisi oynatır; yayınlarda ve diğer tarayıcılarda hls.js kullanılır.
const URL_HLS = "https://cdn.jsdelivr.net/npm/hls.js@1.7.5/dist/hls.light.min.mjs";
import { cutOf, levels, part, tall } from "./yayin.js";
const native = (v) => /^((?!chrome|android|crios|fxios).)*safari/i.test(navigator.userAgent) && !!v.canPlayType("application/vnd.apple.mpegurl");
const mse = () => !!(self.ManagedMediaSource || self.MediaSource);
let lib = null;
// Yayından alınan bölüm: yayının listesi okunur, yalnızca o aralığın parçaları kalır.
const cuts = new Map();
const readList = async (u) => { const r = await fetch(u, { signal: AbortSignal.timeout(20000) }); if (!r.ok) throw new Error("liste " + r.status); return r.text(); };
const blobOf = (t) => URL.createObjectURL(new Blob([t], { type: "application/vnd.apple.mpegurl" }));
function clipped(url, k) {
  if (!cuts.has(url)) cuts.set(url, (async () => {
    const src = url.split("#")[0], text = await readList(src), every = levels(text, src), fit = k.q ? every.filter((l) => tall(l.info) <= k.q) : every, all = fit.length ? fit : every; if (!all.length) return part(text, src, k);
    const lists = await Promise.all(all.map(async (l) => `${l.info}\n${blobOf(part(await readList(l.url), l.url, k))}`));
    return `#EXTM3U\n#EXT-X-VERSION:3\n${lists.join("\n")}\n`;
  })().catch((e) => { cuts.delete(url); throw e; }));
  return cuts.get(url);
}
/** Yayının verdiği görüntü kaliteleri, büyükten küçüğe: [{h: 1080, name: "1080p60", rate: bit/sn}] */
export async function grades(url, least = 360) {
  const src = url.split("#")[0], m = new Map(); for (const { info } of levels(await readList(src), src)) { const h = tall(info); if (h >= least && !m.has(h)) m.set(h, { h, name: `${h}p${+(/FRAME-RATE=([\d.]+)/.exec(info)?.[1] || 0) > 45 ? 60 : ""}`, rate: +(/[:,]BANDWIDTH=(\d+)/.exec(info)?.[1] || 0) }); }
  return [...m.values()].sort((a, b) => b.h - a.h);
}
/** Oynatıcı önceden indirilir ki yayına dokununca beklenmesin. */
export const warm = () => { (lib ||= import(URL_HLS)).catch(() => { lib = null; }); };
const phone = matchMedia("(pointer: coarse)").matches;
let speed = 4e6; try { speed = Math.min(40e6, +localStorage.getItem("net") || speed); } catch { /* gizli sekme */ } // son ölçülen internet hızı, bit/sn
// Kick'in parçaları 12,5 saniyelik: "progressive" parçanın tamamını beklemez, indikçe oynatır. Önizleme yalnızca bir iki parça indirir. Asıl yayında telefon belleği dolmasın diye pay kısa tutulur, telefon yetişemezse kalite düşer.
const room = (how) => (how.low ? { progressive: !how.whole, maxBufferLength: 1, maxMaxBufferLength: 1, backBufferLength: 0 } : how.fit ? { progressive: !how.whole, maxBufferLength: 30, maxMaxBufferLength: phone ? 45 : 60, backBufferLength: phone ? 40 : 60, capLevelToPlayerSize: true, capLevelOnFPSDrop: phone, abrBandWidthUpFactor: 0.5, abrEwmaDefaultEstimate: speed, abrEwmaDefaultEstimateMax: 40e6 } : { maxBufferLength: 30, backBufferLength: 60 });
const quicks = new WeakMap(), fragAt = (h, s) => h.levels.find((l) => l.details)?.details.fragments.find((f) => f.start + f.duration > s);
/** İstenen yere en yakın parça başı; oradan başlamak çok daha çabuktur */
export const snap = (v, s) => { const h = players.get(v), f = h && fragAt(h, s); return f ? f.start + 0.05 : s; };
/** İndirmeyi durdurur / istenen yerden sürdürür. Sürüklerken internet önizlemeye kalsın diye. */
export const rest = (v) => { players.get(v)?.stopLoad(); };
export const wake = (v, at) => { quicks.get(v)?.(at); players.get(v)?.startLoad(at); };
// İzlerken elle seçilen kalite (how.q): 0 otomatik, yoksa en çok o boy.
const turns = new WeakMap(), sizeOf = (l) => Math.min(l.width || l.height, l.height), levelFor = (h, q) => Math.max(0, h.levels.findLastIndex((l) => sizeOf(l) <= q));
/** Safari kendisi oynatırken kalite seçilemez; seçilen boyun kendi listesi açılır */
async function single(url, q) { try { const all = levels(await readList(url), url).filter((l) => tall(l.info)).sort((a, b) => tall(a.info) - tall(b.info)); return (all.filter((l) => tall(l.info) <= q).at(-1) || all[0])?.url || url; } catch { return url; } }
/** Kaliteyi oynarken değiştirir. İnternet hızlıysa hemen geçer; yavaşsa görüntü kesilmesin diye inmiş bölüm bitince geçer. */
export function choose(video, q) {
  const t = turns.get(video), h = players.get(video); if (!t || (t.how.q || 0) === q) return; t.how.q = q;
  if (!h) return void t.redo({ at: video.readyState ? video.currentTime : t.how.at });
  if (!h.levels.length) return; // liste gelince seçim uygulanır
  const i = q ? levelFor(h, q) : -1, l = h.levels[q ? i : h.nextAutoLevel], at = video.currentTime, into = Math.max(1, at - (fragAt(h, at)?.start ?? at));
  if (!inBuffer(video) || (l && l.bitrate * 1.25 * into < h.bandwidthEstimate * 0.7)) h.currentLevel = i; else h.nextLevel = i;
}
/** İnternet yetişmeyip görüntü beklerse kalite bir kademe iner; iki dakika sorunsuz giderse geri çıkar. */
function steady(video, h, gone) {
  let was = null, calm = 0, from = Date.now(); const mark = () => { from = Date.now(); };
  const slow = () => {
    if (video.seeking || Date.now() - from < 3000 || video.duration - video.currentTime < 14) return; // yeni açıldı, sarıldı ya da kaydın ucunda
    if (!h.autoLevelEnabled) return void video.dispatchEvent(new Event("narrow")); // kaliteyi kullanıcı seçmiş, kendiliğinden düşürülmez
    if (was === null) was = h.autoLevelCapping; h.autoLevelCapping = Math.max(0, h.levels.findIndex((l) => l.height >= 360), h.loadLevel - 1);
    clearTimeout(calm); calm = setTimeout(() => { h.autoLevelCapping = was; was = null; }, 120000);
  };
  // Parçanın ortasına gidilince oraya kadarki kısım da iner; bir saniyede inebilecek en iyi kalite seçilir, sonraki parçada normale döner.
  const quick = (at) => {
    if (!h.autoLevelEnabled || !h.levels.length || inBuffer(video, at)) return; const into = Math.max(1, at - (fragAt(h, at)?.start ?? at)), est = h.bandwidthEstimate;
    let i = h.autoLevelCapping < 0 ? h.levels.length - 1 : Math.min(h.autoLevelCapping, h.levels.length - 1); while (i > 0 && (h.levels[i].bitrate * 2 > est || h.levels[i].bitrate * 1.25 * into > est * 1.2)) i--;
    h.nextLoadLevel = i; // kalite aynı kalsa da yazılır: yazılmazsa hls.js boş payla internete ucu ucuna yeten boyu seçip takılıyor
  };
  quicks.set(video, quick);
  const on = { seeking: () => quick(video.currentTime), seeked: mark, playing: mark, waiting: slow }; for (const k in on) video.addEventListener(k, on[k]);
  h.on(gone, () => { clearTimeout(calm); speed = h.bandwidthEstimate || speed; try { localStorage.setItem("net", Math.round(speed)); } catch { /* gizli sekme */ } for (const k in on) video.removeEventListener(k, on[k]); });
}
// Süren yayının kaydı: Kick listeyi her an "bitti" diye işaretler ama 30 saniyede bir uzatır. İşaret silinir ki oynatıcı listeyi tazelesin.
const growing = (Base, first) => class extends Base { load(ctx, cfg, cb) { super.load(ctx, cfg, { ...cb, onSuccess: (r, ...more) => { if (typeof r.data === "string") { r.data = r.data.replace(/#EXT-X-ENDLIST\s*$/, ""); first(r.data); } cb.onSuccess(r, ...more); } }); } };
/** Kaydın ucundan en az BEHIND saniye geride duran parça başı: uçtan kaç saniye geride */
const behind = (text) => { const d = [...text.matchAll(/#EXTINF:([\d.]+)/g)].map((m) => +m[1]); let back = 0, i = d.length; while (i > 0 && back < BEHIND) back += d[--i]; return back; };
export const BEHIND = 55; // canlı izlerken kaydın ucundan bu kadar geride durulur; kayıt yaklaşık 30 saniyede bir uzadığı için daha yakını takılır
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
const inBuffer = (v, at = v.currentTime) => { for (let i = 0; i < v.buffered.length; i++) if (v.buffered.start(i) <= at + 0.05 && v.buffered.end(i) > at + 0.5) return true; return false; };
const nudge = (v) => { v.currentTime = Math.max(0, Math.min(v.currentTime + 0.05, (v.duration || Infinity) - 0.1)); };

// own: kendi videon, {text: oynatma listesi, auth: okuma izni}. Dosya Drive'da kapalı durduğu için her istek izinle gider.
// how: {grow: yayın hâlâ sürüyor, at: kaçıncı saniyeden başlasın, fit: kalite ekrandaki boyu aşmasın, low: küçük önizleme, en çok 360p, q: elle seçilen kalite, whole: parçalar bütün alınsın, plain: Safari kendisi oynatsın}
export async function attach(video, url, onError = () => {}, own = null, how = {}) {
  detach(video);
  video.dataset.src = url; video.onerror = null;
  const redo = (more) => { const next = { ...how, ...more, go: !video.paused || how.go }; attach(video, url, onError, own, next).then(() => { if (next.go && turns.get(video)?.how === next) video.play().catch(() => {}); next.go = false; }); }; // oynuyorduysa yeni kaynakta da oynar
  turns.set(video, { how, redo });
  const cut = own ? null : cutOf(url), begin = () => { if (how.at !== undefined) video.addEventListener("loadedmetadata", () => { video.currentTime = how.at; }, { once: true }); };
  if (native(video) && !own && !cut && !how.low && (how.plain || (!how.grow && !(how.fit && mse())))) { // yayını Safari'nin kendisi oynatırsa her sarışta en büyük parçaları bekletiyor
    const src = how.q ? await single(url, how.q) : url; if (video.dataset.src !== url || !video.isConnected) return;
    begin(); video.onerror = onError; video.src = src;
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
  const spare = how.fit && !how.plain && native(video); // olmazsa Safari'nin kendi oynatıcısı denenir
  try {
    const Hls = (await (lib ||= import(URL_HLS))).default;
    if (video.dataset.src !== url || !video.isConnected) return; // bu arada başka klibe geçildi
    if (cut) { own = { text: await clipped(url, cut) }; if (video.dataset.src !== url || !video.isConnected) return; }
    if (!Hls.isSupported()) { if (own) return onError(); const src = how.q ? await single(url, how.q) : url; if (video.dataset.src !== url) return; video.onerror = onError; begin(); video.src = src; return; }
    const policy = structuredClone(Hls.DefaultConfig.fragLoadPolicy); policy.default.maxTimeToFirstByteMs = own?.auth ? 10000 : 5000;
    let aimed = false; const h = new Hls({ ...room(how), fragLoadPolicy: policy, ...(how.at !== undefined && { startPosition: how.at }), ...(how.grow && { liveSyncDuration: BEHIND, pLoader: growing(Hls.DefaultConfig.loader, (t) => { if (!aimed && t.includes("#EXTINF")) { aimed = true; h.config.liveSyncDuration = Math.max(1, behind(t) - 0.1); } }) }), ...(own?.auth && { xhrSetup: async (x, to) => { if (to.startsWith("blob:")) return; const h = await own.auth(); if (!x.readyState) x.open("GET", to, true); for (const k in h) x.setRequestHeader(k, h[k]); } }) });
    players.set(video, h); if (how.low) h.on(Hls.Events.MANIFEST_PARSED, () => { h.loadLevel = Math.max(0, h.levels.findLastIndex((l) => l.height <= (speed < 5e6 ? 160 : 360))); }); if (how.fit) { steady(video, h, Hls.Events.DESTROYING); h.on(Hls.Events.MANIFEST_PARSED, () => { if (how.q) h.startLevel = h.loadLevel = levelFor(h, how.q); }); }
    // Bu cihaz indikçe oynatmayı kaldırmazsa parçalar bütün olarak alınır.
    const again = () => redo({ whole: true, at: video.currentTime || how.at });
    let healed = false, frag = null, done = 0, lost = 0;
    if (how.at !== undefined || how.grow) h.on(Hls.Events.LEVEL_LOADED, (_, e) => readDates(video, e.details.fragments));
    h.on(Hls.Events.FRAG_LOADING, (_, e) => { frag = e.frag; });
    h.on(Hls.Events.FRAG_LOADED, (_, e) => { done += e.frag.stats.loaded; frag = null; lost = 0; if (how.fit) speed = h.bandwidthEstimate || speed; });
    h.on(Hls.Events.ERROR, (_, e) => {
      if (!e.fatal) return;
      if (how.fit && !how.whole && e.type === Hls.ErrorTypes.MEDIA_ERROR) return again();
      if (e.type === Hls.ErrorTypes.MEDIA_ERROR && !healed) { healed = true; const on = !video.paused; h.recoverMediaError(); if (on) video.play().catch(() => {}); }
      else if (e.type === Hls.ErrorTypes.NETWORK_ERROR && e.frag && lost++ < 3) setTimeout(() => { if (players.get(video) === h) h.startLoad(video.currentTime); }, 1000 * lost); // internet kısa süre gitti
      else if (spare) redo({ plain: true, at: video.currentTime || how.at });
      else { detach(video); onError(); }
    });
    // hls.js ilk yere ancak parça bitince gidiyor; oynatılacak yer inmişse hemen gidilir.
    if (how.fit || how.low) { let begun = false; h.on(Hls.Events.BUFFER_APPENDED, () => {
      if (begun || !video.buffered.length) return; if (video.currentTime > 1) return void (begun = true); const a = video.buffered.start(0), b = video.buffered.end(0), to = Math.max(how.at ?? 0, a + 0.02);
      if (to < b - 0.1) { begun = true; if (Math.abs(video.currentTime - to) > 0.05) video.currentTime = to; }
    }); }
    h.loadSource(own ? blobOf(own.text) : url); h.attachMedia(video);
    guard(video, own?.auth ? 9000 : 3000, () => done + (frag?.stats.loaded || 0), (n) => { if (how.fit && !how.whole && n === 3 && done > 1e6) again(); else if (inBuffer(video)) nudge(video); else if (h.levels.length) { h.stopLoad(); h.startLoad(video.currentTime); } });
  } catch { lib = null; spare ? redo({ plain: true }) : onError(); }
}
export function detach(video) { if (!video) return; guards.get(video)?.(); guards.delete(video); players.get(video)?.destroy(); players.delete(video); dates.delete(video); turns.delete(video); }
