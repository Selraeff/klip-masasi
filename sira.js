// Video işlerinin sırası. İş telefonda ya da "video hazırlasın" denmiş açık bir bilgisayarda yapılır; cihaz kapanırsa iş kaydı kalır ve sürdürülür.
import { S, vals } from "./state.js";
import { backend } from "./backend.js";
import { canMake } from "./studio.js";
import { store, uid } from "./ui.js";

export const dev = store.get("dev") || uid(); store.set("dev", dev);
export const desktop = () => canMake() && matchMedia("(pointer: fine)").matches;
/** Bilgisayardaki arka plan programı sayfayı ?arka=1 ile, görünmeden açar */
export const unseen = new URLSearchParams(location.search).has("arka");
export const working = () => desktop() && (unseen || store.get("worker", false));
/** Şu an hazırlamaya açık başka bir bilgisayar var mı */
export const helper = () => (S.pcs || []).some((d) => d !== dev);
export const quiet = (j) => j.state === "run" && j.beat < Date.now() - 200000; // cihazından haber gelmeyen iş

const mine = new Map(); // bu cihazın sürdürdüğü işler: proje -> son haberin zamanı
const row = ([j]) => { if (j) S.jobs.set(j.id, j); return j; };
/** İşi kaydeder. here: bu cihazda başlıyor. Kaydedilemezse video yine hazırlanır, yalnızca öbür cihazlar görmez. */
export async function send(id, quality, here) { const j = row(await backend.job("send", { id, quality, dev: here ? dev : null })); if (here) mine.set(id, Date.now()); return j; }
/** İşin sürdüğünü bildirir (10 saniyede bir) -> false: iş başka cihaza geçmiş ya da kaldırılmış */
export async function beat(id, part, now) {
  if (!now && !(mine.get(id) < Date.now() - 10000)) return true;
  mine.set(id, Date.now());
  try { const ok = await backend.job("beat", { id, dev, part }); if (!ok) mine.delete(id); return ok; } catch { return true; } // internet gidip geliyor olabilir
}
export async function fail(id, part, error) { mine.delete(id); await backend.job("beat", { id, dev, part, error }).catch(() => {}); }
export async function end(id) { if (!mine.delete(id)) return; if (S.jobs.get(id)?.dev === dev) S.jobs.delete(id); await backend.job("end", { id, dev }).catch(() => {}); }

// ---- bilgisayar tarafı ----
let leader = false, off = null, start = null, busy = () => true, last = 0;
/** run(iş): işi yapan işlev, idle(): şu an boş mu */
export function setUp(run, idle) { start = run; busy = () => !idle(); hold(); setInterval(look, 20000); if (unseen) setInterval(renew, 1800000); }
// Görünmeyen sayfayı yenileyen kimse yok: boşken yeni sürüm çıkmışsa kendisi yenilenir
async function renew() { try { const v = new URL(import.meta.url).searchParams.get("v"), t = await (await fetch("./index.html", { cache: "no-store" })).text(); if (v && t.includes("app.js?v=") && !t.includes("app.js?v=" + v) && !busy()) location.reload(); } catch { /* internet yok */ } }
export function setWorker(on) { store.set("worker", on); hold(); }
// Aynı bilgisayarda açık sekmelerden yalnızca biri çalışır; o kapanınca sıradaki devralır. Kilit, tarayıcının sekmeyi uyutmasını da önler.
function hold() {
  if (!working()) { off?.abort(); off = null; return; }
  if (off) return;
  const c = (off = new AbortController());
  navigator.locks.request("km-isci", { signal: c.signal }, async () => { leader = true; backend.helping(dev); look(true); await new Promise((r) => c.signal.addEventListener("abort", r)); leader = false; backend.helping(null); }).catch(() => {});
}
/** Yapılacak iş varsa alır. Tablo değiştikçe ve 20 saniyede bir bakılır. */
export async function look(now) {
  if (!leader || !S.ready || busy() || (now !== true && Date.now() - last < 3000) || !vals("jobs").some((j) => j.state === "wait" || (j.state === "run" && (j.dev === dev || quiet(j))))) return;
  last = Date.now();
  try { const j = row(await backend.job("take", { dev })); if (j) { mine.set(j.id, Date.now()); start(j); } } catch { /* sonra yeniden bakılır */ }
}
