// Sohbette gülme. Aynı dosya iki yerde kullanılır: Supabase'deki "yayin" fonksiyonu gülen kişileri sayar, tarayıcı sayımdan herkesin birden güldüğü anları bulur.

const FUNNY = /kek(?!bye)|lul|lmf?ao|rofl|laugh|lol(?![a-z])|(?:ha|he){2}|ahah|xd$|icant|g[uü]l(?:me|[uü]yo)/i; // emote adları: KEKW, LULW, OMEGALUL, PepeLaugh…
const WORD = /^(?:x+d+|lo+l|lmf?ao+|kekw*|lulw?|rofl|güldü[mk]|gülüyorum|gülmekten|koptu[mk]|yarıldı[mk]|kahkaha)$|(?:a+h+){2}|(?:h+a+){2}|(?:e+h+){2}e|(?:h+e+){2}h|(?:h+i+){3}|(?:s+j+){2}|(?:j+s+){2}|(?:s+h+){2}|(?:h+s+){2}/;
/** "random" atma (sjdhfksjd): uzatılan harf tek sayılır ("hmmmm" gülme değil), yan yana en az beş sessiz harf, çok az sesli */
const smash = (w) => { w = w.replace(/(.)\1+/g, "$1"); return w.length >= 6 && /[bcçdfgğhjklmnpqrsştvwxyz]{5}/.test(w) && (w.match(/[aeıioöuü]/g)?.length || 0) <= w.length * 0.3; };
/** Bu mesaj bir gülme mi */
export function laughs(text) {
  const s = String(text || ""); let plain = s.replace(/\[emote:\d+:([^\]]*)\]/g, " "); if (plain !== s && [...s.matchAll(/\[emote:\d+:([^\]]*)\]/g)].some((m) => FUNNY.test(m[1]))) return true;
  if (/[😂🤣😹]/u.test(s)) return true; plain = plain.replace(/https?:\/\/\S+|@\S+/g, " ").toLocaleLowerCase("tr");
  return (plain.match(/[a-zçğıöşü]+/g) || []).some((w) => WORD.test(w) || smash(w));
}

// Sayım her 10 saniye için bir harf olarak saklanır: o andan başlayan 20 saniyede kaç ayrı kişi güldü. "0" hiç kimse, sonraki her harf bir kişi fazla, boşluk henüz sayılmadı. Aynı kişi kaç kez yazarsa yazsın birdir.
export const STRIDE = 10, SPAN = 20;
const ZERO = 48, CAP = 900;
export const sign = (n) => String.fromCharCode(ZERO + Math.min(CAP, n));

const SIDE = 60, FEW = 4, CLEAR = 4;
/** Birden gülünen anlar: gülenlerin, o sohbetin önceki ve sonraki on dakikadaki normalini belirgin aşması. Sürekli gülünen sohbetin normali de yüksektir, yalnızca onu aşan yer sayılır.
 *  -> {n: 10 saniyede bir gülen kişi (sayılmadıysa null), list: [{i: saniye, n: kişi, x: ne kadar belirgin}] en belirgini başta, known: sayılan saniye} */
export function giggles(curve) {
  const n = Array.from(curve, (c) => (c === " " ? null : c.charCodeAt(0) - ZERO)), found = [];
  n.forEach((v, i) => { if (v === null || v < FEW) return; const near = n.slice(Math.max(0, i - SIDE), i + SIDE + 1).filter((x) => x !== null).sort((a, b) => a - b), usual = near[near.length >> 1], x = (v - usual) / Math.sqrt(usual + 1); if (x >= CLEAR) found.push({ i: i * STRIDE, n: v, x }); });
  const list = []; for (const f of found.sort((a, b) => b.x - a.x)) if (list.length < 60 && list.every((o) => Math.abs(o.i - f.i) > 60)) list.push(f);
  return { n, list, known: n.filter((x) => x !== null).length * STRIDE };
}
