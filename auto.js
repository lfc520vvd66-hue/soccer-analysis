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

  // 一度に選ばせるのは1つだけ。小さいAIは一覧を書かせると同じ答えをくり返すため
  const AREA = ['left_box', 'left', 'middle', 'right', 'right_box', 'unseen'];
  const schema = (own, acts) => ({type: 'object', required: ['view', 'holder', 'area', 'scene', 'event', 'team', 'frame', 'result', 'number', 'attack', 'kickoff'], properties: {
    view: {type: 'string', enum: ['play', 'stopped', 'not_match']},
    holder: {type: 'array', minItems: N, maxItems: N, items: {type: 'string', enum: [own, 'other', 'nobody', 'unseen']}},
    area: {type: 'array', minItems: 3, maxItems: 3, items: {type: 'string', enum: AREA}},
    scene: {type: 'string'},
    event: {type: 'string', enum: ['nothing', ...acts]},
    team: {type: 'string', enum: [own, 'other']},
    frame: {type: 'integer'},
    result: {type: 'string', enum: ['goal', 'on', 'off', 'blk', 'ok', 'ng', 'none']},
    number: {type: 'string'},
    attack: {type: 'string', enum: ['right', 'left', 'unknown']},
    kickoff: {type: 'boolean'}}});
  const CHECK = {type: 'object', required: ['shot', 'goal'], properties: {shot: {type: 'boolean'}, goal: {type: 'boolean'}}};

  const EV = {shot: 'a kick or header at the goal; result goal / on (saved) / off (missed) / blk (blocked)', cross: 'a ball from the wing into the penalty area; ok / ng', drib: 'a player with the ball runs past an opponent; ok / ng (stopped)', air: 'two players jump for a header; ok / ng', block: 'a defender blocks a shot; none', clear: 'a defender kicks the ball far away from his own goal; none', foul: 'a foul; none', save: 'the goalkeeper stops a shot; none'};
  function prompt(o, own) {
    return `These ${N} pictures are frames 1 to ${N} of a football (soccer) match, ${GAP} seconds apart.
One team wears ${o.kit} shirts: call it "${own}". Call the opponents "other". Ignore the referee and people outside the pitch.
Look at each picture and answer:
view: play = the match is going on; stopped = players on the pitch but the ball is dead; not_match = title, line-up, warm-up, crowd, sky.
holder: ${N} answers, one for each picture in order: which team has the ball at their feet. "nobody" when the ball is loose or in the air, "unseen" when you cannot find the ball. The ball is small: look near the player others are running towards.
area: 3 answers, for the first, middle and last picture: which part of the pitch the picture shows. left_box / right_box only when the goal or the penalty area on that side is in the picture and the ball is there.
scene: one short natural Japanese sentence (at most 35 characters) about how the play moves from the first to the last picture. No numbers, no names.
event: the ONE most important thing that is visible, or "nothing". "nothing" is the right answer for most clips.
${Object.entries(EV).map(([k, v]) => k + ' = ' + v).join('\n')}
team: the team of the player who does it. frame: the picture number where it happens. number: his shirt number only if you can read it, else "".
attack: the side of the picture "${own}" is attacking. kickoff: true only for a kick-off from the centre spot.`;
  }

  async function ask(o, images, text, schema, sg) {
    let r;
    try {
      r = await post('/api/chat', {model: o.model.name, stream: false, keep_alive: '10m', format: schema, ...(o.model.think ? {think: false} : {}),
        options: {temperature: 0, num_ctx: ctx, num_predict: 600, repeat_penalty: 1.05}, messages: [{role: 'user', content: text, images}]}, sg);
    } catch (e) { throw err(sg?.aborted ? 'cancelled' : 'off'); }
    const j = await r.json().catch(() => ({}));
    const over = !r.ok && /exceed|context/i.test(j.error?.message || j.error || '') && String(j.error?.message || j.error).match(/\((\d+) tokens\)/);
    if (over && ctx < 32768) { ctx = Math.min(32768, Math.max(ctx + 2048, Math.ceil((+over[1] + 1200) / 2048) * 2048)); return ask(o, images, text, schema, sg); }
    if (!r.ok) throw err(r.status === 404 ? 'model' : /memory|alloc/i.test(j.error || '') ? 'mem' : 'bad', j.error);
    try { return JSON.parse(j.message.content); } catch { return null; }
  }

  function clean(d, a, o, own) {
    const nums = new Set(o.numbers), r = ACT[d.event], f = Number(d.frame), out = [];
    if (!r || !EV[d.event] || !(f >= 1 && f <= N) || d.view === 'not_match') return out;
    let res = r[0] === null ? null : r.includes(d.result) ? d.result : d.event === 'shot' ? 'off' : 'ng';
    let no = String(d.number ?? '').replace(/\D/g, '').replace(/^0+/, ''); const us = d.team === own;
    if (!no || no.length > 2 || (us && nums.size && !nums.has(no))) no = '?';
    out.push({s: a + (f - 1) * GAP, team: us ? 'a' : 'b', no, act: d.event, res, x: null, y: null, cf: 'm', note: ''});
    return out;
  }
  // 1枚ごとの「どちらが持っているか」から、攻守が入れ替わった瞬間を求める。2枚以上続いた所だけを使う
  function turnover(st, holder, a, own) {
    const out = [];
    holder.forEach((h, i) => {
      if (h !== own && h !== 'other') return;
      const t = a + i * GAP;
      if (st.cand === h) st.n++; else { st.cand = h; st.n = 1; st.t0 = t; }
      if (st.n < 2) return;
      if (st.has && st.has !== h && st.t0 - st.last < 6) out.push({s: st.t0, team: 'a', no: '?', act: h === own ? 'win' : 'miss', res: h === own ? 'ok' : null, x: null, y: null, cf: 'm', note: ''});
      st.has = h; st.last = t;
    });
    return out;
  }

  // o: {model, file, from, to, kit, gk, numbers, passes, signal, step(kind, value), found({list,kickoff,attack,to})}
  async function run(o) {
    const sg = o.signal, stop = () => { if (sg.aborted) throw err('cancelled'); };
    let bad = 0; o.step('load');
    const v = await opener(o.file);
    try {
      const own = o.kit.replace(/^.*?\b(white|black|grey|red|orange|yellow|green|blue|purple|pink)\b.*$/, '$1').replace(/[^a-z]/g, '') || 'own';
      const text = prompt(o, own), total = o.to - o.from, SC = schema(own, Object.keys(EV)), st = {has: null, cand: null, n: 0, t0: 0, last: -99};
      let near = -99, turn = -99;
      for (let a = o.from; a < o.to - 1; a += WIN) {
        const im = [];
        for (let i = 0; i < N; i++) { stop(); im.push(await v.shot(a + i * GAP)); }
        const b = Math.min(o.to, a + WIN), d = await ask(o, im, text, SC, sg);
        let list = [];
        if (d) list = clean(d, a, o, own); else bad += b - a;
        let scene = String(d?.scene || '').replace(/\s+/g, ' ').trim().slice(0, 45); if (!/[ぁ-んァ-ヶ一-龠]/.test(scene)) scene = '';
        const play = d?.view === 'play', hold = Array.isArray(d?.holder) ? d.holder : [], area = Array.isArray(d?.area) ? d.area : [], box = area.some(x => /_box$/.test(x));
        if (play) for (const e of turnover(st, hold, a, own)) if (e.s - turn > 5) { turn = e.s; list.push(e); }
        const L = {own: 'O', other: 'X', nobody: '-', unseen: '?'};
        o.log?.({a, view: d?.view || 'unread', hold: hold.map(h => h === own ? 'O' : L[h] || '?').join(''), area: area.join('>'), scene, raw: d ? `${d.event}/${d.team}/${d.result}/${d.frame}` : '', kept: list.map(e => e.act).join(',')});
        // プレーを決めきれなくても、ゴール前の場面は見返せるように残す
        if (play && box && !list.some(e => e.act === 'shot') && a - near > 20) list.push({note: scene, s: a + WIN / 2, team: 'a', no: '?', act: 'scene', res: null, x: null, y: null, cf: 'l'});
        if (box) near = a;
        // シュートだけは、前後を細かく見直す
        for (const e of list) if (e.act === 'shot') {
          const q = [];
          for (let i = 0; i < N; i++) { stop(); q.push(await v.shot(e.s - 1.2 + i * .5)); }
          const c = await ask(o, q, `These ${N} images are consecutive frames of a football (soccer) match, 0.5 seconds apart. shot: true only if a player clearly kicks or heads the ball at the goal. goal: true only if you can see the ball inside the net, or the team celebrating right after the shot.`, CHECK, sg);
          if (!c?.shot) e.cf = 'l';
          if (e.res === 'goal' && !c?.goal) { e.res = 'on'; e.cf = 'l'; }
          if (!c?.shot) { e.act = 'scene'; e.res = null; e.no = '?'; e.team = 'a'; e.note = scene; }
        }
        stop();
        o.found({list, kickoff: d?.kickoff && play ? a : null, attack: d?.attack, to: b});
        o.step('look', {done: Math.min(1, (b - o.from) / total), at: b});
      }
      return {bad};
    } catch (e) { if (sg.aborted) throw err('cancelled'); throw e; } finally { v.close(); }
  }
  return {run, check, clean, perm};
})();
