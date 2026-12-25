// Klipleri bu cihazda keser, sesini ayarlar ve tek MP4'te birleştirir (WebCodecs).
// Klip görüntüsü doğrudan Kick'ten okunur; hazırlanan video önce bu cihazda durur.

import { drawCard, fontReady } from "./cards.js";
import { drawJoin, joinTimes } from "./gecis.js";

const RATE = 48000;
export const ZOOM = 0.12; // görselin ekranda kaldığı sürede büyüme payı
export class Cancelled extends Error {}

export const QUALITIES = {
  hizli: { name: "Hızlı", hint: "720p, telefon için", short: 720, fps: 30, bitrate: 4e6 },
  iyi: { name: "İyi", hint: "1080p", short: 1080, fps: 30, bitrate: 8e6 },
  akici: { name: "Akıcı", hint: "1080p, 60 kare", short: 1080, fps: 60, bitrate: 12e6 },
};

export const canMake = () => "VideoEncoder" in window && "AudioEncoder" in window && "VideoDecoder" in window;

async function grab(url, opt = {}) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, opt);
      if (r.ok) return r;
      if (r.status === 404 || r.status === 403) throw Object.assign(new Error("Projedeki bir klip ya da medya artık yok. Onu çıkarıp yeniden dene."), { final: true });
      throw new Error("Klip indirilemedi.");
    } catch (e) {
      if (opt.signal?.aborted) throw new Cancelled();
      if (e.final || i >= 3) throw e.final ? e : new Error("Klip indirilemedi. İnternet bağlantını kontrol et.");
      await new Promise((r) => setTimeout(r, 600 * 2 ** i));
    }
  }
}

export function parsePlaylist(text, base) {
  const segs = [];
  let dur = 0, range = null, at = 0;
  const ends = {};
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith("#EXTINF:")) dur = parseFloat(line.slice(8));
    else if (line.startsWith("#EXT-X-BYTERANGE:")) range = line.slice(17).split("@").map(Number);
    else if (line && !line.startsWith("#")) {
      const url = new URL(line, base).href;
      const s = { url, at, dur };
      if (range) { s.from = range[1] ?? ends[url] ?? 0; s.to = ends[url] = s.from + range[0]; }
      segs.push(s);
      at += dur; range = null;
    }
  }
  return segs;
}

async function playlist(url, short, signal) {
  const text = await (await grab(url, { signal })).text();
  const lines = text.split(/\r?\n/), variants = [];
  lines.forEach((l, i) => {
    if (!l.startsWith("#EXT-X-STREAM-INF:")) return;
    const res = l.match(/RESOLUTION=(\d+)x(\d+)/), next = lines.slice(i + 1).find((x) => x && !x.startsWith("#"));
    if (next) variants.push({ url: new URL(next, url).href, size: res ? Math.min(+res[1], +res[2]) : 0, bw: +(l.match(/BANDWIDTH=(\d+)/)?.[1] || 0) });
  });
  if (!variants.length) return parsePlaylist(text, url);
  variants.sort((a, b) => a.bw - b.bw);
  const pick = variants.find((v) => v.size >= short) || variants.at(-1);
  return parsePlaylist(await (await grab(pick.url, { signal })).text(), pick.url);
}

// Yalnızca kesilen aralığa denk gelen parçaları indirir (telefon kotasını korur).
async function download(clip, start, end, short, signal) {
  if (clip.parts) { // kendi videon: başlık + yalnızca gereken parçalar; zaman damgaları videonun başına göredir
    const need = clip.parts.filter((p) => p.at + p.dur > start - 0.1 && p.at < end + 0.1), blobs = [];
    for (const p of [clip.init, { url: need[0].url, from: need[0].from, to: need.at(-1).to }]) blobs.push(await (await grab(p.url, { signal, headers: { ...(await clip.auth()), Range: `bytes=${p.from}-${p.to - 1}` } })).blob());
    return { blob: new Blob(blobs), base: 0 };
  }
  if (clip.kind === "image") return { picture: await createImageBitmap(await (await grab(clip.url, { signal })).blob()) };
  const all = await playlist(clip.playback, short, signal);
  const need = all.filter((s) => s.at + s.dur > start - 0.1 && s.at < end + 0.1);
  if (!need.length) throw new Error(`“${clip.title}” klibinde seçilen aralık boş.`);
  const jobs = [];
  for (const s of need) {
    const last = jobs.at(-1);
    if (last && s.from !== undefined && last.url === s.url && last.to === s.from) last.to = s.to;
    else jobs.push({ ...s });
  }
  const parts = [];
  for (const j of jobs) {
    const r = await grab(j.url, { signal, headers: j.from === undefined ? {} : { Range: `bytes=${j.from}-${j.to - 1}` } });
    let b = await r.blob();
    if (j.from !== undefined && r.status === 200) b = b.slice(j.from, j.to); // sunucu aralığı yok saydıysa
    parts.push(b);
  }
  return { blob: new Blob(parts), at: need[0].at };
}

// Konuşmanın sesini klipler arasında yakın seviyeye getiren kazanç.
export function levelGain(channels) {
  const win = RATE * 0.4;
  let sum = 0, n = 0;
  for (let i = 0; i + win <= channels[0].length; i += win) {
    let e = 0;
    for (const c of channels) for (let k = i; k < i + win; k += 4) e += c[k] * c[k];
    e /= (win / 4) * channels.length;
    if (e > 1e-5) { sum += e; n++; }
  }
  if (!n) return 1;
  return Math.min(4, Math.max(0.2, 0.13 / Math.sqrt(sum / n)));
}

const soft = (x) => { const a = Math.abs(x); return a <= 0.85 ? x : Math.sign(x) * (0.85 + 0.13 * Math.tanh((a - 0.85) / 0.13)); };

async function clipAudio(M, input, base, it, frames, opt) {
  const track = await input.getPrimaryAudioTrack();
  const ctx = new OfflineAudioContext(2, frames, RATE);
  if (track) {
    for await (const { buffer, timestamp } of new M.AudioBufferSink(track).buffers(base + it.start_s, base + it.end_s)) {
      const node = ctx.createBufferSource(), when = timestamp - base - it.start_s;
      node.buffer = buffer;
      node.connect(ctx.destination);
      if (when >= 0) node.start(when); else if (-when < buffer.duration) node.start(0, -when);
    }
  }
  const out = await ctx.startRendering();
  const ch = [out.getChannelData(0), out.getChannelData(1)];
  const gain = it.volume * (opt.level ? levelGain(ch) : 1);
  const [head, tail] = opt.edges.map((s) => Math.min(s * RATE, frames / 4)); // geçiş yokken de kesimde çıt sesi olmasın
  for (const c of ch) for (let i = 0; i < c.length; i++) c[i] = soft(c[i] * gain * Math.min(1, i / head, (c.length - 1 - i) / tail));
  return out;
}

// Eklenen sesler: parçanın videodaki yerine denk gelen bölümü sesinin üstüne katar. Dosyalar hep 48 kHz saklanır (media.js).
async function mixer(M, sounds, signal) {
  const sinks = new Map(), inputs = [];
  for (const { clip } of sounds) if (!sinks.has(clip.id)) {
    const input = new M.Input({ formats: M.ALL_FORMATS, source: new M.BlobSource(await (await grab(clip.url, { signal })).blob()) }); inputs.push(input);
    sinks.set(clip.id, new M.AudioBufferSink(await input.getPrimaryAudioTrack()));
  }
  return {
    async add(out, from) {
      const ch = [out.getChannelData(0), out.getChannelData(1)]; let hit = false;
      for (const s of sounds) {
        const long = s.end - s.start, a = Math.max(from, s.at), b = Math.min(from + out.length / RATE, s.at + long);
        if (b - a < 1 / RATE) continue;
        hit = true;
        for await (const { buffer, timestamp } of sinks.get(s.clip.id).buffers(s.start + a - s.at, s.start + b - s.at)) {
          const off = Math.round((timestamp - s.start + s.at - from) * RATE), lo = Math.max(0, Math.round((a - from) * RATE) - off), hi = Math.min(buffer.length, out.length - off, Math.round((b - from) * RATE) - off);
          ch.forEach((c, n) => {
            const d = buffer.getChannelData(Math.min(n, buffer.numberOfChannels - 1));
            for (let k = lo; k < hi; k++) { const pos = (off + k) / RATE + from - s.at; c[off + k] += d[k] * s.volume * Math.max(0, Math.min(1, pos / 0.01, (long - pos) / s.tail)); }
          });
        }
      }
      if (hit) for (const c of ch) for (let i = 0; i < c.length; i++) c[i] = soft(c[i]);
      return out;
    },
    close: () => inputs.forEach((i) => i.dispose()),
  };
}

async function openTarget(M, name) {
  // Uzun videolar belleğe sığmayabilir; tarayıcı izin veriyorsa doğrudan diske yaz.
  try {
    const dir = await navigator.storage.getDirectory();
    const handle = await dir.getFileHandle(name, { create: true });
    const stream = await handle.createWritable();
    return { target: new M.StreamTarget(stream, { chunked: true, chunkSize: 4 * 2 ** 20 }), file: () => handle.getFile(), drop: () => dir.removeEntry(name).catch(() => {}) };
  } catch {
    const target = new M.BufferTarget();
    return { target, file: async () => new Blob([target.buffer], { type: "video/mp4" }), drop: async () => {} };
  }
}

/** items: [{clip, start_s, end_s, volume, card, zoom, join: parçaya girerkenki geçiş}], sounds: [{clip, at, start, end, volume, tail}] -> {file, duration, chapters} */
export async function makeVideo({ name, items, sounds = [], format, fade, level, quality, onProgress = () => {}, signal }) {
  if (!canMake()) throw new Error("Bu tarayıcı video hazırlayamıyor. Güncel Chrome veya Safari ile dene.");
  const M = await import("mediabunny");
  await fontReady();
  const { short, fps, bitrate } = QUALITIES[quality], tall = format === "9:16", long = Math.round((short * 16) / 9);
  const W = tall ? short : long, H = tall ? long : short;
  if (!(await M.canEncodeAudio("aac"))) (await import("@mediabunny/aac-encoder")).registerAacEncoder();

  // Geçiş varsa kare önce page'e çizilir, geçişle birlikte canvas'a aktarılır; held önceki klibin son karesidir.
  const joined = items.some((i, k) => k && i.join), canvas = new OffscreenCanvas(W, H), page = joined ? new OffscreenCanvas(W, H) : canvas, held = joined ? new OffscreenCanvas(W, H) : null;
  const g = page.getContext("2d", { alpha: false }), o = joined ? canvas.getContext("2d", { alpha: false }) : g;
  // Kareyi doldurmayan görüntüde arka plan: küçük bir kopyayı bulanıklaştırıp büyüt (süzgeç yoksa daha da küçülterek yumuşat).
  const soften = "filter" in g, bs = soften ? 135 : 18, bl = soften ? 240 : 32, bw = tall ? bs : bl, bh = tall ? bl : bs;
  const tiny = new OffscreenCanvas(bw, bh), tg = tiny.getContext("2d", { alpha: false });
  if (soften) tg.filter = "blur(7px)";
  const total = items.reduce((s, i) => s + i.end_s - i.start_s, 0);
  const dest = await openTarget(M, name);
  const output = new M.Output({ format: new M.Mp4OutputFormat(dest.target instanceof M.BufferTarget ? {} : { fastStart: false }), target: dest.target });
  const video = new M.CanvasSource(canvas, { codec: "avc", quality: new M.Quality({ bitrate }), keyFrameInterval: 2 });
  const audio = new M.AudioBufferSource({ codec: "aac", quality: new M.Quality({ bitrate: 192000 }) });
  output.addVideoTrack(video, { frameRate: fps });
  output.addAudioTrack(audio);
  const stop = () => { if (signal?.aborted) throw new Cancelled(); };
  const chapters = [], lock = await navigator.wakeLock?.request("screen").catch(() => null);
  let done = 0, frame = 0, mix = null;

  const load = (it) => { const p = it && download(it.clip, it.start_s, it.end_s, short, signal); p?.catch(() => {}); return p; };
  try {
    mix = await mixer(M, sounds, signal);
    await output.start();
    let next = load(items[0]);
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      onProgress({ part: done / total, step: `${i + 1}/${items.length} parça` });
      const { blob, at, picture, base: zero } = await next;
      next = load(items[i + 1]); // sıradakini şimdiden indir
      stop();
      const count = Math.max(1, Math.round((it.end_s - it.start_s) * fps)), sound = Math.round((count / fps) * RATE);
      const long = (x) => x.end_s - x.start_s, after = items[i + 1], come = i && it.join, go = after?.join, side = come ? joinTimes(come, long(items[i - 1]), long(it)).in : 0, exit = go ? joinTimes(go, long(it), long(after)).out : 0;
      let n = 0;
      g.globalAlpha = 1; g.fillStyle = "#000"; g.fillRect(0, 0, W, H);
      // put: görüntüyü verilen tuvale çizer; sw, sh: görüntünün boyu
      const paint = (sw, sh, put, grow = 1) => {
        const k = Math.min(W / sw, H / sh) * grow, w = sw * k, h = sh * k;
        if (w < W - 2 || h < H - 2) { // boşlukları görüntünün bulanık haliyle doldur
          const c = Math.max(bw / sw, bh / sh) * 1.15; // kenarda blur boşluğu kalmasın
          put(tg, (bw - sw * c) / 2, (bh - sh * c) / 2, sw * c, sh * c);
          g.imageSmoothingQuality = "high";
          g.drawImage(tiny, 0, 0, W, H);
          g.fillStyle = "rgba(0,0,0,.35)"; g.fillRect(0, 0, W, H);
        }
        put(g, (W - w) / 2, (H - h) / 2, w, h);
        if (it.card) drawCard(g, W, H, it.card, n / fps, count / fps);
        if (fade) {
          const dark = 1 - Math.min(1, come ? 1 : (n + 1) / (0.25 * fps), go ? 1 : (count - n) / (0.25 * fps));
          if (dark > 0) { g.fillStyle = `rgba(0,0,0,${dark})`; g.fillRect(0, 0, W, H); }
        }
      };
      const push = async () => {
        if (joined) {
          const t = (n + 0.5) / fps, end = count / fps;
          if (t < side) drawJoin(o, W, H, come.k, false, t / side, page, held);
          else if (t > end - exit) drawJoin(o, W, H, go.k, true, (t - end + exit) / exit, page, page);
          else o.drawImage(page, 0, 0);
          if (go && n === count - 1) held.getContext("2d").drawImage(page, 0, 0);
        }
        await video.add(frame / fps, 1 / fps);
        frame++; n++;
        if (n % 15 === 0) onProgress({ part: (done + n / fps) / total, step: `${i + 1}/${items.length} parça` });
      };
      if (picture) {
        await audio.add(await mix.add(new AudioBuffer({ length: sound, numberOfChannels: 2, sampleRate: RATE }), frame / fps));
        while (n < count) {
          stop();
          paint(picture.width, picture.height, (c, ...box) => c.drawImage(picture, ...box), it.zoom ? 1 + ZOOM * (n / count) : 1);
          await push();
        }
        picture.close();
      } else {
        const input = new M.Input({ formats: M.ALL_FORMATS, source: new M.BlobSource(blob) });
        try {
          const track = await input.getPrimaryVideoTrack();
          if (!track) throw new Error(`“${it.clip.title}” klibinde görüntü yok.`);
          const base = zero ?? (await input.getFirstTimestamp()) - at; // klibin 0. saniyesinin akıştaki yeri
          await audio.add(await mix.add(await clipAudio(M, input, base, it, sound, { level, edges: [come, go].map((j) => (j ? 0.1 : fade ? 0.25 : 0.008)) }), frame / fps));
          const times = function* () { for (let q = n; q < count; q++) yield base + it.start_s + (q + 0.5) / fps; };
          for (const how of [{}, { hardwareAcceleration: "prefer-software" }]) try { // cihazın çözücüsü takılırsa kaldığı kareden yazılımla sürer
            for await (const s of new M.VideoSampleSink(track, how).samplesAtTimestamps(times())) {
              if (signal?.aborted) { s?.close(); throw new Cancelled(); }
              if (s) { paint(s.displayWidth, s.displayHeight, (c, ...box) => s.draw(c, ...box)); s.close(); }
              await push();
            }
            break;
          } catch (e) { if (signal?.aborted || how.hardwareAcceleration) throw e; console.warn("görüntü yeniden deneniyor:", e.message); }
        } finally { input.dispose(); }
      }
      chapters.push({ at: (frame - n) / fps, clip: it.clip });
      done += it.end_s - it.start_s;
    }
    onProgress({ part: 0.995, step: "Dosya tamamlanıyor" });
    await output.finalize();
    return { file: await dest.file(), duration: frame / fps, chapters };
  } catch (e) {
    await output.cancel().catch(() => {});
    await dest.drop();
    throw signal?.aborted ? new Cancelled() : e;
  } finally { mix?.close(); lock?.release?.().catch(() => {}); }
}

/** Drive'daki hazır videoyu bu cihaza indirir. */
export async function fetchVideo(name, url, headers, size, onProgress, signal) {
  const r = await fetch(url, { headers, signal });
  if (!r.ok) throw new Error(r.status === 404 ? "Bu video artık Drive'da yok." : "Video Drive'dan alınamadı. Biraz sonra yeniden dene.");
  let got = 0, handle, out;
  const count = new TransformStream({ transform(x, c) { got += x.length; onProgress(Math.min(1, got / size)); c.enqueue(x); } });
  try { handle = await (await navigator.storage.getDirectory()).getFileHandle(name, { create: true }); out = await handle.createWritable(); } catch { out = null; } // yazılamıyorsa bellekte tut
  const body = r.body.pipeThrough(count);
  if (!out) return new Blob([await new Response(body).arrayBuffer()], { type: "video/mp4" });
  await body.pipeTo(out);
  return handle.getFile();
}

export async function savedVideo(name) {
  try {
    const f = await (await (await navigator.storage.getDirectory()).getFileHandle(name)).getFile();
    return f.size ? f : null;
  } catch { return null; }
}

export async function dropOldVideos(days = 3) {
  try {
    const dir = await navigator.storage.getDirectory();
    for await (const [name, h] of dir.entries()) {
      if (h.kind === "file" && name.endsWith(".mp4") && (await h.getFile()).lastModified < Date.now() - days * 86400000) await dir.removeEntry(name);
    }
  } catch { /* desteklenmiyor */ }
}
