// Kendi video ve görselini bu cihazda küçültüp Drive'daki ortak klasöre yükler: görsel JPEG, video parçalı MP4 (H.264) olur.
// Video hazırlandıkça gider; böylece uzun video belleğe sığmak zorunda kalmaz.
import { auth, fileUrl, keep } from "./drive.js";
import { canMake } from "./studio.js";
import { awake } from "./arac.js";

// clips.playback: görselde ve seste "d-kimlik"; videoda "d-kimlik#başlık boyu,süre:boy,süre:boy…" (tek dosyanın içindeki parçalar)
const pics = new Map();
async function picture(id) {
  const r = await fetch(fileUrl(id), { headers: await auth() });
  if (!r.ok) throw new Error(r.status === 404 ? "Bu medya artık yok." : "Medya açılamadı. İnternetini kontrol et.");
  return URL.createObjectURL(await r.blob());
}
/** -> görselde ve seste {url}, videoda {init, parts: [{url, at, dur, from, to}], auth} */
export async function openMedia(playback) {
  const [id, map] = playback.slice(2).split("#"), url = fileUrl(id);
  if (!map) {
    if (!pics.has(id)) pics.set(id, picture(id).catch((e) => { pics.delete(id); throw e; }));
    return { url: await pics.get(id) };
  }
  const [head, ...rest] = map.split(",");
  let at = 0, from = +head;
  return { auth, init: { url, from: 0, to: from }, parts: rest.map((x) => { const [dur, size] = x.split(":").map(Number), p = { url, at, dur, from, to: from + size }; at += dur; from += size; return p; }) };
}
export const asPlaylist = ({ init, parts }) => `#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-TARGETDURATION:${Math.ceil(Math.max(...parts.map((p) => p.dur)))}\n#EXT-X-PLAYLIST-TYPE:VOD\n#EXT-X-MAP:URI="${init.url}",BYTERANGE="${init.to}@0"\n${parts.map((p) => `#EXTINF:${p.dur},\n#EXT-X-BYTERANGE:${p.to - p.from}@${p.from}\n${p.url}`).join("\n")}\n#EXT-X-ENDLIST\n`;

function shrink(src, w, h, longest, quality) {
  const k = Math.min(1, longest / Math.max(w, h)), c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
  const g = c.getContext("2d", { alpha: false });
  g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = "high";
  if (src.draw) src.draw(g, 0, 0, c.width, c.height); else g.drawImage(src, 0, 0, c.width, c.height);
  return { url: () => c.toDataURL("image/jpeg", quality), blob: () => new Promise((r) => c.toBlob(r, "image/jpeg", quality)) };
}

async function image(file, info) {
  let b;
  try { b = await createImageBitmap(file); } catch { throw new Error(`“${file.name}” açılamadı. JPG, PNG veya WebP olarak dene.`); }
  try {
    const blob = await shrink(b, b.width, b.height, 2160, 0.9).blob(), thumb = shrink(b, b.width, b.height, 360, 0.72).url();
    return await keep({ clip: info.id, name: info.title + ".jpg", type: "image/jpeg", size: blob.size }, async (out, id) => { await out.push(blob); return { ...info, kind: "image", playback: "d-" + id, duration: 60, thumb }; });
  } finally { b.close(); }
}

// Akan MP4'ü Drive'a iletir ve oynatırken gereken parça haritasını çıkarır. Yükleme yavaşsa kodlamayı bekletir.
function relay(out) {
  let end = 0, tail = [], from = 0, failed = null;
  const marks = [];
  return {
    onMoof: (_, pos, at) => marks.push({ pos, at }),
    stream: new WritableStream({ async write({ data, position }) {
      if (position !== end) throw new Error("Video parçalanamadı."); // parçalı MP4 hep sırayla yazılır
      const copy = data.slice(); end += copy.length; tail.push(copy);
      const last = marks.findLast((m) => m.pos <= end); // son parçanın başından sonrası elde kalsın
      if (last && last.pos > from) { tail = [new Blob(tail).slice(last.pos - from)]; from = last.pos; }
      try { await out.push(copy); } catch (e) { failed = e; throw e; }
    } }),
    async map(total) {
      // Sondaki mfra dizini son parçaya katılmaz; yalnızca moof ve mdat sayılır.
      const last = new Uint8Array(await new Blob(tail).slice(marks.at(-1).pos - from).arrayBuffer()), v = new DataView(last.buffer);
      let n = 0;
      while (n + 8 <= last.length && ["moof", "mdat"].includes(String.fromCharCode(...last.subarray(n + 4, n + 8)))) n += v.getUint32(n) === 1 ? Number(v.getBigUint64(n + 8)) : v.getUint32(n);
      return [marks[0].pos, ...marks.map((m, k) => `${+Math.max(0.01, (marks[k + 1]?.at ?? total) - m.at).toFixed(3)}:${(marks[k + 1]?.pos ?? m.pos + n) - m.pos}`)].join(",");
    },
    error: () => failed,
  };
}

// Bazı videolarda tarayıcının hızlı çözücüsü "Decoding error" verir. Sırayla denenir: olağan yol, yazılımla çözme, videoyu oynatıp kare kare alma.
class Undecoded extends Error {}
const settle = async (p) => { try { return await p; } catch (e) { throw e instanceof Undecoded ? e : new Undecoded(e?.message || String(e)); } };
async function video(file, info, onProgress) {
  if (!canMake()) throw new Error("Bu tarayıcı video hazırlayamıyor. Güncel Chrome veya Safari ile dene.");
  const M = await import("mediabunny"), rest = awake();
  if (!(await M.canEncodeAudio("aac"))) (await import("@mediabunny/aac-encoder")).registerAacEncoder();
  try {
    for (const make of [convert, (...x) => convert(...x, true), replay]) try { return await make(M, file, info, onProgress); } catch (e) { if (!(e instanceof Undecoded)) throw e; console.warn("video açılamadı, başka yol deneniyor:", e.message); }
    throw new Error(`“${file.name}” bu cihazda ${info.to > 0 ? "kırpılamadı" : "açılamadı"}. MP4 olarak kaydedip dene ya da videoyu çektiğin telefondan ekle.`);
  } finally { rest(); }
}
// Boyuta ve süreye göre hedef: k küçültme payı, rate saniyedeki bit. Küçük ya da zaten sıkışık video gereksiz yere büyümesin.
function aim(file, dur, w, h) {
  const most = dur <= 180 ? 6e6 : dur <= 600 ? 4e6 : 2.5e6, k = Math.min(1, (most > 3.5e6 ? 1080 : 720) / Math.min(w, h));
  const rate = Math.round(Math.min(most, Math.max(5e5, 6e6 * ((w * h * k * k) / (1920 * 1080)) ** 0.75), Math.max(5e5, ((file.size * 8) / dur) * 2)));
  return { rate, size: ((rate + 128000) * dur) / 8, even: (x) => Math.round((x * k) / 2) * 2 };
}
const muxer = (M, up) => new M.Output({ format: new M.Mp4OutputFormat({ fastStart: "fragmented", minimumFragmentDuration: 5, onMoof: up.onMoof }), target: new M.StreamTarget(up.stream) });
const short = () => new Error("Video çok kısa.");

async function convert(M, file, info, onProgress, soft = false) {
  const input = new M.Input({ formats: M.ALL_FORMATS, source: new M.BlobSource(file) }), how = soft ? { hardwareAcceleration: "prefer-software" } : {};
  try {
    const track = await settle(input.getPrimaryVideoTrack());
    if (!track || !(await track.canDecode())) throw new Undecoded("biçim");
    // info.from, info.to: dosyanın yalnızca bu aralığı alınır
    const zero = await input.getFirstTimestamp(), all = (await input.computeDuration()) - zero, ranged = info.to > 0, lo = ranged ? info.from : 0, first = zero + lo, dur = (ranged ? Math.min(info.to, all) : all) - lo;
    if (ranged && lo >= all) throw new Error("Aralık bu videonun dışında kalıyor.");
    if (dur < 0.5) throw short();
    const bytes = ranged ? (file.size * dur) / all : file.size;
    const s = await settle(new M.VideoSampleSink(track, how).getSample(first + Math.min(1, dur / 3))), thumb = s ? shrink(s, s.displayWidth, s.displayHeight, 360, 0.72).url() : "";
    s?.close();
    const w = await track.getDisplayWidth(), h = await track.getDisplayHeight(), { rate, size, even } = aim({ size: bytes }, dur, w, h);
    const redo = soft || ranged || (await track.getCodec()) !== "avc" || file.size > Math.max(46e6, size * 1.3) || Math.min(w, h) > 1080 || (await track.hasHighDynamicRange());
    return await keep({ clip: info.id, name: info.title + ".mp4", type: "video/mp4", size: redo ? size : file.size }, async (out, id) => {
      const up = relay(out);
      const conv = await settle(M.Conversion.init({ input, output: muxer(M, up), tracks: "primary", ...(ranged && { trim: { start: first, end: first + dur } }),
        video: redo ? { codec: "avc", width: even(w), height: even(h), fit: "fill", quality: new M.Quality({ bitrate: rate }), keyFrameInterval: 2, forceTranscode: true, ...how } : { codec: "avc" },
        audio: redo ? { codec: "aac", quality: new M.Quality({ bitrate: 128000 }) } : { codec: "aac" } }));
      if (!conv.isValid || conv.discardedTracks.some((d) => d.track.isVideoTrack())) throw new Undecoded("dönüştürme");
      conv.onProgress = onProgress;
      try { await settle(conv.execute()); } catch (e) { throw up.error() || e; }
      return { ...info, kind: "video", playback: `d-${id}#${await up.map(dur)}`, duration: Math.floor(dur * 100) / 100, thumb };
    });
  } finally { input.dispose(); }
}

// Son çare: videoyu tarayıcının oynatıcısında açar, her kareyi resim gibi alır. Yavaştır ama oynayan her video olur.
async function replay(M, file, info, onProgress) {
  const el = document.createElement("video"), src = URL.createObjectURL(file);
  const wait = (ev, go) => settle(new Promise((ok, no) => {
    const end = (f, x) => () => { clearTimeout(t); el.removeEventListener(ev, yes); el.removeEventListener("error", bad); f(x); };
    const yes = end(ok), bad = end(no, new Error(el.error?.message || "oynatıcı")), t = setTimeout(end(no, new Error("oynatıcı bekletti")), 15000);
    el.addEventListener(ev, yes); el.addEventListener("error", bad); go();
  }));
  try {
    el.muted = el.playsInline = true; el.preload = "auto";
    await wait("loadeddata", () => { el.src = src; el.load(); });
    const dur = el.duration, w = el.videoWidth, h = el.videoHeight, FPS = 30;
    if (!w || !Number.isFinite(dur) || dur > 300) throw new Undecoded("süre ya da görüntü");
    if (dur < 0.5) throw short();
    if (info.to > 0) throw new Undecoded("aralık"); // bu yol yalnızca bütün dosyayı alır
    const input = new M.Input({ formats: M.ALL_FORMATS, source: new M.BlobSource(file) }), voiced = await input.getPrimaryAudioTrack().catch(() => null); input.dispose();
    const sound = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(await file.arrayBuffer()).catch((e) => { if (voiced) throw new Undecoded(e.message); return null; });
    const { rate, size, even } = aim(file, dur, w, h), cv = document.createElement("canvas"), g = cv.getContext("2d", { alpha: false }), count = Math.max(1, Math.floor(dur * FPS));
    cv.width = even(w); cv.height = even(h);
    return await keep({ clip: info.id, name: info.title + ".mp4", type: "video/mp4", size }, async (out, id) => {
      const up = relay(out), output = muxer(M, up), pic = new M.CanvasSource(cv, { codec: "avc", quality: new M.Quality({ bitrate: rate }), keyFrameInterval: 2 }), voice = sound && new M.AudioBufferSource({ codec: "aac", quality: new M.Quality({ bitrate: 128000 }) });
      let thumb = "";
      try {
        output.addVideoTrack(pic, { frameRate: FPS }); if (voice) output.addAudioTrack(voice);
        await output.start();
        const spoken = voice?.add(sound).then(() => voice.close()); spoken?.catch(() => {});
        for (let n = 0; n < count; n++) {
          const at = Math.min(dur - 0.001, (n + 0.5) / FPS); if (Math.abs(el.currentTime - at) > 1e-4) await wait("seeked", () => { el.currentTime = at; });
          g.drawImage(el, 0, 0, cv.width, cv.height);
          if (!thumb && n / FPS >= Math.min(1, dur / 3)) thumb = shrink(cv, cv.width, cv.height, 360, 0.72).url();
          await pic.add(n / FPS, 1 / FPS); if (n % 10 === 0) onProgress(n / count);
        }
        pic.close(); await spoken; await output.finalize();
      } catch (e) { output.cancel().catch(() => {}); throw up.error() || (e instanceof Undecoded ? e : new Undecoded(e.message)); }
      const long = count / FPS;
      return { ...info, kind: "video", playback: `d-${id}#${await up.map(long)}`, duration: Math.floor(long * 100) / 100, thumb };
    });
  } finally { el.removeAttribute("src"); el.load(); URL.revokeObjectURL(src); }
}

/** Ses dosyasını (ya da bir videonun sesini) 48 kHz M4A yapıp yükler -> clips satırı */
export async function addSound(file, info, onProgress = () => {}) {
  if (!canMake()) throw new Error("Bu tarayıcı ses hazırlayamıyor. Güncel Chrome veya Safari ile dene.");
  const M = await import("mediabunny"), AAC = { codec: "aac", quality: new M.Quality({ bitrate: 160000 }) }, make = () => new M.Output({ format: new M.Mp4OutputFormat(), target: new M.BufferTarget() });
  if (!(await M.canEncodeAudio("aac"))) (await import("@mediabunny/aac-encoder")).registerAacEncoder();
  const input = new M.Input({ formats: M.ALL_FORMATS, source: new M.BlobSource(file) });
  let output = make(), none = false;
  try {
    const track = await input.getPrimaryAudioTrack(); none = !track;
    if (!track || !(await track.canDecode())) throw new Error("ses çözülemiyor");
    const conv = await M.Conversion.init({ input, output, tracks: "primary", video: { discard: true }, audio: { ...AAC, sampleRate: 48000, numberOfChannels: 2, forceTranscode: true } });
    if (!conv.isValid) throw new Error("ses dönüştürülemiyor");
    conv.onProgress = (p) => onProgress(p * 0.5); await conv.execute();
  } catch (e) { // tarayıcının kendi çözücüsüyle dene
    console.warn("ses başka yoldan açılıyor:", e.message);
    const sound = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(await file.arrayBuffer()).catch(() => { throw new Error(none ? `“${file.name}” içinde ses yok.` : `“${file.name}” bu cihazda açılamadı. MP3 olarak dene.`); });
    output = make(); const src = new M.AudioBufferSource(AAC); output.addAudioTrack(src);
    await output.start(); await src.add(sound); await output.finalize();
  } finally { input.dispose(); }
  const blob = new Blob([output.target.buffer], { type: "audio/mp4" }), made = new M.Input({ formats: M.ALL_FORMATS, source: new M.BlobSource(blob) });
  const duration = Math.floor((await made.computeDuration()) * 100) / 100; made.dispose();
  if (!(duration >= 0.1)) throw new Error("Ses çok kısa.");
  return keep({ clip: info.id, name: info.title + ".m4a", type: "audio/mp4", size: blob.size, onSent: (n) => onProgress(0.5 + (0.5 * n) / blob.size) }, async (out, id) => { await out.push(blob); return { ...info, kind: "audio", playback: "d-" + id, duration, thumb: "" }; });
}

export const isFilm = (file) => file.type.startsWith("video/") || /\.(mp4|mov|m4v|webm|mkv)$/i.test(file.name);
/** Hazırlar, yükler ve kaydeder. info: {id, title, creator, from, to} -> clips satırı */
export function addMedia(file, info, onProgress = () => {}) {
  if (isFilm(file)) return video(file, info, onProgress);
  if (file.type.startsWith("image/") || /\.(jpe?g|png|webp|gif|heic|avif)$/i.test(file.name)) return image(file, info);
  throw new Error("Yalnızca video veya görsel eklenebilir.");
}
