// Hazırlanan videonun biten bölümleri bu cihazda (IndexedDB) durur; sayfa kapansa da iş kaldığı yerden sürer.
// Anahtarlar: ad|h -> {key, at}, ad|v|baş|son|iz -> görüntü bölümü (kare numaraları; iz: kodlayıcı ayarının özeti), ad|a|sıra -> parçanın sesi.
const pad = (n) => String(n).padStart(9, "0");
let link = null;
const open = () => (link ||= new Promise((ok, no) => {
  const q = indexedDB.open("km-parca", 1);
  q.onupgradeneeded = () => q.result.createObjectStore("p");
  q.onsuccess = () => { q.result.onclose = q.result.onversionchange = () => { q.result.close(); link = null; }; ok(q.result); };
  q.onerror = q.onblocked = () => no(q.error || new Error("depo açılamadı"));
}).catch((e) => { link = null; throw e; }));
async function run(mode, fn) {
  for (let n = 0; ; n++) try { // telefon uyuyunca bağlantı kopabiliyor; bir kez yeniden açılır
    const db = await open();
    return await new Promise((ok, no) => { const t = db.transaction("p", mode), r = fn(t.objectStore("p")); t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => no(t.error || new Error("depoya yazılamadı")); });
  } catch (e) { link = null; if (n) throw e; }
}
const all = (name) => IDBKeyRange.bound(name + "|", name + "|\uffff");

/** Bölüm deposu. key değişmişse (proje sonradan düzenlenmişse) eski bölümler silinir. Depo açılamazsa ya da dolarsa bellekte tutar. */
export async function parts(name, key) {
  const mem = new Map();
  try {
    const old = await run("readonly", (s) => s.get(name + "|h"));
    if (old && old.key !== key) await run("readwrite", (s) => s.delete(all(name)));
    await run("readwrite", (s) => s.put({ key, at: Date.now() }, name + "|h"));
  } catch (e) { console.warn("bölümler bellekte tutulacak:", e?.message); }
  const keys = async () => { let k = []; try { k = await run("readonly", (s) => s.getAllKeys(all(name))); } catch { /* yalnızca bellektekiler */ } return [...new Set([...k, ...mem.keys()])].sort(); };
  const drop = async (list) => { for (const k of list) { mem.delete(k); try { await run("readwrite", (s) => s.delete(k)); } catch { /* üstüne yazılır */ } } };
  const put = async (k, v) => { try { await run("readwrite", (s) => s.put(v, k)); mem.delete(k); } catch (e) { console.warn("bölüm bellekte:", e?.message); mem.set(k, v); } };
  const get = async (k) => mem.get(k) ?? (await run("readonly", (s) => s.get(k)));
  const films = async () => (await keys()).filter((k) => k.startsWith(name + "|v|")).map((k) => { const [, , a, b, sig] = k.split("|"); return { k, from: +a, to: +b, sig }; });
  return {
    /** Baştan kesintisiz süren görüntü bölümleri; sesi eksik parçaya gelince durur. ends: parçaların bittiği kareler */
    async chain(ends = []) {
      const list = await films(), heard = new Set((await keys()).filter((k) => k.startsWith(name + "|a|"))), out = []; let at = 0;
      for (let p; (p = list.find((x) => x.from === at)); at = p.to) { const i = ends.findIndex((e) => p.to <= e); if (ends.slice(0, i + 1).some((_, n) => !heard.has(`${name}|a|${pad(n)}`))) break; out.push(p); }
      return out;
    },
    /** from ve sonrasındaki bölümleri siler */
    async cut(from) { await drop((await films()).filter((p) => p.to > from).map((p) => p.k)); },
    film: (from, to, sig, v) => put(`${name}|v|${pad(from)}|${pad(to)}|${sig}`, v),
    sound: (i, v) => put(`${name}|a|${pad(i)}`, v),
    get, heard: (i) => get(`${name}|a|${pad(i)}`),
    async clear() { mem.clear(); await dropParts(name); },
  };
}
export async function dropParts(name) { try { await run("readwrite", (s) => s.delete(all(name))); } catch { /* depo yok */ } }
/** Bir haftadır dokunulmayan yarım işleri siler. */
export async function dropOldParts(days = 7) {
  try { for (const k of await run("readonly", (s) => s.getAllKeys())) if (k.endsWith("|h") && (await run("readonly", (s) => s.get(k)))?.at < Date.now() - days * 86400000) await dropParts(k.slice(0, -2)); } catch { /* depo yok */ }
}
