// Klip araçlarının hesabı: ekran biçimi, hız, ters oynatma, dondurma, yerleşim ve renk. Önizleme ile hazırlanan video aynı kuralları kullanır.
// items.fx: {sp: hız, rv: ters, fz: donmuş karenin süresi, ft: donan an, x, y: kayma (ekranın oranı), z: boyut, mi: ayna, bg: arka plan rengi, co: renk filtresi, br, ct, st: parlaklık, kontrast, canlılık, fi, fo: sesin açılıp kısılma süresi}

export const FORMATS = [["9:16", "Shorts, Reels, TikTok"], ["16:9", "YouTube"], ["1:1", "Kare"], ["4:5", "Instagram gönderisi"], ["3:4", "Dikey fotoğraf"], ["2:3", "Pinterest"], ["4:3", "Eski televizyon"], ["21:9", "Sinema"]];
export const ratio = (f) => { const [a, b] = String(f || "").split(":").map(Number); return a / b || 16 / 9; };
/** short: kısa kenar. Uzun kenar hiçbir biçimde yatay videonunkini geçmez. */
export function frameSize(format, short) {
  const r = ratio(format), k = Math.max(r, 1 / r), long = Math.min(short * k, (short * 16) / 9), even = (x) => Math.round(x / 2) * 2;
  return r >= 1 ? { W: even(long), H: even(long / k) } : { W: even(long / k), H: even(long) };
}

export const span = (i) => i.fx?.fz || (i.end_s - i.start_s) / (i.fx?.sp || 1);
/** Parçanın t. saniyesinde klibin hangi anı görünür? */
export const srcAt = (i, t) => { const f = i.fx || {}, d = t * (f.sp || 1); return f.fz ? f.ft : f.rv ? i.end_s - d : i.start_s + d; };
/** Saati videodan gelmeyen parçalar: görsel, donmuş kare, ters oynayan klip. */
export const clocked = (i, clip) => clip?.kind === "image" || !!(i.fx?.fz || i.fx?.rv);
const PLAIN = { sp: 1, z: 1, x: 0, y: 0, br: 1, ct: 1, st: 1, fi: 0, fo: 0 };
/** Varsayılanla aynı olanları atar; hiçbiri kalmazsa null. */
export function cleanFx(fx) { const e = Object.entries(fx).filter(([k, v]) => v !== undefined && v !== null && v !== false && v !== "" && v !== PLAIN[k]); return e.length ? Object.fromEntries(e) : null; }

/** sw × sh görüntünün W × H ekrandaki yeri */
export function placed(fx, W, H, sw, sh, grow = 1) {
  const k = Math.min(W / sw, H / sh) * (fx?.z || 1) * grow, w = sw * k, h = sh * k;
  return { x: (W - w) / 2 + (fx?.x || 0) * W, y: (H - h) / 2 + (fx?.y || 0) * H, w, h };
}
export const covers = (b, W, H) => b.x < 1 && b.y < 1 && b.x + b.w > W - 1 && b.y + b.h > H - 1;
/** Aynadaysa kutunun içinde çevirerek çizer. */
export function flipped(g, on, b, draw) { if (!on) return draw(); g.save(); g.translate(2 * b.x + b.w, 0); g.scale(-1, 1); draw(); g.restore(); }

// ---- renk ----
export const LOOKS = [["", "Normal", []], ["canli", "Canlı", [["saturate", 1.45], ["contrast", 1.06]]], ["sicak", "Sıcak", [["sepia", 0.28], ["saturate", 1.35], ["brightness", 1.03]]], ["soguk", "Soğuk", [["sepia", 0.25], ["hue-rotate", 180], ["saturate", 1.35]]],
  ["film", "Film", [["sepia", 0.38], ["contrast", 1.12], ["brightness", 0.95], ["saturate", 0.85]]], ["sb", "Siyah beyaz", [["saturate", 0], ["contrast", 1.12]]], ["soluk", "Soluk", [["contrast", 0.82], ["brightness", 1.1], ["saturate", 0.75]]],
  ["gece", "Gece", [["sepia", 0.25], ["hue-rotate", 190], ["brightness", 0.78], ["contrast", 1.2]]], ["pembe", "Pembe", [["sepia", 0.32], ["hue-rotate", 295], ["saturate", 1.5]]], ["dram", "Dramatik", [["contrast", 1.35], ["saturate", 0.72]]]];
const steps = (fx) => (fx ? [...(LOOKS.find((x) => x[0] === fx.co)?.[2] || []), ["brightness", fx.br ?? 1], ["contrast", fx.ct ?? 1], ["saturate", fx.st ?? 1]].filter(([k, v]) => k === "sepia" || k === "hue-rotate" || v !== 1) : []);
export const cssFilter = (fx) => steps(fx).map(([k, v]) => `${k}(${v}${k === "hue-rotate" ? "deg" : ""})`).join(" ");

const MAT = { // 3×4: son sütun eklenen değer
  brightness: (v) => [v, 0, 0, 0, 0, v, 0, 0, 0, 0, v, 0],
  contrast: (v) => { const o = 0.5 - v / 2; return [v, 0, 0, o, 0, v, 0, o, 0, 0, v, o]; },
  saturate: (s) => [0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s, 0, 0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s, 0, 0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s, 0],
  sepia: (v) => { const a = 1 - v; return [0.393 + 0.607 * a, 0.769 - 0.769 * a, 0.189 - 0.189 * a, 0, 0.349 - 0.349 * a, 0.686 + 0.314 * a, 0.168 - 0.168 * a, 0, 0.272 - 0.272 * a, 0.534 - 0.534 * a, 0.131 + 0.869 * a, 0]; },
  "hue-rotate": (d) => { const c = Math.cos((d * Math.PI) / 180), s = Math.sin((d * Math.PI) / 180); return [0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928, 0, 0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.14, 0.072 - c * 0.072 - s * 0.283, 0, 0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072, 0]; },
};
/** Hazırlanan videoda rengi ekran kartıyla uygular: Safari'nin tuvalinde süzgeç yok. -> (g, canvas) => tuvali yerinde boyar */
export function painter(fx, W, H) {
  const list = steps(fx); if (!list.length) return null;
  const cv = new OffscreenCanvas(W, H), gl = cv.getContext("webgl", { premultipliedAlpha: false, preserveDrawingBuffer: true });
  if (!gl) return (g, src) => { if ("filter" in g) { g.save(); g.filter = cssFilter(fx); g.globalCompositeOperation = "copy"; g.drawImage(src, 0, 0); g.restore(); } };
  // CSS'teki gibi her adımdan sonra 0-1 arasına kırpılır.
  const vec = (a) => `vec3(${a.map((x) => x.toFixed(5)).join(",")})`, body = list.map(([k, v]) => { const m = MAT[k](v); return `c=clamp(vec3(dot(c,${vec(m.slice(0, 3))}),dot(c,${vec(m.slice(4, 7))}),dot(c,${vec(m.slice(8, 11))}))+${vec([m[3], m[7], m[11]])},0.,1.);`; }).join("");
  const prog = gl.createProgram(), add = (type, text) => { const s = gl.createShader(type); gl.shaderSource(s, text); gl.compileShader(s); gl.attachShader(prog, s); };
  add(gl.VERTEX_SHADER, "attribute vec2 p;varying vec2 u;void main(){u=vec2(p.x+1.,1.-p.y)/2.;gl_Position=vec4(p,0,1);}");
  add(gl.FRAGMENT_SHADER, `precision mediump float;varying vec2 u;uniform sampler2D t;void main(){vec3 c=texture2D(t,u).rgb;${body}gl_FragColor=vec4(c,1);}`);
  gl.linkProgram(prog); gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.bindAttribLocation(prog, 0, "p"); gl.linkProgram(prog); gl.useProgram(prog); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  gl.viewport(0, 0, W, H);
  return (g, src) => { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); gl.drawArrays(gl.TRIANGLES, 0, 3); g.drawImage(cv, 0, 0); };
}

/** Sesi inceltip kalınlaştırmadan hızlandırır ya da yavaşlatır (WSOLA). */
export function stretch(ch, length, speed) {
  const N = 2048, H = N / 2, R = 512, src = ch[0].length, out = ch.map(() => new Float32Array(length + N)), win = Float32Array.from({ length: N }, (_, n) => 0.5 - 0.5 * Math.cos((2 * Math.PI * n) / N));
  const mono = (n) => (n >= 0 && n < src ? ch[0][n] + ch[1][n] : 0);
  let prev = 0;
  for (let o = 0; o < length + H; o += H) {
    let at = Math.round((o - H) * speed);
    if (o) { // önceki parçanın doğal devamına en çok benzeyen yeri bul
      const want = prev + H, near = (step, from, to) => { let best = -Infinity, pick = from; for (let d = from; d <= to; d += step) { let sum = 0, pow = 1e-6; for (let n = 0; n < H; n += 8) { const a = mono(at + d + n); sum += a * mono(want + n); pow += a * a; } sum /= Math.sqrt(pow); if (sum > best) { best = sum; pick = d; } } return pick; };
      const d = near(16, -R, R); at += near(2, d - 14, d + 14);
    }
    ch.forEach((c, k) => { const w = out[k]; for (let n = 0; n < N; n++) { const x = at + n, y = o - H + n; if (x >= 0 && x < src && y >= 0 && y < w.length) w[y] += c[x] * win[n]; } });
    prev = at;
  }
  return out.map((w) => w.subarray(0, length));
}

/** Uzun iş sürerken ekran kapanmasın; başka uygulamadan dönünce yeniden alınır. ui.js'te değil, çünkü onu yukle.html açamaz. -> bırakma işlevi */
export function awake() {
  let lock = null, over = false;
  const take = async () => { if (over || document.hidden || (lock && !lock.released)) return; const got = await navigator.wakeLock?.request("screen").catch(() => null); if (over || (lock && !lock.released)) got?.release().catch(() => {}); else lock = got; };
  document.addEventListener("visibilitychange", take); take();
  return () => { over = true; document.removeEventListener("visibilitychange", take); lock?.release().catch(() => {}); };
}
