// 試合レポートのPDF。A4のページをcanvasに描き、画像としてPDFに収める（日本語フォントを端末のもので確実に出すため）。
window.Report = (() => {
  const PW = 595, PH = 842, K = 1654 / PW, M = 40, IW = PW - M * 2, INK = '#10201a', SUB = '#53645b', LINE = '#d5ded8', CA = '#1747d1', CB = '#c9281f', GR = '#0b4a2b';
  const FF = '"Zen Kaku Gothic New","Hiragino Sans","Yu Gothic","Noto Sans CJK JP","Noto Sans JP",sans-serif';
  function page(d, title) {
    const c = document.createElement('canvas'); c.width = PW * K; c.height = PH * K; const g = c.getContext('2d'); g.scale(K, K); g.fillStyle = '#fff'; g.fillRect(0, 0, PW, PH);
    const p = {c, g,
      font(s, w) { g.font = `${w || 400} ${s}px ${FF}`; },
      cut(t, s, w, max) { p.font(s, w); t = String(t); if (g.measureText(t).width <= max) return t; while (t && g.measureText(t + '…').width > max) t = t.slice(0, -1); return t + '…'; },
      t(t, x, y, s = 10, o = {}) { t = o.max ? p.cut(t, s, o.w, o.max) : String(t); p.font(s, o.w); g.fillStyle = o.c || INK; g.textAlign = o.a || 'left'; g.fillText(t, x, y); return g.measureText(t).width; },
      wrap(t, x, y, s, max, o = {}) { p.font(s, o.w); let l = ''; for (const ch of String(t)) { if (g.measureText(l + ch).width > max) { p.t(l, x, y, s, o); l = ''; y += s * 1.5; } l += ch; } p.t(l, x, y, s, o); return y + s * 1.5; },
      r(x, y, w, h, c) { g.fillStyle = c; g.fillRect(x, y, w, h); }, line(y, x = M, w = IW) { p.r(x, y, w, .6, LINE); }};
    p.r(0, 0, PW, 34, GR); p.t(d.name, M, 22, 11, {w: 700, c: '#fff', max: 300}); p.t(title + (d.sample ? '　サンプル（架空のデータ）' : ''), PW - M, 22, 10, {c: '#fff', a: 'right'});
    return p;
  }
  const pic = (svg, h = 1152) => new Promise((ok, ng) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ng(Error('図を描けませんでした')); i.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" width="1744" height="' + h + '" font-family="Hiragino Sans,Yu Gothic,Noto Sans CJK JP,sans-serif" ')); });
  const put = async (p, svg, x, y, w) => { p.g.drawImage(await pic(svg), x, y, w, w * 72 / 109); return y + w * 72 / 109; };
  async function match(d) {
    const out = []; let p = page(d, '試合レポート'), y = 78; out.push(p);
    p.t(d.a, PW / 2 - 62, y, 17, {w: 700, c: CA, a: 'right', max: 185}); p.t(`${d.ga} − ${d.gb}`, PW / 2, y + 3, 30, {w: 900, a: 'center'}); p.t(d.b, PW / 2 + 62, y, 17, {w: 700, c: CB, max: 185});
    y = p.wrap(d.head, M, y + 42, 15, IW, {w: 700}); y = await put(p, d.lane, M, y - 4, IW) + 16;
    y = p.wrap(d.laneNote, M, y, 8.5, IW, {c: SUB}) + 14; p.t('両チームの比較', M, y, 14, {w: 700}); y += 12;
    for (const [n, a, b, u] of d.cmp) { const m = Math.max(a, b, 1), w = 165; p.t(a + u, M, y + 15, 13, {w: 700}); p.t(b + u, PW - M, y + 15, 13, {w: 700, a: 'right'}); p.t(n, PW / 2, y + 14, 10, {a: 'center'}); p.r(PW / 2 - 45 - w * a / m, y + 6, w * a / m, 9, CA); p.r(PW / 2 + 45, y + 6, w * b / m, 9, CB); p.line(y + 21); y += 22; }
    if (d.flow) { y += 24; p.t('試合の流れ', M, y, 14, {w: 700}); p.t(d.flow.t, PW - M, y, 9, {c: SUB, a: 'right', max: IW - 90}); p.g.drawImage(await pic(d.flow.svg, 1744 * 170 / 900), M, y + 8, IW, IW * 170 / 900); }
    // 選手別スタッツ
    p = null; const X = [M, 172, 228, 272, 312, 348, 380, 428, 464, 508, PW - M];
    for (const T of d.teams) {
      const head = c => { p.t(T.name + (c ? '（続き）' : ''), M, y, 14, {w: 700, c: T.c, max: IW}); y += 20; d.cols.forEach((h, i) => p.t(h, i ? X[i] : M, y, 8.5, {c: SUB, a: i ? 'right' : 'left'})); y += 6; p.line(y); };
      if (!p || y > PH - 130) { p = page(d, '選手別スタッツ'); out.push(p); y = 66; } head();
      if (!T.rows.length) { p.t('記録がありません', M, y + 15, 10, {c: SUB}); y += 22; }
      for (const r of T.rows) { if (y > PH - 60) { p = page(d, '選手別スタッツ'); out.push(p); y = 66; head(1); } r.forEach((v, i) => p.t(v, i ? X[i] : M, y + 14, 10, {w: i ? 400 : 700, a: i ? 'right' : 'left', max: i ? 0 : 100})); y += 20; p.line(y); }
      y += 34;
    }
    if (d.gk?.length) {
      if (y > PH - 90 - d.gk.length * 20) { p = page(d, 'GKスタッツ'); out.push(p); y = 66; }
      const G = [M, 190, 256, 300, 350, 414, 472, PW - M]; p.t('GKスタッツ', M, y, 14, {w: 700}); y += 20; d.gkCols.forEach((h, i) => p.t(h, G[i], y, 8.5, {c: SUB, a: i ? 'right' : 'left'})); y += 6; p.line(y);
      for (const [c, ...r] of d.gk) { r.forEach((v, i) => p.t(v, G[i], y + 14, 10, {w: i ? 400 : 700, c: i ? INK : c, a: i ? 'right' : 'left', max: i ? 0 : 110})); y += 20; p.line(y); }
    }
    // 位置図
    p = page(d, 'プレーの位置'); out.push(p); y = 62; const w = (IW - 16) / 2;
    for (const [n, a, b] of d.maps) { p.t(n, M, y, 13, {w: 700}); y += 14; p.t(`${d.a}　${a.n}件`, M, y + 4, 9.5, {c: CA, max: w}); p.t(`${d.b}　${b.n}件`, M + w + 16, y + 4, 9.5, {c: CB, max: w}); await put(p, a.svg, M, y + 10, w); y = await put(p, b.svg, M + w + 16, y + 10, w) + 28; }
    p.wrap(d.mapNote, M, y - 4, 8.5, IW, {c: SUB}); return out;
  }
  async function player(d, q) {
    const p = page(d, '選手レポート'); let y = 74; p.t(q.name, M, y, 24, {w: 900, max: 330}); p.t(q.team, PW - M, y, 12, {w: 700, c: q.c, a: 'right', max: 170}); y += 18;
    q.key.forEach(([n, v], i) => { const x = M + (i % 4) * IW / 4, Y = y + (i / 4 | 0) * 46; p.t(v, x, Y + 22, 19, {w: 700, max: IW / 4 - 6}); p.t(n, x, Y + 35, 9, {c: SUB}); }); y += Math.ceil(q.key.length / 4) * 46 + 16;
    p.t('プレーの選択', M, y, 14, {w: 700}); y += 8;
    const cw = [90, 106, 106, 106, 107]; let x = M; ['', ...q.ch].forEach((h, i) => { p.t(h, x, y + 12, 9, {c: SUB}); x += cw[i]; }); y += 18; p.line(y);
    for (const [n, tot, cells] of q.sel) { p.t(n, M, y + 15, 10, {w: 700}); p.t(tot + '回', M, y + 27, 8.5, {c: SUB}); x = M + cw[0]; cells.forEach(([s, t], i) => { if (!tot) { p.t('–', x, y + 15, 9.5, {c: SUB}); x += cw[i + 1]; return; } p.r(x, y + 7, (cw[i + 1] - 48) * s / 100, 9, '#0b8a4c'); p.t(s + '%', x + (cw[i + 1] - 48) * s / 100 + 4, y + 15, 9.5, {w: 700}); p.t(t, x, y + 27, 8.5, {c: SUB}); x += cw[i + 1]; }); y += 32; p.line(y); }
    y += 26; p.t('プレーの位置', M, y, 14, {w: 700}); const w = 330, top = y + 10; const end = await put(p, q.svg, M, top, w); const rx = M + w + 18, rw = IW - w - 18;
    p.t('振り返りたい場面', rx, y, 12, {w: 700}); let Y = top + 12; if (!q.bad.length) p.t('記録がありません', rx, Y, 9.5, {c: SUB});
    q.bad.slice(0, 13).forEach(b => { p.t(b, rx, Y, 9.5, {max: rw}); Y += 15.5; }); if (q.bad.length > 13) p.t(`ほか${q.bad.length - 13}件`, rx, Y, 9.5, {c: SUB});
    p.wrap(d.mapNote, M, end + 16, 8.5, IW, {c: SUB}); return p;
  }
  async function pdf(pages) {
    const enc = new TextEncoder(), parts = [], off = []; let n = 0; const add = s => { const b = typeof s === 'string' ? enc.encode(s) : s; parts.push(b); n += b.length; }, obj = (i, s) => { off[i] = n; add(`${i} 0 obj\n${s}\nendobj\n`); }, N = pages.length;
    add('%PDF-1.4\n%'); add(new Uint8Array([226, 227, 207, 211, 10])); obj(1, '<</Type/Catalog/Pages 2 0 R>>'); obj(2, `<</Type/Pages/Count ${N}/Kids[${pages.map((_, i) => 3 + i * 3 + ' 0 R').join(' ')}]>>`);
    for (let i = 0; i < N; i++) {
      const c = pages[i].c, a = 3 + i * 3; pages[i].t(`${i + 1} / ${N}`, PW - M, PH - 18, 8.5, {c: SUB, a: 'right'});
      const j = new Uint8Array(await (await new Promise(r => c.toBlob(r, 'image/jpeg', .9))).arrayBuffer()), s = `q ${PW} 0 0 ${PH} 0 0 cm /I Do Q`;
      obj(a, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${PW} ${PH}]/Resources<</XObject<</I ${a + 2} 0 R>>>>/Contents ${a + 1} 0 R>>`); obj(a + 1, `<</Length ${s.length}>>stream\n${s}\nendstream`);
      off[a + 2] = n; add(`${a + 2} 0 obj\n<</Type/XObject/Subtype/Image/Width ${c.width}/Height ${c.height}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${j.length}>>stream\n`); add(j); add('\nendstream\nendobj\n'); c.width = c.height = 1;
    }
    const x = n, T = off.length; add(`xref\n0 ${T}\n0000000000 65535 f \n` + off.slice(1).map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('') + `trailer\n<</Size ${T}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`);
    return new Blob(parts, {type: 'application/pdf'});
  }
  return {match, player, pdf};
})();
