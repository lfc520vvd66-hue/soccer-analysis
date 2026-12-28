// まとめ動画: 開いている動画ファイルから場面を順に流し、字幕を重ねて1本に録画する。処理はすべてこの端末の中。
window.Reel = (() => {
  const W = 1280, H = 720, SAF = /^((?!chrome|android|crios|edg).)*safari/i.test(navigator.userAgent), MIME = ['video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1.64001F,mp4a.40.2', ...(SAF ? ['video/mp4'] : []), 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
  const mime = () => window.MediaRecorder && HTMLCanvasElement.prototype.captureStream ? MIME.find(m => MediaRecorder.isTypeSupported(m)) : null;
  const F = '"Barlow Condensed","Noto Sans JP","Hiragino Sans",sans-serif', J = '"Noto Sans JP","Hiragino Sans",sans-serif';
  let stopNow = null;
  function shirt(g, x, y, k, c) { g.save(); g.translate(x, y); g.scale(k, k); g.fillStyle = c; g.strokeStyle = 'rgba(255,255,255,.4)'; const p = new Path2D('M14 2.5L4.5 7 1.2 17.5 9 20.5 10 17.5V39.5H34V17.5L35 20.5 42.8 17.5 39.5 7 30 2.5Q22 8.5 14 2.5Z'); g.fill(p); g.stroke(p); g.restore(); }
  function fitText(g, t, max) { t = String(t); while (t.length > 1 && g.measureText(t).width > max) t = t.slice(0, -2) + '…'; return t; }
  function title(g, d) {
    g.fillStyle = '#0A0A0C'; g.fillRect(0, 0, W, H); g.textAlign = 'center'; g.fillStyle = '#fff';
    g.font = `700 210px ${F}`; g.fillText(`${d.ga} - ${d.gb}`, W / 2, 400); shirt(g, 180, 225, 4.2, d.ca); shirt(g, W - 365, 225, 4.2, d.cb);
    g.font = `700 40px ${J}`; g.fillText(fitText(g, d.a, 340), 272, 460); g.fillText(fitText(g, d.b, 340), W - 272, 460);
    g.font = `700 44px ${J}`; g.fillText(fitText(g, d.title, 1000), W / 2, 130); g.font = `400 28px ${J}`; g.fillStyle = '#a1a1aa'; g.fillText(d.date, W / 2, 590); g.fillStyle = '#4262f0'; g.fillRect(W / 2 - 40, 158, 80, 6);
  }
  function caption(g, c, now) {
    if (!c) return; const sc = c.pre && now < c.t ? c.pre : c.score; const y = H - 104; g.fillStyle = 'rgba(10,10,12,.86)'; g.fillRect(40, y, W - 80, 64); g.fillStyle = c.color; g.fillRect(40, y, 10, 64);
    g.textAlign = 'left'; g.fillStyle = '#fff'; g.font = `700 38px ${F}`; g.fillText(c.time, 70, y + 45); const x = 70 + g.measureText(c.time).width + 26;
    g.textAlign = 'right'; g.font = `700 38px ${F}`; g.fillText(sc, W - 62, y + 45); const r = g.measureText(sc).width + 40; g.textAlign = 'left'; g.font = `700 30px ${J}`; g.fillText(fitText(g, c.text, W - 100 - x - r), x, y + 43);
  }
  // o: {clips:[{file,a,b,caps:[{t,...}]}], head, sound, canvas, progress(sec,total)}
  async function make(o) {
    const m = mime(); if (!m) throw Error('unsupported');
    const cv = o.canvas; cv.width = W; cv.height = H; const g = cv.getContext('2d'), v = document.createElement('video'); v.playsInline = true; v.preload = 'auto'; v.muted = !o.sound; v.style.cssText = 'position:absolute;width:2px;height:2px;opacity:.01;pointer-events:none'; cv.after(v);
    const st = cv.captureStream(30); let ac = null, wl = null, url = null, cancelled = false, mode = 'title', cap = null, raf = 0, wake = null; stopNow = () => { cancelled = true; wake?.(); };
    if (o.sound) try { ac = new (window.AudioContext || webkitAudioContext)(); await ac.resume(); const s = ac.createMediaElementSource(v), d = ac.createMediaStreamDestination(); s.connect(d); d.stream.getAudioTracks().forEach(t => st.addTrack(t)); } catch (e) { console.warn(e); ac = null; v.muted = true; }
    try { wl = await navigator.wakeLock?.request('screen'); } catch {}
    const rec = new MediaRecorder(st, {mimeType: m, videoBitsPerSecond: 6e6}), parts = []; rec.ondataavailable = e => e.data.size && parts.push(e.data); const done = new Promise((ok, ng) => { rec.onstop = ok; rec.onerror = e => ng(e.error || Error('録画できませんでした')); });
    const draw = () => { if (mode === 'title') title(g, o.head); else if (mode === 'clip') { g.fillStyle = '#000'; g.fillRect(0, 0, W, H); const q = Math.min(W / v.videoWidth, H / v.videoHeight), w = v.videoWidth * q, h = v.videoHeight * q; if (v.readyState >= 2) g.drawImage(v, (W - w) / 2, (H - h) / 2, w, h); caption(g, cap, v.currentTime); } raf = requestAnimationFrame(draw); };
    const wait = ms => new Promise(r => { const t = setTimeout(r, ms); wake = () => { clearTimeout(t); r(); }; }), ev = (n, ms = 15000) => new Promise((ok, ng) => { const c = () => { clearTimeout(t); v.removeEventListener(n, a); v.removeEventListener('error', b); }, a = () => { c(); ok(); }, b = () => { c(); ng(Error('この動画は開けませんでした')); }, t = setTimeout(b, ms); v.addEventListener(n, a); v.addEventListener('error', b); });
    const total = o.clips.reduce((s, c) => s + c.b - c.a, 0) + (o.head ? 2.5 : 0); let past = 0, cur = null;
    const vis = () => { if (document.hidden) { v.pause(); if (rec.state === 'recording') rec.pause(); } else if (mode === 'clip' && !cancelled) { v.play().catch(() => {}); if (rec.state === 'paused') rec.resume(); } };
    try {
      if (o.head) { draw(); rec.start(1000); await wait(2500); past = 2.5; } else mode = 'none';
      for (const c of o.clips) {
        if (cancelled) break; if (rec.state === 'recording') rec.pause(); mode = 'hold';
        if (cur !== c.file) { cur = c.file; if (url) URL.revokeObjectURL(url); url = URL.createObjectURL(c.file); v.src = url; await ev('loadeddata'); }
        const b = Math.min(c.b, v.duration || c.b); if (c.a >= b) continue; const sk = ev('seeked'); v.currentTime = c.a; await sk; cap = o.captions ? c.caps[0] : null; mode = 'clip'; if (!raf) draw(); await v.play(); await new Promise(r => requestAnimationFrame(r)); if (rec.state === 'inactive') rec.start(1000); else if (rec.state === 'paused') rec.resume();
        document.addEventListener('visibilitychange', vis);
        while (!cancelled && v.currentTime < b && !v.ended) { if (o.captions) { let k = c.caps[0]; for (const x of c.caps) if (v.currentTime >= x.t - 3) k = x; cap = k; } o.progress(past + v.currentTime - c.a, total); await wait(60); }
        document.removeEventListener('visibilitychange', vis); v.pause(); past += b - c.a;
      }
      if (rec.state === 'inactive') throw Error(cancelled ? 'cancelled' : '使える場面がありませんでした'); if (rec.state === 'paused') rec.resume(); rec.stop(); await done; if (cancelled) throw Error('cancelled');
      return {blob: new Blob(parts, {type: m.split(';')[0]}), ext: m.startsWith('video/mp4') ? 'mp4' : 'webm'};
    } finally { cancelAnimationFrame(raf); document.removeEventListener('visibilitychange', vis); if (rec.state !== 'inactive') try { rec.stop(); } catch {} st.getTracks().forEach(t => t.stop()); v.removeAttribute('src'); v.load(); v.remove(); if (url) URL.revokeObjectURL(url); ac?.close(); try { await wl?.release(); } catch {} stopNow = null; }
  }
  return {mime, make, cancel() { stopNow?.(); }};
})();
