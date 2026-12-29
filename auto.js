// AIで自動記録: このパソコンの中で動くOllamaにだけ、動画から切り出した静止画を渡す。外のサーバーには送らない。
window.Auto = (() => {
  const B = 'http://localhost:11434', N = 10, GAP = .8, WIN = N * GAP, W = 1280;
  let ctx = 14336; // 一度に読める量。足りないと言われたら、その場で増やす
  const ACT = {shot: ['goal', 'on', 'off', 'blk'], pass: ['ok', 'ng'], cross: ['ok', 'ng'], drib: ['ok', 'ng'], win: ['ok'], miss: [null], block: [null], clear: [null], air: ['ok', 'ng'], duel: ['ok', 'ng'], foul: [null], save: [null]};
  const err = (code, msg) => Object.assign(Error(msg || code), {code});
  // 古いブラウザは targetAddressSpace: 'loopback' を知らずに失敗するので、だめなら付けずに試す
  let plain = false;
  const local = async (path, o = {}) => {
    if (!plain) try { return await fetch(B + path, {...o, targetAddressSpace: 'loopback'}); } catch (e) { if (o.signal?.aborted) throw e; }
    const x = await fetch(B + path, o); plain = true; return x;
  };
  const perm = async () => {
    for (const name of ['loopback-network', 'local-network-access', 'local-network']) try { return (await navigator.permissions.query({name})).state; } catch {}
    return null;
  };
  const post = (path, body, signal) => local(path, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body), signal});

  // つながるか、画像を読めるAIが入っているかを調べる。インターネット側で動くモデルは候補に入れない。
  async function check() {
    let r;
    const sg = AbortSignal.timeout(90000);
    try { r = await local('/api/tags', {signal: sg}); } catch {
      if (sg.aborted) return {state: 'slow'};
      if (await perm() === 'denied') return {state: 'denied'};
      try { await local('/', {mode: 'no-cors'}); return {state: 'origin'}; } catch { return {state: 'off'}; }
    }
    if (r.status === 403) return {state: 'origin'};
    if (!r.ok) return {state: 'off'};
    const out = [];
    for (const m of (await r.json()).models || []) {
      if (m.remote_host || m.remote_model || /cloud/i.test(m.name) || !m.size) continue;
      try {
        const s = await (await post('/api/show', {model: m.name})).json();
        if (s.remote_host || s.remote_model || !s.capabilities?.includes('vision')) continue;
        out.push({name: m.name, size: m.size, think: s.capabilities.includes('thinking')});
      } catch {}
    }
    const rank = m => (/qwen3/i.test(m.name) ? 0 : 1) + (m.think ? .5 : 0);
    out.sort((a, b) => rank(a) - rank(b) || b.size - a.size);
    return {state: out.length ? 'ok' : 'model', models: out};
  }

  async function opener(file) {
    const v = document.createElement('video'), url = URL.createObjectURL(file), c = document.createElement('canvas'), x = c.getContext('2d');
    v.muted = true; v.preload = 'auto'; v.playsInline = true; v.src = url;
    await new Promise((ok, ng) => { v.onloadeddata = ok; v.onerror = () => ng(err('video')); setTimeout(() => ng(err('video')), 20000); });
    c.width = Math.min(W, v.videoWidth); c.height = Math.round(c.width * v.videoHeight / v.videoWidth);
    return {
      async shot(t) {
        t = Math.max(0, Math.min(t, v.duration - .05));
        if (Math.abs(v.currentTime - t) > .01) await new Promise((ok, ng) => {
          const k = setTimeout(() => ng(err('video')), 15000);
          v.onseeked = () => { clearTimeout(k); ok(); }; v.currentTime = t;
        });
        x.drawImage(v, 0, 0, c.width, c.height);
        return c.toDataURL('image/jpeg', .85).split(',')[1];
      },
      close() { v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url); }
    };
  }

  const schema = acts => ({type: 'object', required: ['scene', 'view', 'ball', 'attack', 'kickoff', 'events'], properties: {
    scene: {type: 'string'},
    view: {type: 'string', enum: ['play', 'stopped', 'not_match']},
    ball: {type: 'string', enum: ['left_goal', 'left', 'middle', 'right', 'right_goal', 'unseen']},
    attack: {type: 'string', enum: ['right', 'left', 'unknown']},
    kickoff: {type: 'boolean'},
    events: {type: 'array', maxItems: 6, items: {type: 'object', required: ['frame', 'team', 'action', 'result', 'number', 'x', 'y', 'confidence', 'note'], properties: {
      frame: {type: 'integer'}, team: {type: 'string', enum: ['us', 'them', 'unsure']}, action: {type: 'string', enum: acts},
      result: {type: 'string', enum: ['goal', 'on', 'off', 'blk', 'ok', 'ng', 'none']}, number: {type: 'string'},
      x: {type: 'integer'}, y: {type: 'integer'}, confidence: {type: 'string', enum: ['high', 'medium', 'low']}, note: {type: 'string'}}}}}});
  const CHECK = {type: 'object', required: ['shot', 'goal'], properties: {shot: {type: 'boolean'}, goal: {type: 'boolean'}}};

  function prompt(o) {
    const p = o.passes;
    return `These ${N} images are consecutive frames (1 to ${N}) of a football (soccer) match, ${GAP} seconds apart.
Team "us" wears ${o.kit}${o.gk ? ` (goalkeeper: ${o.gk})` : ''}. Team "them" is the other team. Ignore the referee, substitutes and spectators.
A coach will check your answer afterwards, so do report likely events and mark them "low" when you are not sure. Do not report things that are not in the pictures.
First fill scene: one short Japanese sentence (at most 40 characters) saying what happens from frame 1 to ${N}: where the ball is, who has it, how it changes. Then use it to fill events. Look especially for: possession changing from one team to the other (win / miss), a kick towards goal, a ball into the penalty area, a one-on-one. In open play there is usually at least one such event in ${WIN} seconds. If nothing like that happens, return an empty list.
Actions:
shot = kick at goal; result goal / on (saved) / off (missed) / blk (blocked)
cross = ball from the wing into the penalty area; ok / ng
drib = player with the ball takes on an opponent; ok (got past) / ng (lost it)
win = player takes the ball from the other team; ok
miss = player gives the ball away${p ? ' by a bad touch' : ''}; none
${p ? 'pass = ball played to a team-mate; ok / ng\n' : ''}duel = defender faces a dribbler; ok (stopped him) / ng (was beaten)
air = headed duel; ok / ng
block = defender blocks a shot; none
clear = defender clears the danger; none
foul = player who commits a foul; none
save = goalkeeper saves; none
frame: the image number where it happens. number: the player's shirt number if you can read it, else "". x: 0 (left edge of the pitch) to 100 (right edge). y: 0 (far side) to 100 (near side). confidence: high only when it is plain to see. note: one short phrase in natural Japanese, at most 25 characters, saying how the play happened, using only what is visible in the frames (for example 縦パスを読んで前で奪う). No names, no numbers, no guesses about intentions; "" if there is nothing to add.
view: play = the match is going on; stopped = players on the pitch but play is stopped; not_match = warm-up, line-up, crowd, title screen. ball: left_goal / right_goal = in or near the penalty area on that side of the pitch; unseen if you cannot tell. attack: the side of the picture "us" attacks. kickoff: true only if the ball is kicked off from the centre spot with both teams in their own halves.`;
  }

  async function ask(o, images, text, schema, sg) {
    let r;
    try {
      r = await post('/api/chat', {model: o.model.name, stream: false, keep_alive: '10m', format: schema, ...(o.model.think ? {think: false} : {}),
        options: {temperature: 0, num_ctx: ctx, num_predict: 1000}, messages: [{role: 'user', content: text, images}]}, sg);
    } catch (e) { throw err(sg?.aborted ? 'cancelled' : 'off'); }
    const j = await r.json().catch(() => ({}));
    const over = !r.ok && /exceed|context/i.test(j.error?.message || j.error || '') && String(j.error?.message || j.error).match(/\((\d+) tokens\)/);
    if (over && ctx < 32768) { ctx = Math.min(32768, Math.max(ctx + 2048, Math.ceil((+over[1] + 1200) / 2048) * 2048)); return ask(o, images, text, schema, sg); }
    if (!r.ok) throw err(r.status === 404 ? 'model' : /memory|alloc/i.test(j.error || '') ? 'mem' : 'bad', j.error);
    try { return JSON.parse(j.message.content); } catch { return null; }
  }

  function clean(d, a, o) {
    const nums = new Set(o.numbers), out = [];
    for (const e of Array.isArray(d.events) ? d.events : []) {
      const r = ACT[e.action], f = Number(e.frame);
      if (!r || !(f >= 1 && f <= N) || !['us', 'them', 'unsure'].includes(e.team) || (e.action === 'pass' && !o.passes)) continue;
      let res = r[0] === null ? null : r.includes(e.result) ? e.result : e.action === 'win' ? 'ok' : undefined, cf = d.view === 'not_match' || e.team === 'unsure' ? 'l' : {high: 'h', medium: 'm'}[e.confidence] || 'l';
      if (res === undefined) { res = e.action === 'shot' ? 'off' : 'ng'; cf = 'l'; }
      let no = String(e.number ?? '').replace(/\D/g, '').replace(/^0+/, '');
      if (!no || no.length > 2 || (e.team === 'us' && nums.size && !nums.has(no))) no = '?';
      const p = [e.x, e.y].every(v => typeof v === 'number' && v >= 0 && v <= 100) ? [e.x / 100, e.y / 100] : [null, null];
      let note = String(e.note ?? '').replace(/\s+/g, ' ').trim();
      if (!/[ぁ-んァ-ヶ一-龠]/.test(note) || /[0-9０-９]/.test(note) || note.length > 40) note = '';
      out.push({note, s: a + (f - 1) * GAP, team: e.team === 'them' ? 'b' : 'a', no, act: e.action, res, x: p[0], y: p[1], cf});
    }
    return out;
  }

  // o: {model, file, from, to, kit, gk, numbers, passes, signal, step(kind, value), found({list,kickoff,attack,to})}
  async function run(o) {
    const sg = o.signal, stop = () => { if (sg.aborted) throw err('cancelled'); };
    let bad = 0; o.step('load');
    const v = await opener(o.file);
    try {
      const text = prompt(o), total = o.to - o.from, SC = schema(Object.keys(ACT).filter(k => o.passes || k !== 'pass'));
      let near = -99;
      for (let a = o.from; a < o.to - 1; a += WIN) {
        const im = [];
        for (let i = 0; i < N; i++) { stop(); im.push(await v.shot(a + i * GAP)); }
        const b = Math.min(o.to, a + WIN), d = await ask(o, im, text, SC, sg);
        let list = [];
        if (d) list = clean(d, a, o); else bad += b - a;
        const scene = String(d?.scene || '').replace(/\s+/g, ' ').trim().slice(0, 60), front = /_goal$/.test(d?.ball) && d.view === 'play';
        o.log?.({a, view: d?.view || 'unread', ball: d?.ball, scene, raw: (d?.events || []).map(e => `${e.team}/${e.action}/${e.result}/${e.confidence}`), kept: list.length});
        // プレーを決めきれなくても、ゴール前の場面は見返せるように残す
        if (front && !list.length && a - near > 20) list.push({note: /[ぁ-んァ-ヶ一-龠]/.test(scene) ? scene : '', s: a + WIN / 2, team: 'a', no: '?', act: 'scene', res: null, x: null, y: null, cf: 'l'});
        if (front) near = a;
        // シュートだけは、前後を細かく見直す
        for (const e of list) if (e.act === 'shot') {
          const q = [];
          for (let i = 0; i < N; i++) { stop(); q.push(await v.shot(e.s - 1.2 + i * .5)); }
          const c = await ask(o, q, `These ${N} images are consecutive frames of a football (soccer) match, 0.5 seconds apart. shot: true only if a player clearly kicks or heads the ball at the goal. goal: true only if you can see the ball inside the net, or the team celebrating right after the shot.`, CHECK, sg);
          if (!c?.shot) e.cf = 'l';
          if (e.res === 'goal' && !c?.goal) { e.res = 'on'; e.cf = 'l'; }
        }
        stop();
        o.found({list, kickoff: d?.kickoff && d.view === 'play' ? a : null, attack: d?.attack, to: b});
        o.step('look', {done: Math.min(1, (b - o.from) / total), at: b});
      }
      return {bad};
    } catch (e) { if (sg.aborted) throw err('cancelled'); throw e; } finally { v.close(); }
  }
  return {run, check, clean, perm};
})();
