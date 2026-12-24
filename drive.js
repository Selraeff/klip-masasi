// Google Drive'daki ortak klasör: dosyalar tarayıcıdan doğrudan Google'a gider ve oradan okunur.
import { backend } from "./backend.js";

const CHUNK = 8 * 2 ** 20; // 256 KB'ın katı olmalı
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = null, asking = null;

/** Okuma izni: yalnızca uygulamanın klasöründe geçerli, en çok 1 saatlik. */
export async function auth() {
  if (!(pass?.until > Date.now() + 60000)) {
    const t = await (asking ||= backend.drive("token").finally(() => (asking = null)));
    pass = { value: t.token, until: Date.now() + t.left * 1000 };
  }
  return { Authorization: "Bearer " + pass.value };
}
export const fileUrl = (id) => `${backend.driveFiles}${id}?alt=media`;

// Dosyayı 8 MB'lık dilimlerle yollar; boyu baştan bilinmek zorunda değil. Kopunca Google'a nerede kaldığını sorar.
function sender(url, signal, onSent) {
  let held = [], size = 0, at = 0;
  async function put(blob, last) {
    const from = at, end = at + blob.size, total = last ? end : "*";
    for (let tries = 0, ask = false; at < end; ) {
      let r = null;
      try {
        r = await fetch(url, ask ? { method: "PUT", signal, headers: { "Content-Range": `bytes */${total}` } }
          : { method: "PUT", signal, headers: { "Content-Range": `bytes ${at}-${end - 1}/${total}` }, body: blob.slice(at - from) });
      } catch (e) { if (signal?.aborted) throw e; }
      if (r?.ok) at = end;
      else if (r?.status === 308) {
        const range = r.headers.get("Range"), now = range ? +range.split("-")[1] + 1 : ask ? from : end;
        if (now > at) tries = 0; else if (++tries > 6) throw new Error("Drive'a yükleme ilerlemiyor. Yeniden dene.");
        at = Math.max(from, now); ask = false;
      } else if (!r || r.status >= 500 || r.status === 429) {
        if (++tries > 6) throw new Error("Bağlantı kurulamadı, Drive'a yükleme yarıda kaldı. Yeniden dene.");
        await wait(1000 * 2 ** tries); ask = true;
      } else throw new Error("Google Drive yüklemeyi kabul etmedi. Yeniden dene.");
      onSent(at);
    }
  }
  return {
    async push(data) {
      held.push(data); size += data.size ?? data.length;
      while (size > CHUNK) { const all = new Blob(held), rest = all.slice(CHUNK); held = [rest]; size = rest.size; await put(all.slice(0, CHUNK), false); }
    },
    end: () => put(new Blob(held), true),
  };
}

/** target: {project} ya da {clip}; feed(out) içeriği out.push ile verir ve kaydın bilgilerini döndürür -> kaydedilen satır */
export async function keep({ name, type, size, signal, onSent = () => {}, ...target }, feed) {
  const { id, url } = await backend.drive("start", { name, type, size: Math.ceil(size), ...target });
  try {
    const out = sender(url, signal, onSent), meta = await feed(out, id);
    await out.end();
    for (let n = 0; ; n++) try { return await backend.drive("done", { id, meta }); } catch (e) { if (n >= 3) throw e; await wait(1000 * 2 ** n); }
  } catch (e) { backend.drive("undo", { id }).catch(() => {}); throw e; } // yarım kalan yer kaplamasın
}
/** Silinenler Drive'dan da hemen gitsin; şimdi olmazsa sonraki yüklemede temizlenir. */
export const sweep = () => backend.drive("sweep").catch(() => {});
