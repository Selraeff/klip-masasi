// Otomatik altyazı. Bilgisayar yetiyorsa ses orada yazıya dökülür ve hiçbir yere gitmez (hear);
// telefonda ses, yöneticinin bağladığı servise gönderilir (hearAway, supabase/yazi.ts).
import { Cancelled, voice } from "./studio.js";
import { backend } from "./backend.js";
import { isMedia } from "./state.js";
import { openMedia } from "./media.js";

const RATE = 16000;
/** Model büyük olduğu için yalnızca ekran kartını kullanabilen bilgisayarlarda çalışır; telefonda sayfa çöker. */
export async function canHear() {
  if (/android|iphone|ipad|mobile/i.test(navigator.userAgent) || (/mac/i.test(navigator.platform) && navigator.maxTouchPoints > 1) || !navigator.gpu) return false;
  return !!(await navigator.gpu.requestAdapter().catch(() => null))?.features.has("shader-f16");
}

const loud = (d, a, b) => { let s = 0; for (let i = a; i < b; i++) s += d[i] * d[i]; return Math.sqrt(s / Math.max(1, b - a)); };
/** Bilgisayardaki model en çok 30 saniye dinler; sözcük ortasından bölmemek için en sessiz yerden kesilir. */
function pieces(d, most = 28) {
  const out = [], step = RATE * 0.2;
  for (let at = 0; at < d.length;) {
    let end = d.length;
    if (end - at > most * RATE) { let low = Infinity; for (let k = at + (most - 12) * RATE; k < at + most * RATE; k += step) { const v = loud(d, k, k + step); if (v < low) { low = v; end = k + step / 2; } } }
    let peak = 0; for (let k = at; k < end; k += step) peak = Math.max(peak, loud(d, k, Math.min(end, k + step)));
    if (end - at > RATE * 0.3 && peak > 0.004) out.push([at, end]); at = end;
  }
  return out;
}
/** Sözcükleri ekranda rahat okunan kısa satırlara böler: [başı, sonu, yazı], klibin saniyesiyle. */
export function phrases(words) {
  const parts = []; // önce cümleler; uzun cümle eşit parçalara bölünür, kısa olanlar birleşir
  for (const [s, e, raw] of words) {
    const t = raw.trim(), cur = parts.at(-1), last = cur?.at(-1); if (!t) continue;
    if (last && !/^\s/.test(raw)) { last[1] = Math.max(last[1], e); last[2] += t; } // "Konya" + "'nın"
    else if (last && s - last[1] < 0.6 && !/[.?!…]$/.test(last[2])) cur.push([s, Math.max(e, s + 0.1), t]); else parts.push([[s, Math.max(e, s + 0.1), t]]);
  }
  const out = [], len = (r) => r.reduce((n, w) => n + w[2].length + 1, -1), line = (r) => [r[0][0], r.at(-1)[1], r.map((w) => w[2]).join(" ")];
  for (const p of parts) {
    const n = Math.ceil(len(p) / 34), goal = len(p) / n, prev = out.at(-1); let row = [], sum = 0, k = 1;
    if (n === 1 && prev && prev[2].length + len(p) < 28 && p[0][0] - prev[1] < 0.3) { prev[1] = p.at(-1)[1]; prev[2] += " " + line(p)[2]; continue; }
    for (const w of p) { row.push(w); sum += w[2].length + 1; if (k < n && sum >= goal * k - 3) { out.push(line(row)); row = []; k++; } }
    if (row.length) out.push(line(row));
  }
  const same = (t) => t.toLocaleLowerCase("tr").replace(/[^\p{L}\d]+/gu, " ").trim();
  return out.filter(([, , t], k) => same(t) && !/^(altyazı m\.?\s?k|izlediğiniz için teşekkür)/i.test(t) && !(k > 2 && [1, 2, 3].every((n) => same(out[k - n][2]) === same(t)))) // model sessizlikte bunları uydurur
    .map(([s, e, t], k, all) => { const next = all[k + 1]?.[0] ?? Infinity; return [s, Math.min(Math.max(e + 0.25, s + 0.8), Math.max(next, s + 0.2)), t].map((v) => (typeof v === "number" ? Math.round(v * 100) / 100 : v)); });
}

const soundOf = async (p, signal) => voice(isMedia(p.clip) ? { ...p.clip, ...(await openMedia(p.clip.playback)) } : p.clip, p.start, p.end, signal);
/** parts: [{clip, start, end}] -> {klip: satırlar}; onStep({load} ya da {part}) */
export async function hear(parts, onStep, signal) {
  const w = new Worker(new URL("./altyazi-is.js" + new URL(import.meta.url).search, import.meta.url), { type: "module" }), sum = parts.reduce((s, p) => s + p.end - p.start, 0), made = {}; let done = 0;
  const ask = (pcm) => new Promise((ok, no) => {
    const off = () => no(new Cancelled()); signal.addEventListener("abort", off, { once: true });
    w.onerror = () => no(new Error("Altyazı aracı açılamadı. İnternetini kontrol edip yeniden dene."));
    w.onmessage = ({ data }) => { if (data.load !== undefined) return onStep({ load: data.load }); signal.removeEventListener("abort", off); if (data.error) { console.error(data.error); no(new Error("Konuşma yazıya dökülemedi. Diğer sekmeleri kapatıp yeniden dene.")); } else ok(data.words); };
    w.postMessage({ pcm }, [pcm.buffer]);
  });
  try {
    for (const p of parts) {
      const d = await soundOf(p, signal), words = [];
      if (d) for (const [a, b] of pieces(d)) {
        if (signal.aborted) throw new Cancelled();
        for (const [s, e, t] of await ask(d.slice(a, b))) words.push([p.start + a / RATE + s, p.start + a / RATE + e, t]);
        onStep({ part: Math.min(1, (done + b / RATE) / sum) });
      }
      done += p.end - p.start; made[p.clip.id] = phrases(words); onStep({ part: Math.min(1, done / sum) });
    }
    return made;
  } finally { w.terminate(); }
}
const GAP = 0.8, BOX = 120; // parçaların arasındaki sessizlik; bir istekte giden en uzun ses (saniye)
function wav(box) {
  const n = box.reduce((s, x) => s + x.pcm.length + GAP * RATE, 0), v = new DataView(new ArrayBuffer(44 + n * 2)), text = (at, t) => [...t].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); text(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, RATE, true); v.setUint32(28, RATE * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); text(36, "data"); v.setUint32(40, n * 2, true);
  for (const x of box) { const at = 44 + Math.round(x.from * RATE) * 2; for (let i = 0; i < x.pcm.length; i++) v.setInt16(at + i * 2, Math.max(-1, Math.min(1, x.pcm[i])) * 32767, true); }
  return new Blob([v.buffer], { type: "audio/wav" });
}
/** Servisin sözcüklerinde boşluk ve noktalama olmayabilir; ikisi de metnin tamamından alınır. */
export function dress(text, words) {
  let at = 0;
  return words.map(([s, e, raw]) => {
    const t = raw.trim(), k = t ? text.indexOf(t, at) : -1; if (k < 0 || k - at > 60) return [s, e, " " + t];
    const end = /^[.,?!…:;]+/.exec(text.slice(k + t.length))?.[0] || "", glued = k > 0 && !/\s/.test(text[k - 1]); at = k + t.length + end.length;
    return [s, e, (glued ? "" : " ") + t + end];
  });
}
const rest = (ms, signal) => new Promise((ok, no) => { const off = () => { clearTimeout(t); no(new Cancelled()); }, t = setTimeout(() => { signal.removeEventListener("abort", off); ok(); }, ms); if (signal.aborted) off(); else signal.addEventListener("abort", off, { once: true }); });
/** hear ile aynı işi serviste yapar. Ücretsiz hakta istek sayısı da sınırlı olduğu için klipler aynı istekte birleşir. onStep({part} ya da {wait}) */
export async function hearAway(parts, onStep, signal) {
  const sum = parts.reduce((s, p) => s + p.end - p.start, 0), words = new Map(parts.map((p) => [p.clip.id, []])); let box = [], size = 0, done = 0;
  const send = async () => {
    if (!box.length) return; const sound = wav(box); let r;
    for (let n = 0; ; n++) {
      r = await backend.speech(sound, signal); if (signal.aborted) throw new Cancelled(); if (!r.wait) break;
      if (r.wait > 90 || n > 3) throw new Error(`Ücretsiz altyazı hakkı şimdilik doldu. ${r.wait > 5400 ? `Yaklaşık ${Math.round(r.wait / 3600)} saat` : `${Math.max(2, Math.ceil(r.wait / 60))} dakika`} sonra yeniden dene.`);
      onStep({ wait: r.wait }); await rest((r.wait + 1) * 1000, signal); onStep({ part: 0 }); // yazı eski yüzdeye döner
    }
    for (const [s, e, t] of dress(r.text, r.words)) {
      const mid = (s + e) / 2, x = box.find((x) => mid < x.from + x.len + GAP / 2); if (!x || r.quiet.some(([a, b]) => mid >= a && mid < b)) continue;
      words.get(x.id).push([x.at + Math.max(0, Math.min(x.len, s - x.from)), x.at + Math.max(0, Math.min(x.len, e - x.from)), t]);
    }
    box = []; size = 0;
  };
  for (const p of parts) {
    const d = await soundOf(p, signal), len = p.end - p.start; onStep({ part: (done + len / 3) / sum });
    if (d) for (const [a, b] of pieces(d, BOX - 10)) {
      const long = (b - a) / RATE; if (size + long > BOX) await send();
      box.push({ id: p.clip.id, from: size, at: p.start + a / RATE, len: long, pcm: d.slice(a, b) }); size += long + GAP;
    }
    done += len; onStep({ part: Math.min(0.95, (done - size / 2) / sum) });
  }
  await send(); onStep({ part: 1 });
  return Object.fromEntries([...words].map(([id, w]) => [id, phrases(w)]));
}
