// Otomatik altyazı: kliplerin sesini bu bilgisayarda yazıya döker, ses hiçbir yere gönderilmez.
import { Cancelled, voice } from "./studio.js";
import { isMedia } from "./state.js";
import { openMedia } from "./media.js";

const RATE = 16000;
/** Model büyük olduğu için yalnızca ekran kartını kullanabilen bilgisayarlarda çalışır; telefonda sayfa çöker. */
export async function canHear() {
  if (/android|iphone|ipad|mobile/i.test(navigator.userAgent) || (/mac/i.test(navigator.platform) && navigator.maxTouchPoints > 1) || !navigator.gpu) return false;
  return !!(await navigator.gpu.requestAdapter().catch(() => null))?.features.has("shader-f16");
}

const loud = (d, a, b) => { let s = 0; for (let i = a; i < b; i++) s += d[i] * d[i]; return Math.sqrt(s / Math.max(1, b - a)); };
/** Model en çok 30 saniye dinler; sözcük ortasından bölmemek için en sessiz yerden kesilir. */
function pieces(d) {
  const out = [], step = RATE * 0.2;
  for (let at = 0; at < d.length;) {
    let end = d.length;
    if (end - at > 28 * RATE) { let low = Infinity; for (let k = at + 16 * RATE; k < at + 28 * RATE; k += step) { const v = loud(d, k, k + step); if (v < low) { low = v; end = k + step / 2; } } }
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
      const clip = isMedia(p.clip) ? { ...p.clip, ...(await openMedia(p.clip.playback)) } : p.clip, d = await voice(clip, p.start, p.end, signal), words = [];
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