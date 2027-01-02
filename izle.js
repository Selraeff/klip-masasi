// Yayın ekranı: canlı ya da bitmiş yayını izleme, sohbet ve izleyici çizelgesinde gezinme, öne çıkan anlar ve kesit alma.
import { backend } from "./backend.js";
import { chunk, middle, talk } from "./akis.js";
import { giggles, STRIDE } from "./gulme.js";
import { louder, shouts } from "./gurultu.js";
import { boxes, gradeHtml, picture, ranger, words } from "./kirp.js";
import { attach, BEHIND, choose, datesOf, detach, grades, rest, snap, wake, warm } from "./player.js";
import { S, render, saveUnseen, target, unseen } from "./state.js";
import { address, alive, freshen, freshOf, known, nowOf, paint, signals, SAY, thumbOf, times } from "./yayinlar.js";
import { $, clock, count, dateShort, dayName, esc, icon, oops, people, sheet, store, toast } from "./ui.js";
import { dayOf } from "./kick.js";

const LONGEST = 3600;
/** Değişmeyen yere dokunmaz; basılı tutulan düğme elin altından kaymaz */
const set = (el, html) => { if (el.dataset.h !== html) { el.dataset.h = html; el.innerHTML = html; } };
const two = (x) => String(x).padStart(2, "0");
export const hms = (s) => { s = Math.max(0, Math.round(s)); return `${Math.floor(s / 3600)}:${two(Math.floor((s % 3600) / 60))}:${two(s % 60)}`; };
const fast = (r) => (r >= 10 ? count(Math.round(r)) : r.toFixed(1).replace(".", ",").replace(",0", ""));

let X = null; // açık yayın: {id, a: satır, v, up: oynamaya başladı, chat: [[baş, son, hız]], crowd: [[yer, izleyici]], ears: sunucuda parça parça ölçülenler, loud: ses yüksekliği ve bağırmalar (gurultu.js), laugh: sohbette gülenler (gulme.js), clips, moms, C: kesit, span: çizelgede görünen süre (0: tümü)}
const left = new Map(); // eski yayında kalınan yer: başka kayda geçip dönünce oradan sürer
// Görünen veriler, çizelgedeki sırasıyla. Kapatılan veri çizelgede, anlarda ve sayılarda görünmez.
const KINDS = [["chat", "Sohbet"], ["laugh", "Gülme"], ["loud", "Bağırma"], ["crowd", "İzleyici"], ["clips", "Klipler"]], sees = (k) => !unseen().has(k);
let jump = null; // klipten gelindi: {id, at: klibin alındığı saniye, from: dönülecek sayfa}
/** Yayını istenen andan açar */
export function openAt(id, at) { if (X?.id === id) return seek(at, true); jump = { id, at, from: location.hash }; location.hash = "#/yayin/" + id; }
const row = () => X?.a, who = () => S.streamers.get(row()?.streamer_id), onAir = () => !!row() && alive(row());

// ---- videodaki yer <-> yayının saati ----
const dated = () => (X.v && datesOf(X.v)) || null;
/** Yayının başından geçen saniye -> videodaki saniye (yayın koptuysa arası videoda yoktur) */
function place(s) { const d = dated(); if (!d) return s; const ms = X.a.start + s * 1000; let i = d.findLastIndex((x) => x[1] <= ms); if (i < 0) i = 0; return Math.max(0, Math.min(d[i][0] + (ms - d[i][1]) / 1000, d[i + 1]?.[0] ?? Infinity)); }
/** Videodaki saniye -> gerçek saat */
function wall(p) { const d = dated(); if (!d) return X.a.start + p * 1000; const x = d[Math.max(0, d.findLastIndex((y) => y[0] <= p))]; return x[1] + (p - x[0]) * 1000; }
const total = () => { const d = X.v?.duration; return Number.isFinite(d) && d > 0 ? d : onAir() ? Math.max(X.a.dur, (Date.now() - X.a.start) / 1000) : X.a.dur || 1; };
const here = () => X.want ?? X.v?.currentTime ?? 0;
// Sunucuda parça parça ölçülenler: {curve: ölçüm, on: sürüyor, end: tamam, bad: ölçülemedi}
const READ = { loud: shouts, laugh: giggles }, ear = () => ({ curve: "", on: false, end: false, bad: false }), working = () => X.busy || X.ears.loud.on || X.ears.laugh.on;
const share = (k) => { const c = X.ears[k].curve; return c ? c.replaceAll(" ", "").length / c.length : 0; }, part = (k) => X.ears[k].on && share(k) < 0.97;

// ---- veriyi çizelgeye hazırlama ----
function shape(keep) {
  const a = X.a; X.chat = talk(a).map(([t, r, w]) => [place(t - w), place(t), r]); X.giggles = (X.laugh?.n || []).map((n, i) => [place(i * STRIDE), n]); X.crowd = chunk(a.crowd, 4).filter((x) => x[1] >= 0).map((x) => [place(x[0]), x[1]]);
  const f = onAir() && freshOf(a); if (f && f.v !== null) X.crowd.push([place((f.at - a.start) / 1000), f.v]); // çizgi şu ana kadar uzar
  if (!keep || !X.moms.length) X.moms = moments({ chat: sees("chat") ? X.chat : [], crowd: sees("crowd") ? X.crowd : [], loud: (sees("loud") && !part("loud") && X.loud?.list) || [], laugh: sees("laugh") && !part("laugh") ? (X.laugh?.list || []).map((g) => ({ ...g, p: place(g.i) })) : [], /* ölçüm sürerken liste elin altından kaymasın, bitince eklenir */ clips: !sees("clips") ? [] : X.clips.map((c) => { const b = place((c.created - a.start) / 1000 - 4); return { ...c, a: Math.max(0, b - c.duration), b }; }) }, total());
}
const chatAt = (p) => { let best = null, d = Infinity; for (const c of X.chat) { const k = p < c[0] ? c[0] - p : p > c[1] ? p - c[1] : 0; if (k < d) { d = k; best = c; if (!k) break; } } return best && d < 300 ? best[2] : null; };
const crowdAt = (p) => { const l = X.crowd, i = l.findIndex((x) => x[0] >= p); if (!l.length || (i === 0 && l[0][0] - p > 180)) return null; if (i <= 0) return p - l.at(-1)[0] > 300 && !i ? null : (i ? l.at(-1) : l[0])[1]; const [a, b] = [l[i - 1], l[i]]; return Math.round(a[1] + ((b[1] - a[1]) * (p - a[0])) / (b[0] - a[0] || 1)); };

/** Öne çıkan anlar: sohbetin hızlandığı, herkesin birden güldüğü, yayıncının bağırdığı, izleyicinin en çok olduğu ya da sıçradığı, izleyenlerin klip aldığı yerler. Birbirine yakın olanlar birleşir. */
export function moments({ chat, crowd, loud, laugh, clips }, dur) {
  const found = [], apart = (list, p, gap) => list.every((x) => Math.abs(x.p - p) > gap), base = Math.max(1, middle(chat.map((c) => c[2])));
  const hot = chat.map(([a, b, r]) => { const near = chat.filter((c) => Math.abs(c[1] - b) < 1200).map((c) => c[2]); return { p: (a + b) / 2, r, x: r / Math.max(near.length > 4 ? middle(near) : base, base * 0.5, 2) }; }).filter((h) => h.x >= 1.8 && h.r >= 8).sort((a, b) => b.x * Math.sqrt(b.r) - a.x * Math.sqrt(a.r));
  const peaks = []; for (const h of hot) if (peaks.length < 6 && apart(peaks, h.p, 180)) peaks.push(h);
  for (const h of peaks) found.push({ p: h.p, from: h.p - 30, to: h.p + 15, score: h.x, why: `Sohbet ${times(h.x)} kat hızlandı` });
  const cries = []; for (const s of loud) if (cries.length < 6 && cries.every((c) => Math.abs(c.i - s.i) > 180)) cries.push(s);
  for (const s of cries) found.push({ p: s.i, from: s.i - 12, to: s.i + 12, score: 1.4 + s.x / 4, why: `Bağırdı, sesi normalinin ${times(louder(s.up))} katı` });
  const fun = []; for (const g of laugh) if (fun.length < 6 && apart(fun, g.p, 180)) fun.push(g);
  for (const g of fun) found.push({ p: g.p, from: g.p - 20, to: g.p + 15, score: 1.6 + Math.log2(g.x / 4), why: `Sohbette ${people(g.n)} kişi birden güldü` });
  if (crowd.length > 4) {
    const top = crowd.reduce((a, b) => (b[1] > a[1] ? b : a)), low = Math.min(...crowd.map((x) => x[1])); if (top[1] > low * 1.15) found.push({ p: top[0], from: top[0] - 40, to: top[0] + 20, score: 2.5, why: `En kalabalık an, ${people(top[1])} kişi` });
    let best = null; for (let i = 1; i < crowd.length; i++) { const was = crowd[Math.max(0, i - 4)]; if (was[1] > 0 && crowd[i][0] - was[0] < 900 && crowd[i][1] - was[1] >= 15 && crowd[i][1] / was[1] > (best?.x || 1.35)) best = { x: crowd[i][1] / was[1], a: was, b: crowd[i] }; }
    if (best) found.push({ p: best.a[0] + 30, from: best.a[0], to: best.a[0] + 60, score: best.x + 1, why: `İzleyici ${people(best.a[1])} kişiden ${people(best.b[1])} kişiye çıktı` });
  }
  const groups = []; for (const c of [...clips].sort((x, y) => x.a - y.a)) { const g = groups.at(-1); if (g && c.a < g.b + 30) { g.list.push(c); g.b = Math.max(g.b, c.b); } else groups.push({ list: [c], b: c.b }); }
  for (const g of groups.map((g) => ({ ...g, top: g.list.reduce((x, y) => (y.views > x.views ? y : x)), views: g.list.reduce((s, c) => s + c.views, 0) })).sort((x, y) => y.list.length - x.list.length || y.views - x.views).slice(0, 5)) found.push({ p: g.top.a + 5, from: g.top.a, to: g.top.b, score: 1 + g.list.length * 0.8 + Math.log10(1 + g.views) / 2, why: g.list.length > 1 ? `İzleyenler ${g.list.length} klip aldı` : "İzleyen biri klip aldı", title: g.top.title });
  const out = []; for (const f of found.sort((a, b) => b.score - a.score)) { const same = out.find((o) => Math.abs(o.p - f.p) < 100); if (same) { if (!same.why.includes(f.why)) same.why.push(f.why); same.title ||= f.title; same.score += f.score * 0.5; } else out.push({ ...f, why: [f.why] }); }
  return out.filter((m) => m.p >= 0 && m.p <= dur + 60).sort((a, b) => b.score - a.score).slice(0, 10).map((m) => ({ ...m, from: Math.max(0, Math.round(m.from)), to: Math.max(5, Math.round(Math.min(m.to, dur))) }));
}

// ---- çizelge ----
const STEPS = [60, 120, 300, 600, 900, 1800, 3600, 7200, 10800];
const tickName = (s) => (s % 3600 ? (s >= 3600 ? `${Math.floor(s / 3600)} sa ${Math.round((s % 3600) / 60)}` : `${Math.round(s / 60)} dk`) : s ? `${s / 3600} sa` : "0");
/** Açık veriler üstten alta: sohbet, gülme ve bağırma çubukları, izleyici çizgisi; hepsi aynı zaman ekseninde. cut: kesit penceresi, tek sıra. -> {svg, rows: [{k, top, most}], ticks} */
function plot(w, lo, hi, cut) {
  const x = (p) => ((p - lo) / (hi - lo)) * w, cols = Math.max(20, Math.floor(w / 6)), step = (hi - lo) / cols, each = (f) => Array.from({ length: cols }, (_, i) => f(lo + i * step, lo + (i + 1) * step)), rows = []; let y = 4, out = "";
  const row = (k, tall, more = {}) => { if (rows.length) y += 30; rows.push({ k, top: y, ...more }); y += tall; }, L = X.loud;
  const sticks = (val, tall, most, hot, pow = 1) => val.map((v, i) => { if (v === null) return ""; const h = Math.max(2, Math.min(1, v / most) ** pow * tall); return `<rect class="${hot(lo + i * step, lo + (i + 1) * step) ? "hi" : ""}" x="${(i * (w / cols) + 1).toFixed(1)}" y="${(y - h).toFixed(1)}" width="${(w / cols - 2).toFixed(1)}" height="${h.toFixed(1)}" rx="2"/>`; }).join("");
  const talkRow = (tall) => {
    const val = each((a, b) => { let m = 0, n = 0; for (const c of X.chat) { const k = Math.min(b, c[1]) - Math.max(a, c[0]); if (k > 0) { m += c[2] * k; n += k; } } return n > step * 0.02 ? m / n : a < total() ? chatAt((a + b) / 2) : null; }), most = Math.max(1, ...val.filter((v) => v !== null)), mark = X.moms.filter((m) => m.why.some((s) => s.startsWith("Sohbet ")));
    row("chat", X.chat.length ? tall : 6, { most }); out += `<g class="chat">${sticks(val, tall, most, (a, b) => mark.some((m) => m.p >= a - step && m.p < b + step))}</g>`;
  };
  const laughRow = (tall) => {
    const val = new Array(cols).fill(null); for (const [p, n] of X.giggles) if (n !== null) for (let i = Math.max(0, Math.floor((p - lo) / step)), to = Math.min(cols - 1, Math.ceil((p + STRIDE - lo) / step) - 1); i <= to; i++) val[i] = Math.max(val[i] ?? 0, n);
    const most = Math.max(0, ...val), mark = (X.laugh?.list || []).map((g) => place(g.i)).filter((p) => p >= lo && p < hi).slice(0, 6), some = val.some((v) => v !== null); // görünen aralığın en belirgin gülmeleri parlak
    row("laugh", some ? tall : 6, { most: some ? most : null }); out += `<g class="p-laugh">${sticks(val, tall, Math.max(4, most), (a, b) => mark.some((p) => p + STRIDE > a && p < b))}</g>`;
  };
  const loudRow = (tall, add) => {
    const val = each((a, b) => { let m = null; for (let i = Math.max(0, Math.floor(a)), to = Math.min(L?.lift.length || 0, Math.max(Math.floor(a) + 1, Math.floor(b))); i < to; i++) if (L.lift[i] !== null && (m === null || L.lift[i] > m)) m = L.lift[i]; return m === null ? null : Math.max(0, m + add); }), mark = (L?.list || []).filter((s) => s.i >= lo && s.i < hi).slice(0, 6); // görünen aralığın en belirgin bağırmaları parlak
    row("loud", L?.known ? tall : 6); out += `<g class="p-loud">${sticks(val, tall, Math.max(13, ...(L?.list || []).map((s) => s.up)) + add, (a, b) => mark.some((s) => s.i + 3 > a && s.i < b), 1.5)}</g>`;
  };
  if (cut) { if (sees("loud") && L?.lift.slice(Math.floor(lo), Math.ceil(hi)).some((v) => v !== null)) loudRow(64, 14); else if (sees("chat") && X.chat.length) talkRow(64); else y += 64; }
  else {
    if (sees("chat")) talkRow(52); if (sees("laugh")) laughRow(40); if (sees("loud")) loudRow(40, 0);
    if (sees("crowd")) {
      const see = X.crowd.filter((c) => c[0] >= lo && c[0] <= hi); // kesilen uçlar ara değerle tamamlanır
      if (see.length) { const i = X.crowd.indexOf(see[0]), j = X.crowd.indexOf(see.at(-1)); if (i > 0 && X.crowd[i][0] - X.crowd[i - 1][0] < 900) see.unshift([lo, crowdAt(lo)]); if (j < X.crowd.length - 1 && X.crowd[j + 1][0] - X.crowd[j][0] < 900) see.push([hi, crowdAt(hi)]); }
      const some = see.length > 1, mx = Math.max(...see.map((c) => c[1]), 1); row("crowd", some ? 50 : 6, { most: some ? mx : null }); const top = rows.at(-1).top, at = (v) => top + 48 - (v / mx) * 44;
      if (some && see[0][0] > lo + step) out += `<path class="none" d="M0 ${top + 48}H${(x(see[0][0]) - 5).toFixed(1)}"/>`; // sayım başlamadan önceki bölüm
      if (some) { const line = see.map((c, i) => `${i && c[0] - see[i - 1][0] < 900 ? "L" : "M"}${x(c[0]).toFixed(1)} ${at(c[1]).toFixed(1)}`).join(""), best = see.reduce((a, b) => (b[1] > a[1] ? b : a));
        if (!see.some((c, i) => i && c[0] - see[i - 1][0] >= 900)) out += `<path class="wash" d="${line}L${x(see.at(-1)[0]).toFixed(1)} ${top + 48}L${x(see[0][0]).toFixed(1)} ${top + 48}Z"/>`; out += `<path class="line" d="${line}"/><circle class="dot1" cx="${Math.min(w - 5, Math.max(5, x(best[0]))).toFixed(1)}" cy="${at(best[1]).toFixed(1)}" r="4"/>`; }
    }
    if (!rows.length) y += 30;
  }
  const h = y + (cut ? 0 : 6), ticks = [], s = STEPS.find((k) => (hi - lo) / k <= (w < 500 ? 4.5 : 8)) || 14400; for (let t = Math.ceil((lo + 1) / s) * s; t < hi - s * 0.15; t += s) ticks.push(t);
  return { svg: `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true">${ticks.map((t) => `<path class="tick" d="M${x(t).toFixed(1)} 0V${h}"/>`).join("")}${out}</svg>`, rows, ticks: ticks.map((t) => `<span style="left:${((t - lo) / (hi - lo)) * 100}%">${tickName(t)}</span>`).join("") };
}
const frame = () => { const d = total(); if (!X.span || X.span >= d) return [0, d]; const at = X.mid ?? here(), lo = Math.max(0, Math.min(d - X.span, at - X.span / 2)); return [lo, lo + X.span]; };
const noCrowd = () => (X.a.hide ? "Yayıncı izleyici sayısını gizliyor." : onAir() ? "İzleyici sayısı iki dakikada bir eklenir, birazdan görünür." : X.a.views ? `Bu yayının izleyici geçmişi kaydedilmemiş; Kick yalnızca toplamı veriyor: ${count(X.a.views)} izlenme.` : "Bu yayının izleyici geçmişi kaydedilmemiş.");
function drawChart() {
  const el = $("#aplot"); if (!el || X.C) return; const w = Math.round(el.clientWidth); if (!w) return;
  const [lo, hi] = (X.win = frame()), p = plot(w, lo, hi), d = total();
  el.querySelector(".pl").innerHTML = p.svg; el.querySelector(".tk").innerHTML = p.ticks;
  const wait = '<i class="busy"></i>', L = X.loud, pct = (k) => `%${Math.min(99, Math.round(share(k) * 100))}`, say = {
    chat: (r) => (X.chat.length ? `en hızlı dakikada ${fast(r.most)} mesaj` : X.busy ? wait + " Çıkarılıyor" : "Bu yayında sohbet kaydı yok"),
    laugh: (r) => (part("laugh") ? `${wait} Sayılıyor, ${pct("laugh")} · çıksan da sürer` : !X.laugh?.known ? (X.ears.laugh.bad ? "Sohbet şu an okunamadı" : onAir() ? "Birazdan burada" : "Bu yayında sohbet kaydı yok") : r.most === null ? "bu aralık sayılmadı" : r.most ? `en çok ${people(r.most)} kişi birden güldü` : "bu aralıkta gülen yok"),
    loud: () => (part("loud") ? `${wait} Dinleniyor, ${pct("loud")}` : !L?.known ? (X.ears.loud.bad ? "Ses şu an ölçülemedi" : "Bu yayının sesi ölçülemiyor") : L.list.length ? `en çok, normal sesinin ${times(louder(Math.max(...L.list.map((s) => s.up))))} katı` : "Bağırma yok, sesi hep aynı düzeyde"),
    crowd: (r) => (r.most !== null ? `en çok ${people(r.most)} kişi${X.crowd[0][0] > Math.max(600, lo) ? " · başı kaydedilmemiş" : ""}` : X.crowd.length > 1 ? "bu aralıkta sayılmamış" : noCrowd()),
  };
  set($("#alabs"), p.rows.map((r, i) => `<div class="plab" style="top:${i ? r.top + 16 : 0}px"><b>${KINDS.find((k) => k[0] === r.k)[1]}</b><span>${say[r.k](r)}</span></div>`).join(""));
  set($("#asee"), KINDS.map(([k, n]) => `<button type="button" class="see s-${k}" data-see="${k}" aria-pressed="${sees(k)}"><i></i>${n}</button>`).join(""));
  el.querySelector(".pins").innerHTML = X.moms.map((m, i) => (m.p < lo || m.p > hi ? "" : `<i style="left:${((m.p - lo) / (hi - lo)) * 100}%">${i + 1}</i>`)).join("");
  const s = $("#aspan"); if (s) s.innerHTML = [[0, "Tümü"], [3600, "1 saat"], [600, "10 dk"]].filter(([k]) => !k || k < d * 0.8).map(([k, n]) => `<button class="chip" data-span="${k}" aria-pressed="${X.span === k}">${n}</button>`).join("");
  head();
}
/** Çizelgedeki ve videonun altındaki an bilgisi */
function head() {
  const at = here(), d = total(), c = chatAt(at), el = $("#anow"); if (!el) return;
  const live = onAir(), edge = live && X.v && d - at < BEHIND + 40, v = !sees("crowd") ? null : edge ? nowOf(X.a) : crowdAt(at), html = `<b class="num">${hms(at)}</b>${edge ? "" : `<span>saat ${clock(wall(at))}</span>`}${c !== null && X.chat.length && sees("chat") ? `<span class="k chat">${icon("chat")} ${fast(c)}/dk</span>` : ""}${v !== null ? `<span class="k crowd">${icon("user")} ${edge ? `${people(v)} izliyor` : `${live ? "o an " : ""}${people(v)}`}</span>` : ""}`;
  set(el, html);
  const pill = $("#alivebtn"); if (pill) { pill.hidden = !live || !X.v?.readyState; pill.classList.toggle("on", edge); const t = edge ? "CANLI" : "Canlıya dön"; if (pill.textContent !== t) pill.textContent = t; }
  const win = X.C ? X.C.win : X.win, line = X.C ? $("#acut .now") : $("#aplot .now"); if (!win || !line) return;
  const k = (at - win[0]) / (win[1] - win[0]); line.style.left = Math.min(1, Math.max(0, k)) * 100 + "%"; line.hidden = X.C ? k < 0 || k > 1 : false;
  if (!X.C) { const p = $("#aplot"); p.setAttribute("aria-valuenow", Math.round(at)); p.setAttribute("aria-valuemax", Math.round(d)); p.setAttribute("aria-valuetext", hms(at)); if (X.span && !X.hold && (k < 0.02 || k > 0.98) && X.span < d) { X.mid = null; if (Math.abs(frame()[0] - win[0]) > 1) drawChart(); } }
}

// ---- oynatma ----
/** Sürüklerken yalnızca son istenen yere gidilir; her adım ayrı ayrı yüklenmez. */
function seek(s, play) {
  const v = X.v; if (!v) return; s = Math.max(0, Math.min(s, total() - 0.5)); X.want = s;
  if (v.readyState && !v.seeking) v.currentTime = s; if (!v.readyState) X.first = s; rouse();
  if (play && v.paused) v.play().catch(() => {}); head();
}
/** Sürüklerken asıl video indirmeyi bırakır, internet önizlemeye kalır; bırakınca sürer. */
const lull = () => { if (X.v && !X.lull) { X.lull = true; rest(X.v); } }, rouse = () => { if (X?.lull) { X.lull = false; wake(X.v, X.want ?? X.v.currentTime); } };
// Telefon sesli videoyu yalnızca dokunulan anda açtırır: yayına dokunulduğu an boş video hazırlanır, yayın sonra ona takılır.
let fresh = null;
document.addEventListener("click", (e) => { if (!e.target.closest?.('a[href^="#/yayin/"], [data-a="clipAir"]')) return; warm(); fresh = document.createElement("video"); fresh.className = "watch"; fresh.playsInline = true; fresh.load(); fresh.play().catch(() => {}); }, true);
/** Yayın kendiliğinden başlar. Tarayıcı sese izin vermezse sessiz başlar; ona da izin yoksa oynat düğmesi çıkar. */
function run(me, hush) {
  const v = me.v; if (X !== me || !v || me.up) return; if (hush) v.muted = true;
  v.play().catch((e) => { if (X === me && me.v === v && !me.up && e.name === "NotAllowedError") hush ? ((me.up = true), playBtn()) : run(me, true); });
}
function playBtn() {
  const wait = !X.up && !X.lost, on = wait || (X.v && !X.v.paused), b = $("#aplay"), box = $("#avbox"); if (b) { b.innerHTML = icon(on ? "pause" : "play"); b.setAttribute("aria-label", on ? "Durdur" : "Oynat"); }
  box?.classList.toggle("wait", wait); box?.classList.toggle("halt", !on); const l = $("[data-look]"); if (l) set(l, on ? `${icon("pause")} Durdur` : `${icon("play")} Kesiti izle`);
}
// ---- izleme kalitesi: seçim bütün yayınlarda hatırlanır, 0 otomatik ----
const wish = () => store.get("watchq", 0);
/** Yayının verdiği kaliteler bir kez okunur; kesit penceresi de buradan alır */
const kinds = (me) => (me.kinds ||= grades(me.src, 0).then((l) => { me.all = l; me.grades = l.filter((x) => x.h >= 360); if (X === me) { gradeBtn(); if (me.C) drawCut(); } return l; }).catch((e) => { me.kinds = null; throw e; }));
const fits = (q) => X.all?.find((x) => x.h <= q) || X.all?.at(-1);
function gradeBtn() {
  const b = $("#aq"), v = X?.v; if (!b || !v) return; const now = Math.min(v.videoWidth, v.videoHeight), to = wish() && fits(wish()); b.hidden = !now;
  b.classList.toggle("go", !!to && to.h !== now); b.setAttribute("aria-label", `İzleme kalitesi: ${to ? to.name : "otomatik"}`);
}
/** Dişlinin altındaki küçük liste */
async function gradeMenu() {
  const me = X; if (!me?.v) return; let l = me.all; if (!l) try { l = await kinds(me); } catch { return toast("Kaliteler şu an alınamadı, birazdan yeniden dene."); } if (X !== me) return;
  const on = wish() ? fits(wish())?.h : 0, now = Math.min(me.v.videoWidth, me.v.videoHeight), m = $("#agm");
  m.innerHTML = [{ h: 0, name: on ? "Otomatik" : `Otomatik <small>${l.find((x) => x.h === now)?.name || ""}</small>` }, ...l].map((x) => `<button type="button" role="menuitemradio" data-a="airSet" data-q="${x.h}" aria-checked="${x.h === on}"><span>${x.name}</span>${x.h === on ? icon("check") : ""}</button>`).join(""); m.hidden = false; $("#aq").setAttribute("aria-expanded", "true");
}
const menuOff = () => { const m = $("#agm"); if (!m || m.hidden) return false; m.hidden = true; $("#aq").setAttribute("aria-expanded", "false"); return true; };
document.addEventListener("click", (e) => { if (!e.target.closest?.("#agm") && menuOff()) { e.stopPropagation(); e.preventDefault(); } }, true); // dışına dokununca yalnızca liste kapanır
document.addEventListener("keydown", (e) => { if (e.key === "Escape") menuOff(); });
function setGrade(q) { store.set("watchq", q); if (X?.v) { X.narrow = 0; choose(X.v, q); gradeBtn(); } }
function wireVideo(v) {
  v.onresize = gradeBtn;
  v.addEventListener("narrow", () => { if (X?.v === v && ++X.narrow === 2) toast(`İnternet ${fits(wish())?.name || wish() + "p"} için yetmiyor.`, "Otomatik yap", () => setGrade(0)); });
  v.onseeked = () => { if (X?.v !== v) return; if (X.want !== null && Math.abs(v.currentTime - X.want) > 0.3 && v.readyState) v.currentTime = X.want; else X.want = null; head(); };
  v.onloadedmetadata = () => { if (X?.first !== undefined && X.v === v) { const s = X.first; delete X.first; seek(s); } };
  v.ontimeupdate = () => { if (X?.v !== v) return; if (!v.seeking && X.want !== null && Math.abs(v.currentTime - X.want) < 2) X.want = null; head(); };
  v.onplay = v.onpause = () => { if (X?.v === v) playBtn(); }; v.onplaying = () => { if (X?.v === v && !X.up) { X.up = true; playBtn(); } }; v.oncanplay = () => { if (X?.v === v && !X.up && v.paused) run(X, v.muted); };
  v.onended = () => { if (X?.v === v && X.C) seek(X.C.a, true); };
  v.ondurationchange = () => { if (X?.v === v) { clearTimeout(X.grow); X.grow = setTimeout(drawChart, 300); } };
  v.addEventListener("dated", () => { if (X?.v === v) { const k = JSON.stringify(datesOf(v)); if (k !== X.dk) { X.dk = k; shape(); drawAll(); } } });
  v.onvolumechange = () => { const b = $("#amute"); if (b) { b.classList.toggle("off", v.muted); b.setAttribute("aria-label", v.muted ? "Sesi aç" : "Sesi kapat"); } $("#aloud")?.toggleAttribute("hidden", !v.muted); };
}
async function start(me) {
  me.on = true; me.narrow = 0; const box = $("#avbox"), say = (html) => { if (X === me) box.querySelector(".vbox").innerHTML = html; };
  const fail = (m) => { me.v = null; say(onAir() ? `<iframe class="watch" src="https://player.kick.com/${esc(who().slug)}" allow="autoplay; fullscreen" allowfullscreen title="Kick oynatıcısı"></iframe>` : `<div class="watch nov"><p>${esc(m)}</p><a class="btn sun" href="https://kick.com/${esc(who().slug)}/videos/${me.id}" target="_blank" rel="noopener">Kick'te aç</a></div>`); me.lost = m; drawAll(); playBtn(); render(); };
  if (!me.a.open && !onAir()) return fail("Bu yayını yalnızca kanalın aboneleri izleyebiliyor.");
  let src = me.a.master;
  if (!src) try { src = await address(me.a); } catch (e) { if (X === me) fail(e.message); return; }
  if (X !== me) return;
  if (fresh) box.querySelector("video").replaceWith(fresh); fresh = null; const v = (me.v = box.querySelector("video")), grow = onAir(); v.poster = thumbOf(me.a); wireVideo(v);
  let tried = false; const go = (s) => attach(v, (me.src = s), async () => { if (X !== me) return; if (tried) return fail("Yayın bu cihazda açılamadı."); tried = true; try { go((await backend.air("open", { id: me.id })).master); } catch (e) { fail(e.message); } }, null, { grow, fit: true, q: wish(), ...(me.first !== undefined ? { at: me.first } : me.jump !== undefined ? { at: me.jump } : grow ? {} : { at: left.get(me.id) || 0 }) });
  await go(src);
  run(me); kinds(me).catch((e) => console.warn("Kaliteler:", e));
}

// ---- hızlı önizleme: küçük kalitede ikinci bir görüntü, asıl video beklemeden istenen kareyi gösterir ----
const goals = new WeakMap();
function aim(v, s) { // son istenen kareye gider; aradakiler atlanır
  if (s !== undefined && v.duration && s > v.duration - 0.02 && s < total()) return eye(v, s); // yayın bu arada uzamış, liste yenilenir
  if (s !== undefined) goals.set(v, s); const to = goals.get(v); if (to === undefined || !v.readyState || v.seeking || v.dataset.at === String(to)) return;
  v.dataset.at = to; if (Math.abs(v.currentTime - to) > 0.03) v.currentTime = to;
}
function eye(v, s) {
  v.muted = true; v.playsInline = true; goals.set(v, s); v.onseeked = () => { if (!X?.C?.busy) aim(v); };
  v.onloadeddata = async () => { v.onloadeddata = null; try { await v.play(); } catch { /* izin yoksa kare yine gelir */ } v.pause(); delete v.dataset.at; aim(v); }; // iPhone bir kez oynatılmadan kare çizmiyor
  attach(v, X.src, () => {}, null, { low: true, at: s });
}
/** Çizelgede sürüklerken: asıl videonun üstünde önizleme gezer, parmak kalkınca asıl video oraya gider. */
function glide(s) {
  X.want = s; head(); clearTimeout(X.idle); lull(); let p = X.peek; if (p) { if (X.dozed) { X.dozed = false; wake(p, s); } return aim(p, s); }
  p = X.peek = document.createElement("video"); p.className = "watch"; const w = document.createElement("div"); w.className = "peek"; w.append(p); $("#avbox .vbox").append(w); eye(p, s);
}
function land() { const p = X.peek, me = X; if (!p) return; X.dozed = true; rest(p); const off = () => { if (!X?.hold) p.parentElement?.classList.add("off"); }; X.v.addEventListener("seeked", off, { once: true }); clearTimeout(X.idle); X.idle = setTimeout(() => { if (X === me) drop(); }, 8000); }
function drop() { clearTimeout(X.idle); X.dozed = false; if (X.peek) { detach(X.peek); X.peek.parentElement.remove(); X.peek = null; } }

// ---- kesit ----
const LENS = [[30, "30 sn"], [60, "1 dk"], [120, "2 dk"], [300, "5 dk"], [600, "10 dk"]];
/** Ekrandaki karenin kopyası; bitiş görüntüsü inene kadar onun yerinde durur */
const still = (v) => { try { const c = document.createElement("canvas"); c.width = 480; c.height = Math.round((480 * v.videoHeight) / v.videoWidth); c.getContext("2d").drawImage(v, 0, 0, c.width, c.height); return c.toDataURL("image/jpeg", 0.7); } catch { return ""; } };
function openCut(a, b) {
  if (!X.v) return toast(X.lost ? "Bu yayının kaydı alınamıyor, kesit çıkarılamaz." : "Yayın daha açılmadı.");
  drop(); const shot = Math.abs(b - here()) < 2 && X.v.readyState > 1 ? still(X.v) : "", C = (X.C = { a: 0, b: 30, name: "", sel: "a", q: store.get("cutq", 0), back: here(), eyes: {} }), me = X; setCut(a, b, true); drawAll(); render(); scrollTo({ top: 0 });
  const box = $("#aends"); box.hidden = false; box.innerHTML = [["a", "Başlangıç"], ["b", "Bitiş"]].map(([q, n]) => `<button type="button" class="end" data-end="${q}" aria-label="${n}, buradan izle"><span class="pic"><video></video></span><span class="endt"><small>${n}</small><b class="num" id="at-${q}"></b></span></button>`).join("");
  for (const q of ["a", "b"]) eye((C.eyes[q] = box.querySelector(`[data-end="${q}"] video`)), spot(q));
  if (shot) C.eyes.b.poster = shot;
  box.onclick = (e) => { const q = e.target.closest("[data-end]")?.dataset.end; if (q) settle(q); };
  C.lap = setInterval(() => { const v = X?.v; if (X?.C === C && v && !C.drag && !v.paused && !v.seeking && X.want === null && v.currentTime >= C.b - 0.05) seek(C.a, true); }, 50); // kesit baştan sona döner
  seek(C.a, true); drawCut();
  if (!me.grades) kinds(me).catch((e) => console.warn("Kaliteler:", e));
}
/** Uçların karesi: ilk görüntü ve son görüntü */
const spot = (q) => (q === "a" ? X.C.a : Math.max(X.C.a, X.C.b - 0.08));
/** Uç yerine oturunca kesit oradan oynar: başlangıçta baştan, bitişte son 4 saniyeden. Elle durdurulduysa durmuş kalır. */
function settle(q) { const C = X.C; C.sel = q; seek(q === "b" ? Math.max(C.a, C.b - 4) : C.a, !C.still); drawCut(); }
function shut() { const C = X?.C; if (!C) return; clearInterval(C.lap); Object.values(C.eyes).forEach(detach); X.C = null; const b = $("#aends"); if (b) { b.hidden = true; b.innerHTML = ""; } }
function setCut(a, b, fit, moved = "a") {
  const C = X.C, d = Math.floor(total()); C.bad = ""; a = Math.round(a); b = Math.round(b);
  b = Math.max(1, Math.min(b, d)); a = Math.max(0, Math.min(a, d - 1)); if (b <= a) moved === "a" ? (a = Math.max(0, b - 1)) : (b = Math.min(d, a + 1));
  if (b - a > LONGEST) { moved === "a" ? (a = b - LONGEST) : (b = a + LONGEST); if (!C.told) { C.told = true; toast("Tek kesit en çok 1 saat olabilir."); } }
  C.a = a; C.b = b; if (fit) { const pad = Math.max(20, (b - a) * 0.45); C.win = [Math.max(0, a - pad), Math.min(d, b + pad)]; }
}
/** Yayının kopup döndüğü yer; kesit bunun iki yanına birden uzanamaz */
const broken = () => (dated() || []).slice(1).map((x) => x[0]).find((p) => p > X.C.a + 0.05 && p < X.C.b - 0.05);
function drawCut(skip) {
  const C = X?.C, el = $("#acut"); if (!C || !el) return; const w = Math.round(el.clientWidth), [lo, hi] = C.win, k = (p) => ((p - lo) / (hi - lo)) * 100;
  const key = [w, lo, hi, X.chat.length, X.loud?.known].join(), pl = el.querySelector(".pl"); if (pl.dataset.key !== key) { pl.dataset.key = key; const p = plot(w, lo, hi, true); pl.innerHTML = p.svg; $("#acutsay").textContent = { loud: "Çubuklar sesin yüksekliğini gösterir.", chat: "Çubuklar sohbetin hızını gösterir." }[p.rows[0]?.k] || ""; } // sürüklerken boşuna çizilmez
  el.querySelector(".keep").style.cssText = `left:${k(C.a)}%;right:${100 - k(C.b)}%`; for (const [q, at, n] of [["a", C.a, "Başlangıç"], ["b", C.b, "Bitiş"]]) { const h = el.querySelector(`[data-h="${q}"]`); h.style.left = k(at) + "%"; h.setAttribute("aria-valuenow", at); h.setAttribute("aria-valuetext", hms(at)); const t = $(`#at-${q}`); if (t) { t.textContent = hms(at); t.closest(".end").classList.toggle("on", C.sel === q); aim(C.eyes[q], spot(q)); } }
  $("#afine").textContent = C.sel === "a" ? "Başlangıcı kaydır" : "Bitişi kaydır";
  $("#acutlen").textContent = words(C.b - C.a); document.querySelectorAll("#alens [data-len]").forEach((x) => x.setAttribute("aria-pressed", +x.dataset.len === C.b - C.a));
  const g = X.grades || []; if (C.q && g.length && !g.some((x) => x.h === C.q)) C.q = g.find((x) => x.h < C.q)?.h || 0; set($("#agrade"), g.length ? gradeHtml(g, C.q, C.b - C.a) : '<span class="small dim"><i class="busy"></i> Kaliteler geliyor</span>');
  const R = ranger($("#ahand")); if (skip !== "from") R.write("from", C.a); if (skip !== "to") R.write("to", C.b);
  const gap = broken(), bad = $("#acutbad"), note = gap !== undefined ? `<p class="note warn">Yayın ${hms(gap)} anında kopup geri gelmiş. Kesit bunun bir yanında kalmalı.</p><div class="two"><button type="button" class="btn near" data-side="a">Öncesini al</button><button type="button" class="btn near" data-side="b">Sonrasını al</button></div>` : C.bad ? `<p class="note warn">${esc(C.bad)}</p>` : ""; set(bad, note);
  const ok = $("#acutok"); if (ok) { ok.textContent = C.busy ? "Kaydediliyor…" : `Kaydet (${words(C.b - C.a)})`; ok.disabled = C.busy || gap !== undefined; } head();
}
const cutHtml = () => `<section class="stack cutter"><div class="row"><h2 class="grow">Kesit</h2><span class="lenbox" id="acutlen"></span><button type="button" class="chip" data-look>${icon("play")} Kesiti izle</button></div>
  <p class="small dim">Sarı uçları sürükle. İlk ve son görüntü üstte değişir. <span id="acutsay"></span></p>
  <div class="cut1" id="acut"><div class="pl"></div><span class="keep"></span><i class="now"></i>${[["a", "Başlangıç"], ["b", "Bitiş"]].map(([q, n]) => `<button type="button" class="h ${q}" data-h="${q}" role="slider" aria-label="${n}"></button>`).join("")}</div><div id="acutbad" class="stack" role="status"></div>
  <div class="nud"><b id="afine"></b><div>${[-5, -1, 1, 5].map((k) => `<button type="button" data-nud="${k}" aria-label="${Math.abs(k)} saniye ${k < 0 ? "geri" : "ileri"}">${k > 0 ? "+" : "−"}${Math.abs(k)} sn</button>`).join("")}</div></div>
  <div><p class="small dim" style="margin-bottom:8px">Uzunluk (bitişten geriye doğru)</p><div class="lens" id="alens">${LENS.map(([s, n]) => `<button type="button" class="chip" data-len="${s}">${n}</button>`).join("")}</div></div>
  <div class="two"><button type="button" class="btn near" data-more="a">${icon("left")} 30 sn öncesi</button><button type="button" class="btn near" data-more="b">30 sn sonrası ${icon("right")}</button></div>
  <div><p class="small dim" style="margin-bottom:8px">Görüntü kalitesi</p><div id="agrade"></div></div>
  <details class="hand"><summary>Saati elle yaz ${icon("down")}</summary><div class="stack" id="ahand">${boxes("from", "Başlangıç")}${boxes("to", "Bitiş")}</div></details>
  <input type="text" id="acutname" maxlength="120" autocomplete="off" placeholder="Kesitin adı (boş bırakabilirsin)" aria-label="Kesitin adı" value="${esc(X.C.name)}"></section>`;
function wireCut(box) {
  const el = $("#acut"); let grab = null, slide = 0;
  const drag = () => { // kenara dayanınca çizelge o yöne açılır
    if (!grab) return; const r = el.getBoundingClientRect(), [lo, hi] = X.C.win, d = total(), f = (grab.x - r.left) / r.width, push = (hi - lo) * 0.035;
    if (f < 0.04 && lo > 0) X.C.win = [Math.max(0, lo - push), hi]; else if (f > 0.96 && hi < d) X.C.win = [lo, Math.min(d, hi + push)];
    const p = X.C.win[0] + Math.min(1, Math.max(0, f)) * (X.C.win[1] - X.C.win[0]); if (Math.round(p) !== X.C[grab.q] || f < 0.04 || f > 0.96) { setCut(grab.q === "a" ? p : X.C.a, grab.q === "b" ? p : X.C.b, false, grab.q); drawCut(); }
  };
  el.onpointerdown = (e) => { const r = el.getBoundingClientRect(), p = X.C.win[0] + ((e.clientX - r.left) / r.width) * (X.C.win[1] - X.C.win[0]), q = e.target.dataset.h || (Math.abs(p - X.C.a) < Math.abs(p - X.C.b) ? "a" : "b"); e.preventDefault(); el.setPointerCapture(e.pointerId); X.C.drag = true; X.C.sel = q; X.v.pause(); lull(); grab = { q, x: e.clientX }; el.classList.add("hold"); slide = setInterval(drag, 70); drag(); };
  el.onpointermove = (e) => { if (grab) { grab.x = e.clientX; drag(); } };
  el.onpointerup = el.onpointercancel = () => { if (!grab) return; const q = grab.q; grab = null; clearInterval(slide); el.classList.remove("hold"); if (!X?.C) return; X.C.drag = false; setCut(X.C.a, X.C.b, true); settle(q); };
  el.onkeydown = (e) => { const q = e.target.dataset.h, k = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageUp: 30, PageDown: -30 }[e.key]; if (q && k) { e.preventDefault(); nudge(q, k); } };
  const nudge = (q, k) => { setCut(X.C.a + (q === "a" ? k : 0), X.C.b + (q === "b" ? k : 0), true, q); settle(q); };
  box.onclick = (e) => {
    const n = e.target.closest("[data-nud]"), l = e.target.closest("[data-len]"), m = e.target.closest("[data-more]"), now = e.target.closest("[data-now]")?.dataset.now;
    const gr = e.target.closest("[data-grade]"); if (gr) { X.C.q = +gr.dataset.grade; return drawCut(); }
    const side = e.target.closest("[data-side]")?.dataset.side; if (side) { const g = broken(); side === "a" ? setCut(X.C.a, Math.floor(g), true, "b") : setCut(Math.ceil(g), X.C.b, true, "a"); return settle("a"); }
    if (n) nudge(X.C.sel, +n.dataset.nud); else if (m) nudge(m.dataset.more, m.dataset.more === "a" ? -30 : 30);
    else if (l) { const s = +l.dataset.len, b = Math.max(X.C.b, Math.min(s, Math.floor(total()))); setCut(b - s, b, true); settle("a"); }
    else if (now) { const p = here(); setCut(now === "from" ? p : X.C.a, now === "to" ? Math.ceil(p) : X.C.b, true, now === "from" ? "a" : "b"); settle(now === "from" ? "a" : "b"); }
    else if (e.target.closest("[data-look]")) { const on = !X.v.paused; X.C.still = on; on ? X.v.pause() : seek(X.C.a, true); }
  };
  const R = ranger($("#ahand"));
  box.oninput = (e) => { if (e.target.id === "acutname") X.C.name = e.target.value; else if (e.target.closest("#ahand")) { const k = R.tidy(e.target); clearTimeout(X.typed); X.typed = setTimeout(() => { if (X?.C) apply(k); }, 900); } };
  // yazılan uç öbüründen çok uzaksa öbürü de aynı uzunlukla peşinden gelir
  const apply = (k) => { let a = R.read("from"), b = R.read("to"); const len = X.C.b - X.C.a; if (b <= a || b - a > LONGEST) k === "from" ? (b = a + len) : (a = Math.max(0, b - len)); setCut(a, b, true, k === "from" ? "a" : "b"); X.C.sel = k === "from" ? "a" : "b"; settle(X.C.sel); };
  box.onchange = (e) => { const k = e.target.closest("#ahand") && e.target.closest(".tm")?.dataset.t; if (k) { clearTimeout(X.typed); apply(k); } };
}
async function saveCut() {
  const me = X, C = me?.C; if (!C || C.busy) return; clearTimeout(me.typed);
  C.busy = true; me.v.pause(); drawCut(); render();
  try {
    const thumb = (C.eyes.a.videoHeight >= 300 && (await picture(C.eyes.a, C.a))) || (await picture(me.v, C.a)), c = await backend.vod("add", { url: `https://kick.com/${who().slug}/videos/${me.id}`, from: C.a, to: C.b, title: C.name.trim() || `${who().name}, ${hms(C.a)}`, thumb, q: C.q }); store.set("cutq", C.q);
    S.clips.set(c.id, c); if (X !== me) return toast("Kesit kaydedildi"); shut(); drawAll(); render(); seek(C.back);
    const t = target(); sheet("Kesit hazır", `<div class="row">${thumb ? `<img src="${thumb}" alt="" style="width:132px;border-radius:18px">` : ""}<p class="grow"><b>${esc(c.title)}</b><br><span class="small dim">${words(C.b - C.a)} · ${dateShort(c.created)}${C.q ? ` · ${me.grades?.find((x) => x.h === C.q)?.name || C.q + "p"}` : ""}</span></p></div><p class="small dim">Klipler sayfasında yayının gününde duruyor, ekipteki herkes görür. Kick bu yayını ${dayName(dayOf(me.a.start + 30 * 86400000))} civarında siliyor; kesiti kullandığın videoyu o güne kadar hazırla.</p><button class="btn main wide" data-a="toProject" data-id="${esc(c.id)}">${icon("plus")} ${t ? esc(t.name) + " projesine ekle" : "Projeye ekle"}</button><div class="two"><button class="btn" data-a="airClip" data-id="${esc(c.id)}">${icon("play")} Klibi aç</button><button class="btn" data-close>Yayına dön</button></div>`, { closed: () => setTimeout(() => { if (X === me && !me.C && !$("#sheet").open && me.v) me.v.play().catch(() => {}); }, 400) });
  } catch (e) { C.busy = false; C.bad = e.message; Object.values(C.eyes).forEach((x) => delete x.dataset.at); if (X === me) { drawCut(); render(); $("#acutbad")?.scrollIntoView({ block: "center", behavior: "smooth" }); } else oops(e); }
}

// ---- sayfa ----
function drawAll() {
  const el = $("#abody"); if (!X || !el) return;
  el.parentElement.classList.toggle("cutting", !!X.C); el.parentElement.classList.toggle("lost", !!X.lost);
  if (X.C) { el.onclick = el.oninput = el.onchange = null; el.innerHTML = cutHtml(); wireCut(el); drawCut(); playBtn(); return; }
  if (!$("#aplot")) {
    el.oninput = el.onchange = null;
    el.innerHTML = `<section><div class="row" style="min-height:44px"><h2 class="grow">Çizelge</h2><div class="chips flow" id="aspan"></div></div><div class="sees" id="asee" role="group" aria-label="Görünen veriler"></div><div class="aplot" id="aplot" tabindex="0" role="slider" aria-label="Yayında gezin" aria-valuemin="0"><div id="alabs"></div><div class="pl"></div><div class="tk"></div><div class="pins"></div><i class="now"></i><output class="bub" hidden></output></div><p class="small dim tip" style="margin-top:6px">Parmağını çizelgede sürükle, yayın o ana gider.</p></section><section id="amoms"></section><section id="awhy"></section><button class="btn wide" data-a="profile" data-id="${X.a.streamer_id}">${icon("user")} ${esc(who().name)}, geçmiş yayınları</button>`;
    wireChart($("#aplot")); el.onclick = (e) => {
      const see = e.target.closest("[data-see]"), s = e.target.closest("[data-span]"), g = e.target.closest("[data-go]"), c = e.target.closest("[data-cut]");
      if (see) flip(see.dataset.see); else if (s) { X.span = +s.dataset.span; X.mid = here(); drawChart(); } else if (g) { seek(snap(X.v, X.moms[g.dataset.go].from), true); scrollTo({ top: 0, behavior: "smooth" }); } else if (c) { const m = X.moms[c.dataset.cut]; openCut(m.from, m.to); }
    };
  }
  drawChart();
  const m = X.moms; set($("#amoms"), `<div class="dayhead"><h2>Öne çıkan anlar</h2>${working() && m.length ? '<i class="busy"></i>' : ""}</div>${m.length ? `<div class="stack" style="gap:8px">${m.map((x, i) => `<div class="mom"><button class="pick" data-go="${i}"><span class="no">${i + 1}</span><span class="grow"><b class="num">${hms(x.p)}</b><span class="small" style="display:block">${esc(x.why.slice(0, 2).join(". "))}</span>${x.title ? `<span class="small dim cut" style="display:block">“${esc(x.title)}”</span>` : ""}</span>${icon("play")}</button><button class="round add" data-cut="${i}" aria-label="${hms(x.p)} anından kesit al">${icon("cut")}</button></div>`).join("")}</div>` : `<p class="dim">${!KINDS.some(([k]) => sees(k)) ? "Bütün veriler kapalı. Çizelgenin üstündeki düğmelerden birini açınca anlar burada sıralanır." : working() ? "Yayın inceleniyor, hareketli anlar birazdan burada." : "Bu yayında öne çıkan bir an bulunamadı; baştan sona aynı hızda geçmiş."}</p>`}`);
  const sig = signals(X.a).filter((s) => sees(s.k === "chat" ? "chat" : "crowd")).slice(0, 4); set($("#awhy"), sig.length ? `<div class="dayhead"><h2>Her zamankinden farkı</h2></div><div class="stack" style="gap:8px">${sig.map((s) => { const [a, b] = SAY[s.k](s); return `<div class="diff"><span class="odd">${times(s.x)} kat</span><span><b>${a[0].toLocaleUpperCase("tr") + a.slice(1)}</b><span class="small dim" style="display:block">${b}</span></span></div>`; }).join("")}</div>` : "");
}
/** Bir veriyi gösterir ya da gizler; seçim hesaba kaydolur */
function flip(k) {
  const off = unseen(), name = KINDS.find((x) => x[0] === k)[1], on = off.delete(k); if (!on) off.add(k); saveUnseen(off); shape(); drawAll(); if (on && READ[k]) listen(X, k);
  if (!on) toast(`${name} kapatıldı. Açtığın hiçbir yayında görünmez.`, "Geri aç", () => { if (X?.a && !sees(k)) flip(k); });
}
function wireChart(el) {
  const at = (e) => { const r = el.getBoundingClientRect(); return X.win[0] + Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * (X.win[1] - X.win[0]); }, bub = el.querySelector(".bub"), yell = (p) => { const k = (X.win[1] - X.win[0]) / Math.max(20, el.clientWidth / 6); return sees("loud") && X.loud?.list.some((s) => s.i + 3 > p - k / 2 && s.i < p + k / 2); }, fun = (p) => { const k = Math.max(STRIDE, (X.win[1] - X.win[0]) / Math.max(20, el.clientWidth / 6)); return sees("laugh") ? Math.max(0, ...X.giggles.filter((g) => g[0] + STRIDE > p - k / 2 && g[0] < p + k / 2).map((g) => g[1] || 0)) : 0; }; // parmağın altındaki çubuğun değeri
  const tell = (p) => { const k = ((p - X.win[0]) / (X.win[1] - X.win[0])) * 100, c = chatAt(p), v = crowdAt(p), g = fun(p); bub.hidden = false; bub.style.left = `clamp(74px, ${k}%, calc(100% - 74px))`; bub.innerHTML = `<b class="num">${hms(p)}</b> ${clock(wall(p))}<br>${[c !== null && sees("chat") ? `${fast(c)} mesaj/dk` : "", g ? `${people(g)} kişi güldü` : "", yell(p) ? "bağırma var" : "", v !== null && sees("crowd") ? `${people(v)} izleyici` : ""].filter(Boolean).join(" · ")}`; };
  el.onpointerdown = (e) => { if (e.button) return; el.setPointerCapture(e.pointerId); X.hold = true; el.classList.add("hold"); const p = at(e); X.grab = e.clientX; X.ran = X.v && !X.v.paused; tell(p); if (X.v) { X.v.pause(); X.want = p; head(); } };
  el.onpointermove = (e) => { if (X.hold) { const p = at(e); tell(p); if (X.v && (X.peek || Math.abs(e.clientX - X.grab) > 4)) { X.peek?.parentElement.classList.remove("off"); glide(p); } } else if (e.pointerType === "mouse") tell(at(e)); };
  el.onpointerup = el.onpointercancel = (e) => { if (!X.hold) return; X.hold = false; el.classList.remove("hold"); bub.hidden = true; if (!X.v) return; if (e.type === "pointercancel") { X.want = null; rouse(); if (X.ran) X.v.play().catch(() => {}); return head(); } const s = X.want ?? here(); seek(X.peek && (X.win[1] - X.win[0]) / el.clientWidth > 5 ? snap(X.v, s) : s, true); land(); }; // iptal: sayfa kaydırılıyormuş, yayın yerinden oynamaz
  el.onpointerleave = () => { if (!X.hold) bub.hidden = true; };
  el.onkeydown = (e) => { const k = { ArrowLeft: -10, ArrowRight: 10, PageDown: -60, PageUp: 60 }[e.key]; if (k) { e.preventDefault(); seek(here() + k); } };
}
async function load(me) {
  const [a] = await backend.list("airs", [["id", "eq", me.id]]); if (X !== me) return false; if (!a || !S.streamers.get(a.streamer_id)) return null;
  const was = me.a && onAir(); me.a = { ...a, chat: a.chat?.length >= (me.a?.chat?.length || 0) ? a.chat : me.a.chat }; shape(); drawAll(); if (was && !onAir()) { toast("Yayın bitti. Kaydını izlemeye devam edebilirsin."); render(); }
  return true;
}
/** Sohbet örnekleri birkaç turda tamamlanır, her turda çizelge biraz daha ayrıntılanır. */
async function dig(me, rounds) {
  if (me.busy || me.a.done) return; me.busy = true; drawAll();
  try { for (let i = 0; i < rounds && X === me; i++) { const r = await backend.air("chat", { id: me.id }); if (X !== me) return; if (r.chat.length >= (me.a.chat?.length || 0)) me.a.chat = r.chat; me.a.done = r.done; shape(i > 0); if (!me.C) drawAll(); if (r.done || (i && r.chat.length === me.n)) break; me.n = r.chat.length; } }
  catch (e) { console.warn("Sohbet:", e); } finally { me.busy = false; if (X === me) { shape(); if (!me.C) drawAll(); } }
}
/** Ses yüksekliği ve sohbette gülenler sunucuda ölçülür, parça parça gelir; telefon ne sesi ne sohbeti indirir. Bir kez ölçülen yayın sonraki açılışta hazırdır. */
async function listen(me, k) {
  const E = me?.ears[k]; if (!me?.a || E.on || E.end || !sees(k) || (k === "loud" && !me.a.open && !onAir())) return; E.on = true; E.bad = false; if (!me.C) drawAll(); let idle = 0, lost = false;
  try {
    while (X === me && sees(k) && !document.hidden) {
      const gap = E.curve.indexOf(" "), from = gap < 0 ? E.curve.length : gap, look = k === "laugh" && me.busy, r = await backend.air(k, { id: me.id, from, look }); // look: sohbet çizelgesi çıkarılırken yalnızca eldeki alınır; ikisi birden sorarsa Kick geri çevirir
      if (X !== me) return;
      const was = me[k]?.known || 0; if (r.curve) { E.curve = E.curve.slice(0, r.from || 0) + r.curve; me[k] = READ[k](E.curve); shape(); me.C ? drawCut() : drawAll(); } // gülme her seferinde baştan sona gelir
      if (r.done) { E.end = true; break; } if (look) { while (me.busy && X === me) await new Promise((ok) => setTimeout(ok, 300)); continue; } if (!r.busy && !E.curve.includes(" ")) break;
      if ((me[k]?.known || 0) <= was && ++idle > (r.busy ? 12 : 1)) break; if (r.busy) await new Promise((ok) => setTimeout(ok, 4000));
    }
  } catch (e) { lost = true; console.warn(k === "loud" ? "Ses:" : "Gülme:", e); } finally { E.on = false; E.bad = !me[k]?.known && (lost || E.curve.includes(" ")); if (X === me) { shape(); if (!me.C) drawAll(); } }
}
/** İzleyici sayısı 20 saniyede bir Kick'ten tazelenir */
async function newest() { const me = X; if (!me?.a || document.hidden || !onAir() || !(await freshen([me.a])) || X !== me) return; shape(true); me.C || me.hold ? head() : drawChart(); paint(); }
async function enter(id) {
  const me = (X = { id, a: null, v: null, chat: [], crowd: [], clips: [], moms: [], C: null, span: 0, want: null, ears: { loud: ear(), laugh: ear() }, loud: null, laugh: null, giggles: [] }); if (jump?.id === id) me.jump = jump.at; jump = null;
  const k = known(id); if (k && S.streamers.get(k.streamer_id)) { me.a = k; title(); start(me).catch(oops); } // listeden gelindiyse beklemeden açılır
  const ok = await load(me).catch((e) => { if (X === me) $("#app main").innerHTML = lostHtml(e.message); return false; });
  if (ok === null && X === me) $("#app main").innerHTML = lostHtml("Kick bu yayını kaldırmış olabilir."); if (!ok || X !== me) return;
  render(); playBtn(); if (!me.on) start(me).catch(oops);
  const a = me.a; backend.list("clips", [["streamer_id", "eq", a.streamer_id], ["created", "gte", a.start], ["created", "lt", a.start + ((onAir() ? (Date.now() - a.start) / 1000 : a.dur) + 900) * 1000]], "id,title,created,duration,views").then((l) => { if (X === me) { me.clips = l.filter((c) => !c.id.startsWith("vod-")); shape(); drawAll(); } }).catch(console.warn);
  dig(me, 4); for (const k in READ) listen(me, k); newest(); me.soon = setInterval(newest, 20000);
  let n = 0; me.timer = setInterval(async () => { if (X !== me || document.hidden || !onAir()) return; n++; if (me.C) return; try { await load(me); } catch { /* sıradaki turda */ } if (!(n % 3)) await dig(me, 1); for (const k in READ) listen(me, k); }, 60000);
}
const lostHtml = (m) => `<div class="in"><div class="head"><a class="ico" href="#/canli" aria-label="Geri">${icon("left")}</a><h1>Yayın</h1></div><div class="empty"><b>Yayın bulunamadı</b><p>${esc(m)}</p><a class="btn main" href="#/canli">Yayınlara dön</a></div></div>`;
const title = () => { const a = X?.a, s = a && who(), el = $("#aname"); if (!s || !el) return; const html = `<button type="button" class="row grow whoair" data-a="profile" data-id="${s.id}" aria-label="${esc(s.name)} profili ve geçmiş yayınları"><img class="ava" src="${esc(s.avatar)}" alt=""><span class="grow"><b class="cut">${esc(s.name)} ${icon("right")}</b><span class="small dim cut" style="display:block">${esc(a.title)}</span></span></button><a class="ico" href="https://kick.com/${esc(s.slug)}${onAir() ? "" : "/videos/" + a.id}" target="_blank" rel="noopener" aria-label="Kick'te aç">${icon("link")}</a>`; set(el, html); const v = $("#avbox video"); if (v && !v.poster) v.poster = thumbOf(a); };
export const view = {
  html: () => `<div class="air1"><div class="in airtitle"><a class="ico" href="${jump?.from || "#/canli"}" aria-label="Geri dön">${icon("left")}</a><div class="row grow" id="aname"><span class="dim"><i class="busy"></i> Yayın açılıyor</span></div></div>
    <div class="airtop"><div class="avbox wait" id="avbox" data-a="airPlay"><div class="vbox"><video class="watch" playsinline></video></div><span class="bigplay">${icon("play")}</span><button class="live1" id="alivebtn" data-a="airLive" hidden>CANLI</button><button class="gradeb" id="aq" data-a="airGrade" aria-label="İzleme kalitesi" aria-haspopup="menu" aria-expanded="false" hidden>${icon("gear")}</button><button class="loud" id="aloud" data-a="airMute" hidden>${icon("vol")} Sesi aç</button><span class="over"><button class="ico" id="amute" data-a="airMute" aria-label="Sesi kapat">${icon("vol")}</button><button class="ico" data-a="airFull" aria-label="Tam ekran">${icon("full")}</button></span></div>
      <div class="gmenu" id="agm" role="menu" aria-label="İzleme kalitesi" hidden></div><div class="airbar"><button data-a="airHop" data-n="-60" aria-label="1 dakika geri">−1 dk</button><button data-a="airHop" data-n="-10" aria-label="10 saniye geri">−10 sn</button><button class="go" id="aplay" data-a="airPlay" aria-label="Oynat">${icon("play")}</button><button data-a="airHop" data-n="10" aria-label="10 saniye ileri">+10 sn</button><button data-a="airHop" data-n="60" aria-label="1 dakika ileri">+1 dk</button></div><p class="anow" id="anow"></p><div class="ends" id="aends" hidden></div></div>
    <div class="in stack" id="abody"></div></div>`,
  draw: title, enter,
  leave: () => { if (!X) return; if (X.v && !onAir()) left.set(X.id, X.v.currentTime + 60 < total() ? here() : 0); shut(); drop(); clearInterval(X.timer); clearInterval(X.soon); clearTimeout(X.typed); if (X.v) detach(X.v); X = null; },
  dock: () => (!X?.a || (X.lost && !X.C) ? "" : X.C ? `<div class="dock cutdock"><button class="btn" data-a="airCutOff">Vazgeç</button><button class="btn main" id="acutok" data-a="airCutSave" ${X.C.busy || broken() !== undefined ? "disabled" : ""}>${X.C.busy ? "Kaydediliyor…" : `Kaydet (${words(X.C.b - X.C.a)})`}</button></div>` : `<div class="dock"><span class="grow"><b>Son 30 saniye hazır</b><br><span class="small">İstersen uzatırsın</span></span><button class="btn sun" data-a="airCut">${icon("cut")} Kesit al</button></div>`),
};
// Pencerede bir klip oynarsa yayın susar, pencere kapanınca sürer.
document.addEventListener("play", (e) => { if (X?.v && !X.v.paused && e.target.closest?.("#sheet")) { X.v.pause(); X.sheet = true; } }, true);
$("#sheet").addEventListener("close", () => { if (X?.sheet) { X.sheet = false; X.v?.play().catch(() => {}); } });
// Telefonda başka uygulamaya geçip dönünce yayın kaldığı yerden sürer.
document.addEventListener("visibilitychange", () => { newest(); if (X?.a && !document.hidden) for (const k in READ) listen(X, k); const v = X?.v; if (!v) return; if (document.hidden) X.ran2 = !v.paused; else if (X.ran2 && v.paused) v.play().catch(() => {}); });
addEventListener("resize", () => { if (X?.a) X.C ? drawCut() : drawChart(); });
document.addEventListener("fullscreenchange", () => { if (X?.v) X.v.controls = !!document.fullscreenElement; });
export const actions = {
  airPlay: (d, el, e) => { if (!X?.v || e.target.closest("iframe") || document.fullscreenElement) return; const v = X.v; if (!X.up) return void v.play().catch(() => {}); if (X.C) X.C.still = !v.paused; v.paused ? v.play().catch(oops) : v.pause(); }, airHop: (d) => { if (X?.v) seek(here() + +d.n); }, airLive: () => { if (X?.v) { X.mid = null; seek(snap(X.v, total() - BEHIND), true); } },
  airGrade: gradeMenu, airSet: (d) => { menuOff(); setGrade(+d.q); },
  airMute: () => { if (X?.v) X.v.muted = !X.v.muted; }, airCut: () => { const b = Math.max(1, Math.round(here())); openCut(Math.max(0, b - 30), b); }, airCutOff: () => { const at = X.C.back; shut(); drawAll(); render(); seek(at, true); }, airCutSave: saveCut,
  airFull: async () => { const b = $("#avbox"), v = X?.v; if (document.fullscreenElement) return document.exitFullscreen(); if (b.requestFullscreen) { await b.requestFullscreen(); screen.orientation?.lock?.("landscape").catch(() => {}); } else v?.webkitEnterFullscreen?.(); },
};
