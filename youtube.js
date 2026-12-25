// YouTube'a doğrudan bu cihazdan yükleme. Google izni her yüklemede kullanıcının kendi hesabından alınır; anahtar saklanmaz.
const SCOPE = "https://www.googleapis.com/auth/youtube.upload";
const CHUNK = 8 * 2 ** 20; // 256 KB'ın katı olmalı
let token = null;

function loadGoogle() {
  return new Promise((res, rej) => {
    if (window.google?.accounts?.oauth2) return res();
    const s = Object.assign(document.createElement("script"), { src: "https://accounts.google.com/gsi/client", onload: res, onerror: () => rej(new Error("Google'a ulaşılamadı.")) });
    document.head.append(s);
  });
}
export const warmUp = () => loadGoogle().catch(() => {}); // izin penceresi tıklamayla aynı anda açılabilsin

export async function authorize(clientId) {
  if (token && token.until > Date.now() + 5 * 60000) return token.value;
  await loadGoogle();
  return new Promise((res, rej) => {
    window.google.accounts.oauth2.initTokenClient({
      client_id: clientId, scope: SCOPE,
      callback: (r) => { if (r.error || !r.access_token) return rej(new Error("YouTube izni verilmedi.")); token = { value: r.access_token, until: Date.now() + r.expires_in * 1000 }; res(token.value); },
      error_callback: (e) => rej(new Error(e.type === "popup_failed_to_open" ? "İzin penceresi açılamadı. Tarayıcının açılır pencere engelini kaldır." : "YouTube izni verilmedi.")),
    }).requestAccessToken({ prompt: "select_account" }); // hangi hesap ve kanal olduğunu her yüklemede kişi seçer
  });
}

const REASONS = { quotaExceeded: "Google'ın günlük yükleme sınırı doldu. Yarın yeniden dene.", uploadLimitExceeded: "Kanalın günlük yükleme sınırı doldu.",
  youtubeSignupRequired: "Bu Google hesabında YouTube kanalı yok.", accessNotConfigured: "Google projesinde YouTube Data API v3 açık değil." };
async function reason(r) {
  const e = await r.json().catch(() => null), code = e?.error?.errors?.[0]?.reason;
  return new Error(REASONS[code] || `YouTube yüklemeyi kabul etmedi${code ? ` (${code})` : ""}.`);
}
const clean = (s, n) => s.replace(/</g, "‹").replace(/>/g, "›").slice(0, n).trim();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export async function upload({ clientId, file, title, description, privacy, onProgress = () => {} }) {
  const auth = { Authorization: "Bearer " + (await authorize(clientId)) };
  const start = await fetch("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet%2Cstatus", {
    method: "POST", headers: { ...auth, "Content-Type": "application/json; charset=UTF-8", "X-Upload-Content-Length": file.size, "X-Upload-Content-Type": "video/mp4" },
    body: JSON.stringify({ snippet: { title: clean(title, 100), description: clean(description, 4900), categoryId: "24" }, status: { privacyStatus: privacy, selfDeclaredMadeForKids: false } }) });
  if (!start.ok) throw await reason(start);
  const url = start.headers.get("Location");
  if (!url) throw new Error("YouTube yükleme adresi vermedi. Yeniden dene.");
  let at = 0, tries = 0, ask = false;
  for (;;) {
    let r = null;
    const end = Math.min(at + CHUNK, file.size);
    try {
      r = await fetch(url, ask ? { method: "PUT", headers: { "Content-Range": `bytes */${file.size}` } }
        : { method: "PUT", headers: { "Content-Type": "video/mp4", "Content-Range": `bytes ${at}-${end - 1}/${file.size}` }, body: file.slice(at, end) });
    } catch { /* bağlantı koptu; aşağıda kaldığı yer sorulacak */ }
    if (r?.ok) { const v = await r.json(); onProgress(1); token = null; return { id: v.id, privacy: v.status?.privacyStatus || privacy }; }
    if (r?.status === 308) {
      const range = r.headers.get("Range"), now = range ? +range.split("-")[1] + 1 : ask ? 0 : end;
      if (now > at) tries = 0;
      at = now; ask = false;
      onProgress(at / file.size);
    } else if (!r || r.status >= 500) {
      if (++tries > 6) throw new Error("Bağlantı kurulamadı, yükleme yarıda kaldı. Yeniden dene.");
      await wait(1000 * 2 ** tries); ask = true;
    } else throw await reason(r);
  }
}
