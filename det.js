// 選手の検出とチーム分け（YOLOX-S, Apache-2.0 / ONNX Runtime Web, MIT）。映像はこの端末の中だけで処理する。
window.PlayerDet = (() => {
  const S = 640;
  let rec = null, dig = null, kitF = null, kitG = null, ses = null, gpu = false, cen = null, samp = [], flip = false;
  const cv = document.createElement('canvas'), cx = cv.getContext('2d', {willReadFrequently: true});
  const fc = document.createElement('canvas'), fx = fc.getContext('2d'), nc = document.createElement('canvas'), nx2 = nc.getContext('2d', {willReadFrequently: true});
  async function get(url, size, on) {
    const r = await fetch(new URL(url, document.baseURI)); if (!r.ok) throw Error(url + ' ' + r.status);
    const rd = r.body.getReader(), out = []; let n = 0;
    for (;;) { const {done, value} = await rd.read(); if (done) break; out.push(value); n += value.length; on(n); }
    return new Uint8Array(await new Blob(out).arrayBuffer());
  }
  async function load(progress) {
    if (ses) return gpu;
    const got = [0, 0], tot = 45.8e6, up = i => n => { got[i] = n; progress(Math.min(99, Math.round((got[0] + got[1]) / tot * 100))); };
    const [js, wasm] = await Promise.all([get('det/players.json', 0, up(0)), get('det/ort-wasm-simd-threaded.jsep.wasm', 0, up(1))]);
    const model = Uint8Array.from(atob(JSON.parse(new TextDecoder().decode(js)).base64), c => c.charCodeAt(0));
    ort.env.wasm.numThreads = 1; ort.env.wasm.wasmBinary = wasm.buffer; ort.env.logLevel = 'error';
    ort.env.wasm.wasmPaths = {mjs: new URL('det/ort-wasm-simd-threaded.jsep.mjs', document.baseURI).href};
    const ad = await navigator.gpu?.requestAdapter?.().catch(() => null);
    if (ad) try { ses = await ort.InferenceSession.create(model, {executionProviders: ['webgpu']}); gpu = true; } catch (e) { console.warn(e); }
    if (!ses) ses = await ort.InferenceSession.create(model, {executionProviders: ['wasm']});
    return gpu;
  }
  // 背番号の読み取り（PP-OCRv4, Apache-2.0）。登録された番号だけを候補にして、それぞれの確からしさを出す
  async function loadNum(progress) {
    if (rec) return; const j = JSON.parse(new TextDecoder().decode(await get('det/numbers.json', 0, n => progress(Math.min(99, Math.round(n / 7.3e6 * 100)))))), m = Uint8Array.from(atob(j.base64), c => c.charCodeAt(0));
    if (gpu) try { rec = await ort.InferenceSession.create(m, {executionProviders: ['webgpu']}); } catch (e) { console.warn(e); }
    if (!rec) rec = await ort.InferenceSession.create(m, {executionProviders: ['wasm']}); dig = j.digits;
  }
  const CROP = [[.14, .42, .1, .9], [.17, .38, .2, .8], [.12, .5, 0, 1], [.2, .45, .15, .85]];
  function crops(b) {
    const N = CROP.length, W = 128, H = 48, t = new Float32Array(N * 3 * H * W), P = H * W; nc.width = W; nc.height = H; nx2.imageSmoothingQuality = 'high';
    CROP.forEach(([a, c, l, r], n) => {
      const sx = Math.max(0, b.x + b.w * l), sy = Math.max(0, b.y + b.h * a), sw = Math.min(fc.width - sx, b.w * (r - l)), sh = b.h * (c - a), w = Math.min(W, Math.max(24, Math.round(sw * H / sh)));
      nx2.fillStyle = '#808080'; nx2.fillRect(0, 0, W, H); nx2.drawImage(fc, sx, sy, sw, sh, 0, 0, w, H);
      const d = nx2.getImageData(0, 0, W, H).data, o = n * 3 * P; for (let i = 0; i < P; i++) if (i % W < w) { t[o + i] = d[i * 4 + 2] / 127.5 - 1; t[o + P + i] = d[i * 4 + 1] / 127.5 - 1; t[o + 2 * P + i] = d[i * 4] / 127.5 - 1; }
    }); return t;
  }
  function thumb(b) { const c = document.createElement('canvas'); c.width = 72; c.height = 84; const h = b.h * .62, w = h * 72 / 84; const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(fc, b.x + b.w / 2 - w / 2, b.y - b.h * .02, w, h, 0, 0, 72, 84); return c.toDataURL('image/jpeg', .8); }
  async function read(t, nums) {
    const N = CROP.length, r = await rec.run({[rec.inputNames[0]]: new ort.Tensor('float32', t, [N, 3, 48, 128])}), o = r[rec.outputNames[0]], [, T, C] = o.dims, d = await o.getData(), out = {};
    for (const s of nums) {
      const L = [0]; for (const ch of s) L.push(dig[+ch], 0); let sum = 0;
      for (let n = 0; n < N; n++) {
        const p = (k, i) => d[(n * T + k) * C + L[i]]; let a = L.map((_, i) => i < 2 ? p(0, i) : 0);
        for (let k = 1; k < T; k++) a = a.map((x, i) => (x + (i ? a[i - 1] : 0) + (i > 1 && L[i] && L[i] !== L[i - 2] ? a[i - 2] : 0)) * p(k, i));
        sum += a[a.length - 1] + a[a.length - 2];
      }
      out[s] = sum / N;
    }
    return out;
  }
  function decode(o, tx, sc, out) {
    let i = 0;
    for (const s of [8, 16, 32]) for (let y = 0; y < S / s; y++) for (let x = 0; x < S / s; x++, i += 85) {
      const p = o[i + 4] * o[i + 5]; if (p < .3) continue;
      const w = Math.exp(o[i + 2]) * s, h = Math.exp(o[i + 3]) * s;
      out.push({x: (o[i] + x) * s - w / 2 + tx, y: (o[i + 1] + y) * s - h / 2, w, h, p});
    }
  }
  const iou = (a, b) => { const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y); if (w <= 0 || h <= 0) return 0; const i = w * h; return Math.max(i / (a.w * a.h + b.w * b.h - i), i / Math.min(a.w * a.h, b.w * b.h) * .62); };
  const f = v => { v /= 255; return v > .04045 ? ((v + .055) / 1.055) ** 2.4 : v / 12.92; }, g3 = t => t > .008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
  const lab = (r, g, b) => { r = f(r); g = f(g); b = f(b); const x = g3((.4124 * r + .3576 * g + .1805 * b) / .9505), y = g3(.2126 * r + .7152 * g + .0722 * b), z = g3((.0193 * r + .1192 * g + .9505 * b) / 1.089); return [(116 * y - 16) * .6, 500 * (x - y), 200 * (y - z)]; };
  const green = (r, g, b) => g > r * 1.04 && g > b * 1.15 && g > 35;
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const hex = h => h ? lab(...[1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16))) : null;
  // 記入されたユニフォーム色との近さ。映像では色が沈むので、明るさより色味を重く見る
  function near(c, t) { const cc = Math.hypot(c[1], c[2]), ct = Math.hypot(t[1], t[2]), dl = Math.abs(c[0] - t[0]); if (cc > 12 && ct > 12) { let h = Math.abs(Math.atan2(c[2], c[1]) - Math.atan2(t[2], t[1])); if (h > Math.PI) h = 2 * Math.PI - h; return h * 57.3 * .6 + dl * .35; } return Math.abs(cc - ct) * .9 + dl * .7; }
  function kmeans(K) {
    let C = [samp[0]], n; while (C.length < K) C.push(samp.reduce((m, s) => { const d = Math.min(...C.map(c => dist(c, s))); return d > m[0] ? [d, s] : m; }, [-1, null])[1]);
    for (let k = 0; k < 15; k++) { const q = C.map(() => [0, 0, 0, 0]); for (const s of samp) { const d = C.map(c => dist(c, s)), i = d.indexOf(Math.min(...d)); q[i][3]++; for (let j = 0; j < 3; j++) q[i][j] += s[j]; } C = C.map((c, i) => q[i][3] ? q[i].slice(0, 3).map(v => v / q[i][3]) : c); n = q.map(v => v[3]); }
    return C.map((c, i) => ({c, n: n[i]})).filter(x => x.n);
  }
  function learnKit() {
    const G = kmeans(Math.min(5, samp.length)), tot = samp.length, A = [...G].sort((a, b) => near(a.c, kitF) - (a.n > tot * .12 ? 12 : 0) - near(b.c, kitF) + (b.n > tot * .12 ? 12 : 0))[0]; A.t = 'a';
    for (const g of G) if (!g.t && dist(g.c, A.c) < 13) g.t = 'a';
    const B = G.filter(g => !g.t).sort((a, b) => b.n - a.n)[0]; if (B) { B.t = 'b'; for (const g of G) if (!g.t) g.t = dist(g.c, B.c) < 13 ? 'b' : 'o'; }
    if (kitG) for (const g of G) if (g !== A && g !== B && near(g.c, kitG) < 16 && near(g.c, kitG) < near(g.c, kitF)) g.t = 'g';
    cen = {kit: G};
  }
  function learn() {
    if (kitF) return learnKit();
    // 3つの色に分け、多い2つをチーム、残りを審判やGKとみなす
    let C = [samp[0]]; while (C.length < 3) C.push(samp.reduce((m, s) => { const d = Math.min(...C.map(c => dist(c, s))); return d > m[0] ? [d, s] : m; }, [-1, null])[1]);
    let n;
    for (let k = 0; k < 15; k++) { const q = C.map(() => [0, 0, 0, 0]); for (const s of samp) { const d = C.map(c => dist(c, s)), i = d.indexOf(Math.min(...d)); q[i][3]++; for (let j = 0; j < 3; j++) q[i][j] += s[j]; } C = C.map((c, i) => q[i][3] ? q[i].slice(0, 3).map(v => v / q[i][3]) : c); n = q.map(v => v[3]); }
    const o = [0, 1, 2].sort((a, b) => n[b] - n[a]); C = o.map(i => C[i]);
    const near = [dist(C[2], C[0]), dist(C[2], C[1])]; cen = {c: C, third: Math.min(...near) < 14 ? near.indexOf(Math.min(...near)) : 2};
  }
  function team(c) { if (!cen || !c) return null; if (cen.kit) { const g = cen.kit.reduce((m, x) => dist(x.c, c) < dist(m.c, c) ? x : m); let t = dist(g.c, c) > 48 ? 'o' : g.t; if (t === 'o' && kitG && near(c, kitG) < 14) t = 'g'; return flip ? {a: 'b', b: 'a'}[t] || t : t; } const d = cen.c.map(k => dist(k, c)); let i = d.indexOf(Math.min(...d)); if (i === 2) i = cen.third; return i === 2 || d[i] > 45 ? 'o' : (i === 0) !== flip ? 'a' : 'b'; }
  async function run(v, keep) {
    const vw = v.videoWidth, vh = v.videoHeight, sc = S / vh, W = Math.max(1, Math.round(vw * sc));
    if (cv.width !== W || cv.height !== S) { cv.width = W; cv.height = S; }
    if (keep) { if (fc.width !== vw || fc.height !== vh) { fc.width = vw; fc.height = vh; } fx.drawImage(v, 0, 0); cx.drawImage(fc, 0, 0, W, S); } else cx.drawImage(v, 0, 0, W, S); const D = cx.getImageData(0, 0, W, S).data;
    const nx = Math.max(1, Math.ceil((W - 80) / 560)), B = [];
    for (let k = 0; k < nx; k++) {
      const tx = nx > 1 ? Math.round((W - S) * k / (nx - 1)) : 0, t = new Float32Array(3 * S * S).fill(114), P = S * S, w = Math.min(S, W - tx);
      for (let y = 0; y < S; y++) for (let x = 0, i = (y * W + tx) * 4, j = y * S; x < w; x++, i += 4, j++) { t[j] = D[i + 2]; t[P + j] = D[i + 1]; t[2 * P + j] = D[i]; }
      const r = await ses.run({[ses.inputNames[0]]: new ort.Tensor('float32', t, [1, 3, S, S])}); decode(await r[ses.outputNames[0]].getData(), tx, sc, B);
    }
    B.sort((a, b) => b.p - a.p); const K = []; for (const b of B) if (!K.some(k => iou(k, b) > .5)) K.push(b);
    const px = (x, y) => { x = Math.min(W - 1, Math.max(0, x | 0)); y = Math.min(S - 1, Math.max(0, y | 0)); const i = (y * W + x) * 4; return [D[i], D[i + 1], D[i + 2]]; };
    let gn = 0; for (let i = 0; i < 400; i++) if (green(...px((i % 20 + .5) * W / 20, S / 2 + ((i / 20 | 0) + .5) * S / 40))) gn++;
    const grass = gn > 120, R = [];              // 土のピッチでは芝の判定を使わない
    for (const b of K) {
      if (b.h < 12 || b.h > S * .9) continue;
      if (grass) { let n = 0; for (let i = 0; i < 40; i++) if (green(...px(b.x + b.w * (-.4 + (i % 10) * .2), b.y + b.h * (.88 + (i / 10 | 0) * .07)))) n++; if (n < 16) continue; }
      const L = []; for (let y = b.y + b.h * .2; y < b.y + b.h * .48; y++) for (let x = b.x + b.w * .28; x < b.x + b.w * .72; x++) { const q = px(x, y); if (!green(...q)) L.push(lab(...q)); }
      const c = L.length > 3 ? [0, 1, 2].map(j => L.map(l => l[j]).sort((p, q) => p - q)[L.length >> 1]) : null;
      if (c && samp.length < 160) { samp.push(c); if (samp.length === 10 || samp.length % 40 === 0) learn(); }
      R.push({x: b.x / sc, y: b.y / sc, w: b.w / sc, h: b.h / sc, c});
    }
    if (!cen && samp.length >= 6) learn();
    for (const r of R) r.team = team(r.c);
    return R;
  }
  return {load, loadNum, run, crops, read, thumb, kit(f, g) { const a = hex(f), b = hex(g); if (String(a) !== String(kitF) || String(b) !== String(kitG)) { kitF = a; kitG = b; flip = false; cen = null; if (samp.length >= 6) learn(); } }, get canRead() { return !!rec; }, swap() { flip = !flip; }, reset() { samp = []; cen = null; }, get ready() { return !!ses; }, get gpu() { return gpu; }};
})();
