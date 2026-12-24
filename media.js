// Kendi video ve görselini bu cihazda küçültüp ortak alana yükler: görsel JPEG, video parçalı MP4 (H.264) olur.
// Video hazırlandıkça parça parça gider; böylece uzun video ne belleğe ne de dosya başına 50 MB sınırına takılır.
import { backend } from "./backend.js";
import { canMake } from "./studio.js";

export const ROOM = 1e9; // ücretsiz ortak alan
const FULL = "Ortak alan dolu. Eklediğin eski medyalardan silip yeniden dene.";
const mb = (n) => (n >= 1e9 ? (n / 1e9).toFixed(1).replace(".", ",") + " GB" : Math.max(1, Math.round(n / 1e6)) + " MB");

// clips.playback: "m-kimlik.jpg" tek dosya; "m-kimlik#6.02,5.9" ise 0.mp4 başlık, 1.mp4... bu sürelerdeki parçalar.
function layout(playback) {
  const [id, times] = playback.split("#");
  if (!times) return { files: [playback] };
  const durs = times.split(",").map(Number);
  return { files: [0, ...durs.map((_, k) => k + 1)].map((k) => `${id}/${k}.mp4`), durs };
}
/** -> {url} ya da {init, parts: [{url, at, dur}]} */
export async function openMedia(playback) {
  const { files, durs } = layout(playback), urls = await backend.mediaUrls(files);
  if (!durs) return { url: urls[0] };
  let at = 0;
  return { init: urls[0], parts: durs.map((dur, k) => { const p = { url: urls[k + 1], at, dur }; at += dur; return p; }) };
}
export const dropMedia = (playback) => backend.dropMedia(layout(playback).files);
export const asPlaylist = ({ init, parts }) => `#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-TARGETDURATION:${Math.ceil(Math.max(...parts.map((p) => p.dur)))}\n#EXT-X-PLAYLIST-TYPE:VOD\n#EXT-X-MAP:URI="${init}"\n${parts.map((p) => `#EXTINF:${p.dur},\n${p.url}`).join("\n")}\n#EXT-X-ENDLIST\n`;

function shrink(src, w, h, longest, quality) {
  const k = Math.min(1, longest / Math.max(w, h)), c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
  const g = c.getContext("2d", { alpha: false });
  g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = "high";
  if (src.draw) src.draw(g, 0, 0, c.width, c.height); else g.drawImage(src, 0, 0, c.width, c.height);
  return { url: () => c.toDataURL("image/jpeg", quality), blob: () => new Promise((r) => c.toBlob(r, "image/jpeg", quality)) };
}

async function image(file, id, room) {
  let b;
  try { b = await createImageBitmap(file); } catch { throw new Error(`“${file.name}” açılamadı. JPG, PNG veya WebP olarak dene.`); }
  try {
    const blob = await shrink(b, b.width, b.height, 2160, 0.9).blob(), playback = id + ".jpg";
    if (blob.size > room) throw new Error(FULL);
    await backend.putMedia(playback, blob);
    return { kind: "image", playback, bytes: blob.size, duration: 60, thumb: shrink(b, b.width, b.height, 360, 0.72).url() };
  } finally { b.close(); }
}

// Boş alana göre görüntü kalitesi: tek video, mecbur kalmadıkça kalan yerin yarısından fazlasını almaz.
function pickRate(dur, room) {
  const fits = (bytes) => (bytes * 8 * 0.94) / dur - 128000, wish = dur <= 180 ? 6e6 : dur <= 600 ? 4e6 : 2.5e6;
  const rate = Math.min(wish, Math.max(fits(room / 2), Math.min(1.2e6, fits(room))));
  if (rate < 7e5) throw new Error(`Bu video ortak alana sığmıyor: ${mb(room)} yer var, en az ${mb(((7e5 + 128000) * dur) / 8 / 0.94)} gerekiyor. Eski medyalardan sil ya da videoyu kısalt.`);
  return rate;
}

// Akan MP4'ü parça sınırlarından kesip yükler. Yükleme yavaşsa yazmayı, dolayısıyla kodlamayı bekletir.
function uploader(id) {
  let held = [], from = 0, end = 0, failed = null, bytes = 0;
  const marks = [], going = new Set(), sent = [];
  const put = (blob) => {
    const path = `${id}/${sent.length}.mp4`; sent.push(path); bytes += blob.size;
    const p = backend.putMedia(path, new Blob([blob], { type: "video/mp4" })).catch((e) => { failed ||= e; }).finally(() => going.delete(p));
    going.add(p);
  };
  const cut = (to) => { const all = new Blob(held); put(all.slice(0, to - from)); held = [all.slice(to - from)]; from = to; };
  const flush = () => { while (sent.length < marks.length && marks[sent.length].pos <= end) cut(marks[sent.length].pos); };
  return {
    onMoof: (_, pos, at) => marks.push({ pos, at }),
    stream: new WritableStream({ async write({ data, position }) {
      if (position !== end) throw new Error("Video parçalanamadı."); // parçalı MP4 hep sırayla yazılır
      held.push(data.slice()); end += data.length; flush();
      while (going.size > 3) await Promise.race(going);
      if (failed) throw failed;
    } }),
    async finish(total) {
      flush();
      // Sondaki mfra dizini tek başına kullanılan parçada yanlış yeri gösterir; yalnızca moof ve mdat kalsın.
      const last = new Uint8Array(await new Blob(held).arrayBuffer()), v = new DataView(last.buffer);
      let n = 0;
      while (n + 8 <= last.length && ["moof", "mdat"].includes(String.fromCharCode(...last.subarray(n + 4, n + 8)))) n += v.getUint32(n) === 1 ? Number(v.getBigUint64(n + 8)) : v.getUint32(n);
      put(new Blob([last.subarray(0, n)]));
      await Promise.all(going);
      if (failed) throw failed;
      return { bytes, playback: `${id}#${marks.map((m, k) => +Math.max(0.01, (marks[k + 1]?.at ?? total) - m.at).toFixed(3)).join(",")}` };
    },
    async undo() { await Promise.all(going); if (sent.length) await backend.dropMedia(sent).catch(() => {}); },
    error: () => failed,
  };
}

async function video(file, id, room, onProgress) {
  if (!canMake()) throw new Error("Bu tarayıcı video hazırlayamıyor. Güncel Chrome veya Safari ile dene.");
  const M = await import("mediabunny"), bad = () => new Error(`“${file.name}” bu cihazda açılamadı. MP4 olarak kaydedip dene ya da videoyu çektiğin telefondan ekle.`);
  const input = new M.Input({ formats: M.ALL_FORMATS, source: new M.BlobSource(file) }), up = uploader(id);
  const lock = await navigator.wakeLock?.request("screen").catch(() => null);
  try {
    const track = await input.getPrimaryVideoTrack().catch(() => null);
    if (!track || !(await track.canDecode())) throw bad();
    const first = await input.getFirstTimestamp(), dur = (await input.computeDuration()) - first;
    if (dur < 0.5) throw new Error("Video çok kısa.");
    const s = await new M.VideoSampleSink(track).getSample(first + Math.min(1, dur / 3)), thumb = s ? shrink(s, s.displayWidth, s.displayHeight, 360, 0.72).url() : "";
    s?.close();
    const w = await track.getDisplayWidth(), h = await track.getDisplayHeight(), most = pickRate(dur, room), k = Math.min(1, (most > 3.5e6 ? 1080 : 720) / Math.min(w, h));
    // Küçük ya da zaten sıkışık video gereksiz yere büyümesin.
    const rate = Math.min(most, Math.max(5e5, 6e6 * ((w * h * k * k) / (1920 * 1080)) ** 0.75), Math.max(5e5, ((file.size * 8) / dur) * 2)), size = ((rate + 128000) * dur) / 8;
    const redo = (await track.getCodec()) !== "avc" || file.size > Math.min(room, Math.max(46e6, size * 1.3)) || Math.min(w, h) > 1080 || (await track.hasHighDynamicRange());
    const even = (x) => Math.round((x * k) / 2) * 2;
    if (!(await M.canEncodeAudio("aac"))) (await import("@mediabunny/aac-encoder")).registerAacEncoder();
    const output = new M.Output({ format: new M.Mp4OutputFormat({ fastStart: "fragmented", minimumFragmentDuration: 5, onMoof: up.onMoof }), target: new M.StreamTarget(up.stream) });
    const conv = await M.Conversion.init({ input, output, tracks: "primary",
      video: redo ? { codec: "avc", width: even(w), height: even(h), fit: "fill", quality: new M.Quality({ bitrate: rate }), keyFrameInterval: 2, forceTranscode: true } : { codec: "avc" },
      audio: redo ? { codec: "aac", quality: new M.Quality({ bitrate: 128000 }) } : { codec: "aac" } });
    if (!conv.isValid || conv.discardedTracks.some((d) => d.track.isVideoTrack())) throw bad();
    conv.onProgress = onProgress;
    await conv.execute();
    return { kind: "video", ...(await up.finish(dur)), duration: Math.floor(dur * 100) / 100, thumb };
  } catch (e) { await up.undo(); throw up.error() || e; } finally { input.dispose(); lock?.release?.().catch(() => {}); }
}

/** Hazırlar ve yükler. room: ortak alandaki boş yer (bayt) -> {kind, playback, bytes, duration, thumb} */
export function addMedia(file, id, room, onProgress = () => {}) {
  if (file.type.startsWith("video/") || /\.(mp4|mov|m4v|webm|mkv)$/i.test(file.name)) return video(file, id, room, onProgress);
  if (file.type.startsWith("image/") || /\.(jpe?g|png|webp|gif|heic|avif)$/i.test(file.name)) return image(file, id, room);
  throw new Error("Yalnızca video veya görsel eklenebilir.");
}
