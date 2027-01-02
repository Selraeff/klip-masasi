// Yayının ses yüksekliği. Aynı dosya iki yerde kullanılır: Supabase'deki "yayin" fonksiyonu kayıt parçalarını ölçer, tarayıcı ölçümden bağırma anlarını bulur.
// Ses çözülmez, çok yavaş olurdu: her AAC karesinin başındaki ölçeklerden konuşma aralığının (yaklaşık 300-5000 Hz) gücü hesaplanır. Bas ve patlama sesi böylece az karışır.

// AAC standardının ölçek farkı kodları: uzunluğa göre kaç kod var, kodların sırasıyla karşılığı
const COUNT = [0, 1, 0, 1, 3, 2, 4, 3, 5, 4, 6, 6, 6, 5, 8, 4, 7, 3, 7, 46], SYMBOL = [60, 59, 61, 58, 62, 57, 63, 56, 64, 55, 65, 66, 54, 67, 53, 68, 52, 69, 51, 70, 50, 49, 71, 72, 48, 73, 47, 74, 46, 76, 75, 77, 78, 45, 43, 44, 79, 42, 41, 80, 40, 81, 39, 82, 38, 83, 37, 35, 85, 33, 36, 34, 84, 32, 87, 89, 30, 31, 86, 29, 26, 27, 28, 24, 88, 25, 22, 23, 90, 21, 19, 3, 1, 2, 0, 98, 99, 100, 101, 102, 117, 97, 91, 92, 93, 94, 95, 96, 104, 111, 112, 113, 114, 115, 116, 110, 105, 106, 107, 108, 109, 118, 6, 8, 9, 10, 5, 103, 120, 119, 4, 7, 15, 16, 18, 20, 17, 11, 12, 14, 13];
const LONG = [0, 4, 8, 12, 16, 20, 24, 28, 32, 36, 40, 48, 56, 64, 72, 80, 88, 96, 108, 120, 132, 144, 160, 176, 196, 216, 240, 264, 292, 320, 352, 384, 416, 448, 480, 512, 544, 576, 608, 640, 672, 704, 736, 768, 800, 832, 864, 896, 928, 960, 992, 1024], SHORT = [0, 4, 8, 12, 16, 20, 28, 36, 44, 56, 68, 80, 96, 112, 128];
const POWER = [0, 0.35, 0.35, 1, 1, 3.5, 3.5, 12, 12, 40, 40, 300]; // kod kitabına göre bir çizginin ortalama gücü

/** Kayıt parçasındaki (MPEG-TS) ses baytları */
function sound(b) {
  let pmt = -1, pid = -1, n = 0; const parts = [];
  for (let i = 0; i + 188 <= b.length; i += 188) {
    if (b[i] !== 0x47) { const k = b.indexOf(0x47, i); if (k < 0) break; i = k - 188; continue; }
    const id = ((b[i + 1] & 31) << 8) | b[i + 2]; if (id !== pid && id !== pmt && id) continue;
    const first = b[i + 1] & 64, af = (b[i + 3] >> 4) & 3, end = i + 188; let p = i + 4 + (af & 2 ? 1 + b[i + 4] : 0); if (!(af & 1) || p >= end) continue;
    if (id === pid) { if (first && !b[p] && !b[p + 1] && b[p + 2] === 1) p += 9 + b[p + 8]; if (p < end) { parts.push(p, end); n += end - p; } }
    else if (first && pid < 0) { p += 1 + b[p]; if (!id) pmt = ((b[p + 10] & 31) << 8) | b[p + 11]; else { const stop = Math.min(end, p + 3 + (((b[p + 1] & 15) << 8) | b[p + 2]) - 4); for (let q = p + 12 + (((b[p + 10] & 15) << 8) | b[p + 11]); q < stop; q += 5 + (((b[q + 3] & 15) << 8) | b[q + 4])) if (b[q] === 15) { pid = ((b[q + 1] & 31) << 8) | b[q + 2]; break; } } }
  }
  const a = new Uint8Array(n + 8); let w = 0; for (let i = 0; i < parts.length; i += 2) { a.set(b.subarray(parts[i], parts[i + 1]), w); w += parts[i + 1] - parts[i]; }
  return a;
}
/** Her ses karesinin (saniyede yaklaşık 47) konuşma aralığındaki gücü, desibel; sessizse -99. */
function frames(b) {
  const a = sound(b), n = a.length - 8, out = []; let p = 0;
  const get = (k) => { const i = p >> 3, v = (((a[i] << 24) | (a[i + 1] << 16) | (a[i + 2] << 8) | a[i + 3]) << (p & 7)) >>> (32 - k); p += k; return v; }; // k en çok 24
  const step = () => { const v = get(24); p -= 24; let code = 0, at = 0; for (let l = 1, lo = 0; l < 20; l++) { lo <<= 1; code = (v >>> (24 - l)) - lo; if (code < COUNT[l]) { p += l; return SYMBOL[at + code] - 60; } at += COUNT[l]; lo += COUNT[l]; } return 0; };
  for (let i = 0; i + 12 < n;) {
    if (a[i] !== 255 || (a[i + 1] & 246) !== 240) { i++; continue; }
    const size = ((a[i + 3] & 3) << 11) | (a[i + 4] << 3) | (a[i + 5] >> 5); if (size < 8) { i++; continue; }
    p = (i + (a[i + 1] & 1 ? 7 : 9)) * 8; i += size;
    const kind = get(3); get(4); if (kind > 1) { out.push(-99); continue; } // 0: tek kanal, 1: çift kanal
    let short = false, most = 0, groups = [1], shared = false; const info = () => { get(1); short = get(2) === 2; get(1); if (short) { most = get(4); for (let m = get(7), j = 6; j >= 0; j--) (m >> j) & 1 ? groups[groups.length - 1]++ : groups.push(1); } else { most = get(6); get(1); } };
    if (kind && get(1)) { shared = true; info(); if (get(2) === 1) p += groups.length * most; }
    let gain = get(8), noise = gain - 90, begun = false, sum = 0; if (!shared) info();
    const books = [], w = short ? 3 : 5, esc = (1 << w) - 1; for (let g = 0; g < groups.length; g++) for (let k = 0; k < most;) { const cb = get(4); let len = 0, x; do len += x = get(w); while (x === esc && len < 64); if (!len && !x && k >= most) break; for (let j = 0; j < len && k < most; j++, k++) books.push(cb); if (!len) break; }
    const edge = short ? SHORT : LONG, lo = short ? 1 : 3, hi = short ? 6 : 25;
    for (let g = 0, at = 0; g < groups.length; g++) for (let k = 0; k < most; k++) {
      const cb = books[at++]; if (!cb) continue; if (cb > 13) { step(); continue; }
      if (cb === 13) { noise += begun ? step() : get(9) - 256; begun = true; if (k >= lo && k < hi) { const e = 2 ** (noise / 2) * groups[g]; sum += e; } continue; }
      gain += step(); if (k >= lo && k < hi) { const e = (edge[k + 1] - edge[k]) * groups[g] * 2 ** ((gain - 100) / 2); sum += e * POWER[cb]; }
    }
    out.push(sum > 0 ? 10 * Math.log10(sum) - 155 : -99);
  }
  return out;
}
// Ölçüm saniye başına bir harf olarak saklanır: "0" -60 desibel ve altı (sessiz), sonraki her harf bir desibel yüksek, boşluk henüz ölçülmedi.
const SPLIT = 48, FLOOR = 60, TOP = 70;
const letter = (db) => String.fromCharCode(SPLIT + Math.max(0, Math.min(TOP, Math.round(db + FLOOR))));
/** Parçanın içine düşen saniyeler, yayının başından: kısa susmalar yanıltmasın diye saniyenin sesli bölümüne bakılır. [[saniye, harf]] */
export function seconds(b, at, dur) {
  const f = b ? frames(b) : [], k = f.length / dur, out = [];
  for (let s = Math.ceil(at - 0.5); s + 0.5 < at + dur; s++) { const l = f.slice(Math.max(0, Math.round((s - at) * k)), Math.max(0, Math.round((s + 1 - at) * k))).sort((x, y) => x - y); if (s >= 0) out.push([s, l.length ? letter(l[Math.floor(l.length * 0.7)]) : "0"]); }
  return out;
}

const NEAR = 600, STEP = 15, LONG3 = 3, LEAST = 3;
/** Bağırma: sesin, kişinin o sıradaki kendi normalini en az üç saniye boyunca belirgin aşması. Sürekli yüksek sesle konuşanın normali de yüksektir, yalnızca onu aşan yer sayılır.
 *  -> {lift: saniye saniye normalin kaç desibel üstünde, altındaysa eksi (ölçülmediyse null), list: [{i: saniye, x: sık sık çıktığı düzeyi kaç desibel aştı, up: normalin kaç desibel üstünde}] en belirgini başta, known: ölçülen saniye} */
export function shouts(curve) {
  const n = curve.length, v = Array.from(curve, (c) => (c === " " ? -1 : c.charCodeAt(0) - SPLIT)), bins = new Uint32Array(TOP + 1), mid = [], high = []; let many = 0, a = 0, b = 0, known = 0;
  for (const x of v) if (x >= 0) known++;
  const at = (share) => { let left = many * share; for (let k = 0; k <= TOP; k++) if ((left -= bins[k]) < 0) return k; return TOP; };
  for (let i = 0; i < n; i += STEP) { // önceki ve sonraki on dakikanın sesli saniyeleri
    for (; b < Math.min(n, i + NEAR); b++) if (v[b] > 2) { bins[v[b]]++; many++; } for (; a < i - NEAR; a++) if (v[a] > 2) { bins[v[a]]--; many--; }
    const ok = many >= 60; mid.push(ok ? at(0.6) : null); high.push(ok ? at(0.9) : null);
  }
  const lift = new Array(n).fill(null), found = [];
  for (let i = 0; i < n; i++) { const m = mid[Math.floor(i / STEP)]; if (v[i] < 0 || m === null) continue; let s = 0, k = 0; for (let j = i; j < i + LONG3 && j < n; j++) if (v[j] >= 0) { s += v[j]; k++; } lift[i] = s / k - m; const x = s / k - Math.max(high[Math.floor(i / STEP)], m + LEAST); if (k === LONG3 && x >= LEAST) found.push({ i, x, up: s / k - m }); }
  const list = []; for (const f of found.sort((p, q) => q.x - p.x)) if (list.length < 60 && list.every((o) => Math.abs(o.i - f.i) > 60)) list.push(f);
  return { lift, list, known };
}
/** Desibel farkı kulağa kaç kat yüksek gelir */
export const louder = (db) => 2 ** (db / 10);
