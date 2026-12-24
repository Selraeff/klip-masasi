// Kick klipleri HLS biçiminde. Safari kendisi oynatır; diğerlerinde hls.js kullanılır.
const URL_HLS = "https://cdn.jsdelivr.net/npm/hls.js@1.7.5/dist/hls.light.min.mjs";
const native = (v) => /^((?!chrome|android|crios|fxios).)*safari/i.test(navigator.userAgent) && !!v.canPlayType("application/vnd.apple.mpegurl");
let lib = null;
const players = new WeakMap();

// own: kendi videon, {text: oynatma listesi, auth: okuma izni}. Dosya Drive'da kapalı durduğu için her istek izinle gider.
export async function attach(video, url, onError = () => {}, own = null) {
  players.get(video)?.destroy(); players.delete(video);
  video.dataset.src = url; video.onerror = null;
  if (native(video) && !own) { video.onerror = onError; video.src = url; return; }
  try {
    const Hls = (await (lib ||= import(URL_HLS))).default;
    if (video.dataset.src !== url || !video.isConnected) return; // bu arada başka klibe geçildi
    if (!Hls.isSupported()) { if (own) return onError(); video.onerror = onError; video.src = url; return; }
    const h = new Hls({ maxBufferLength: 20, backBufferLength: 30, ...(own && { xhrSetup: async (x, to) => { if (to.startsWith("blob:")) return; const h = await own.auth(); if (!x.readyState) x.open("GET", to, true); for (const k in h) x.setRequestHeader(k, h[k]); } }) });
    players.set(video, h);
    let healed = false;
    h.on(Hls.Events.ERROR, (_, e) => { if (!e.fatal) return; if (e.type === Hls.ErrorTypes.MEDIA_ERROR && !healed) { healed = true; h.recoverMediaError(); } else { h.destroy(); onError(); } });
    h.loadSource(own ? URL.createObjectURL(new Blob([own.text], { type: "application/vnd.apple.mpegurl" })) : url); h.attachMedia(video);
  } catch { lib = null; onError(); }
}
export function detach(video) { if (!video) return; players.get(video)?.destroy(); players.delete(video); }
