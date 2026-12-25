// Önizlemede eklenen sesleri videoyla birlikte çalar.
// Seviye Web Audio ile verilir: iPhone'da oynatıcının kendi ses ayarı çalışmaz, %100'ün üstü de yalnızca böyle duyulur.
import { openMedia } from "./media.js";

let ctx = null;
const on = new Map(); // ses kimliği -> {el, clip, gain, busy}

function plug(v) {
  if (!ctx || v.gain) return;
  v.gain = ctx.createGain(); v.gain.gain.value = 0;
  ctx.createMediaElementSource(v.el).connect(v.gain).connect(ctx.destination);
}
/** Dosyaları önceden açar; oynat düğmesine basınca hazır olsunlar. */
export function warm(list) {
  for (const [id, v] of on) if (!list.some((m) => m.id === id && m.clip.id === v.clip)) { v.el.pause(); on.delete(id); }
  for (const m of list) if (!on.has(m.id)) {
    const v = { el: new Audio(), clip: m.clip.id }; v.el.preload = "auto"; on.set(m.id, v);
    openMedia(m.clip.playback).then((x) => { v.el.src = x.url; }).catch(() => { if (on.get(m.id) === v) setTimeout(() => on.delete(m.id), 10000); }); // bağlantı gelince yeniden denensin
  }
}
/** Parmağın dokunduğu anda çağrılır: telefonlar sesi ancak o sırada açmaya izin verir. Sırası gelmeyenleri sync hemen susturur. */
export function unlock(list) {
  if (!list.length) return;
  ctx ||= new (window.AudioContext || window.webkitAudioContext)(); ctx.resume?.().catch(() => {});
  warm(list);
  for (const v of on.values()) { plug(v); if (v.el.src) v.el.play().catch(() => {}); }
}
/** Her karede çağrılır: at videonun kaçıncı saniyesinde olunduğu, moving görüntünün akıp akmadığı. */
export function sync(list, at, moving) {
  for (const [id, v] of on) {
    const m = list.find((x) => x.id === id), pos = m ? at - m.at : -1, long = m ? m.end - m.start : 0;
    if (!moving || !m || pos < 0 || pos >= long || !v.el.src) { if (!v.el.paused && !v.busy) v.el.pause(); if (v.gain) v.gain.gain.value = 0; continue; }
    plug(v);
    const level = m.volume * Math.min(1, (long - pos) / m.tail);
    if (v.gain) v.gain.gain.value = level; else v.el.volume = Math.min(1, level);
    if (Math.abs(v.el.currentTime - m.start - pos) > 0.3 && !v.el.seeking) v.el.currentTime = m.start + pos;
    if (v.el.paused && !v.busy) { v.busy = true; v.el.play().catch(() => {}).finally(() => (v.busy = false)); }
  }
}
export const hush = () => { for (const v of on.values()) v.el.pause(); };
export function quiet() { hush(); on.clear(); }
