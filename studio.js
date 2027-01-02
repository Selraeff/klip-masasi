// Klipleri bu cihazda keser, sesini ayarlar ve tek MP4'te birleştirir (WebCodecs).
// Klip görüntüsü doğrudan Kick'ten okunur; hazırlanan video önce bu cihazda durur.

import { awake, covers, flipped, frameSize, painter, placed, span, srcAt, stretch } from "./arac.js";
import { active, drawLayer, fontFor, room, squeezed } from "./katman.js";
import { drawCard, fontReady } from "./cards.js";
import { drawJoin, joinTimes } from "./gecis.js";
import { dropOldParts, parts } from "./parca.js";
import { cutOf, inside } from "./yayin.js";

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
      if (e.final || i >= 6) throw e.final ? e : new Error("Klip indirilemedi. İnternet bağlantını kontrol et.");
      await new Promise((r) => setTimeout(r, Math.min(8000, 600 * 2 ** i)));
      while (!navigator.onLine && !opt.signal?.aborted) { i = 0; await new Promise((r) => setTimeout(r, 1000)); } // internet gelince sürer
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

// Yayından alınan bölümde yalnızca o aralığın parçaları; süreler bölümün başından sayılır.
const only = (segs, url) => { const k = cutOf(url); return k ? segs.filter((s) => inside(s.at, s.dur, k)).map((s) => ({ ...s, at: s.at - k.from })) : segs; };
async function playlist(url, short, signal) {
  const text = await (await grab(url, { signal })).text();
  const lines = text.split(/\r?\n/), variants = [];
  lines.forEach((l, i) => {
    if (!l.startsWith("#EXT-X-STREAM-INF:")) return;
    const res = l.match(/RESOLUTION=(\d+)x(\d+)/), next = lines.slice(i + 1).find((x) => x && !x.startsWith("#"));
    if (next) variants.push({ url: new URL(next, url).href, size: res ? Math.min(+res[1], +res[2]) : 0, bw: +(l.match(/BANDWIDTH=(\d+)/)?.[1] || 0) });
  });
  if (!variants.length) return only(parsePlaylist(text, url), url);
  variants.sort((a, b) => a.bw - b.bw);
  const q = short > 160 && cutOf(url)?.q, pick = (q && variants.filter((v) => v.size && v.size <= q).at(-1)) || variants.find((v) => v.size >= short) || variants.at(-1); // kesitte kalite elle seçildiyse ona uyulur; yalnızca ses gerekiyorsa (160) en küçüğü yeter
  return only(parsePlaylist(await (await grab(pick.url, { signal })).text(), pick.url), url);
}

// Yalnızca kesilen aralığa denk gelen parçaları indirir (telefon kotasını korur).
async function download(clip, start, end, short, signal, tick) {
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
    parts.push(b); tick?.();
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

const copy4 = (from, to) => to.getContext("2d").drawImage(from, 0, 0);
const soft = (x) => { const a = Math.abs(x); return a <= 0.85 ? x : Math.sign(x) * (0.85 + 0.13 * Math.tanh((a - 0.85) / 0.13)); };

/** Sesin from-to aralığını çözüp ctx'e dizer. Paketler yirmişer saniyelik bloklarda toplanır: her paket ayrı kaynak olunca süre, uzunluğun karesiyle büyüyordu (13 dakikalık klip saatlerce sürüyordu). */
async function pour(M, track, from, to, ctx, { tick, signal } = {}) {
  let b = null;
  const flush = () => {
    if (!b) return;
    const buffer = new AudioBuffer({ length: b.n, numberOfChannels: b.ch.length, sampleRate: b.rate }), node = ctx.createBufferSource(), when = b.at - from;
    b.ch.forEach((c, k) => buffer.copyToChannel(c.subarray(0, b.n), k)); b = null;
    node.buffer = buffer; node.connect(ctx.destination);
    if (when >= 0) node.start(when); else if (-when < buffer.duration) node.start(0, -when);
  };
  for await (const { buffer, timestamp } of new M.AudioBufferSink(track).buffers(from, to)) {
    if (signal?.aborted) throw new Cancelled();
    const rate = buffer.sampleRate, n = buffer.numberOfChannels, end = b && b.at + b.n / b.rate, near = b && b.rate === rate && b.ch.length === n && Math.abs(timestamp - end) < 0.005; // akışta boşluk varsa yeni blok kendi yerinden başlar
    if (!near || b.n + buffer.length > b.ch[0].length) { flush(); b = { at: near ? end : timestamp, rate, n: 0, ch: Array.from({ length: n }, () => new Float32Array(Math.max(20 * rate, buffer.length))) }; }
    b.ch.forEach((c, k) => buffer.copyFromChannel(c.subarray(b.n, b.n + buffer.length), k)); b.n += buffer.length; tick?.();
  }
  flush();
}

async function clipAudio(M, input, base, it, frames, opt) {
  const track = await input.getPrimaryAudioTrack();
  const { sp = 1, rv } = it.fx || {}, raw = sp === 1 ? frames : Math.max(1, Math.round((it.end_s - it.start_s) * RATE)), ctx = new OfflineAudioContext(2, raw, RATE);
  if (track) await pour(M, track, base + it.start_s, base + it.end_s, ctx, opt);
  let out = await ctx.startRendering(), ch = [out.getChannelData(0), out.getChannelData(1)];
  if (rv) ch.forEach((c) => c.reverse());
  if (sp !== 1) { const made = stretch(ch, frames, sp); out = new AudioBuffer({ length: frames, numberOfChannels: 2, sampleRate: RATE }); ch = made.map((c, k) => { out.copyToChannel(c, k); return out.getChannelData(k); }); }
  const even = opt.level ? (opt.even ? (opt.even.v ??= levelGain(ch)) : levelGain(ch)) : 1, gain = it.volume * even; // even: parça parça alınan sesin seviyesi hep aynı kalsın
  const [head, tail] = opt.edges.map((s) => Math.min(s * RATE, frames / 2)); // geçiş yokken de kesimde çıt sesi olmasın
  for (const c of ch) for (let i = 0; i < c.length; i++) c[i] = soft(c[i] * gain * Math.min(1, i / head, (c.length - 1 - i) / tail));
  return out;
}

/** Klibin sesini yazıya dökmek için 16 kHz tek kanal verir; sesi yoksa null. */
export async function voice(clip, start, end, signal) {
  const M = await import("mediabunny"), got = await download(clip, start, end, 160, signal), input = new M.Input({ formats: M.ALL_FORMATS, source: new M.BlobSource(got.blob) });
  try {
    const track = await input.getPrimaryAudioTrack(); if (!track) return null;
    const base = got.base ?? (await input.getFirstTimestamp()) - got.at, ctx = new OfflineAudioContext(1, Math.max(1, Math.round((end - start) * 16000)), 16000);
    await pour(M, track, base + start, base + end, ctx, { signal });
    return (await ctx.startRendering()).getChannelData(0);
  } finally { input.dispose(); }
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

// Bindirilen klip: kareleri sırayla, sesi istenen aralık kadar verir.
async function film(M, l, short, fps, signal) {
  const got = await download(l.clip, l.start, Math.min(l.clip.duration, l.start + l.len * (l.look.sp || 1)), short, signal), sp = l.look.sp || 1;
  if (got.picture) { const p = got.picture; return { frame: async () => ({ w: p.width, h: p.height, draw: (g, ...b) => g.drawImage(p, ...b), close() {} }), even: { v: 1 }, sound: async () => null, close: () => p.close() }; }
  const input = new M.Input({ formats: M.ALL_FORMATS, source: new M.BlobSource(got.blob) }), track = await input.getPrimaryVideoTrack(), base = got.base ?? (await input.getFirstTimestamp()) - got.at, tone = painter(l.look, 2, 2) && new Map(), even = {};
  let it = null, soft = false;
  const begin = (from) => { it = new M.VideoSampleSink(track, soft ? { hardwareAcceleration: "prefer-software" } : {}).samplesAtTimestamps((function* () { for (let q = from; (q + 0.5) / fps < l.at + l.len; q++) yield base + l.start + ((q + 0.5) / fps - l.at) * sp; })()); };
  const tinted = (s) => (g, x, y, w, h) => { // rengi değişen bindirme önce kendi tuvalinde boyanır
    const cw = Math.max(2, Math.min(s.displayWidth, Math.round(w))), ch = Math.max(2, Math.round((cw * h) / w)), key = cw + "x" + ch; if (!tone.has(key)) { tone.clear(); const cv = new OffscreenCanvas(cw, ch); tone.set(key, { cv, c: cv.getContext("2d"), paint: painter(l.look, cw, ch) }); }
    const t = tone.get(key); s.draw(t.c, 0, 0, cw, ch); t.paint(t.c, t.cv); g.drawImage(t.cv, x, y, w, h);
  };
  return {
    even,
    async frame(f) {
      if (!track) return null; if (!it) begin(f);
      let r; try { r = await it.next(); } catch (e) { if (soft || signal?.aborted) throw e; soft = true; begin(f); r = await it.next(); }
      const s = r.value; return s ? { w: s.displayWidth, h: s.displayHeight, draw: tone ? tinted(s) : (g, ...b) => s.draw(g, ...b), close: () => s.close() } : null;
    },
    async sound(a, b, level) { const n = Math.round((b - a) * RATE); return n > 480 && l.volume > 0 ? clipAudio(M, input, base, { start_s: l.start + (a - l.at) * sp, end_s: l.start + (b - l.at) * sp, fx: { sp }, volume: l.volume }, n, { level, even, edges: [a > l.at + 0.01 ? 0.002 : Math.max(0.01, l.look.fi || 0), b < l.at + l.len - 0.01 ? 0.002 : Math.max(0.05, l.look.fo || 0)] }) : null; },
    close: () => { it?.return?.(); input.dispose(); },
  };
}

async function openTarget(M, name) {
  // Uzun videolar belleğe sığmayabilir; tarayıcı izin veriyorsa doğrudan diske yaz.
  try {
    const dir = await navigator.storage.getDirectory();
    const handle = await dir.getFileHandle(name, { create: true });
    const stream = await handle.createWritable();
    return { disk: true, target: new M.StreamTarget(stream, { chunked: true, chunkSize: 4 * 2 ** 20 }), file: () => handle.getFile(), drop: () => dir.removeEntry(name).catch(() => {}) };
  } catch {
    const target = new M.BufferTarget();
    return { target, file: async () => new Blob([target.buffer], { type: "video/mp4" }), drop: async () => {} };
  }
}

const flat = (d) => (d ? new Uint8Array(d.buffer || d, d.byteOffset || 0, d.byteLength).slice() : null);
const mark = (d) => { let h = 7; for (const x of d || []) h = (Math.imul(h, 31) + x) | 0; return (h >>> 0).toString(36); };
// Bölümler farklı ayarlı kodlayıcılardan çıktıysa ayarlar (SPS, PPS) her anahtar karenin içine de yazılır; dosyanın başlığında yalnızca ilk bölümünkiler durur.
function withSets(desc, data) {
  const w = (desc[4] & 3) + 1, out = []; let k = 5;
  for (const mask of [31, 255]) for (let n = desc[k++] & mask; n > 0; n--) { const len = desc[k] * 256 + desc[k + 1]; for (let q = w - 1; q >= 0; q--) out.push(Math.floor(len / 256 ** q) & 255); out.push(...desc.subarray(k + 2, k + 2 + len)); k += 2 + len; }
  const all = new Uint8Array(out.length + data.length); all.set(out); all.set(data, out.length); return all;
}

// Kodlanmış kareleri toplar; her 4 saniyede bir, anahtar kareye gelince bölümü depoya yazar.
function recorder(store, fps, from) {
  let list = [], data = [], conf = null, start = from, last = from, saving = Promise.resolve();
  const flush = () => {
    if (!list.length) return;
    const to = last + 1, v = { conf, list, data: new Uint8Array(data.reduce((n, d) => n + d.length, 0)) }, a = start; let at = 0; for (const d of data) { v.data.set(d, at); at += d.length; }
    list = []; data = []; start = to; saving = saving.then(() => store.film(a, to, mark(v.conf?.description), v));
  };
  return {
    take(p, meta) {
      const f = Math.round(p.timestamp * fps), c = meta?.decoderConfig;
      if (p.type === "key" && f - start >= 4 * fps) flush();
      if (c) { const q = c.colorSpace; conf = { codec: c.codec, codedWidth: c.codedWidth, codedHeight: c.codedHeight, description: flat(c.description), colorSpace: q ? { primaries: q.primaries, transfer: q.transfer, matrix: q.matrix, fullRange: q.fullRange } : null }; }
      list.push([p.type === "key" ? 1 : 0, f, p.data.length]); data.push(p.data); last = Math.max(last, f);
    },
    wait: () => saving, flush,
  };
}

// Biten bölümleri tek dosyada birleştirir. Ses burada baştan sona tek seferde kodlanır; bölüm yerlerinde çıt duyulmaz.
async function assemble(M, store, name, { fps, all, starts, ends, onPart, stop }) {
  const dest = await openTarget(M, name), output = new M.Output({ format: new M.Mp4OutputFormat(dest.disk ? { fastStart: false } : {}), target: dest.target });
  const video = new M.EncodedVideoPacketSource("avc"), audio = new M.AudioBufferSource({ codec: "aac", quality: new M.Quality({ bitrate: 192000 }) });
  output.addVideoTrack(video, { frameRate: fps }); output.addAudioTrack(audio);
  try {
    await output.start(); let head = null, i = 0; const list4 = await store.chain(ends), mixed = list4.some((p) => p.sig !== list4[0].sig);
    for (const p of list4) {
      stop();
      for (; i < starts.length && starts[i] < p.to; i++) { const ch = await store.heard(i), b = new AudioBuffer({ length: ch[0].length, numberOfChannels: 2, sampleRate: RATE }); ch.forEach((c, n) => { const d = b.getChannelData(n); for (let k = 0; k < c.length; k++) d[k] = c[k] / 32767; }); await audio.add(b); }
      const { conf, list, data } = await store.get(p.k); let at = 0;
      for (const [key, f, size] of list) {
        let d = data.subarray(at, at + size); at += size; if (mixed && key && conf.description) d = withSets(conf.description, d);
        await video.add(new M.EncodedPacket(d, key ? "key" : "delta", f / fps, 1 / fps), head ? undefined : { decoderConfig: { ...conf, description: conf.description || undefined, colorSpace: conf.colorSpace || undefined } }); head ||= conf;
      }
      onPart(p.to / all);
    }
    await output.finalize();
    return { file: await dest.file(), disk: !!dest.disk };
  } catch (e) { await output.cancel().catch(() => {}); await dest.drop(); throw e; }
}

/** items: [{clip, start_s, end_s, volume, card, zoom, fx: araçlar (arac.js), join: parçaya girerkenki geçiş}], sounds: [{clip, at, start, end, volume, tail}], layers: [{kind, look, clip, at, len, start, volume}] (state.js layersOf) -> {file, duration, chapters}
 * key: videonun içeriğini anlatan yazı. Aynı key ile yeniden çağrılınca biten bölümler atlanır; iş kaldığı yerden sürer. */
export async function makeVideo(opt) {
  if (!canMake()) throw new Error("Bu tarayıcı video hazırlayamıyor. Güncel Chrome veya Safari ile dene.");
  const store = await parts(opt.name, opt.key), rest = awake(), { signal } = opt; let slept = document.hidden;
  const seen = () => { slept ||= document.hidden; }; document.addEventListener("visibilitychange", seen);
  try {
    for (let had = (await store.chain()).length; ;) {
      slept = document.hidden;
      try { const r = await attempt(store, opt); if (r.disk) await store.clear(); return r; } // yalnızca bellekteki video kaybolabilir; onun bölümleri Drive'a kaydedilince silinir
      catch (e) {
        if (signal?.aborted) throw new Cancelled();
        const now = (await store.chain()).length;
        if (now <= had && !slept) throw e; // ilerleme yoksa hata gerçektir
        had = now; console.warn("kaldığı yerden yeniden deneniyor:", e?.message);
        // Telefon arkadayken kodlayıcıyı kapatır; dönünce sürsün.
        while (document.hidden && matchMedia("(pointer: coarse)").matches) { if (signal?.aborted) throw new Cancelled(); await new Promise((r) => setTimeout(r, 500)); }
        await new Promise((r) => setTimeout(r, 1000)); if (signal?.aborted) throw new Cancelled();
      }
    }
  } finally { document.removeEventListener("visibilitychange", seen); rest(); }
}

async function attempt(store, { name, items, sounds = [], layers = [], format, fade, level, quality, onProgress = () => {}, signal }) {
  const M = await import("mediabunny");
  await Promise.all([fontReady(), fontFor(layers.filter((l) => l.kind === "text").map((l) => l.look))]);
  const { short, fps, bitrate } = QUALITIES[quality], { W, H } = frameSize(format, short);
  if (!(await M.canEncodeAudio("aac"))) (await import("@mediabunny/aac-encoder")).registerAacEncoder();

  // Geçiş varsa kare önce page'e çizilir, geçişle birlikte canvas'a aktarılır; held önceki klibin son karesidir.
  const joined = items.some((i, k) => k && i.join), canvas = new OffscreenCanvas(W, H), page = joined ? new OffscreenCanvas(W, H) : canvas, held = joined ? new OffscreenCanvas(W, H) : null;
  const g = page.getContext("2d", { alpha: false }), o = joined ? canvas.getContext("2d", { alpha: false }) : g;
  // Kareyi doldurmayan görüntüde arka plan: küçük bir kopyayı bulanıklaştırıp büyüt (süzgeç yoksa daha da küçülterek yumuşat).
  const soften = "filter" in g, bk = (soften ? 135 : 18) / Math.min(W, H), bw = Math.round(W * bk), bh = Math.round(H * bk);
  const tiny = new OffscreenCanvas(bw, bh), tg = tiny.getContext("2d", { alpha: false });
  if (soften) tg.filter = "blur(7px)";
  const stop = () => { if (signal?.aborted) throw new Cancelled(); };
  const counts = items.map((it) => Math.max(1, Math.round(span(it) * fps))), starts = [], ends = []; let all = 0; for (const n of counts) { starts.push(all); ends.push((all += n)); }
  const cameIn = (i) => (i && items[i]?.join ? joinTimes(items[i].join, span(items[i - 1]), span(items[i])).in : 0);
  const chapters = items.map((it, i) => ({ at: starts[i] / fps, clip: it.clip }));
  // Nereden sürecek: biten son bölümün sonu. Geçişin içine denk gelirse bir bölüm geriden, çünkü önceki klibin son karesi gerekir.
  const done = [0, ...(await store.chain(ends)).map((p) => p.to)].filter((f) => { const i = ends.findIndex((e) => f < e); return i < 0 || !cameIn(i) || (f - starts[i]) / fps >= cameIn(i); }).pop(), first = ends.findIndex((e) => done < e);
  await store.cut(done);
  const finish = async () => { const r = await assemble(M, store, name, { fps, all, starts, ends, stop, onPart: (x) => onProgress({ part: 0.96 + 0.04 * x, step: "bölümler birleştiriliyor" }) }); return { ...r, duration: all / fps, chapters }; };
  if (first < 0) return finish();
  const tape = recorder(store, fps, done);
  const output = new M.Output({ format: new M.Mp4OutputFormat({ fastStart: false }), target: new M.NullTarget() }); // yalnızca kodlayıcı için; kareler tape'e gider
  const video = new M.CanvasSource(canvas, { codec: "avc", quality: new M.Quality({ bitrate }), keyFrameInterval: 2, onEncodedPacket: tape.take });
  output.addVideoTrack(video, { frameRate: fps });
  let frame = done, mix = null;
  const films = new Map(); // açık bindirmeler
  const dress = async () => { // katmanları biten karenin üstüne çizer
    const now = (frame + 0.5) / fps; for (const l of active(layers, now)) { const src = l.kind === "media" ? await films.get(l)?.frame(frame) : null; drawLayer(o, W, H, l, now - l.at, src, canvas); src?.close(); }
  };
  // Parçanın aralığına giren bindirmeleri açar, seslerini parçanın sesine katar.
  const blend = async (out, from) => {
    const to = from + out.length / RATE, ch = [out.getChannelData(0), out.getChannelData(1)]; let hit = false;
    for (const [l, f] of films) if (l.at + l.len <= from) { f.close(); films.delete(l); }
    for (const l of layers) if (l.kind === "media" && l.at < to && l.at + l.len > from) {
      if (!films.has(l)) {
        const f = await film(M, l, short, fps, signal); films.set(l, f);
        for (let k = 0; level && k < items.length && starts[k] / fps < from; k++) { const a = Math.max(l.at, starts[k] / fps), b = Math.min(l.at + l.len, ends[k] / fps); if (b > a && !f.even.v) await f.sound(a, b, level); } // yarıdan sürerken ses seviyesi baştaki gibi olsun
      }
      stop();
      if (l.look.du) { const a = Math.round((l.at - from) * RATE), b = Math.round((l.at + l.len - from) * RATE), r = RATE * 0.03; for (const c of ch) for (let i = Math.max(0, a); i < Math.min(c.length, b); i++) c[i] *= Math.max(0, 1 - (i - a) / r, 1 - (b - i) / r); }
    }
    for (const [l, f] of films) { const a = Math.max(from, l.at), b = Math.min(to, l.at + l.len), s = await f.sound(a, b, level); if (!s) continue; hit = true; const off = Math.round((a - from) * RATE); ch.forEach((c, n) => { const d = s.getChannelData(n); for (let i = 0, end = Math.min(d.length, c.length - off); i < end; i++) c[off + i] += d[i]; }); }
    if (hit) for (const c of ch) for (let i = 0; i < c.length; i++) c[i] = soft(c[i]);
    return mix.add(out, from);
  };

  const tell = (i) => onProgress({ part: (0.96 * frame) / all, step: `${i + 1}/${items.length} parça` });
  let now4 = first, told = 0; const tick = () => { const t = performance.now(); if (t - told > 2000) { told = t; tell(now4); } }; // uzun klip inerken ve sesi hazırlanırken de iş sürüyor desin; yoksa başka bilgisayar devralır
  const load = (it) => { const p = it && download(it.clip, it.start_s, it.end_s, short, signal, tick); p?.catch(() => {}); return p; };
  try {
    mix = await mixer(M, sounds, signal);
    await output.start();
    const keepSound = async (i, out) => store.sound(i, [0, 1].map((n) => { const c = out.getChannelData(n), v = new Int16Array(c.length); for (let k = 0; k < c.length; k++) v[k] = Math.round(Math.max(-1, Math.min(1, c[k])) * 32767); return v; }));
    let next = load(items[first]);
    for (let i = first; i < items.length; i++) {
      const it = items[i]; now4 = i;
      tell(i);
      const { blob, at, picture, base: zero } = await next;
      next = load(items[i + 1]); // sıradakini şimdiden indir
      stop();
      const count = counts[i], sound = Math.round((count / fps) * RATE);
      const fx = it.fx || {}, tint = painter(fx, W, H), after = items[i + 1], come = i && it.join, go = after?.join, side = cameIn(i), exit = go ? joinTimes(go, span(it), span(after)).out : 0;
      let n = frame - starts[i];
      g.globalAlpha = 1; g.fillStyle = "#000"; g.fillRect(0, 0, W, H);
      // put: görüntüyü verilen tuvale çizer; sw, sh: görüntünün boyu
      const paint = (sw, sh, put) => {
        const grow = it.zoom ? 1 + ZOOM * (n / count) : 1, now = (frame + 0.5) / fps, R = layers.length ? room(active(layers, now), W, H) : null;
        if (R) { // yarım ekran bindirme varken klip kalan yarıyı doldurur
          const b = squeezed(fx, R, W, H, sw, sh, grow); g.fillStyle = "#000"; g.fillRect(0, 0, W, H); g.save(); g.beginPath(); g.rect(R.x, R.y, R.w, R.h); g.clip(); flipped(g, fx.mi, b, () => put(g, b.x, b.y, b.w, b.h)); g.restore();
          tint?.(g, page); if (it.card) { g.save(); g.translate(R.x, R.y); drawCard(g, R.w, R.h, it.card, n / fps, count / fps); g.restore(); }
        } else {
        const box = placed(fx, W, H, sw, sh, grow);
        if (covers(box, W, H)) { /* boşluk yok */ } else if (fx.bg) { g.fillStyle = fx.bg; g.fillRect(0, 0, W, H); } else { // boşlukları görüntünün bulanık haliyle doldur
          const c = Math.max(bw / sw, bh / sh) * 1.15; // kenarda blur boşluğu kalmasın
          put(tg, (bw - sw * c) / 2, (bh - sh * c) / 2, sw * c, sh * c);
          g.imageSmoothingQuality = "high";
          g.drawImage(tiny, 0, 0, W, H);
          g.fillStyle = "rgba(0,0,0,.35)"; g.fillRect(0, 0, W, H);
        }
        flipped(g, fx.mi, box, () => put(g, box.x, box.y, box.w, box.h));
        tint?.(g, page);
        if (it.card) drawCard(g, W, H, it.card, n / fps, count / fps);
        }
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
        if (layers.length) await dress();
        await video.add(frame / fps, 1 / fps);
        frame++; n++; await tape.wait();
        if (n % 15 === 0) tell(i);
      };
      if (picture) {
        await keepSound(i, await blend(new AudioBuffer({ length: sound, numberOfChannels: 2, sampleRate: RATE }), starts[i] / fps));
        while (n < count) { stop(); paint(picture.width, picture.height, (c, ...box) => c.drawImage(picture, ...box)); await push(); }
        picture.close();
      } else {
        const input = new M.Input({ formats: M.ALL_FORMATS, source: new M.BlobSource(blob) });
        try {
          const track = await input.getPrimaryVideoTrack();
          if (!track) throw new Error(`“${it.clip.title}” klibinde görüntü yok.`);
          const base = zero ?? (await input.getFirstTimestamp()) - at; // klibin 0. saniyesinin akıştaki yeri
          await keepSound(i, await blend(fx.fz ? new AudioBuffer({ length: sound, numberOfChannels: 2, sampleRate: RATE }) : await clipAudio(M, input, base, it, sound, { level, tick, signal, edges: [come, go].map((j, k) => Math.max(j ? 0.1 : fade ? 0.25 : 0.008, (k ? fx.fo : fx.fi) || 0)) }), starts[i] / fps));
          const times = function* () { for (let q = n; q < count; q++) yield base + srcAt(it, (q + 0.5) / fps); };
          const copy = (s, cv) => { cv ||= new OffscreenCanvas(s.displayWidth, s.displayHeight); s.draw(cv.getContext("2d"), 0, 0, cv.width, cv.height); return cv; }, show = (cv) => paint(cv.width, cv.height, (c, ...box) => c.drawImage(cv, ...box)), pool = [];
          for (const how of [{}, { hardwareAcceleration: "prefer-software" }]) try { // cihazın çözücüsü takılırsa kaldığı kareden yazılımla sürer
            const sink = new M.VideoSampleSink(track, how);
            if (fx.fz) { // tek kare, süresince durur
              const s = await sink.getSample(base + fx.ft); if (!s) throw new Error(`“${it.clip.title}” klibinin donan karesi alınamadı.`);
              const cv = copy(s); s.close(); while (n < count) { stop(); show(cv); await push(); }
            } else if (fx.rv) while (n < count) { // geriye doğru çözülemez: kısa bölümler düz çözülüp sondan başa çizilir
              const from = n, m = Math.min(16, count - n), ats = Array.from({ length: m }, (_, q) => base + srcAt(it, (from + m - q - 0.5) / fps)); let k = 0, have = null;
              for await (const s of sink.samplesAtTimestamps(ats)) { if (signal?.aborted) { s?.close(); throw new Cancelled(); } if (s) { have = pool[k] = copy(s, pool[k]); s.close(); } else if (have) copy4(have, pool[k] ||= new OffscreenCanvas(have.width, have.height)); k++; }
              for (k = m - 1; k >= 0; k--) { if (pool[k]) show(pool[k]); await push(); }
            } else for await (const s of sink.samplesAtTimestamps(times())) {
              if (signal?.aborted) { s?.close(); throw new Cancelled(); }
              if (s) { paint(s.displayWidth, s.displayHeight, (c, ...box) => s.draw(c, ...box)); s.close(); }
              await push();
            }
            break;
          } catch (e) { if (signal?.aborted || how.hardwareAcceleration) throw e; console.warn("görüntü yeniden deneniyor:", e.message); }
        } finally { input.dispose(); }
      }
    }
    await output.finalize(); tape.flush(); await tape.wait();
  } catch (e) {
    await output.cancel().catch(() => {}); await tape.wait().catch(() => {});
    throw signal?.aborted ? new Cancelled() : e;
  } finally { mix?.close(); for (const f of films.values()) f.close(); }
  return finish();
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
  await dropOldParts();
}
