// Ortak arayüz parçaları: simgeler, tarih/süre yazımı, alttan açılan pencere, bildirim.
export const $ = (s, el = document) => el.querySelector(s);
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const uid = () => crypto.randomUUID();
export const store = { get(k, d) { try { return JSON.parse(localStorage.getItem("km-" + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem("km-" + k, JSON.stringify(v)); } catch { /* dolu */ } } };

const P = {
  clip: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="m10 9 5 3-5 3z"/>', heart: '<path d="M12 20s-7.5-4.6-9-9.3C1.9 7 4.300 4.500 7 4.500c2 0 3.800 1.200 5 3 1.200-1.800 3-3 5-3 2.700 0 5.100 2.500 4 6.200C19.500 15.400 12 20 12 20z"/>',
  film: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M8 4v16M16 4v16M3 9h5M3 15h5M16 9h5M16 15h5"/>', user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c.6-4.300 3.800-6.500 8-6.500s7.400 2.200 8 6.500"/>',
  team: '<circle cx="9" cy="8" r="3.500"/><path d="M2.500 20c.5-3.800 3-5.700 6.500-5.700s6 1.900 6.500 5.700"/><path d="M16 4.800a3.500 3.500 0 0 1 0 6.400M18 14.800c2 .8 3.200 2.500 3.500 5.200"/>', left: '<path d="m15 5-7 7 7 7"/>', right: '<path d="m9 5 7 7-7 7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', check: '<path d="m5 12.500 4.500 4.500L19 7.500"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>', filter: '<path d="M4 7h16M7 12h10M10 17h4"/>', play: '<path d="M7 4.500v15l12-7.500z"/>', pause: '<path d="M8 5v14M16 5v14"/>',
  grip: '<path d="M8 6h.01M8 12h.01M8 18h.01M16 6h.01M16 12h.01M16 18h.01" stroke-width="3.500"/>', trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>', edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>', dots: '<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3.500"/>',
  up: '<path d="m6 15 6-6 6 6"/>', down: '<path d="m6 9 6 6 6-6"/>', cut: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4 8.500 15.500M8.500 8.500 20 20"/>', phone: '<rect x="6" y="2.500" width="12" height="19" rx="3"/><path d="M11 18h2"/>',
  share: '<path d="M12 15V4M8 7.500 12 3.500l4 4M5 12v7a1.500 1.500 0 0 0 1.500 1.500h11A1.500 1.500 0 0 0 19 19v-7"/>', save: '<path d="M12 4v11M8 11.500l4 4 4-4M5 20h14"/>', vol: '<path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM15.500 9a4 4 0 0 1 0 6M18 6.500a7.500 7.500 0 0 1 0 11"/>', copy: '<rect x="8" y="8" width="12" height="12" rx="2.500"/><path d="M16 8V6.500A2.500 2.500 0 0 0 13.500 4h-7A2.500 2.500 0 0 0 4 6.500v7A2.500 2.500 0 0 0 6.500 16H8"/>',
  pic: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8.500" cy="9.500" r="1.500"/><path d="m4 17 5-4.500 3.500 3 3-2.500 4.500 4"/>', text: '<path d="M5 7V5h14v2M12 5v14M9 19h6"/>', key: '<circle cx="8" cy="14" r="4"/><path d="m11 11 8-8M16 6l3 3"/>',
  gear: '<circle cx="12" cy="12" r="2.800"/><path d="M10.4 5.3L10.5 2.7L13.5 2.7L13.6 5.3L15.7 6.1L17.5 4.4L19.6 6.5L17.9 8.3L18.7 10.4L21.3 10.5L21.3 13.5L18.7 13.6L17.9 15.7L19.6 17.5L17.5 19.6L15.7 17.9L13.6 18.7L13.5 21.3L10.5 21.3L10.4 18.7L8.3 17.9L6.5 19.6L4.4 17.5L6.1 15.7L5.3 13.6L2.7 13.5L2.7 10.5L5.3 10.4L6.1 8.3L4.4 6.5L6.5 4.4L8.3 6.1z"/>', undo: '<path d="M8 5 4 9l4 4M4 9h10a6 6 0 0 1 0 12h-4"/>', frame: '<path d="M8 3v13h13M3 8h13v13"/>', speed: '<path d="M4 17a8.500 8.500 0 1 1 16 0M12 14l4-5"/>', drop: '<path d="M12 3.500s6.500 6.800 6.500 11a6.500 6.500 0 0 1-13 0c0-4.200 6.500-11 6.500-11z"/>', ice: '<path d="M12 3v18M4.200 7.500l15.600 9M19.800 7.500l-15.600 9"/>', back: '<path d="M19 5v14l-7-7zM11 5v14l-7-7z"/>',
  smile: '<circle cx="12" cy="12" r="9"/><path d="M8.500 14c1.600 2.600 5.400 2.600 7 0"/><path d="M9 9.500h.01M15 9.500h.01" stroke-width="3"/>', blur: '<path d="M5 5h.01M10 5h.01M15 5h.01M20 5h.01M5 10h.01M20 10h.01M5 15h.01M20 15h.01M5 20h.01M10 20h.01M15 20h.01M20 20h.01" stroke-width="2.500"/><path d="M11 11h.01M14.500 11h.01M11 14.500h.01M14.500 14.500h.01" stroke-width="4"/>',
  over: '<path d="M10 19H6a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v2"/><rect x="11.500" y="12.500" width="10" height="7.500" rx="2"/>', clock: '<circle cx="12" cy="12" r="8.500"/><path d="M12 7v5l3.500 2"/>', spark: '<path d="M12 3.500l2.200 6.300 6.300 2.200-6.300 2.200L12 20.500l-2.200-6.300L3.500 12l6.300-2.200z"/>',
  full: '<path d="M4 9V5.500A1.500 1.500 0 0 1 5.500 4H9M15 4h3.500A1.500 1.500 0 0 1 20 5.500V9M20 15v3.500a1.500 1.500 0 0 1-1.500 1.500H15M9 20H5.500A1.500 1.500 0 0 1 4 18.500V15"/>',
  cam: '<path d="M4.500 8H8l1.500-2.500h5L16 8h3.500A1.500 1.500 0 0 1 21 9.500v8a1.500 1.500 0 0 1-1.500 1.500h-15A1.500 1.500 0 0 1 3 17.500v-8A1.500 1.500 0 0 1 4.500 8z"/><circle cx="12" cy="13" r="3.300"/>',
  trans: '<path d="M4 6v12l7-6zM20 6v12l-7-6z"/>',
  note: '<path d="M9 18V6l10-2v12"/><circle cx="6.500" cy="18" r="2.500"/><circle cx="16.500" cy="16" r="2.500"/>',
  chat: '<path d="M5 5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-6l-4.500 4v-4H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z"/><path d="m10.500 8.500 4 2.500-4 2.500z"/>',
  search: '<circle cx="10.500" cy="10.500" r="6.500"/><path d="m15.500 15.500 5 5"/>', instagram: '<rect x="3.500" y="3.500" width="17" height="17" rx="5"/><circle cx="12" cy="12" r="4"/><path d="M17 7h.01" stroke-width="3"/>', twitter: '<path d="M4.500 4.500 19.500 19.500M19.500 4.500 4.500 19.500"/>', tiktok: '<path d="M13 3.500v11.700a3.800 3.800 0 1 1-3.800-3.800M13 3.500c.3 3 2.300 5 5.500 5.200"/>', facebook: '<path d="M16.500 4H14a3.500 3.500 0 0 0-3.500 3.500V21M7 12h8"/>', discord: '<path d="M8 5.500C5.500 6 4.500 7 4 8c-1 3-1.500 6-1.200 9 1.700 1.200 3.200 1.800 4.700 2l1.200-2.300M16 5.500c2.500.5 3.500 1.500 4 2.500 1 3 1.500 6 1.200 9-1.700 1.200-3.200 1.800-4.700 2l-1.200-2.300M7 16.200c3 1.300 7 1.300 10 0M8 5.500 8.700 7c2.200-.4 4.400-.4 6.600 0l.7-1.500"/><path d="M9 12.200h.01M15 12.200h.01" stroke-width="3.500"/>',
  live: '<circle cx="12" cy="12" r="2.600"/><path d="M7.800 16.200a6 6 0 0 1 0-8.400M16.200 7.800a6 6 0 0 1 0 8.400M5 19a10 10 0 0 1 0-14M19 5a10 10 0 0 1 0 14"/>',
  yt: '<rect x="2.500" y="5" width="19" height="14" rx="4.500"/><path d="m10 9 5 3-5 3z" fill="currentColor"/>', link: '<path d="M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.700-5.700l-1.300 1.300M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.700 5.700l1.300-1.300"/>',
};
export const icon = (n) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${P[n]}</svg>`;


// Maskot: gülen patlamış mısır kovası.
export const mascot = () => `<svg class="mas" viewBox="0 0 200 200" aria-hidden="true"><g fill="#fff6d8"><circle cx="58" cy="72" r="24"/><circle cx="142" cy="72" r="24"/><circle cx="84" cy="50" r="27"/><circle cx="118" cy="47" r="28"/><circle cx="100" cy="78" r="30"/></g><g fill="#ffe08a"><circle cx="66" cy="78" r="9"/><circle cx="92" cy="56" r="10"/><circle cx="126" cy="54" r="10"/><circle cx="138" cy="80" r="8"/><circle cx="108" cy="80" r="9"/></g><path d="M38 88h124l-13 88a16 16 0 0 1-16 14H67a16 16 0 0 1-16-14z" fill="#fff"/><path d="M62 88h25l4 102H70a14 14 0 0 1-9-4zM113 88h25l1 98a14 14 0 0 1-9 4h-21z" fill="#e3245a"/><path d="M34 82h132a7 7 0 0 1 7 8l-1 6a7 7 0 0 1-7 6H35a7 7 0 0 1-7-6l-1-6a7 7 0 0 1 7-8z" fill="#33071a"/><ellipse cx="100" cy="142" rx="38" ry="29" fill="#fff"/><circle cx="86" cy="137" r="5.500" fill="#33071a"/><circle cx="114" cy="137" r="5.500" fill="#33071a"/><path d="M89 149c5 8 17 8 22 0" fill="none" stroke="#33071a" stroke-width="4.500" stroke-linecap="round"/><circle cx="75" cy="148" r="6" fill="#ffb3c1"/><circle cx="125" cy="148" r="6" fill="#ffb3c1"/></svg>`;

const f = (o) => new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", ...o });
const DM = f({ day: "numeric", month: "long" }), WD = f({ weekday: "long" }), HM = f({ hour: "2-digit", minute: "2-digit" }), SH = f({ day: "numeric", month: "short" }), WS = f({ weekday: "short" });
export const noon = (d) => Date.parse(d + "T09:00:00Z");
export const dayName = (d) => DM.format(noon(d)), weekday = (d) => WD.format(noon(d)), shortDay = (d) => SH.format(noon(d)), clock = (ms) => HM.format(ms), dateShort = (ms) => SH.format(ms), weekShort = (ms) => WS.format(ms);
export const time = (s, tenth) => { s = Math.max(0, s); if (!tenth) s = Math.round(s); const m = Math.floor(s / 60), r = s - m * 60; return m + ":" + (tenth ? r.toFixed(1).replace(".", ",") : String(r)).padStart(tenth ? 4 : 2, "0"); };
export const count = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1).replace(".", ",") + " Mn" : n >= 1e4 ? Math.round(n / 1e3) + " B" : n >= 1e3 ? (n / 1e3).toFixed(1).replace(".", ",") + " B" : String(n));
/** Kişi sayısı yuvarlanmadan: 1.248. Yüz binden sonrası kısalır. */
export const people = (n) => (n < 1e5 ? Math.round(n).toLocaleString("tr-TR") : count(n));
export const mb = (b) => (b >= 1e9 ? String(+(b / 1e9).toFixed(1)).replace(".", ",") + " GB" : (b ? Math.max(1, Math.round(b / 1e6)) : 0) + " MB");
export function ago(ms) { const m = Math.round((Date.now() - ms) / 60000); return m < 1 ? "az önce" : m < 60 ? m + " dk önce" : m < 1440 ? Math.floor(m / 60) + " sa önce" : dateShort(ms); }
export function left(ms) { const h = (ms - Date.now()) / 3600000; return h < 1 ? "1 saatten az kaldı" : h < 48 ? Math.round(h) + " saat kaldı" : Math.round(h / 24) + " gün kaldı"; }
/** Profil fotoğrafları: kişi -> { at, pic, url }. Fotoğrafı olmayanın adının ilk harfi görünür. */
export const pics = new Map();
export function setPic(id, { at, pic } = {}) {
  if (!pic) return pics.delete(id);
  try { pics.set(id, { at, pic, url: URL.createObjectURL(new Blob([Uint8Array.from(atob(pic.split(",")[1]), (c) => c.charCodeAt(0))], { type: "image/jpeg" })) }); } catch { pics.delete(id); }
}
export const initial = (p) => esc([...p.name][0].toLocaleUpperCase("tr"));
export const photo = (p) => (pics.has(p.id) ? `<img src="${pics.get(p.id).url}" alt="">` : "");
export const face = (p, on) => p ? `<span class="face ${on ? "on" : ""}" style="--c:${esc(p.color)}" title="${esc(p.name)}${on ? " (çevrimiçi)" : ""}">${photo(p) || initial(p)}</span>` : "";

let toastTimer;
export function toast(text, label, fn) {
  const el = $("#toast");
  el.innerHTML = `<div><span>${esc(text)}</span>${label ? `<button>${esc(label)}</button>` : ""}</div>`;
  // Açık pencere en üst katmanda; bildirim de onun içinde görünmeli.
  ($("#sheet").open ? $("#sheet") : document.body).append(el);
  if (label) $("button", el).onclick = () => { el.innerHTML = ""; fn(); };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.innerHTML = ""), label ? 6000 : 3500);
}
export const oops = (e) => { console.error(e); toast(e?.message || "Bir şey ters gitti."); };

// Pencere geri tuşuyla da kapanır.
const dlg = $("#sheet");
let onClose = null;
export function sheet(title, html, { wide = false, closed = null } = {}) {
  const again = dlg.open;
  if (again) { const f0 = onClose; onClose = null; f0?.(); }
  document.body.append($("#toast")); // pencere yeniden yazılırken bildirim kaybolmasın
  dlg.className = wide ? "wide" : "";
  dlg.innerHTML = `<div class="sh"><header><h2 id="sheet-title">${esc(title)}</h2><button class="ico" data-close aria-label="Kapat">${icon("x")}</button></header>${html}</div>`;
  onClose = closed;
  if (!again) { history.pushState({ sheet: 1 }, ""); dlg.showModal(); }
  dlg.scrollTop = 0;
}
const shut = () => { if (!dlg.open) return; document.body.append($("#toast")); dlg.close(); const f0 = onClose; onClose = null; f0?.(); dlg.innerHTML = ""; };
export function closeSheet() { if (!dlg.open) return Promise.resolve(); return new Promise((r) => { addEventListener("popstate", () => r(), { once: true }); history.back(); }); }
addEventListener("popstate", shut);
dlg.addEventListener("cancel", (e) => { e.preventDefault(); closeSheet(); });
dlg.addEventListener("click", (e) => { if (e.target === dlg || e.target.closest("[data-close]")) closeSheet(); });
export const sheetOpen = () => dlg.open;
