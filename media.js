// Kendi video ve görselini yüklemeden önce bu cihazda küçültür: görsel JPEG, video MP4 (H.264) olur.
import { canMake } from "./studio.js";

const LIMIT = 46e6, LONGEST = 300; // ortak alan dosya başına 50 MB

function shrink(src, w, h, longest, quality) {
  const k = Math.min(1, longest / Math.max(w, h)), c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
  const g = c.getContext("2d", { alpha: false });
  g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = "high";
  if (src.draw) src.draw(g, 0, 0, c.width, c.height); else g.drawImage(src, 0, 0, c.width, c.height);
  return { canvas: c, url: () => c.toDataURL("image/jpeg", quality), blob: () => new Promise((r) => c.toBlob(r, "image/jpeg", quality)) };
}

async function image(file) {
  let b;
  try { b = await createImageBitmap(file); } catch { throw new Error(`“${file.name}” açılamadı. JPG, PNG veya WebP olarak dene.`); }
  try {
    const blob = await shrink(b, b.width, b.height, 2160, 0.9).blob();
    return { kind: "image", blob, ext: "jpg", duration: 60, thumb: shrink(b, b.width, b.height, 360, 0.72).url() };
  } finally { b.close(); }
}

async function video(file, onProgress) {
  if (!canMake()) throw new Error("Bu tarayıcı video hazırlayamıyor. Güncel Chrome veya Safari ile dene.");
  const M = await import("mediabunny"), bad = () => new Error(`“${file.name}” bu cihazda açılamadı. MP4 olarak kaydedip dene ya da videoyu çektiğin telefondan ekle.`);
  const input = new M.Input({ formats: M.ALL_FORMATS, source: new M.BlobSource(file) });
  let made;
  try {
    const track = await input.getPrimaryVideoTrack().catch(() => null);
    if (!track || !(await track.canDecode())) throw bad();
    const dur = (await input.computeDuration()) - (await input.getFirstTimestamp());
    if (dur > LONGEST + 0.5) throw new Error("Video en çok 5 dakika olabilir. Önce telefonunda kısalt.");
    const w = await track.getDisplayWidth(), h = await track.getDisplayHeight(), rate = Math.min(6e6, (LIMIT * 8 * 0.92) / dur - 128000);
    const redo = (await track.getCodec()) !== "avc" || file.size > LIMIT || Math.min(w, h) > 1080 || (await track.hasHighDynamicRange());
    const k = Math.min(1, (rate > 3.5e6 ? 1080 : 720) / Math.min(w, h)), even = (x) => Math.round((x * k) / 2) * 2;
    if (!(await M.canEncodeAudio("aac"))) (await import("@mediabunny/aac-encoder")).registerAacEncoder();
    const output = new M.Output({ format: new M.Mp4OutputFormat(), target: new M.BufferTarget() });
    const conv = await M.Conversion.init({ input, output, tracks: "primary",
      video: redo ? { codec: "avc", width: even(w), height: even(h), fit: "fill", quality: new M.Quality({ bitrate: rate }), forceTranscode: true } : { codec: "avc" },
      audio: redo ? { codec: "aac", quality: new M.Quality({ bitrate: 128000 }) } : { codec: "aac" } });
    if (!conv.isValid || conv.discardedTracks.some((d) => d.track.isVideoTrack())) throw bad();
    conv.onProgress = (p) => onProgress(p);
    await conv.execute();
    made = new Blob([output.target.buffer], { type: "video/mp4" });
  } finally { input.dispose(); }
  if (made.size > 50e6) throw new Error("Video çok büyük. Biraz kısaltıp yeniden dene.");
  const again = new M.Input({ formats: M.ALL_FORMATS, source: new M.BlobSource(made) });
  try {
    const track = await again.getPrimaryVideoTrack(), first = await again.getFirstTimestamp(), duration = Math.floor(((await again.computeDuration()) - first) * 100) / 100;
    if (duration < 0.5) throw new Error("Video çok kısa.");
    const s = await new M.VideoSampleSink(track).getSample(first + Math.min(1, duration / 3));
    const thumb = s ? shrink(s, s.displayWidth, s.displayHeight, 360, 0.72).url() : "";
    s?.close();
    return { kind: "video", blob: made, ext: "mp4", duration, thumb };
  } finally { again.dispose(); }
}

/** -> {kind, blob, ext, duration, thumb} */
export function prepare(file, onProgress = () => {}) {
  if (file.type.startsWith("video/") || /\.(mp4|mov|m4v|webm|mkv)$/i.test(file.name)) return video(file, onProgress);
  if (file.type.startsWith("image/") || /\.(jpe?g|png|webp|gif|heic|avif)$/i.test(file.name)) return image(file);
  throw new Error("Yalnızca video veya görsel eklenebilir.");
}
