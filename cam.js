// カメラの左右の動きと笛の音から、見返す場面の候補を探す。すべてこの端末の中で計算し、映像はどこにも送らない。
// 考え方: ボールを追う映像では、カメラの向きが「いまピッチのどこでプレーしているか」を表す。
(root => {
  const W = 192, H = 108, B = 12;                 // 縮小した画像の大きさと、見比べる四角の大きさ
  const err = code => Object.assign(Error(code), {code});

  // 明るさのむらを消し、模様だけを残す
  function prep(rgba) {
    const n = W * H, g = new Float32Array(n), S = new Float64Array((W + 1) * (H + 1)), out = new Float32Array(n), R = 4;
    for (let i = 0; i < n; i++) g[i] = rgba[i * 4] * .3 + rgba[i * 4 + 1] * .59 + rgba[i * 4 + 2] * .11;
    for (let y = 0; y < H; y++) { let r = 0; for (let x = 0; x < W; x++) { r += g[y * W + x]; S[(y + 1) * (W + 1) + x + 1] = S[y * (W + 1) + x + 1] + r; } }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const x0 = Math.max(0, x - R), x1 = Math.min(W, x + R + 1), y0 = Math.max(0, y - R), y1 = Math.min(H, y + R + 1);
      const m = (S[y1 * (W + 1) + x1] - S[y0 * (W + 1) + x1] - S[y1 * (W + 1) + x0] + S[y0 * (W + 1) + x0]) / ((x1 - x0) * (y1 - y0));
      out[y * W + x] = Math.max(-24, Math.min(24, g[y * W + x] - m));
    }
    return out;
  }

  // 2枚の間で、画面全体がどれだけ動いたか。四角ごとの動きを集め、多数が一致した動きを採る（選手の動きは少数なので外れる）
  function shift(a, b, hint = 0) {
    const V = [];
    for (let by = 2; by + B < H - 2; by += B) for (let bx = 4; bx + B < W - 4; bx += B) {
      let e = 0; for (let y = 0; y < B; y += 2) for (let x = 0; x < B; x += 2) e += Math.abs(a[(by + y) * W + bx + x]);
      if (e / 36 < 2.2) continue;
      let best = 1e9, sec = 1e9, bdx = 0, bdy = 0; const c0 = Math.round(hint);
      for (const [step, r] of [[3, 60], [1, 3]]) {
        const cx = step === 3 ? c0 : bdx, cy = step === 3 ? 0 : bdy, ry = step === 3 ? 9 : 3; if (step === 1) best = 1e9;
        for (let dy = cy - ry; dy <= cy + ry; dy += step) for (let dx = cx - r; dx <= cx + r; dx += step) {
          const X = bx + dx, Y = by + dy; if (X < 0 || X + B > W || Y < 0 || Y + B > H) continue;
          let s = 0; for (let y = 0; y < B && s < sec; y += 2) for (let x = 0; x < B; x += 2) s += Math.abs(a[(by + y) * W + bx + x] - b[(Y + y) * W + X + x]);
          if (s < best) { if (step === 3 && Math.abs(dx - bdx) > 6) sec = best; best = s; bdx = dx; bdy = dy; } else if (step === 3 && s < sec && Math.abs(dx - bdx) > 6) sec = s;
        }
      }
      const q = best / e; if (q < .95) V.push([bdx, bdy, (1 - q) * Math.min(2, sec / (best + 1)), bx + B / 2 - W / 2]);
    }
    if (V.length < 6) return {ok: false, dx: 0, c: 0};
    // 一番多い動きを採る。ただし「動いていない」が多数でも、画面の広い範囲でそろった動きがあれば、動かない方はロゴや時計の表示とみなす
    const pick = L => { let top = 0, dx = null; for (const u of L) { let s = 0; for (const v of L) if (Math.abs(v[0] - u[0]) <= 2.5 && Math.abs(v[1] - u[1]) <= 2.5) s += v[2]; if (s > top) { top = s; dx = u; } } return [top, dx]; };
    let all = V.reduce((s, v) => s + v[2], 0), [top, dx] = pick(V);
    if (Math.abs(dx[0]) <= 1.5 && Math.abs(dx[1]) <= 1.5) { const R = V.filter(v => Math.abs(v[0]) > 2 || Math.abs(v[1]) > 2), [t2, d2] = pick(R); if (d2) { const J = R.filter(v => Math.abs(v[0] - d2[0]) <= 2.5 && Math.abs(v[1] - d2[1]) <= 2.5), xs = J.map(v => v[3]); if (J.length >= 6 && t2 > top * .3 && Math.max(...xs) - Math.min(...xs) > W * .4) { top = t2; dx = d2; all = R.reduce((s, v) => s + v[2], 0); } } }
    const I = V.filter(v => Math.abs(v[0] - dx[0]) <= 3.5 && Math.abs(v[1] - dx[1]) <= 3.5); let w = 0, m = 0; for (const v of I) { w += v[2]; m += v[2] * v[0]; }
    return {ok: I.length >= 5 && top / all > .22, dx: m / w, c: top / all, n: V.length};
  }

  // 動きの足し算（T: 時刻, D: そのときまでの動きの合計, K: 信用できるか）→ 0〜1の位置
  function place(T, D, K) {
    const n = T.length, out = new Float32Array(n), raw = new Float32Array(n), SP = 240; if (!n) return {x: out, raw, span: 0};
    const q = (a, p) => a[Math.min(a.length - 1, Math.max(0, Math.round(p * (a.length - 1))))];
    const spans = [], marks = []; let i0 = 0, i1 = 0;
    for (let c = T[0]; c <= T[n - 1] + 30; c += 30) {
      while (i0 < n && T[i0] < c - SP / 2) i0++; while (i1 < n && T[i1] < c + SP / 2) i1++;
      const w = Array.from(D.subarray(i0, i1)).filter((_, i) => i % 2 === 0).sort((a, b) => a - b); if (w.length < 8) continue;
      marks.push([c, q(w, .03), q(w, .97)]); spans.push(q(w, .97) - q(w, .03));
    }
    if (!marks.length) return {x: out, raw, span: 0};
    const S = q([...spans].sort((a, b) => a - b), .7);   // ふだんの振れ幅。片側だけで試合が進む時間帯に、幅を狭く見積もらないため
    const L = marks.map(([c, lo, hi]) => { const m = (lo + hi) / 2, s = Math.max(hi - lo, S * .8); return [c, m, s]; });
    // 片側に寄った時間帯は、前後の時間帯の中心も参考にする
    for (let i = 0; i < n; i++) {
      let k = 0; while (k < L.length - 1 && L[k + 1][0] < T[i]) k++; const a = L[k], b = L[Math.min(L.length - 1, k + 1)], f = b[0] > a[0] ? Math.min(1, Math.max(0, (T[i] - a[0]) / (b[0] - a[0]))) : 0;
      raw[i] = (D[i] - (a[1] * (1 - f) + b[1] * f)) / (a[2] * (1 - f) + b[2] * f) + .5; out[i] = Math.min(1, Math.max(0, raw[i]));
    }
    return {x: out, raw, span: S};
  }

  // 0〜1の位置 → ゴール前の場面と、攻める向きが変わった場面
  function scenes(T, X) {
    const n = T.length, front = [], turn = [], s = new Float32Array(n);
    for (let i = 0; i < n; i++) { let w = 0, m = 0; for (let j = i; j >= 0 && T[i] - T[j] < .7; j--) { w++; m += X[j]; } for (let j = i + 1; j < n && T[j] - T[i] < .7; j++) { w++; m += X[j]; } s[i] = m / w; }
    let c = null; const end = t => { if (c && c.b - c.a >= 1.5) { const p = front.at(-1); if (p && p.side === c.side && c.a - p.b < 8) { p.b = c.b; if (c.pk > p.pk) { p.pk = c.pk; p.t = c.t; } } else front.push(c); } c = null; };
    for (let i = 0; i < n; i++) { const side = s[i] > .83 ? 1 : s[i] < .17 ? 0 : -1; if (side < 0 || (c && c.side !== side)) end(); if (side >= 0) { const pk = Math.abs(s[i] - .5); if (!c) c = {side, a: T[i], b: T[i], t: T[i], pk}; c.b = T[i]; if (pk > c.pk) { c.pk = pk; c.t = T[i]; } } } end();
    // 大きく行って、大きく戻った折り返し点
    const TH = .28; let dir = 0, hi = 0, lo = 0;
    for (let i = 1; i < n; i++) {
      if (s[i] > s[hi]) hi = i; if (s[i] < s[lo]) lo = i;
      if (dir <= 0 && s[i] - s[lo] > TH) { if (dir < 0) turn.push({t: T[lo], to: 1, x: s[lo]}); dir = 1; hi = i; }
      else if (dir >= 0 && s[hi] - s[i] > TH) { if (dir > 0) turn.push({t: T[hi], to: 0, x: s[hi]}); dir = -1; lo = i; }
    }
    return {front, turn, s};
  }

  // ---- 笛 ----
  // pcm: 16kHz のモノラル。2〜4.6kHz に細く強い音が 0.18 秒以上続く所を探す
  function whistles(pcm, t0 = 0, sr = 16000) {
    const N = 512, hop = 256, win = new Float32Array(N), re = new Float32Array(N), im = new Float32Array(N), k0 = Math.round(2000 * N / sr), k1 = Math.round(4600 * N / sr), out = []; for (let i = 0; i < N; i++) win[i] = .5 - .5 * Math.cos(2 * Math.PI * i / N);
    let run = null; const F = Math.floor((pcm.length - N) / hop), done = () => { if (run && run.n * hop / sr >= .16 && run.hit / run.n > .65) out.push({t: t0 + run.a * hop / sr, d: run.n * hop / sr, p: run.p / run.hit}); run = null; };
    for (let f = 0; f < F; f++) {
      for (let i = 0; i < N; i++) { re[i] = pcm[f * hop + i] * win[i]; im[i] = 0; } fft(re, im);
      const P = []; let pk = 0, pi = 0, tot = 0; for (let k = 4; k < N / 2; k++) { const e = re[k] * re[k] + im[k] * im[k]; if (k * sr / N > 1500) tot += e; if (k >= k0 && k <= k1) { P.push(e); if (e > pk) { pk = e; pi = k; } } }
      let near = 0; for (let k = pi - 5; k <= pi + 5; k++) near += re[k] * re[k] + im[k] * im[k]; const med = P.sort((a, b) => a - b)[P.length >> 1] + 1e-9, r = near / (tot + 1e-9), hit = pk / med > 25 && r > .38;
      if (hit && (!run || Math.abs(pi - run.k) <= 9)) { if (!run) run = {a: f, n: 0, hit: 0, k: pi, p: 0, miss: 0}; run.hit++; run.p += r; run.k = pi; run.miss = 0; run.n = f - run.a + 1; } else if (run && ++run.miss > 3) done();
    } done(); return out;
  }
  function fft(re, im) {
    const n = re.length; for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
    for (let L = 2; L <= n; L <<= 1) { const a = -2 * Math.PI / L, h = L >> 1; for (let k = 0; k < h; k++) { const c = Math.cos(a * k), s = Math.sin(a * k); for (let i = k; i < n; i += L) { const x = re[i + h] * c - im[i + h] * s, y = re[i + h] * s + im[i + h] * c; re[i + h] = re[i] - x; im[i + h] = im[i] - y; re[i] += x; im[i] += y; } } }
  }

  // MP4 / MOV から、AACの音だけを取り出す場所の表を作る（映像の本体は読み込まない）
  async function mp4Audio(file) {
    const rd = async (o, n) => new DataView(await file.slice(o, o + n).arrayBuffer()); let moov = null, o = 0;
    while (o + 8 <= file.size) { const h = await rd(o, 16); let s = h.getUint32(0); const ty = tag(h, 4), hd = s === 1 ? 16 : 8; if (s === 1) s = Number(h.getBigUint64(8)); if (s === 0) s = file.size - o; if (s < 8) break; if (ty === 'moov') { moov = await rd(o + hd, s - hd); break; } if (o === 0 && !/ftyp|wide|mdat|free|skip/.test(ty)) return null; o += s; }
    if (!moov) return null; const boxes = (v, a, b) => { const r = []; while (a + 8 <= b) { const s = v.getUint32(a); if (s < 8 || a + s > b) break; r.push([tag(v, a + 4), a + 8, a + s]); a += s; } return r; }, get = (l, n) => l.find(x => x[0] === n);
    for (const tr of boxes(moov, 0, moov.byteLength).filter(x => x[0] === 'trak')) {
      const md = get(boxes(moov, tr[1], tr[2]), 'mdia'); if (!md) continue; const M = boxes(moov, md[1], md[2]), hd = get(M, 'hdlr'); if (!hd || tag(moov, hd[1] + 8) !== 'soun') continue;
      const mh = get(M, 'mdhd'), ts = moov.getUint32(mh[1] + (moov.getUint8(mh[1]) ? 20 : 12)), mi = get(M, 'minf'), st = get(boxes(moov, mi[1], mi[2]), 'stbl'), S = boxes(moov, st[1], st[2]), sd = get(S, 'stsd'), e = sd[1] + 8; if (tag(moov, e + 4) !== 'mp4a') return null;
      let cfg = null; for (let i = e + 36; i < sd[2] - 4 && !cfg; i++) if (tag(moov, i) === 'esds') { let p = i + 8; const len = () => { let n = 0, b; do { b = moov.getUint8(p++); n = n << 7 | b & 127; } while (b & 128); return n; }; while (p < sd[2]) { const t = moov.getUint8(p++), n = len(); if (t === 3) { const f = moov.getUint8(p + 2); p += 3 + (f & 128 ? 2 : 0) + (f & 64 ? moov.getUint8(p + 3) + 1 : 0) + (f & 32 ? 2 : 0); } else if (t === 4) p += 13; else if (t === 5) { cfg = [moov.getUint8(p), moov.getUint8(p + 1)]; break; } else p += n; } }
      if (!cfg) return null; let ot = cfg[0] >> 3, fi = (cfg[0] & 7) << 1 | cfg[1] >> 7, ch = cfg[1] >> 3 & 15; if (ot === 5 || ot === 29) ot = 2; if (ot > 4 || fi > 12) return null;
      const u = (b, i) => moov.getUint32(b[1] + i * 4), z = get(S, 'stsz'), n = u(z, 2), fx = u(z, 1), sz = i => fx || u(z, 3 + i), co = get(S, 'stco'), c8 = get(S, 'co64'), nc = u(co || c8, 1), off = i => co ? u(co, 2 + i) : Number(moov.getBigUint64(c8[1] + 8 + i * 8)), sc = get(S, 'stsc'), ns = u(sc, 1), tt = get(S, 'stts'), dl = u(tt, 3);
      const A = new Float64Array(n), Z = new Uint32Array(n); let k = 0, r = 0; for (let c = 0; c < nc && k < n; c++) { while (r + 1 < ns && u(sc, 2 + (r + 1) * 3) <= c + 1) r++; let p = off(c); for (let j = u(sc, 3 + r * 3); j > 0 && k < n; j--, k++) { A[k] = p; Z[k] = sz(k); p += Z[k]; } }
      return {A, Z, n: k, sec: dl / ts, ot, fi, ch};
    } return null;
  }
  const tag = (v, o) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
  async function adts(file, t, i, j) {
    const parts = []; let a = i; while (a < j) { let b = a + 1; while (b < j && t.A[b] === t.A[b - 1] + t.Z[b - 1]) b++; const buf = new Uint8Array(await file.slice(t.A[a], t.A[b - 1] + t.Z[b - 1]).arrayBuffer()); let p = 0; for (let k = a; k < b; k++) { const L = t.Z[k] + 7, h = new Uint8Array(7); h[0] = 255; h[1] = 241; h[2] = t.ot - 1 << 6 | t.fi << 2 | t.ch >> 2; h[3] = (t.ch & 3) << 6 | L >> 11; h[4] = L >> 3 & 255; h[5] = (L & 7) << 5 | 31; h[6] = 252; parts.push(h, buf.subarray(p, p + t.Z[k])); p += t.Z[k]; } a = b; }
    return new Blob(parts).arrayBuffer();
  }
  async function sound(o) {
    const dec = async b => { const c = new OfflineAudioContext(1, 1, 16000), d = await c.decodeAudioData(b), x = d.getChannelData(0); if (d.numberOfChannels > 1) { const y = d.getChannelData(1), m = new Float32Array(x.length); for (let i = 0; i < m.length; i++) m[i] = (x[i] + y[i]) / 2; return m; } return x; };
    let t = null; try { t = await mp4Audio(o.file); } catch {}
    const out = [];
    if (t) { const per = Math.ceil(40 / t.sec), i0 = Math.floor(o.from / t.sec), i1 = Math.min(t.n, Math.ceil(o.to / t.sec)); for (let i = i0; i < i1; i += per) { if (o.signal.aborted) throw err('cancelled'); out.push(...whistles(await dec(await adts(o.file, t, i, Math.min(i1, i + per + Math.ceil(1 / t.sec)))), i * t.sec)); o.step('sound', Math.min(1, (i + per - i0) / (i1 - i0))); } }
    else if (o.file.size < 3e8) out.push(...whistles(await dec(await o.file.arrayBuffer())).filter(w => w.t >= o.from && w.t <= o.to)); else return null;
    // 続けて鳴った笛は1つにまとめる
    const r = []; for (const w of out.sort((a, b) => a.t - b.t)) { const p = r.at(-1); if (p && w.t - p.e < 2.5) { p.e = Math.max(p.e, w.t + w.d); p.n++; p.d += w.d; } else r.push({t: w.t, e: w.t + w.d, d: w.d, n: 1}); } return r;
  }

  // ---- 映像 ----
  async function motion(o) {
    const v = document.createElement('video'), url = URL.createObjectURL(o.file), c = document.createElement('canvas'), x = c.getContext('2d', {willReadFrequently: true}); c.width = W; c.height = H;
    v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url; Object.assign(v.style, {position: 'fixed', right: '0', bottom: '0', width: '2px', height: '2px', opacity: '.01', pointerEvents: 'none'}); document.body.append(v);
    try {
      await new Promise((ok, ng) => { v.onloadeddata = ok; v.onerror = () => ng(err('video')); setTimeout(() => ng(err('video')), 30000); });
      const T = [], D = [], K = []; let pv = null, pt = 0, sum = 0, last = 0, lost = 0, cuts = 0;
      const take = t => {
        x.drawImage(v, 0, 0, W, H); const g = prep(x.getImageData(0, 0, W, H).data);
        if (pv) { const r = shift(pv, g, last); if (r.ok) { sum -= r.dx; last = r.dx; lost = 0; } else { last = 0; lost++; cuts++; } T.push(t); D.push(sum); K.push(r.ok ? 1 : 0); } pv = g; pt = t;
      };
      const seekTo = t => new Promise((ok, ng) => { const k = setTimeout(() => ng(err('video')), 20000); v.onseeked = () => { clearTimeout(k); ok(); }; v.currentTime = t; });
      await seekTo(o.from); take(o.from);
      if (v.requestVideoFrameCallback) {
        // コマが飛ぶと動きを測れないので、飛んだら少し戻って見直し、速さを落とす。続けて測れたら、また速める
        let rate = 8, idle = performance.now(), good = 0, back = -1, tries = 0; const set = r => { rate = Math.min(8, Math.max(1, r)); try { v.playbackRate = rate; } catch { rate = Math.max(1, rate / 2); try { v.playbackRate = rate; } catch {} } }; set(8); await v.play();
        await new Promise((ok, ng) => {
          const fin = e => { clearInterval(tm); v.pause(); e ? ng(e) : ok(); };
          const tm = setInterval(() => { if (o.signal.aborted) return fin(err('cancelled')); if (v.error) return fin(err('video')); if (v.ended || v.currentTime >= o.to) return fin(); if (document.visibilityState === 'visible' && performance.now() - idle > 25000) fin(err('stall')); if (v.paused) v.play().catch(() => {}); }, 300);
          const cb = (_, m) => { const t = m.mediaTime; idle = performance.now(); if (t >= o.to) return fin(); const gap = t - pt;
            if (gap > .6 && !(back === pt && ++tries > 2)) { if (back !== pt) { back = pt; tries = 0; } good = 0; set(rate * .75); v.currentTime = pt + .34; }
            else if (gap >= .28) { take(t); if (++good > 60) { good = 0; set(rate * 1.25); } o.step('look', {done: (t - o.from) / (o.to - o.from), at: t}); }
            v.requestVideoFrameCallback(cb); };
          v.requestVideoFrameCallback(cb);
        });
      } else for (let t = o.from + .5; t < o.to; t += .5) { if (o.signal.aborted) throw err('cancelled'); await seekTo(t); take(t); o.step('look', {done: (t - o.from) / (o.to - o.from), at: t}); }
      return {T: Float32Array.from(T), D: Float32Array.from(D), K, bad: cuts / Math.max(1, T.length)};
    } finally { v.removeAttribute('src'); v.load(); v.remove(); URL.revokeObjectURL(url); }
  }

  async function run(o) {
    let wh = null; try { o.step('sound', 0); wh = await sound(o); } catch (e) { if (e.code === 'cancelled') throw e; console.warn('sound', e); }
    const m = await motion(o), p = place(m.T, m.D, m.K), u = [];
    // 0.5秒ごとの位置（1000倍した整数）。あとからゴールの位置に合わせ直せるように、範囲の外もそのまま残す
    let i = 0; for (let t = o.from; t < o.to; t += .5) { while (i < m.T.length - 1 && m.T[i] < t) i++; u.push(m.T.length ? Math.round(p.raw[i] * 1000) : 500); }
    return {u, whistle: wh, span: p.span, bad: m.bad, n: m.T.length};
  }
  root.Cam = {run, prep, shift, place, scenes, whistles, mp4Audio, adts, W, H};
})(typeof window === 'undefined' ? globalThis : window);
