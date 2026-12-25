// İntro/outro kütüphanesi: ekibin hazır takımları. Projeler sayfasının ayarlarında durur, proje açarken seçilir.
import { confirmSheet } from "./app.js";
import { S, add, del, vals } from "./state.js";
import { backend } from "./backend.js";
import { addMedia } from "./media.js";
import { $, closeSheet, esc, icon, oops, sheet, time, toast, uid } from "./ui.js";

const WORD = { intro: "Intro", outro: "Outro" };
export const packList = () => vals("packs").sort((a, b) => a.created - b.created);
const shared = (k) => S.clips.get(S.ends.get(k)?.clip_id), clipOf = (p, k) => S.clips.get(p?.[k]) || shared(k);
const long = (c) => time(c.kind === "image" ? 5 : c.duration);
const duo = (p) => `<span class="duo2">${["intro", "outro"].map((k) => { const c = clipOf(p, k); return c ? `<img src="${esc(c.thumb)}" alt="">` : `<span>${icon("film")}</span>`; }).join("")}</span>`;
const about = (p) => { const own = ["intro", "outro"].filter((k) => p?.[k] && S.clips.has(p[k])); return !p ? "Yönetim panelinde seçilen" : own.length === 2 ? "Kendi introsu ve outrosu" : own.length ? (own[0] === "intro" ? "Kendi introsu, outro varsayılan" : "Kendi outrosu, intro varsayılan") : "Varsayılanla aynı"; };
/** Proje açarken gösterilen seçim; on: seçili takımın kimliği, varsayılanda "". */
export const packPicks = (on) => [null, ...packList()].map((p) => `<button type="button" class="pick" data-pack="${p?.id || ""}" aria-pressed="${(p?.id || "") === on}">${duo(p)}<span class="grow" style="min-width:0"><b class="cut" style="display:block">${esc(p?.name || "Varsayılan")}</b><span class="small dim cut" style="display:block">${about(p)}</span></span><span class="mark">${icon("check")}</span></button>`).join("");

/** start(pack): seçilen takımla proje açma penceresi */
export function packsSheet(start) {
  sheet("Intro ve outro kütüphanesi", `<p class="small dim">Yeni projeler Varsayılan ile açılır. Birine dokununca proje onunla başlar.</p><div class="stack" id="pl" style="gap:8px">${[null, ...packList()].map((p) => `<div class="row"><button class="pick" style="flex:1;min-width:0" data-start="${p?.id || ""}">${duo(p)}<span class="grow" style="min-width:0"><b class="cut" style="display:block">${esc(p?.name || "Varsayılan")}</b><span class="small dim cut" style="display:block">${about(p)}</span></span></button>${p ? `<button class="ico" data-edit="${p.id}" aria-label="${esc(p.name)} düzenle">${icon("edit")}</button>` : ""}</div>`).join("")}</div><button class="btn main wide" id="pnew">${icon("plus")} Yeni ekle</button>`);
  $("#pl").onclick = (e) => { const s = e.target.closest("[data-start]"), d = e.target.closest("[data-edit]"); if (d) editPack(d.dataset.edit, start); else if (s) start(s.dataset.start); };
  $("#pnew").onclick = () => editPack(null, start);
}

// Kaydet'e basılana kadar hiçbir şey yazılmaz ve yüklenmez.
function editPack(id, start) {
  const old = S.packs.get(id), d = { name: old?.name || "", intro: old?.intro || null, outro: old?.outro || null }, files = { intro: null, outro: null }; let rows = null;
  const slot = (k) => { const c = S.clips.get(d[k]), f = files[k]; return `<button type="button" class="pick" data-slot="${k}">${c && !f ? `<img class="mini" src="${esc(c.thumb)}" alt="">` : `<span class="badge">${icon("film")}</span>`}<span class="grow" style="min-width:0"><b>${WORD[k]}</b><br><span class="small dim cut" style="display:block">${f ? esc(f.name) : c ? `${esc(c.title)}, ${long(c)}` : "Varsayılan"}</span></span>${icon("right")}</button>`; };
  const form = () => {
    sheet(old ? "Düzenle" : "Yeni intro ve outro", `<form id="pf" class="stack"><label class="f">Adı<input type="text" name="n" maxlength="60" required placeholder="Örneğin: Komik anlar" value="${esc(d.name)}"></label>${slot("intro")}${slot("outro")}<div id="mjob"></div><div class="two stick"><button type="button" class="btn" data-back>Vazgeç</button><button class="btn main" id="pok">Kaydet</button></div>${old ? `<button type="button" class="btn bad wide" data-del>${icon("trash")} Kütüphaneden sil</button>` : ""}</form>`);
    const f = $("#pf"), ok = $("#pok");
    f.onclick = (e) => {
      if (ok.disabled) return; d.name = f.n.value;
      const s = e.target.closest("[data-slot]"); if (s) choose(s.dataset.slot);
      else if (e.target.closest("[data-back]")) packsSheet(start);
      else if (e.target.closest("[data-del]")) confirmSheet("Kütüphaneden silinsin mi?", `“${old.name}” listeden kalkar. Onunla açılmış projeler aynı kalır.`, "Sil", () => del("packs", id));
    };
    f.onsubmit = async (e) => {
      e.preventDefault(); d.name = f.n.value.trim(); if (!d.name) return;
      if (!d.intro && !d.outro && !files.intro && !files.outro) return toast("Önce bir intro ya da outro seç.");
      ok.disabled = true; f.n.readOnly = true;
      try {
        for (const k of ["intro", "outro"]) if (files[k]) {
          const job = $("#mjob"), file = files[k], say = (p) => { if (job.isConnected) job.innerHTML = `<p style="margin-bottom:8px"><b>${WORD[k]} hazırlanıp yükleniyor, %${Math.round(p * 100)}</b><br><span class="small dim">Bitene kadar bu ekranı açık tut.</span></p><div class="prog"><i style="--p:${p * 0.98}"></i></div>`; }; say(0);
          const c = await addMedia(file, { id: "m-" + uid(), title: file.name.replace(/\.[^.]+$/, "").slice(0, 80) || WORD[k], creator: S.people.get(S.me)?.name || null }, say);
          S.clips.set(c.id, c); d[k] = c.id; files[k] = null;
        }
        if (await add("packs", { id: old?.id || uid(), ...d, created: old?.created || Date.now(), added_by: old?.added_by || S.me })) { toast("Kütüphaneye kaydedildi"); if (f.isConnected) packsSheet(start); return; }
      } catch (x) { oops(x); }
      if (f.isConnected) { ok.disabled = false; f.n.readOnly = false; $("#mjob").innerHTML = ""; }
    };
  };
  const choose = async (k) => {
    sheet(WORD[k] + " seç", `<button class="pick" data-none aria-pressed="${!d[k] && !files[k]}"><span class="badge">${icon("film")}</span><span class="grow"><b>Varsayılan</b><br><span class="small dim">${shared(k) ? "Yönetim panelinde seçilen" : "Şu an seçilmiş değil"}</span></span><span class="mark">${icon("check")}</span></button>
      <label class="btn wide" id="mpick">${icon("plus")} Cihazdan video veya görsel seç<input type="file" id="mfile" accept="image/*,video/*" class="ghostfile"></label><div id="plib"></div><button class="btn wide" data-back>Geri dön</button>`);
    const box = $("#sheet .sh"), lib = $("#plib");
    box.addEventListener("click", (e) => { const u = e.target.closest("[data-use]"); if (u) { d[k] = u.dataset.use; files[k] = null; } else if (e.target.closest("[data-none]")) { d[k] = null; files[k] = null; } else if (!e.target.closest("[data-back]")) return; form(); });
    $("#mfile").onchange = (e) => { if (e.target.files[0]) { files[k] = e.target.files[0]; d[k] = null; form(); } };
    try { rows ||= (await backend.list("clips", [["kind", "in", ["video", "image"]]])).sort((a, b) => b.created - a.created); } catch (e) { return oops(e); }
    rows.forEach((c) => S.clips.set(c.id, c));
    if (lib.isConnected && rows.length) lib.innerHTML = `<h3 style="margin-bottom:10px">Daha önce eklenenler</h3><div class="lib">${rows.map((c) => `<div><button data-use="${c.id}" aria-pressed="${d[k] === c.id}" aria-label="${esc(c.title)}"><img src="${esc(c.thumb)}" alt=""><span class="tag">${c.kind === "image" ? "Görsel" : time(c.duration)}</span></button><span class="small cut" style="display:block;margin-top:8px">${esc(c.title)}</span></div>`).join("")}</div>`;
  };
  form();
}
