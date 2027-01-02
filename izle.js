// Yayın ekranı: canlı ya da bitmiş yayını izleme, sohbet ve izleyici çizelgesinde gezinme, öne çıkan anlar ve kesit alma.
import { backend } from "./backend.js";
import { chunk, middle, talk } from "./akis.js";
import { boxes, picture, ranger, words } from "./kirp.js";
import { attach, BEHIND, datesOf, detach } from "./player.js";
import { S, render, target } from "./state.js";
import { alive, signals, SAY, thumbOf, times } from "./yayinlar.js";
import { $, clock, count, dateShort, dayName, esc, icon, oops, sheet, toast } from "./ui.js";
import { dayOf } from "./kick.js";

const LONGEST = 3600;
/** Değişmeyen yere dokunmaz; basılı tutulan düğme elin altından kaymaz */
const set = (el, html) => { if (el.dataset.h !== html) { el.dataset.h = html; el.innerHTML = html; } };
const two = (x) => String(x).padStart(2, "0");
export const hms = (s) => { s = Math.max(0, Math.round(s)); return `${Math.floor(s / 3600)}:${two(Math.floor((s % 3600) / 60))}:${two(s % 60)}`; };
const fast = (r) => (r >= 10 ? count(Math.round(r)) : r.toFixed(1).replace(".", ",").replace(",0", ""));

let X = null; // açık yayın: {id, a: satır, v, chat: [[baş, son, hız]], crowd: [[yer, izleyici]], clips, moms, C: kesit, span: çizelgede görünen süre (0: tümü)}
const row = () => X?.a, who = () => S.streamers.get(row()?.streamer_id), onAir = () => !!row() && alive(row());

// ---- videodaki yer <-> yayının saati ----
const dated = () => (X.v && datesOf(X.v)) || null;
/** Yayının başından geçen saniye -> videodaki saniye (yayın koptuysa arası videoda yoktur) */
function place(s) { const d = dated(); if (!d) return s; const ms = X.a.start + s * 1000; let i = d.findLastIndex((x) => x[1] <= ms); if (i < 0) i = 0; return Math.max(0, Math.min(d[i][0] + (ms - d[i][1]) / 1000, d[i + 1]?.[0] ?? Infinity)); }
/** Videodaki saniye -> gerçek saat */
function wall(p) { const d = dated(); if (!d) return X.a.start + p * 1000; const x = d[Math.max(0, d.findLastIndex((y) => y[0] <= p))]; return x[1] + (p - x[0]) * 1000; }
const total = () => { const d = X.v?.duration; return Number.isFinite(d) && d > 0 ? d : onAir() ? Math.max(X.a.dur, (Date.now() - X.a.start) / 1000) : X.a.dur || 1; };
const here = () => X.want ?? X.v?.currentTime ?? 0;

// ---- veriyi çizelgeye hazırlama ----
function shape(keep) {
  const a = X.a; X.chat = talk(a).map(([t, r, w]) => [place(t - w), place(t), r]); X.crowd = chunk(a.crowd, 4).filter((x) => x[1] >= 0).map((x) => [place(x[0]), x[1]]);
  if (!keep || !X.moms.length) X.moms = moments(X.chat, X.crowd, X.clips.map((c) => { const b = place((c.created - a.start) / 1000 - 4); return { ...c, a: Math.max(0, b - c.duration), b }; }), total());
}
const chatAt = (p) => { let best = null, d = Infinity; for (const c of X.chat) { const k = p < c[0] ? c[0] - p : p > c[1] ? p - c[1] : 0; if (k < d) { d = k; best = c; if (!k) break; } } return best && d < 300 ? best[2] : null; };
const crowdAt = (p) => { const l = X.crowd, i = l.findIndex((x) => x[0] >= p); if (!l.length || (i === 0 && l[0][0] - p > 180)) return null; if (i <= 0) return p - l.at(-1)[0] > 300 && !i ? null : (i ? l.at(-1) : l[0])[1]; const [a, b] = [l[i - 1], l[i]]; return Math.round(a[1] + ((b[1] - a[1]) * (p - a[0])) / (b[0] - a[0] || 1)); };

/** Öne çıkan anlar: sohbetin hızlandığı, izleyicinin en çok olduğu ya da sıçradığı, izleyenlerin klip aldığı yerler. Birbirine yakın olanlar birleşir. */
export function moments(chat, crowd, clips, dur) {
  const found = [], apart = (list, p, gap) => list.every((x) => Math.abs(x.p - p) > gap), base = Math.max(1, middle(chat.map((c) => c[2])));
  const hot = chat.map(([a, b, r]) => { const near = chat.filter((c) => Math.abs(c[1] - b) < 1200).map((c) => c[2]); return { p: (a + b) / 2, r, x: r / Math.max(near.length > 4 ? middle(near) : base, base * 0.5, 2) }; }).filter((h) => h.x >= 1.8 && h.r >= 8).sort((a, b) => b.x * Math.sqrt(b.r) - a.x * Math.sqrt(a.r));
  const peaks = []; for (const h of hot) if (peaks.length < 6 && apart(peaks, h.p, 180)) peaks.push(h);
  for (const h of peaks) found.push({ p: h.p, from: h.p - 30, to: h.p + 15, score: h.x, why: `Sohbet ${times(h.x)} kat hızlandı` });
  if (crowd.length > 4) {
    const top = crowd.reduce((a, b) => (b[1] > a[1] ? b : a)), low = Math.min(...crowd.map((x) => x[1])); if (top[1] > low * 1.15) found.push({ p: top[0], from: top[0] - 40, to: top[0] + 20, score: 2.5, why: `En kalabalık an, ${count(top[1])} kişi` });
    let best = null; for (let i = 1; i < crowd.length; i++) { const was = crowd[Math.max(0, i - 4)]; if (was[1] > 0 && crowd[i][0] - was[0] < 900 && crowd[i][1] - was[1] >= 15 && crowd[i][1] / was[1] > (best?.x || 1.35)) best = { x: crowd[i][1] / was[1], a: was, b: crowd[i] }; }
    if (best) found.push({ p: best.a[0] + 30, from: best.a[0], to: best.a[0] + 60, score: best.x + 1, why: `İzleyici ${count(best.a[1])} kişiden ${count(best.b[1])} kişiye çıktı` });
  }
  const groups = []; for (const c of [...clips].sort((x, y) => x.a - y.a)) { const g = groups.at(-1); if (g && c.a < g.b + 30) { g.list.push(c); g.b = Math.max(g.b, c.b); } else groups.push({ list: [c], b: c.b }); }
  for (const g of groups.map((g) => ({ ...g, top: g.list.reduce((x, y) => (y.views > x.views ? y : x)), views: g.list.reduce((s, c) => s + c.views, 0) })).sort((x, y) => y.list.length - x.list.length || y.views - x.views).slice(0, 5)) found.push({ p: g.top.a + 5, from: g.top.a, to: g.top.b, score: 1 + g.list.length * 0.8 + Math.log10(1 + g.views) / 2, why: g.list.length > 1 ? `İzleyenler ${g.list.length} klip aldı` : "İzleyen biri klip aldı", title: g.top.title });
  const out = []; for (const f of found.sort((a, b) => b.score - a.score)) { const same = out.find((o) => Math.abs(o.p - f.p) < 100); if (same) { if (!same.why.includes(f.why)) same.why.push(f.why); same.title ||= f.title; same.score += f.score * 0.5; } else out.push({ ...f, why: [f.why] }); }
  return out.filter((m) => m.p >= 0 && m.p <= dur + 60).sort((a, b) => b.score - a.score).slice(0, 8).map((m) => ({ ...m, from: Math.max(0, Math.round(m.from)), to: Math.max(5, Math.round(Math.min(m.to, dur))) }));
}

// ---- çizelge ----
const STEPS = [60, 120, 300, 600, 900, 1800, 3600, 7200, 10800];
const tickName = (s) => (s % 3600 ? (s >= 3600 ? `${Math.floor(s / 3600)} sa ${Math.round((s % 3600) / 60)}` : `${Math.round(s / 60)} dk`) : s ? `${s / 3600} sa` : "0");
/** Üstte sohbet çubukları, altta izleyici çizgisi; ikisi aynı zaman ekseninde. */
function plot(w, lo, hi, { tall = 52, crowd = true } = {}) {
  const x = (p) => ((p - lo) / (hi - lo)) * w, cols = Math.max(20, Math.floor(w / 6)), step = (hi - lo) / cols, val = Array.from({ length: cols }, (_, i) => { const a = lo + i * step, b = a + step; let m = 0, n = 0; for (const c of X.chat) { const k = Math.min(b, c[1]) - Math.max(a, c[0]); if (k > 0) { m += c[2] * k; n += k; } } return n > step * 0.02 ? m / n : a < total() ? chatAt(a + step / 2) : null; });
  const most = Math.max(1, ...val.filter((v) => v !== null)), mark = X.moms.filter((m) => m.why.some((y) => y.startsWith("Sohbet"))), base = tall + 4;
  const ticks = []; const s = STEPS.find((k) => (hi - lo) / k <= (w < 500 ? 4.5 : 8)) || 14400; for (let t = Math.ceil((lo + 1) / s) * s; t < hi - s * 0.15; t += s) ticks.push(t);
  let h = base, out = ticks.map((t) => `<path class="tick" d="M${x(t).toFixed(1)} 0V%H"/>`).join("") + val.map((v, i) => { if (v === null) return ""; const k = Math.max(2, (v / most) * tall), a = lo + i * step; return `<rect class="${mark.some((m) => m.p >= a - step && m.p < a + step * 2) ? "hi" : ""}" x="${(i * (w / cols) + 1).toFixed(1)}" y="${(base - k).toFixed(1)}" width="${(w / cols - 2).toFixed(1)}" height="${k.toFixed(1)}" rx="2"/>`; }).join("");
  const see = X.crowd.filter((c) => c[0] >= lo && c[0] <= hi); // kesilen uçlar ara değerle tamamlanır
  if (see.length) { const i = X.crowd.indexOf(see[0]), j = X.crowd.indexOf(see.at(-1)); if (i > 0 && X.crowd[i][0] - X.crowd[i - 1][0] < 900) see.unshift([lo, crowdAt(lo)]); if (j < X.crowd.length - 1 && X.crowd[j + 1][0] - X.crowd[j][0] < 900) see.push([hi, crowdAt(hi)]); }
  if (crowd) {
    const top = base + 30; h = top + (see.length > 1 ? 56 : 14);
    if (see.length > 1) { const mx = Math.max(...see.map((c) => c[1]), 1), y = (v) => top + 48 - (v / mx) * 44, line = see.map((c, i) => `${i && c[0] - see[i - 1][0] < 900 ? "L" : "M"}${x(c[0]).toFixed(1)} ${y(c[1]).toFixed(1)}`).join(""), best = see.reduce((a, b) => (b[1] > a[1] ? b : a));
      if (!see.some((c, i) => i && c[0] - see[i - 1][0] >= 900)) out += `<path class="wash" d="${line}L${x(see.at(-1)[0]).toFixed(1)} ${top + 48}L${x(see[0][0]).toFixed(1)} ${top + 48}Z"/>`; out += `<path class="line" d="${line}"/><circle class="dot1" cx="${Math.min(w - 5, Math.max(5, x(best[0]))).toFixed(1)}" cy="${y(best[1]).toFixed(1)}" r="4"/>`; }
  }
  return { svg: `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true">${out.replaceAll("%H", h)}</svg>`, most, see, ticks: ticks.map((t) => `<span style="left:${((t - lo) / (hi - lo)) * 100}%">${tickName(t)}</span>`).join(""), h, crowdTop: base + 30 };
}
const frame = () => { const d = total(); if (!X.span || X.span >= d) return [0, d]; const at = X.mid ?? here(), lo = Math.max(0, Math.min(d - X.span, at - X.span / 2)); return [lo, lo + X.span]; };
const noCrowd = () => (X.a.hide ? "Yayıncı izleyici sayısını gizliyor." : onAir() ? "İzleyici sayısı iki dakikada bir eklenir, birazdan görünür." : X.a.views ? `Bu yayının izleyici geçmişi kaydedilmemiş; Kick yalnızca toplamı veriyor: ${count(X.a.views)} izlenme.` : "Bu yayının izleyici geçmişi kaydedilmemiş.");
function drawChart() {
  const el = $("#aplot"); if (!el || X.C) return; const w = Math.round(el.clientWidth); if (!w) return;
  const [lo, hi] = (X.win = frame()), p = plot(w, lo, hi), d = total();
  el.querySelector(".pl").innerHTML = p.svg; el.querySelector(".tk").innerHTML = p.ticks;
  $("#achat").innerHTML = X.chat.length ? `<b>Sohbet</b><span>en hızlı dakikada ${fast(p.most)} mesaj</span>` : `<b>Sohbet</b><span>${X.busy ? '<i class="busy"></i> Çıkarılıyor' : "Bu yayında sohbet kaydı yok"}</span>`;
  const c = $("#acrowd"); c.style.top = p.crowdTop - 24 + "px"; c.innerHTML = p.see.length > 1 ? `<b>İzleyici</b><span>en çok ${count(Math.max(...p.see.map((x) => x[1])))} kişi</span>` : `<b>İzleyici</b><span>${noCrowd()}</span>`;
  el.querySelector(".pins").innerHTML = X.moms.map((m, i) => (m.p < lo || m.p > hi ? "" : `<i style="left:${((m.p - lo) / (hi - lo)) * 100}%">${i + 1}</i>`)).join("");
  const s = $("#aspan"); if (s) s.innerHTML = [[0, "Tümü"], [3600, "1 saat"], [600, "10 dk"]].filter(([k]) => !k || k < d * 0.8).map(([k, n]) => `<button class="chip" data-span="${k}" aria-pressed="${X.span === k}">${n}</button>`).join("");
  head();
}
/** Çizelgedeki ve videonun altındaki an bilgisi */
function head() {
  const at = here(), d = total(), c = chatAt(at), v = crowdAt(at), el = $("#anow"); if (!el) return;
  const live = onAir(), edge = live && X.v && d - at < BEHIND + 40, html = `<b class="num">${hms(at)}</b><span>saat ${clock(wall(at))}</span>${c !== null && X.chat.length ? `<span class="k chat">${icon("chat")} ${fast(c)}/dk</span>` : ""}${v !== null ? `<span class="k crowd">${icon("user")} ${count(v)}</span>` : ""}`;
  set(el, html);
  const pill = $("#alivebtn"); if (pill) { pill.hidden = !live || !X.v?.readyState; pill.classList.toggle("on", edge); const t = edge ? "CANLI" : "Canlıya dön"; if (pill.textContent !== t) pill.textContent = t; }
  const win = X.C ? X.C.win : X.win, line = X.C ? $("#acut .now") : $("#aplot .now"); if (!win || !line) return;
  const k = (at - win[0]) / (win[1] - win[0]); line.style.left = Math.min(1, Math.max(0, k)) * 100 + "%"; line.hidden = X.C ? k < 0 || k > 1 : false;
  if (!X.C) { const p = $("#aplot"); p.setAttribute("aria-valuenow", Math.round(at)); p.setAttribute("aria-valuemax", Math.round(d)); p.setAttribute("aria-valuetext", hms(at)); if (X.span && !X.hold && (k < 0.02 || k > 0.98) && X.span < d) { X.mid = null; if (Math.abs(frame()[0] - win[0]) > 1) drawChart(); } }
}

// ---- oynatma ----
/** Sürüklerken yalnızca son istenen yere gidilir; her adım ayrı ayrı yüklenmez. */
function seek(s, play) {
  const v = X.v; if (!v) return; s = Math.max(0, Math.min(s, total() - 0.5)); X.stop = null; X.want = s;
  if (v.readyState && !v.seeking) v.currentTime = s; if (!v.readyState) X.first = s;
  if (play && v.paused) v.play().catch(() => {}); head();
}
function playBtn() { const b = $("#aplay"); if (b) { const on = X.v && !X.v.paused; b.innerHTML = icon(on ? "pause" : "play"); b.setAttribute("aria-label", on ? "Durdur" : "Oynat"); } $("#avbox")?.classList.toggle("halt", !X.v || X.v.paused); }
function wireVideo(v) {
  v.onseeked = () => { if (X?.v !== v) return; if (X.want !== null && Math.abs(v.currentTime - X.want) > 0.3 && v.readyState) v.currentTime = X.want; else X.want = null; head(); };
  v.onloadedmetadata = () => { if (X?.first !== undefined && X.v === v) { const s = X.first; delete X.first; seek(s); } };
  v.ontimeupdate = () => { if (X?.v !== v) return; if (!v.seeking && X.want !== null && Math.abs(v.currentTime - X.want) < 2) X.want = null; if (X.stop && v.currentTime >= X.stop) { X.stop = null; v.pause(); } head(); };
  v.onplay = v.onpause = playBtn; v.ondurationchange = () => { if (X?.v === v) { clearTimeout(X.grow); X.grow = setTimeout(drawChart, 300); } };
  v.addEventListener("dated", () => { if (X?.v === v) { const k = JSON.stringify(datesOf(v)); if (k !== X.dk) { X.dk = k; shape(); drawAll(); } } });
  v.onvolumechange = () => { const b = $("#amute"); if (b) { b.classList.toggle("off", v.muted); b.setAttribute("aria-label", v.muted ? "Sesi aç" : "Sesi kapat"); } $("#aloud")?.toggleAttribute("hidden", !v.muted); };
}
async function start(me) {
  const box = $("#avbox"), say = (html) => { if (X === me) box.querySelector(".vbox").innerHTML = html; };
  const fail = (m) => { me.v = null; say(onAir() ? `<iframe class="watch" src="https://player.kick.com/${esc(who().slug)}" allow="autoplay; fullscreen" allowfullscreen title="Kick oynatıcısı"></iframe>` : `<div class="watch nov"><p>${esc(m)}</p><a class="btn sun" href="https://kick.com/${esc(who().slug)}/videos/${me.id}" target="_blank" rel="noopener">Kick'te aç</a></div>`); me.lost = m; drawAll(); playBtn(); render(); };
  if (!me.a.open && !onAir()) return fail("Bu yayını yalnızca kanalın aboneleri izleyebiliyor.");
  let src = me.a.master;
  if (!src) try { src = (await backend.air("open", { id: me.id })).master; } catch (e) { if (X === me) fail(e.message); return; }
  if (X !== me) return;
  const v = (me.v = box.querySelector("video")), grow = onAir(); wireVideo(v);
  let tried = false; const go = (s) => attach(v, s, async () => { if (X !== me) return; if (tried) return fail("Yayın bu cihazda açılamadı."); tried = true; try { go((await backend.air("open", { id: me.id })).master); } catch (e) { fail(e.message); } }, null, { grow, ...(me.first !== undefined ? { at: me.first } : grow ? {} : { at: 0 }) });
  await go(src);
  v.play().catch(() => { v.muted = true; v.play().catch(() => {}); });
}

// ---- kesit ----
const LENS = [[30, "30 sn"], [60, "1 dk"], [120, "2 dk"], [300, "5 dk"], [600, "10 dk"]];
function openCut(a, b) {
  if (!X.v) return toast(X.lost ? "Bu yayının kaydı alınamıyor, kesit çıkarılamaz." : "Yayın daha açılmadı.");
  X.C = { a: 0, b: 30, name: "" }; setCut(a, b, true); drawAll(); render(); scrollTo({ top: 0 });
}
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
  const p = plot(w, lo, hi, { tall: 64, crowd: false }); el.querySelector(".pl").innerHTML = p.svg;
  el.querySelector(".keep").style.cssText = `left:${k(C.a)}%;right:${100 - k(C.b)}%`; for (const [q, at, n] of [["a", C.a, "Başlangıç"], ["b", C.b, "Bitiş"]]) { const h = el.querySelector(`[data-h="${q}"]`); h.style.left = k(at) + "%"; h.setAttribute("aria-valuenow", at); h.setAttribute("aria-valuetext", hms(at)); $(`#at-${q}`).textContent = hms(at); }
  $("#acutlen").textContent = words(C.b - C.a); document.querySelectorAll("#alens [data-len]").forEach((x) => x.setAttribute("aria-pressed", +x.dataset.len === C.b - C.a));
  const R = ranger($("#ahand")); if (skip !== "from") R.write("from", C.a); if (skip !== "to") R.write("to", C.b);
  const gap = broken(), bad = $("#acutbad"), note = gap !== undefined ? `<p class="note warn">Yayın ${hms(gap)} anında kopup geri gelmiş. Kesit bunun bir yanında kalmalı.</p><div class="two"><button type="button" class="btn near" data-side="a">Öncesini al</button><button type="button" class="btn near" data-side="b">Sonrasını al</button></div>` : C.bad ? `<p class="note warn">${esc(C.bad)}</p>` : ""; set(bad, note);
  const ok = $("#acutok"); if (ok) { ok.textContent = C.busy ? "Kaydediliyor…" : `Kaydet (${words(C.b - C.a)})`; ok.disabled = C.busy || gap !== undefined; } head();
}
const cutHtml = () => `<section class="stack cutter"><div class="row"><h2 class="grow">Kesit</h2><span class="lenbox" id="acutlen"></span><button type="button" class="chip" data-look>${icon("play")} İzle</button></div>
  <p class="small dim">Sarı uçları sürükle. Görüntü, tuttuğun yere gider.</p>
  <div class="cut1" id="acut"><div class="pl"></div><span class="keep"></span><i class="now"></i>${[["a", "Başlangıç"], ["b", "Bitiş"]].map(([q, n]) => `<button type="button" class="h ${q}" data-h="${q}" role="slider" aria-label="${n}"></button>`).join("")}</div><div id="acutbad" class="stack" role="status"></div>
  ${[["a", "Başlangıç"], ["b", "Bitiş"]].map(([q, n]) => `<div class="nud"><span><small>${n}</small><b class="num" id="at-${q}"></b></span>${[-5, -1, 1, 5].map((k) => `<button type="button" data-nud="${q},${k}" aria-label="${n} ${Math.abs(k)} saniye ${k < 0 ? "geri" : "ileri"}">${k > 0 ? "+" : "−"}${Math.abs(k)}</button>`).join("")}</div>`).join("")}
  <div><p class="small dim" style="margin-bottom:8px">Uzunluk (bitişten geriye doğru)</p><div class="lens" id="alens">${LENS.map(([s, n]) => `<button type="button" class="chip" data-len="${s}">${n}</button>`).join("")}</div></div>
  <div class="two"><button type="button" class="btn near" data-more="a">${icon("left")} 30 sn öncesi</button><button type="button" class="btn near" data-more="b">30 sn sonrası ${icon("right")}</button></div>
  <details class="hand"><summary>Saati elle yaz ${icon("down")}</summary><div class="stack" id="ahand">${boxes("from", "Başlangıç")}${boxes("to", "Bitiş")}</div></details>
  <input type="text" id="acutname" maxlength="120" autocomplete="off" placeholder="Kesitin adı (boş bırakabilirsin)" aria-label="Kesitin adı" value="${esc(X.C.name)}"></section>`;
function wireCut(box) {
  const el = $("#acut"); let grab = null, slide = 0;
  const drag = () => { // kenara dayanınca çizelge o yöne açılır
    if (!grab) return; const r = el.getBoundingClientRect(), [lo, hi] = X.C.win, d = total(), f = (grab.x - r.left) / r.width, push = (hi - lo) * 0.035;
    if (f < 0.04 && lo > 0) X.C.win = [Math.max(0, lo - push), hi]; else if (f > 0.96 && hi < d) X.C.win = [lo, Math.min(d, hi + push)];
    const p = X.C.win[0] + Math.min(1, Math.max(0, f)) * (X.C.win[1] - X.C.win[0]); if (Math.round(p) !== X.C[grab.q] || f < 0.04 || f > 0.96) { setCut(grab.q === "a" ? p : X.C.a, grab.q === "b" ? p : X.C.b, false, grab.q); seek(X.C[grab.q]); drawCut(); }
  };
  el.onpointerdown = (e) => { const r = el.getBoundingClientRect(), p = X.C.win[0] + ((e.clientX - r.left) / r.width) * (X.C.win[1] - X.C.win[0]), q = e.target.dataset.h || (Math.abs(p - X.C.a) < Math.abs(p - X.C.b) ? "a" : "b"); e.preventDefault(); el.setPointerCapture(e.pointerId); X.v.pause(); grab = { q, x: e.clientX }; el.classList.add("hold"); slide = setInterval(drag, 70); drag(); };
  el.onpointermove = (e) => { if (grab) { grab.x = e.clientX; drag(); } };
  el.onpointerup = el.onpointercancel = () => { if (!grab) return; grab = null; clearInterval(slide); el.classList.remove("hold"); setCut(X.C.a, X.C.b, true); drawCut(); };
  el.onkeydown = (e) => { const q = e.target.dataset.h, k = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageUp: 30, PageDown: -30 }[e.key]; if (q && k) { e.preventDefault(); nudge(q, k); } };
  const nudge = (q, k) => { setCut(X.C.a + (q === "a" ? k : 0), X.C.b + (q === "b" ? k : 0), true, q); X.v.pause(); seek(X.C[q]); drawCut(); };
  box.onclick = (e) => {
    const n = e.target.closest("[data-nud]"), l = e.target.closest("[data-len]"), m = e.target.closest("[data-more]"), now = e.target.closest("[data-now]")?.dataset.now;
    const side = e.target.closest("[data-side]")?.dataset.side; if (side) { const g = broken(); side === "a" ? setCut(X.C.a, Math.floor(g), true, "b") : setCut(Math.ceil(g), X.C.b, true, "a"); seek(X.C.a); return drawCut(); }
    if (n) { const [q, k] = n.dataset.nud.split(","); nudge(q, +k); } else if (m) nudge(m.dataset.more, m.dataset.more === "a" ? -30 : 30);
    else if (l) { const s = +l.dataset.len, b = Math.max(X.C.b, Math.min(s, Math.floor(total()))); setCut(b - s, b, true); seek(X.C.a); drawCut(); }
    else if (now) { const p = here(); setCut(now === "from" ? p : X.C.a, now === "to" ? Math.ceil(p) : X.C.b, true, now === "from" ? "a" : "b"); drawCut(); }
    else if (e.target.closest("[data-look]")) { seek(X.C.a, true); X.stop = X.C.b; $("#avbox").scrollIntoView({ block: "nearest" }); }
  };
  const R = ranger($("#ahand"));
  box.oninput = (e) => { if (e.target.id === "acutname") X.C.name = e.target.value; else if (e.target.closest("#ahand")) { const k = R.tidy(e.target); clearTimeout(X.typed); X.typed = setTimeout(() => { if (X?.C) apply(k); }, 900); } };
  // yazılan uç öbüründen çok uzaksa öbürü de aynı uzunlukla peşinden gelir
  const apply = (k) => { let a = R.read("from"), b = R.read("to"); const len = X.C.b - X.C.a; if (b <= a || b - a > LONGEST) k === "from" ? (b = a + len) : (a = Math.max(0, b - len)); setCut(a, b, true, k === "from" ? "a" : "b"); seek(k === "from" ? X.C.a : X.C.b); drawCut(); };
  box.onchange = (e) => { const k = e.target.closest("#ahand") && e.target.closest(".tm")?.dataset.t; if (k) { clearTimeout(X.typed); apply(k); } };
}
async function saveCut() {
  const me = X, C = me?.C; if (!C || C.busy) return; clearTimeout(me.typed);
  C.busy = true; me.v.pause(); drawCut(); render();
  try {
    const thumb = await picture(me.v, C.a), c = await backend.vod("add", { url: `https://kick.com/${who().slug}/videos/${me.id}`, from: C.a, to: C.b, title: C.name.trim() || `${who().name}, ${hms(C.a)}`, thumb });
    S.clips.set(c.id, c); if (X !== me) return toast("Kesit kaydedildi"); me.C = null; drawAll(); render();
    const t = target(); sheet("Kesit hazır", `<div class="row">${thumb ? `<img src="${thumb}" alt="" style="width:132px;border-radius:18px">` : ""}<p class="grow"><b>${esc(c.title)}</b><br><span class="small dim">${words(C.b - C.a)} · ${dateShort(c.created)}</span></p></div><p class="small dim">Klipler sayfasında yayının gününde duruyor, ekipteki herkes görür. Kick bu yayını ${dayName(dayOf(me.a.start + 30 * 86400000))} civarında siliyor; kesiti kullandığın videoyu o güne kadar hazırla.</p><button class="btn main wide" data-a="toProject" data-id="${esc(c.id)}">${icon("plus")} ${t ? esc(t.name) + " projesine ekle" : "Projeye ekle"}</button><div class="two"><button class="btn" data-a="airClip" data-id="${esc(c.id)}">${icon("play")} Klibi aç</button><button class="btn" data-close>Yayına dön</button></div>`);
  } catch (e) { C.busy = false; C.bad = e.message; if (X === me) { drawCut(); render(); $("#acutbad")?.scrollIntoView({ block: "center", behavior: "smooth" }); } else oops(e); }
}

// ---- sayfa ----
function drawAll() {
  const el = $("#abody"); if (!X || !el) return;
  el.parentElement.classList.toggle("cutting", !!X.C); el.parentElement.classList.toggle("lost", !!X.lost);
  if (X.C) { el.onclick = el.oninput = el.onchange = null; el.innerHTML = cutHtml(); wireCut(el); drawCut(); return; }
  if (!$("#aplot")) {
    el.oninput = el.onchange = null;
    el.innerHTML = `<section><div class="row" style="min-height:44px"><h2 class="grow">Çizelge</h2><div class="chips flow" id="aspan"></div></div><div class="aplot" id="aplot" tabindex="0" role="slider" aria-label="Yayında gezin" aria-valuemin="0"><div class="plab" id="achat"></div><div class="plab" id="acrowd"></div><div class="pl"></div><div class="tk"></div><div class="pins"></div><i class="now"></i><output class="bub" hidden></output></div><p class="small dim tip" style="margin-top:6px">Parmağını çizelgede sürükle, yayın o ana gider.</p></section><section id="amoms"></section><section id="awhy"></section>`;
    wireChart($("#aplot")); el.onclick = (e) => {
      const s = e.target.closest("[data-span]"), g = e.target.closest("[data-go]"), c = e.target.closest("[data-cut]");
      if (s) { X.span = +s.dataset.span; X.mid = here(); drawChart(); } else if (g) { seek(X.moms[g.dataset.go].from, true); scrollTo({ top: 0, behavior: "smooth" }); } else if (c) { const m = X.moms[c.dataset.cut]; openCut(m.from, m.to); seek(m.from); }
    };
  }
  drawChart();
  const m = X.moms; set($("#amoms"), `<div class="dayhead"><h2>Öne çıkan anlar</h2>${X.busy && m.length ? '<i class="busy"></i>' : ""}</div>${m.length ? `<div class="stack" style="gap:8px">${m.map((x, i) => `<div class="mom"><button class="pick" data-go="${i}"><span class="no">${i + 1}</span><span class="grow"><b class="num">${hms(x.p)}</b><span class="small" style="display:block">${esc(x.why.slice(0, 2).join(". "))}</span>${x.title ? `<span class="small dim cut" style="display:block">“${esc(x.title)}”</span>` : ""}</span>${icon("play")}</button><button class="round add" data-cut="${i}" aria-label="${hms(x.p)} anından kesit al">${icon("cut")}</button></div>`).join("")}</div>` : `<p class="dim">${X.busy ? "Sohbet inceleniyor, hareketli anlar birazdan burada." : "Bu yayında öne çıkan bir an bulunamadı; sohbet baştan sona aynı hızda akmış."}</p>`}`);
  const sig = signals(X.a).slice(0, 4); set($("#awhy"), sig.length ? `<div class="dayhead"><h2>Her zamankinden farkı</h2></div><div class="stack" style="gap:8px">${sig.map((s) => { const [a, b] = SAY[s.k](s); return `<div class="diff"><span class="odd">${times(s.x)} kat</span><span><b>${a[0].toLocaleUpperCase("tr") + a.slice(1)}</b><span class="small dim" style="display:block">${b}</span></span></div>`; }).join("")}</div>` : "");
}
function wireChart(el) {
  const at = (e) => { const r = el.getBoundingClientRect(); return X.win[0] + Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * (X.win[1] - X.win[0]); }, bub = el.querySelector(".bub");
  const tell = (p) => { const k = ((p - X.win[0]) / (X.win[1] - X.win[0])) * 100, c = chatAt(p), v = crowdAt(p); bub.hidden = false; bub.style.left = `clamp(74px, ${k}%, calc(100% - 74px))`; bub.innerHTML = `<b class="num">${hms(p)}</b> ${clock(wall(p))}<br>${[c !== null ? `${fast(c)} mesaj/dk` : "", v !== null ? `${count(v)} izleyici` : ""].filter(Boolean).join(" · ") || "Veri yok"}`; };
  el.onpointerdown = (e) => { if (e.button) return; el.setPointerCapture(e.pointerId); X.hold = true; el.classList.add("hold"); const p = at(e); tell(p); X.v ? seek(p) : 0; };
  el.onpointermove = (e) => { if (X.hold) { const p = at(e); tell(p); seek(p); } else if (e.pointerType === "mouse") tell(at(e)); };
  el.onpointerup = el.onpointercancel = (e) => { if (!X.hold) return; X.hold = false; el.classList.remove("hold"); bub.hidden = true; if (e.type === "pointerup" && X.v?.paused) X.v.play().catch(() => {}); };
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
async function enter(id) {
  const me = (X = { id, a: null, v: null, chat: [], crowd: [], clips: [], moms: [], C: null, span: 0, want: null });
  const ok = await load(me).catch((e) => { if (X === me) $("#app main").innerHTML = lostHtml(e.message); return false; });
  if (ok === null && X === me) $("#app main").innerHTML = lostHtml("Kick bu yayını kaldırmış olabilir."); if (!ok || X !== me) return;
  render(); playBtn(); start(me).catch(oops);
  const a = me.a; backend.list("clips", [["streamer_id", "eq", a.streamer_id], ["created", "gte", a.start], ["created", "lt", a.start + ((onAir() ? (Date.now() - a.start) / 1000 : a.dur) + 900) * 1000]], "id,title,created,duration,views").then((l) => { if (X === me) { me.clips = l.filter((c) => !c.id.startsWith("vod-")); shape(); drawAll(); } }).catch(console.warn);
  dig(me, 4);
  let n = 0; me.timer = setInterval(async () => { if (X !== me || document.hidden || !onAir()) return; n++; if (me.C) return; try { await load(me); } catch { /* sıradaki turda */ } if (!(n % 3)) dig(me, 1); }, 60000);
}
const lostHtml = (m) => `<div class="in"><div class="head"><a class="ico" href="#/canli" aria-label="Geri">${icon("left")}</a><h1>Yayın</h1></div><div class="empty"><b>Yayın bulunamadı</b><p>${esc(m)}</p><a class="btn main" href="#/canli">Yayınlara dön</a></div></div>`;
const title = () => { const a = X?.a, s = a && who(), el = $("#aname"); if (!s || !el) return; const html = `<img class="ava" src="${esc(s.avatar)}" alt=""><span class="grow"><b class="cut" style="display:block">${esc(s.name)}</b><span class="small dim cut" style="display:block">${esc(a.title)}</span></span><a class="ico" href="https://kick.com/${esc(s.slug)}${onAir() ? "" : "/videos/" + a.id}" target="_blank" rel="noopener" aria-label="Kick'te aç">${icon("link")}</a>`; set(el, html); const v = $("#avbox video"); if (v && !v.poster) v.poster = thumbOf(a); };
export const view = {
  html: () => `<div class="air1"><div class="in airtitle"><a class="ico" href="#/canli" aria-label="Yayınlara dön">${icon("left")}</a><div class="row grow" id="aname"><span class="dim"><i class="busy"></i> Yayın açılıyor</span></div></div>
    <div class="airtop"><div class="avbox halt" id="avbox" data-a="airPlay"><div class="vbox"><video class="watch" playsinline></video></div><span class="bigplay">${icon("play")}</span><button class="live1" id="alivebtn" data-a="airLive" hidden>CANLI</button><button class="loud" id="aloud" data-a="airMute" hidden>${icon("vol")} Sesi aç</button><span class="over"><button class="ico" id="amute" data-a="airMute" aria-label="Sesi kapat">${icon("vol")}</button><button class="ico" data-a="airFull" aria-label="Tam ekran">${icon("full")}</button></span></div>
      <div class="airbar"><button data-a="airHop" data-n="-60" aria-label="1 dakika geri">−1 dk</button><button data-a="airHop" data-n="-10" aria-label="10 saniye geri">−10 sn</button><button class="go" id="aplay" data-a="airPlay" aria-label="Oynat">${icon("play")}</button><button data-a="airHop" data-n="10" aria-label="10 saniye ileri">+10 sn</button><button data-a="airHop" data-n="60" aria-label="1 dakika ileri">+1 dk</button></div><p class="anow" id="anow"></p></div>
    <div class="in stack" id="abody"></div></div>`,
  draw: title, enter,
  leave: () => { if (!X) return; clearInterval(X.timer); clearTimeout(X.typed); if (X.v) detach(X.v); X = null; },
  dock: () => (!X?.a || (X.lost && !X.C) ? "" : X.C ? `<div class="dock cutdock"><button class="btn" data-a="airCutOff">Vazgeç</button><button class="btn main" id="acutok" data-a="airCutSave" ${X.C.busy || broken() !== undefined ? "disabled" : ""}>${X.C.busy ? "Kaydediliyor…" : `Kaydet (${words(X.C.b - X.C.a)})`}</button></div>` : `<div class="dock"><span class="grow"><b>Son 30 saniye hazır</b><br><span class="small">İstersen uzatırsın</span></span><button class="btn sun" data-a="airCut">${icon("cut")} Kesit al</button></div>`),
};
addEventListener("resize", () => { if (X?.a) X.C ? drawCut() : drawChart(); });
document.addEventListener("fullscreenchange", () => { if (X?.v) X.v.controls = !!document.fullscreenElement; });
export const actions = {
  airPlay: (d, el, e) => { if (!X?.v || e.target.closest("iframe") || document.fullscreenElement) return; const v = X.v; X.stop = null; v.paused ? v.play().catch(oops) : v.pause(); }, airHop: (d) => { if (X?.v) seek(here() + +d.n); }, airLive: () => { if (X?.v) { X.mid = null; seek(total() - BEHIND, true); } },
  airMute: () => { if (X?.v) X.v.muted = !X.v.muted; }, airCut: () => { const b = Math.max(1, Math.round(here())); openCut(Math.max(0, b - 30), b); X.v?.pause(); }, airCutOff: () => { X.C = null; drawAll(); render(); }, airCutSave: saveCut,
  airFull: async () => { const b = $("#avbox"), v = X?.v; if (document.fullscreenElement) return document.exitFullscreen(); if (b.requestFullscreen) { await b.requestFullscreen(); screen.orientation?.lock?.("landscape").catch(() => {}); } else v?.webkitEnterFullscreen?.(); },
};
