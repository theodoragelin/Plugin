// Stands in for the server in the preview. Everything is invented and kept in memory only.
{
  const real = window.fetch.bind(window), copy = v => JSON.parse(JSON.stringify(v)), id = () => 'new-' + Math.random().toString(36).slice(2, 12);
  const listeners = {}, send = (type, data) => (listeners[type] ?? []).forEach(f => f({ data: JSON.stringify(data) }));
  window.EventSource = class { addEventListener(t, f) { (listeners[t] ??= []).push(f); } };
  // The samples were made on one day. Move every date along, so today always has something in it.
  const key = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const load = real('demo.json').then(r => r.text()).then(t => {
    const made = /"made":"([\d-]+)"/.exec(t)[1], now = new Date(), shift = Math.round((new Date(key(now) + 'T12:00') - new Date(made + 'T12:00')) / 864e5);
    const db = JSON.parse(t.replace(/"(\d{4}-\d\d-\d\d)(T[^"]*)?"/g, (_, d, rest = '') => { const x = new Date(d + 'T12:00'); x.setDate(x.getDate() + shift); return `"${key(x)}${rest}"`; }));
    db.state.live.savedAt = db.desk.live.savedAt = Date.now(); for (const n of db.graph.notes) n.mtime += shift * 864e5;
    return db;
  });
  const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const when = text => { // a small copy of the server's date reading
    let title = text.trim(), time, date; const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return key(d); };
    title = title.replace(/\s(?:at|kl)\s(\d{1,2})(?:[:.](\d\d))?$/i, (_, h, m) => { time = `${h.padStart(2, '0')}:${m ?? '00'}`; return ''; });
    title = title.replace(/\s(?:on )?(today|tomorrow|i dag|i morgen|sunday|monday|tuesday|wednesday|thursday|friday|saturday)$/i, (_, w) => { w = w.toLowerCase(); date = /today|dag/.test(w) && !DAYS.includes(w) ? day(0) : /tomorrow|morgen/.test(w) ? day(1) : day((DAYS.indexOf(w) - new Date().getDay() + 7) % 7 || 7); return ''; });
    return { title, ...(time || date ? { date: date ?? day(0) } : {}), ...(time && { time }) };
  };
  const no = () => { throw new Error('This part runs on your Mac, not in the preview.'); };
  const views = [[/calendar|to-?do|task|content/, 'calendar'], [/review|video/, 'review'], [/body|rehab/, 'log'], [/money|financ/, 'money'], [/galaxy/, 'galaxy'], [/sphere/, 'sphere'], [/vault|web/, 'vault'], [/skill/, 'skills'], [/setting/, 'settings'], [/home/, 'home']];
  const routes = {
    state: db => db.state, graph: db => db.graph, usage: db => db.usage, desk: db => db.desk, videos: db => db.videos,
    note: (db, _b, q) => { const n = db.graph.notes.find(x => x.path === q.get('path')); const near = db.graph.links.filter(l => l.includes(n.id)).map(l => db.graph.notes[l[0] === n.id ? l[1] : l[0]]).slice(0, 30); return { ...n, linked: near.map(x => ({ path: x.path, title: x.title })), body: 'An invented note. On your Mac you read the real one here.' }; },
    'POST desk': (db, { type, item, quick }) => {
      const x = { ...item, ...(quick && when(quick)), id: item.id ?? id() }; for (const k in x) if (x[k] == null) delete x[k];
      if (type === 'tasks' && x.done && x.repeat) { const d = new Date(); d.setDate(d.getDate() + { day: 1, week: 7, month: 30 }[x.repeat]); x.date = key(d); x.done = false; } else if (x.done) x.doneAt = new Date().toISOString();
      if (type === 'money' && x.focus) for (const m of [...db.desk.money, ...db.desk.live.items]) delete m.focus;
      const at = db.desk[type].findIndex(y => y.id === x.id); at < 0 ? db.desk[type].push(x) : db.desk[type][at] = x; return { item: x };
    },
    'POST desk/delete': (db, { type, id }) => { db.desk[type] = db.desk[type].filter(x => x.id !== id); return {}; },
    'POST review': (db, { id, verdict, comment }) => { for (const g of db.videos.groups) for (const v of g.versions) if (v.id === id) v.review = verdict && { verdict, comment }; return {}; },
    'POST config': (db, body) => { Object.assign(db.state.config, body); return {}; },
    'POST answer': (db, { id }) => { db.state.hot.needs = db.state.hot.needs.filter(n => n.id !== id); return {}; },
    'POST save': () => ({}), 'POST stop': () => ({}),
    'POST ask': (db, { text }) => {
      const t = text.toLowerCase(), todo = /^(?:remind me(?: to)?|remember to|todo|to-do|husk å)[:,]?\s+(.+)/i.exec(text);
      if (todo) { const item = { id: id(), done: false, ...when(todo[1]) }; db.desk.tasks.push(item); return { action: 'todo', item }; }
      if (/need/.test(t)) return { action: 'needs', needs: db.state.hot.needs };
      const v = /^(open|show|go to|show me)\b|^\w+$/.test(t) && views.find(([re]) => re.test(t)); if (v) return { action: 'view', view: v[1] };
      const job = id(), some = db.graph.notes.filter(n => n.degree > 20).slice(0, 5); some.forEach((n, i) => setTimeout(() => send('touch', { path: n.path }), 300 + i * 350));
      setTimeout(() => send('answer', { id: job, done: true, text: 'This is the preview, so I can’t read a real vault. On your Mac, Claude finds the answer in your notes and the dots it reads light up like they just did.' }), 2300);
      return { action: 'ask', id: job };
    },
  };
  window.fetch = async (url, opt) => {
    if (typeof url !== 'string' || !url.startsWith('/api/')) return real(url, opt);
    const [path, query] = url.slice(5).split('?'), db = await load;
    try { return new Response(JSON.stringify(copy((routes[(opt?.method === 'POST' ? 'POST ' : '') + path] ?? no)(db, opt?.body && JSON.parse(opt.body), new URLSearchParams(query))))); }
    catch (e) { return new Response(JSON.stringify({ error: e.message }), { status: 400 }); }
  };
  document.addEventListener('click', e => { // no microphone or terminals here
    if (e.target.closest?.('#mic, [data-open]')) { e.stopPropagation(); e.preventDefault(); const t = document.getElementById('toast'); t.textContent = 'This part runs on your Mac, not in the preview.'; t.hidden = false; setTimeout(() => { t.hidden = true; }, 3500); }
  }, true);
}
