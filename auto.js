// AIで自動記録: 動画をGeminiに渡し、短い区間ごとに場面を拾って返す。鍵はこの端末から直接Googleへ送る以外に使わない。
window.Auto = (() => {
  const B = 'https://generativelanguage.googleapis.com', MODEL = 'gemini-3.8-flash', WIN = 180, FPS = 4;
  const ACT = {shot: ['goal', 'on', 'off', 'blk'], pass: ['ok', 'ng'], cross: ['ok', 'ng'], drib: ['ok', 'ng'], win: ['ok'], miss: [null], block: [null], clear: [null], air: ['ok', 'ng'], duel: ['ok', 'ng'], foul: [null], save: [null]};
  const err = (code, msg) => Object.assign(Error(msg || code), {code});
  const sleep = (ms, sg) => new Promise((ok, ng) => { if (sg?.aborted) return ng(err('cancelled')); const t = setTimeout(() => { sg?.removeEventListener('abort', a); ok(); }, ms), a = () => { clearTimeout(t); ng(err('cancelled')); }; sg?.addEventListener('abort', a, {once: true}); });
  async function call(url, o, key, sg, note) {
    for (let n = 0; ; n++) {
      let r; try { r = await fetch(url, {...o, signal: sg, headers: {'x-goog-api-key': key, ...(o.headers || {})}}); }
      catch (e) { if (sg?.aborted) throw err('cancelled'); if (n < 3) { await sleep(3000 * (n + 1), sg); continue; } throw err('network'); }
      if (r.ok) return r;
      const j = await r.json().catch(() => ({})), m = j.error?.message || '', d = j.error?.details || [];
      if (r.status === 429 || r.status >= 500) {
        const day = /per ?day|PerDay|daily/i.test(JSON.stringify(j)); if (r.status === 429 && day) throw err('quota', m);
        if (n < 6) { const w = Math.min(90, Math.max(parseFloat(d.find(x => x.retryDelay)?.retryDelay) || 0, 8 * 2 ** n)); note?.(Math.ceil(w)); await sleep(w * 1000, sg); continue; }
        throw err(r.status === 429 ? 'quota' : 'busy', m);
      }
      throw err(d.some(x => x.reason === 'API_KEY_INVALID') || r.status === 401 || /API key/i.test(m) ? 'key' : r.status === 403 ? 'denied' : r.status === 404 ? 'model' : 'bad', m);
    }
  }
  const type = f => /quicktime|\.mov$/i.test(f.type + f.name) ? 'video/quicktime' : /webm/i.test(f.type) ? 'video/webm' : f.type && f.type.startsWith('video/') ? f.type : 'video/mp4';
  async function upload(f, key, sg, on) {
    const mt = type(f), s = await call(B + '/upload/v1beta/files', {method: 'POST', headers: {'Content-Type': 'application/json', 'X-Goog-Upload-Protocol': 'resumable', 'X-Goog-Upload-Command': 'start', 'X-Goog-Upload-Header-Content-Length': String(f.size), 'X-Goog-Upload-Header-Content-Type': mt}, body: JSON.stringify({file: {display_name: 'match'}})}, key, sg);
    const u = s.headers.get('x-goog-upload-url'); if (!u) throw err('upload'); const C = 8 * 1024 * 1024; let out;
    for (let p = 0; p < f.size; p += C) {
      const last = p + C >= f.size, r = await call(u, {method: 'POST', headers: {'X-Goog-Upload-Command': last ? 'upload, finalize' : 'upload', 'X-Goog-Upload-Offset': String(p)}, body: f.slice(p, p + C)}, key, sg);
      on(Math.min(1, (p + C) / f.size)); if (last) out = (await r.json()).file;
    }
    for (let i = 0; out.state !== 'ACTIVE'; i++) { if (out.state === 'FAILED') throw err('video'); if (i > 360) throw err('busy'); on(null); await sleep(5000, sg); out = await (await call(B + '/v1beta/' + out.name, {}, key, sg)).json(); }
    return {name: out.name, uri: out.uri, mt};
  }
  const remove = (f, key) => fetch(B + '/v1beta/' + f.name, {method: 'DELETE', headers: {'x-goog-api-key': key}}).catch(() => {});
  const mmss = t => String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(Math.floor(t % 60)).padStart(2, '0');
  const secs = s => { const a = String(s).trim().split(':').map(Number); return a.length && a.every(isFinite) ? a.reduce((x, y) => x * 60 + y, 0) : null; };
  const SCHEMA = {type: 'OBJECT', required: ['events', 'attack'], properties: {
    kickoff: {type: 'STRING', nullable: true, description: 'MM:SS of a first- or second-half kick-off seen in this clip, else null'},
    attack: {type: 'STRING', enum: ['right', 'left', 'unknown'], description: 'side of the screen that team "us" attacks'},
    events: {type: 'ARRAY', items: {type: 'OBJECT', required: ['time', 'team', 'action', 'confidence'], properties: {
      time: {type: 'STRING'}, team: {type: 'STRING', enum: ['us', 'them']}, number: {type: 'STRING', nullable: true}, action: {type: 'STRING', enum: Object.keys(ACT)}, result: {type: 'STRING', nullable: true},
      x: {type: 'NUMBER', nullable: true}, y: {type: 'NUMBER', nullable: true}, confidence: {type: 'STRING', enum: ['high', 'medium', 'low']}}}}}};
  function prompt(o, a, b) {
    const acts = Object.keys(ACT).filter(k => o.passes || k !== 'pass');
    return `You are logging a football (soccer) match from video. This clip is ${mmss(a)}-${mmss(b)} of the full video.
Team "us": outfield shirt ${o.kit}; goalkeeper ${o.gk || 'unknown colour'}. Team "them": the other team. Ignore referees, substitutes, spectators and replays.
Squad numbers of "us": ${o.numbers.length ? o.numbers.join(', ') : 'unknown'}.
Log every clearly visible event of these kinds, for both teams, in time order: ${acts.join(', ')}.
Meaning and allowed result: shot = attempt at goal (goal: crossed the line; on: on target, saved; off: missed; blk: blocked by a defender). ${o.passes ? 'pass = each deliberate pass (ok: reached a team-mate; ng: lost). ' : ''}cross = ball from wide into the penalty area (ok/ng). drib = taking on an opponent with the ball (ok: got past; ng: lost it). win = the player who took the ball from the other team (ok). miss = the player who gave the ball away by a bad touch${o.passes ? '' : ' or bad pass'} without a duel (no result). block = blocked a shot (no result). clear = cleared danger (no result). air = headed duel (ok/ng, one entry for the "us" player). duel = defender facing a dribbler (ok: stopped him; ng: was beaten). foul = player who committed it. save = goalkeeper save.
Rules: Log only what you can see. Never invent an event to fill a gap; an empty list is a good answer. A kick-off after a stoppage or celebrations supports a goal; without the ball seen going in, or that, do not log a goal. number: only if you can read the shirt number in the video within a few seconds of the event, else null; never guess it from position. time: MM:SS in the full video (between ${mmss(a)} and ${mmss(b)}), the moment of contact. x, y: rough place on the pitch from 0 to 100, x from the left goal line to the right goal line as seen on screen, y from the far touchline to the near one; null if unsure. confidence: high only if action, team and time are all plain to see. attack: the side of the screen "us" attacks. If play is not under way in the clip, return no events.`;
  }
  async function ask(o, f, a, b, sg, note) {
    const body = {contents: [{role: 'user', parts: [{fileData: {mimeType: f.mt, fileUri: f.uri}, videoMetadata: {startOffset: Math.floor(a) + 's', endOffset: Math.ceil(b) + 's', fps: FPS}}, {text: prompt(o, a, b)}]}], generationConfig: {responseMimeType: 'application/json', responseSchema: SCHEMA}};
    const j = await (await call(`${B}/v1beta/models/${MODEL}:generateContent`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)}, o.key, sg, note)).json();
    const t = (j.candidates?.[0]?.content?.parts || []).filter(p => !p.thought).map(p => p.text || '').join(''); let d = null; try { d = JSON.parse(t); } catch {}
    return {d, tok: j.usageMetadata?.totalTokenCount || 0};
  }
  // 返ってきた時刻が「区間の頭から」で書かれていたら、動画全体の時刻に直す
  function clean(d, a, b, o) {
    const E = (Array.isArray(d.events) ? d.events : []).map(e => ({...e, s: secs(e.time)})).filter(e => e.s != null), k0 = d.kickoff ? secs(d.kickoff) : null, len = b - a;
    const all = E.map(e => e.s).concat(k0 == null ? [] : [k0]), rel = a > 0 && all.length && all.filter(s => s >= a - 3 && s <= b + 3).length < all.filter(s => s <= len + 3 && s < a - 3).length, fix = s => rel ? s + a : s, inn = s => s >= a - 3 && s <= b + 3;
    const nums = new Set(o.numbers), out = [];
    for (const e of E) {
      const r = ACT[e.action], s = fix(e.s); if (!r || !inn(s) || !['us', 'them'].includes(e.team) || (e.action === 'pass' && !o.passes)) continue;
      let res = r[0] === null ? null : r.includes(e.result) ? e.result : e.action === 'win' ? 'ok' : undefined, cf = {high: 'h', medium: 'm', low: 'l'}[e.confidence] || 'l'; if (res === undefined) { res = e.action === 'shot' ? 'off' : 'ng'; cf = 'l'; }
      let no = String(e.number ?? '').replace(/\D/g, '').replace(/^0+/, ''); if (!no || no.length > 2 || (e.team === 'us' && nums.size && !nums.has(no))) no = '?';
      const p = [e.x, e.y].every(v => typeof v === 'number' && v >= 0 && v <= 100) ? [+(e.x / 100).toFixed(3), +(e.y / 100).toFixed(3)] : [null, null];
      out.push({s: Math.max(0, s), team: e.team === 'us' ? 'a' : 'b', no, act: e.action, res, x: p[0], y: p[1], cf});
    }
    return {list: out, kickoff: k0 != null && inn(fix(k0)) ? Math.max(0, fix(k0)) : null, attack: d.attack};
  }
  // o: {key, file, from, to, kit, gk, numbers, passes, signal, step(kind, value), found({list,kickoff,attack,to})}
  async function run(o) {
    const sg = o.signal; let f = null, tok = 0, bad = 0; try {
      o.step('up', 0); f = await upload(o.file, o.key, sg, v => o.step(v == null ? 'prep' : 'up', v));
      const Q = []; for (let a = o.from; a < o.to - 1; a += WIN) Q.push([a, Math.min(o.to, a + WIN), 0]); const total = o.to - o.from; let done = 0;
      while (Q.length) {
        const [a, b, dep] = Q.shift(); o.step('look', {done: done / total, at: a}); const r = await ask(o, f, a, b, sg, w => o.step('wait', w)); tok += r.tok;
        if (!r.d) { if (dep < 2 && b - a > 30) { const m = (a + b) / 2; Q.unshift([a, m, dep + 1], [m, b, dep + 1]); } else { bad += b - a; done += b - a; o.found({list: [], kickoff: null, attack: null, to: b}); } continue; }
        done += b - a; o.found({...clean(r.d, a, b, o), to: b}); o.step('look', {done: done / total, at: b});
      }
      return {tok, bad};
    } catch (e) { if (sg?.aborted) throw err('cancelled'); throw e; } finally { if (f) remove(f, o.key); }
  }
  return {run, clean};
})();
