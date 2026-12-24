// Kick klipleri HLS biçiminde. Safari kendisi oynatır; diğerlerinde hls.js kullanılır.
const URL_HLS = "https://cdn.jsdelivr.net/npm/hls.js@1.7.5/dist/hls.light.min.mjs";
const native = (v) => /^((?!chrome|android|crios|fxios).)*safari/i.test(navigator.userAgent) && !!v.canPlayType("application/vnd.apple.mpegurl");
let lib = null;
const players = new WeakMap();

// text: parçalı kendi videonun oynatma listesi; Safari adres olarak ancak data: biçimini açar.
export async function attach(video, url, onError = () => {}, text = "") {
  players.get(video)?.destroy(); players.delete(video);
  video.dataset.src = url; video.onerror = null;
  const plainUrl = text ? "data:application/vnd.apple.mpegurl;base64," + btoa(text) : url, listUrl = text ? URL.createObjectURL(new Blob([text], { type: "application/vnd.apple.mpegurl" })) : url;
  if (native(video) && !text) { video.onerror = onError; video.src = url; return; }
  try {
    const Hls = (await (lib ||= import(URL_HLS))).default;
    if (video.dataset.src !== url || !video.isConnected) return; // bu arada başka klibe geçildi
    if (!Hls.isSupported()) { video.onerror = onError; video.src = plainUrl; return; }
    const h = new Hls({ maxBufferLength: 20, backBufferLength: 30 });
    players.set(video, h);
    let healed = false;
    h.on(Hls.Events.ERROR, (_, e) => { if (!e.fatal) return; if (e.type === Hls.ErrorTypes.MEDIA_ERROR && !healed) { healed = true; h.recoverMediaError(); } else { h.destroy(); onError(); } });
    h.loadSource(listUrl); h.attachMedia(video);
  } catch { lib = null; onError(); }
}
// Kendi yüklenen videolar düz MP4'tür.
export function plain(video, url, onError = () => {}) { detach(video); video.dataset.src = url; video.onerror = onError; video.src = url; }
export function detach(video) { if (!video) return; players.get(video)?.destroy(); players.delete(video); }
