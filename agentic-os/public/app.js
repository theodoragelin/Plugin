import { Web } from './web.js';
import { Voice } from './voice.js';
import { marked } from '/lib/marked/lib/marked.esm.js';
import DOMPurify from '/lib/dompurify/dist/purify.es.mjs';
import { Terminal } from '/lib/@xterm/xterm/lib/xterm.mjs';
import { FitAddon } from '/lib/@xterm/addon-fit/lib/addon-fit.mjs';

import { $, el, svg, X, api, toast, guard, dayKey, clock } from './dom.js';
import { desk, booked, waiting, loadVideos } from './desk.js';

const num = new Intl.NumberFormat('en', { maximumFractionDigits: 0 }), short = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
let S = null, G = { notes: [], links: [] }, view = 'home', area = null, current = null, job = null;
const web = new Web($('web'), $('labels'), {
  onHover(note, x, y) {
    const t = $('tip'); t.hidden = !note; if (!note) return;
    t.replaceChildren(note.title, el('br'), el('small', { textContent: note.offloaded ? 'In iCloud, not on this Mac' : `${note.degree} link${note.degree === 1 ? '' : 's'}, ${ago(note.mtime)}` }));
    t.style.left = Math.min(x + 14, innerWidth - 290) + 'px'; t.style.top = y + 14 + 'px';
  },
  onPick: note => { if (note) openNote(note.path); else { closeNote(); pickArea(null); } },
});
const voice = new Voice({ onLevel: v => { web.level = v; }, onProgress: p => { const pct = Math.round(p.loaded / p.total * 100); if (p.total > 1e6) toast(`Getting the ${p.progress} model, first time only: ${pct}%`); } });
const ago = ms => { const d = Math.floor((Date.now() - ms) / 864e5); return d < 1 ? 'today' : d < 2 ? 'yesterday' : d < 60 ? `${d} days ago` : new Date(ms).toLocaleDateString('en', { month: 'short', year: 'numeric' }); };

/* ---------- layout ---------- */
function go(next) {
  view = next; document.body.dataset.view = next;
  for (const s of document.querySelectorAll('main > section')) s.hidden = s.id !== next;
  for (const b of document.querySelectorAll('[data-go]')) b.toggleAttribute('aria-current', b.dataset.go === next);
  web.showLabels = next === 'vault';
  if (next !== 'vault') closeNote(); if (next !== 'home') pickArea(null);
  if (next === 'terminal') showTerminal(activeTerm);
  if (next === 'settings') drawSettings();
  desk.show(next); document.querySelector('.rail [aria-current]')?.scrollIntoView({ inline: 'center', block: 'nearest' });
  place();
}
function place() {
  const w = innerWidth, h = innerHeight;
  if (w <= 860) return web.place({ x: w / 2, y: h * .33, r: Math.min(w * .42, h * .2) });
  const [l, r, t, b] = view === 'home' ? [430, w > 1180 ? 354 : 20, 150, 150] : view === 'vault' ? [410, $('reader').hidden ? 40 : 440, 126, 122] : [104, 28, 100, 128];
  web.place({ x: (l + w - r) / 2, y: (t + h - b) / 2, r: Math.max(120, Math.min(w - l - r, h - t - b) / 2) });
}
addEventListener('resize', place);
document.querySelectorAll('[data-go]').forEach(b => { b.onclick = () => go(b.dataset.go); });
document.querySelectorAll('[data-shape]').forEach(b => { b.onclick = () => shape(b.dataset.shape); });
function shape(s) {
  web.setShape(s);
  document.querySelectorAll('[data-shape]').forEach(b => b.setAttribute('aria-pressed', b.dataset.shape === s));
  $('legend').textContent = s === 'galaxy' ? 'Newest notes sit in the centre, oldest at the edge.' : 'Bright notes changed lately. Notes turn orange while an agent reads them.'.replace('orange', S?.config.theme === 'moss' ? 'green' : 'orange');
}

/* ---------- home ---------- */
function tickClock() {
  const d = new Date(), h = d.getHours();
  $('clock').textContent = d.toLocaleTimeString('nb-NO', { hour: '2-digit', minute: '2-digit' });
  $('hello').textContent = `Good ${h < 5 ? 'night' : h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening'}${S?.config.name ? ', ' + S.config.name : ''}`;
}
setInterval(tickClock, 5000);

function pickArea(f) {
  area = f && area?.label !== f.label ? f : null;
  for (const b of $('areas').children) b.setAttribute('aria-pressed', b.textContent === area?.label);
  $('area-text').textContent = area ? area.text.charAt(0).toUpperCase() + area.text.slice(1) : ''; $('area-text').hidden = !area;
  if (!current) web.select(area?.notes ?? null);
}
function drawHome() {
  const week = Date.now() - 7 * 864e5;
  $('figures').replaceChildren(...[['Notes', G.notes.length], ['Links', G.links.length], ['Changed this week', G.notes.filter(n => n.mtime > week).length]]
    .map(([k, v]) => el('div', {}, el('dt', { textContent: k }), el('dd', { textContent: num.format(v) }))));
  $('areas').replaceChildren(...(S.hot?.focus ?? []).map(f => el('button', { textContent: f.label, ariaPressed: String(area?.label === f.label), onclick: () => pickArea(f) })));
  drawNeeds(); drawDay(); drawCounts(); drawChannels(); drawNews();
}
let openNeed = null;
function drawNeeds() {
  const box = $('needs'), needs = S.hot?.needs ?? [];
  const head = el('header', {}, el('h2', { textContent: 'Needs you' }), needs.length ? el('span', { className: 'big', textContent: needs.length }) : null);
  let note = null;
  if (!S.hot) note = S.vaultError;
  else if (S.hot.offloaded) note = 'Your hot note is in iCloud and not on this Mac. Open it once in Obsidian to bring it back.';
  else if (!S.hot.path) note = 'Add a note called hot.md with a “Needs …” list, and open items show up here.';
  else if (!needs.length) note = 'Nothing is waiting for you.';
  if (note) return box.replaceChildren(head, el('p', { className: 'quiet', textContent: note, style: 'padding:0 12px 12px' }));
  box.replaceChildren(head, el('ol', {}, ...needs.map(n => {
    const open = openNeed === n.id;
    const li = el('li', { className: open ? 'open' : '' }, el('button', { ariaExpanded: String(open), onclick: () => { openNeed = open ? null : n.id; drawNeeds(); web.select(open ? null : n.notes); } }, el('span', { textContent: n.text })));
    if (open) {
      const input = el('input', { placeholder: 'Add a reply', ariaLabel: 'Reply' });
      const send = verdict => guard(async () => {
        if (verdict === 'reply' && !input.value.trim()) return input.focus();
        await api('answer', { id: n.id, verdict, comment: input.value }); openNeed = null; web.select(null);
        toast('Saved to your vault inbox.'); await refresh();
      })();
      input.onkeydown = e => { if (e.key === 'Enter') send('reply'); };
      li.append(el('div', { className: 'reply' }, input, el('div', { className: 'row' },
        el('button', { className: 'btn main', textContent: 'Done', onclick: () => send('done') }), el('button', { className: 'btn', textContent: 'Reply', onclick: () => send('reply') }), el('button', { className: 'btn', textContent: 'Drop', onclick: () => send('drop') }),
        n.notes[0] && el('button', { className: 'btn', textContent: 'Open note', onclick: () => openNote(n.notes[0]) }))));
    }
    return li;
  })));
}
const refreshButton = () => el('button', { className: 'btn', textContent: 'Refresh numbers', onclick: () => run('flow:refresh') });
const sameDay = (a, b) => a.toDateString() === b.toDateString();
function drawDay() {
  const now = new Date(), first = new Date(now.getFullYear(), now.getMonth(), 1), pad = (first.getDay() + 6) % 7, last = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const cells = ['M', 'T', 'W', 'T', 'F', 'S', 'S', ...Array(pad).fill(''), ...Array.from({ length: last }, (_, i) => i + 1)];
  const today = booked(S).filter(e => sameDay(e.at, now)).sort((a, b) => a.at - b.at);
  const old = S.live && !sameDay(new Date(S.live.savedAt), now);
  $('day').replaceChildren(
    el('div', {}, el('div', { textContent: now.toLocaleDateString('en', { weekday: 'long' }) }), el('div', { className: 'big', textContent: now.getDate() }), el('div', { textContent: now.toLocaleDateString('en', { month: 'long' }) })),
    el('div', { className: 'month' }, el('div', { className: 'grid7' }, ...cells.map((c, i) => el('span', { textContent: c, className: i > 6 && c === now.getDate() ? 'now' : '' })))),
    el('div', { className: 'events' }, today.length && !old
      ? el('ul', {}, ...today.slice(0, 5).map(e => el('li', {}, el('time', { textContent: e.allDay ? 'All day' : clock(e.at) }), e.title)))
      : el('p', { className: 'quiet', textContent: S.liveError ?? (!S.live ? 'Your calendar shows up after the first refresh.' : old ? `Last refreshed ${ago(S.live.savedAt)}.` : 'Nothing booked today.') }),
    (!S.live || old || S.liveError) && refreshButton(), ...drawTodos()));
}
function drawTodos() {
  const open = desk.open.sort((a, b) => a.date + (a.time ?? '99') < b.date + (b.time ?? '99') ? -1 : 1), now = dayKey(new Date());
  return [el('div', { className: 'todos' }, ...open.slice(0, 5).map(t => el('div', { className: 'todo' }, el('button', { className: 'tick', ariaLabel: `Finish: ${t.title}`, onclick: () => desk.tick(t) }, svg('<path d="m7 12.5 3.4 3.4L17.5 8.5"/>')), el('span', { textContent: t.title }), t.date < now ? el('small', { className: 'late', textContent: 'Late' }) : t.time && el('small', { textContent: t.time }))),
    el('button', { className: 'link', textContent: open.length > 5 ? `${open.length - 5} more to do` : open.length ? 'Open calendar' : 'Nothing to do today. Open calendar', onclick: () => go('calendar') }))];
}
function drawBadges() {
  for (const [id, n] of [['cal-count', desk.open.length], ['review-count', waiting()]]) { $(id).hidden = !n; $(id).textContent = n; }
}
function drawCounts() {
  const list = S.config.countdowns, C = 2 * Math.PI * 9; $('counts').hidden = !list.length;
  $('counts').replaceChildren(...list.map(c => {
    const a = new Date(c.start + 'T00:00'), b = new Date(c.end + 'T00:00'), left = Math.max(0, Math.ceil((b - Date.now()) / 864e5)), done = Math.min(1, Math.max(0, (Date.now() - a) / (b - a)));
    return el('div', { className: 'count' }, svg(`<g stroke-width="2.4"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="9" stroke-dasharray="${done * C} ${C}"/></g>`),
      el('div', {}, el('div', { textContent: c.label }), el('div', { className: 'big', textContent: left ? `${left} day${left === 1 ? '' : 's'}` : 'Today' }), el('div', { className: 'quiet', textContent: `${Math.round(done * 100)}% of the way` })));
  }));
}
function drawChannels() {
  const list = (Array.isArray(S.live?.channels) ? S.live.channels : []).filter(c => typeof c?.name === 'string' && Number.isFinite(c.followers));
  $('channels').hidden = !list.length;
  $('channels').replaceChildren(el('div', { className: 'cardhead' }, el('h2', { textContent: 'Channels' }), el('span', { className: 'quiet', textContent: S.live ? ago(S.live.savedAt) : '' })), ...list.slice(0, 6).map(c => {
    const d = Number.isFinite(c.previousFollowers) ? c.followers - c.previousFollowers : 0;
    return el('div', { className: 'chan' }, el('div', {}, c.name, el('div', { className: 'quiet', textContent: [c.platform, Number.isFinite(c.views28d) && `${short.format(c.views28d)} views in 28 days`].filter(Boolean).join(', ') })), el('div', { className: 'big', textContent: short.format(c.followers), title: d ? `${d > 0 ? '+' : ''}${num.format(d)} since the last refresh` : '' }));
  }));
}
function drawNews() {
  const list = (Array.isArray(S.live?.headlines) ? S.live.headlines : []).filter(h => typeof h?.title === 'string' && /^https?:\/\//.test(h.url)).slice(0, 4);
  $('news').hidden = !list.length;
  $('news').replaceChildren(el('div', { className: 'cardhead' }, el('h2', { textContent: 'Headlines' }), el('span', { className: 'quiet', textContent: S.live ? ago(S.live.savedAt) : '' })), ...list.map(h => el('a', { href: h.url, target: '_blank', rel: 'noopener noreferrer' }, h.title, el('span', { className: 'quiet', textContent: h.source ? `  ${h.source}` : '' }))));
}
async function drawWeek() {
  const u = await api('usage'), max = Math.max(...u.days.map(d => d.tokens), 1), box = $('week');
  box.replaceChildren(el('div', { className: 'cardhead' }, el('h2', { textContent: 'Claude this week' }), el('span', { className: 'quiet', textContent: `${u.sessions} session${u.sessions === 1 ? '' : 's'}` })),
    el('div', { className: 'weekrow' }, el('div', {}, el('div', { className: 'big', textContent: short.format(u.total) }), el('div', { className: 'quiet', textContent: 'tokens written' })), el('div', {}, el('div', { className: 'bars', role: 'img', ariaLabel: u.days.map(d => `${d.day}: ${num.format(d.tokens)}`).join(', ') }, ...u.days.map((d, i) => el('div', { className: i === 6 ? 'now' : '', style: `height:${Math.max(10, d.tokens / max * 100)}%`, title: `${d.day}: ${num.format(d.tokens)} tokens` }))),
    el('div', { className: 'days7', ariaHidden: 'true' }, ...u.days.map(d => el('span', { textContent: new Date(d.day + 'T12:00').toLocaleDateString('en', { weekday: 'narrow' }) }))))));
}

/* ---------- vault ---------- */
function drawTree() {
  const q = $('find').value.trim().toLowerCase();
  const item = n => el('button', { textContent: n.title, title: n.path, className: n.offloaded ? 'off' : '', ariaCurrent: current === n.path ? 'true' : null, onclick: () => openNote(n.path) });
  if (q) {
    const hits = G.notes.filter(n => q.split(/\s+/).every(w => `${n.title} ${n.path}`.toLowerCase().includes(w))).sort((a, b) => b.degree - a.degree);
    return $('tree').replaceChildren(...(hits.length ? hits.slice(0, 100).map(item) : [el('p', { className: 'quiet', textContent: 'No note matches that.', style: 'padding:8px 10px' })]));
  }
  const level = (notes, depth) => {
    const dirs = Map.groupBy(notes.filter(n => n.path.split('/').length > depth + 1), n => n.path.split('/')[depth]);
    return [...[...dirs].map(([name, inside]) => {
      const d = el('details', {}, el('summary', { textContent: name })), fill = () => { if (d.children.length === 1) d.append(el('div', {}, ...level(inside, depth + 1))); };
      if (inside.some(n => n.path === current)) { fill(); d.open = true; }
      d.ontoggle = () => d.open && fill(); // big folders are only drawn when opened
      return d;
    }), ...notes.filter(n => n.path.split('/').length === depth + 1).map(item)];
  };
  $('tree').replaceChildren(...level(G.notes, 0));
}
$('find').oninput = drawTree;

const openNote = guard(async path => {
  const n = await api('note?path=' + encodeURIComponent(path));
  if (view !== 'vault') go('vault');
  current = n.path; web.select([n.path]);
  const md = n.body.replace(/!\[\[[^\]]*\]\]/g, '').replace(/\[\[([^\]|]+?)\\?(?:\|([^\]]+))?\]\]/g, (_, to, label) => `<a href="#" data-note="${to.replace(/[&"<>]/g, c => `&#${c.charCodeAt(0)};`)}">${(label ?? to).replace(/[&<>]/g, c => `&#${c.charCodeAt(0)};`)}</a>`);
  // Notes are untrusted text (web clips, AI output), so the HTML is always cleaned, and images are left out.
  const prose = el('div', { className: 'prose', innerHTML: DOMPurify.sanitize(marked.parse(md), { FORBID_TAGS: ['img', 'style', 'form', 'input', 'video', 'audio', 'svg', 'math'], FORBID_ATTR: ['style', 'class', 'id'] }) });
  if (n.offloaded) prose.replaceChildren(el('p', { textContent: 'This note is in iCloud and not on this Mac. Open it in Obsidian to download it.' }));
  prose.onclick = e => {
    const a = e.target.closest('a'); if (!a) return; e.preventDefault();
    const href = a.getAttribute('href') ?? '';
    if (/^https?:/.test(href)) return void open(href, '_blank', 'noopener');
    let want = (a.dataset.note ?? href).split('#')[0].replace(/\.md$/, ''); try { want = decodeURIComponent(want); } catch { /* keep as is */ } want = want.toLowerCase().replace(/^(\.\.?\/)+/, '');
    const hit = G.notes.find(x => x.path.toLowerCase() === want + '.md') ?? G.notes.find(x => ('/' + x.path.toLowerCase()).endsWith('/' + want + '.md'));
    hit ? openNote(hit.path) : toast('That note doesn’t exist yet.');
  };
  if (n.linked.length) prose.append(el('h2', { textContent: 'Connected notes' }), el('ul', {}, ...n.linked.map(l => el('li', {}, el('a', { textContent: l.title, href: '#', onclick: e => { e.preventDefault(); e.stopPropagation(); openNote(l.path); } })))));
  const close = el('button', { className: 'round', ariaLabel: 'Close note', onclick: closeNote }, svg(X));
  $('reader').replaceChildren(el('header', {}, el('div', {}, el('h2', { textContent: n.title }), el('div', { className: 'quiet', textContent: n.mtime ? `Changed ${ago(n.mtime)}` : '' })), close), prose,
    el('div', { className: 'row' }, el('a', { className: 'btn', textContent: 'Open in Obsidian', style: 'color:inherit;text-decoration:none', href: `obsidian://open?vault=${encodeURIComponent(G.name)}&file=${encodeURIComponent(n.path)}` })));
  $('reader').hidden = false; drawTree(); place();
});
function closeNote() { if (!current) return; current = null; $('reader').hidden = true; web.select(null); drawTree(); place(); }

/* ---------- skills and terminals ---------- */
const run = guard(async skill => { const r = await api('run', { skill }); go('terminal'); showTerminal(r.terminal); });
function drawSkills() {
  const q = $('skill-find').value.toLowerCase(), hits = S.skills.filter(s => `${s.title} ${s.name} ${s.description} ${s.source}`.toLowerCase().includes(q));
  const names = { Workflow: 'Built-in workflows', Personal: 'Your skills', Vault: 'Skills in the vault' };
  $('skill-list').replaceChildren(...(hits.length ? [...Map.groupBy(hits, s => s.source)].flatMap(([src, list]) => [el('h3', { textContent: names[src] ?? src }),
    el('div', { className: 'skills' }, ...list.map(s => el('button', { title: s.description, onclick: () => run(s.id) }, el('b', { textContent: s.title }), el('span', { textContent: s.description }))))]) : [el('p', { className: 'quiet', textContent: 'No skill matches that.' })]));
}
$('skill-find').oninput = drawSkills;

const screens = new Map(); let activeTerm = null;
function drawTabs(list) {
  S.terminals = list; const alive = list.filter(t => t.alive).length;
  $('term-count').hidden = !alive; $('term-count').textContent = alive;
  for (const [id, s] of screens) if (!list.some(t => t.id === id)) { s.ws.close(); s.term.dispose(); s.box.remove(); screens.delete(id); }
  if (!list.some(t => t.id === activeTerm)) activeTerm = list.at(-1)?.id ?? null;
  $('tabs').replaceChildren(...list.map(t => el('button', { textContent: t.title + (t.alive ? '' : ' (ended)'), ariaPressed: String(t.id === activeTerm), onclick: () => showTerminal(t.id) })),
    ...(activeTerm ? [el('button', { textContent: 'Close', onclick: guard(() => api('terminal/close', { id: activeTerm })) })] : []));
  $('screen').querySelector('.quiet')?.remove();
  if (!list.length) $('screen').append(el('p', { className: 'quiet', textContent: 'No terminals open. Bigger jobs you ask for open here, and you approve each step.' }));
}
function showTerminal(id) {
  activeTerm = id ?? activeTerm; drawTabs(S.terminals);
  if (!activeTerm || view !== 'terminal') return;
  if (!screens.has(activeTerm)) {
    const box = el('div'), term = new Terminal({ fontFamily: '"JetBrains Mono Variable", monospace', fontSize: 13, allowTransparency: true, theme: { background: '#00000000', foreground: '#f5f2ea', cursor: '#ff6a3d', selectionBackground: '#ffffff33' } }), fit = new FitAddon();
    $('screen').append(box); term.loadAddon(fit); term.open(box);
    const ws = new WebSocket(`ws://${location.host}/terminal/${activeTerm}`), send = m => ws.readyState === 1 && ws.send(JSON.stringify(m));
    ws.onopen = () => send({ cols: term.cols, rows: term.rows });
    ws.onmessage = e => { const m = JSON.parse(e.data); if (m.d) term.write(m.d); };
    term.onData(d => send({ d })); term.onResize(({ cols, rows }) => send({ cols, rows }));
    screens.set(activeTerm, { box, term, fit, ws });
  }
  for (const [k, s] of screens) s.box.hidden = k !== activeTerm;
  const s = screens.get(activeTerm); requestAnimationFrame(() => { s.fit.fit(); s.term.focus(); });
}
addEventListener('resize', () => { if (view === 'terminal') screens.get(activeTerm)?.fit.fit(); });
document.querySelectorAll('[data-open]').forEach(b => { b.onclick = guard(async () => { const r = await api('terminal', { provider: b.dataset.open }); showTerminal(r.terminal); }); });

/* ---------- ask ---------- */
function mood(m) { web.mood = m; }
function showAnswer({ q, a, via, busy, save }) {
  $('answer').hidden = false;
  $('answer').replaceChildren(el('div', { className: 'q', textContent: q }), el('div', { className: 'a', textContent: a }), el('div', { className: 'row' },
    busy ? el('button', { className: 'btn', type: 'button', textContent: 'Stop', onclick: () => api('stop', {}) }) : el('button', { className: 'btn', type: 'button', textContent: 'Close', onclick: hideAnswer }),
    save && el('button', { className: 'btn', type: 'button', textContent: 'Save to vault', onclick: guard(async e => { e.target.disabled = true; await api('save', { title: q, text: `**Question:** ${q}\n\n${a}` }); e.target.textContent = 'Saved'; }) }),
    el('span', { className: 'via', textContent: via })));
}
function hideAnswer() { $('answer').hidden = true; voice.hush(); }
async function say(text) { if (S.config.speak && job?.spoken !== false) { mood('speaking'); try { await voice.speak(text, S.config.voice); } catch (e) { toast(`Voice isn’t available: ${e.message}`); } finally { if (web.mood === 'speaking') mood('idle'); } } }

const submit = guard(async (text, spoken = false) => {
  text = text.trim(); if (!text) return;
  voice.hush(); hideAnswer(); $('q').value = '';
  const r = await api('ask', { text }); job = { q: text, spoken };
  if (r.action === 'view') { if (['sphere', 'galaxy'].includes(r.view)) { go('vault'); shape(r.view); } else go(r.view); return; }
  if (r.action === 'open') return openNote(r.path);
  if (r.action === 'save') return toast('Saved to your vault inbox.');
  if (r.action === 'todo') { await desk.load(S); drawDay(); drawBadges(); return toast(`Added to your to-dos: ${r.item.title}${r.item.date ? `, ${new Date(r.item.date + 'T00:00').toLocaleDateString('en', { weekday: 'long', day: 'numeric', month: 'long' })}` : ''}${r.item.time ? ` at ${r.item.time}` : ''}.`, { label: 'Open', run: () => go('calendar') }); }
  if (r.terminal) { go('terminal'); return showTerminal(r.terminal); }
  if (r.action === 'needs') {
    const a = r.needs.length ? `${r.needs.length} thing${r.needs.length === 1 ? '' : 's'} need you. First: ${r.needs[0].text}` : 'Nothing is waiting for you.';
    showAnswer({ q: text, a, via: 'Instant' }); return say(a);
  }
  job.id = r.id; mood('thinking'); showAnswer({ q: text, a: 'Looking through your vault…', via: 'Quick answer', busy: true });
});
$('ask').onsubmit = e => { e.preventDefault(); submit($('q').value); };
$('mic').onclick = guard(async () => {
  if (voice.finish) return voice.finish();
  $('mic').setAttribute('aria-pressed', 'true'); $('q').placeholder = 'Listening. Pause to send, Esc to cancel'; mood('listening');
  try {
    const text = await voice.listen(() => { $('mic').setAttribute('aria-pressed', 'false'); $('q').placeholder = 'Writing down what you said…'; mood('thinking'); });
    mood('idle'); if (text) await submit(text, true); else toast('I didn’t hear anything.');
  } catch (e) { throw e.name === 'NotAllowedError' ? new Error('Allow the microphone for this page, then try again.') : e; }
  finally { $('mic').setAttribute('aria-pressed', 'false'); $('q').placeholder = 'Ask, open or start something'; if (web.mood === 'listening') mood('idle'); }
});
addEventListener('keydown', e => {
  if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) { e.preventDefault(); $('q').focus(); }
  if (e.key === 'Escape' && view !== 'terminal') { if (voice.cancel) voice.cancel(); else if (!$('answer').hidden) hideAnswer(); else { closeNote(); pickArea(null); } }
});

/* ---------- settings ---------- */
function drawSettings() {
  const c = S.config, form = $('settings-form');
  const field = (label, input, help) => el('label', { className: 'field' }, el('span', { textContent: label }), input, help && el('small', { textContent: help }));
  const choose = (name, opts) => { const s = el('select', { name }, ...opts.map(([v, t]) => el('option', { value: v, textContent: t }))); s.value = c[name]; return s; };
  const cds = el('div', { style: 'display:grid;gap:7px' }), addCd = (d = {}) => cds.append(el('div', { className: 'cd' }, el('input', { placeholder: 'What for', value: d.label ?? '', ariaLabel: 'Countdown name' }), el('input', { type: 'date', value: d.start ?? new Date().toLocaleDateString('sv'), ariaLabel: 'Start' }), el('input', { type: 'date', value: d.end ?? '', ariaLabel: 'End' }), el('button', { type: 'button', className: 'round', ariaLabel: 'Remove countdown', onclick: e => e.currentTarget.parentNode.remove() }, svg(X))));
  c.countdowns.forEach(addCd);
  const list = el('datalist', { id: 'vaults' }, ...S.knownVaults.map(v => el('option', { value: v })));
  form.replaceChildren(el('h2', { textContent: 'Settings' }), list,
    field('Your name', el('input', { name: 'name', value: c.name })),
    field('Vault folder', el('input', { name: 'vault', value: c.vault, placeholder: S.vaultRoot ?? '/Users/you/Vault' }), S.vaultError ?? `Using ${S.vaultRoot}`),
    field('Inbox folder', el('input', { name: 'inboxFolder', value: c.inboxFolder }), 'The only place in the vault this app writes to.'),
    field('Video folder', el('input', { name: 'videoFolder', value: c.videoFolder, placeholder: '~/Movies/Finished' }), 'Finished videos in here, and in its subfolders, show up under Review.'),
    field('Body log', choose('logToVault', [['true', 'Also save each entry to the vault inbox'], ['false', 'Keep it only in this app']])),
    field('Look', choose('theme', [['room', 'Room'], ['moss', 'Moss'], ['paper', 'Paper']]), 'For your own background, save a picture as data/wallpaper.jpg.'),
    field('Spoken answers', choose('speak', [['true', 'When I ask out loud'], ['false', 'Never']])),
    field('Voice', choose('voice', [['bm_george', 'George, British'], ['bm_fable', 'Fable, British'], ['bf_emma', 'Emma, British'], ['am_michael', 'Michael, American'], ['af_heart', 'Heart, American']]), 'Norwegian answers use this computer’s own Norwegian voice.'),
    el('div', { className: 'field', style: 'align-items:start' }, el('span', { textContent: 'Countdowns' }), el('div', { style: 'display:grid;gap:9px;justify-items:start' }, cds, el('button', { type: 'button', className: 'btn', textContent: 'Add countdown', onclick: () => addCd() }))),
    el('div', { className: 'row' }, el('button', { className: 'btn main', textContent: 'Save' })));
  form.querySelector('[name=vault]').setAttribute('list', 'vaults');
  for (const k of ['speak', 'logToVault']) form.querySelector(`[name=${k}]`).value = String(c[k]);
  form.onsubmit = guard(async e => {
    e.preventDefault(); const d = Object.fromEntries(new FormData(form));
    d.speak = d.speak === 'true'; d.logToVault = d.logToVault === 'true'; d.vault = d.vault.trim(); d.videoFolder = d.videoFolder.trim();
    d.countdowns = [...cds.children].map(r => { const [label, start, end] = [...r.querySelectorAll('input')].map(i => i.value.trim()); return { label, start, end }; }).filter(x => x.label || x.end);
    if (d.countdowns.some(x => !x.label || !x.end || x.start >= x.end)) throw new Error('Each countdown needs a name and an end date after its start.');
    await api('config', d); toast('Saved.'); await refresh(); drawSettings(); loadVideos();
  });
}
document.querySelectorAll('[data-provider]').forEach(b => { b.onclick = guard(async () => { await api('config', { provider: b.dataset.provider }); await refresh(); }); });

/* ---------- start ---------- */
function paint() {
  document.body.dataset.theme = S.config.theme;
  const css = getComputedStyle(document.body);
  web.theme({ ink: css.getPropertyValue('--ink').trim(), accent: css.getPropertyValue('--accent').trim(), light: S.config.theme === 'paper' });
  const room = document.querySelector('.room'); room.classList.toggle('own', S.wallpaper); room.style.backgroundImage = S.wallpaper ? 'url(/wallpaper.jpg)' : '';
  document.querySelectorAll('[data-provider]').forEach(b => { b.setAttribute('aria-pressed', b.dataset.provider === S.config.provider); b.disabled = !S.installed[b.dataset.provider]; b.title = b.disabled ? 'Not installed on this computer' : ''; });
  $('flows').replaceChildren(...S.skills.filter(s => ['flow:plan-today', 'flow:morning-brief', 'flow:weekly-review'].includes(s.id)).map(s => el('button', { type: 'button', textContent: s.title, title: s.description, onclick: () => run(s.id) })), el('button', { type: 'button', textContent: 'All skills', onclick: () => go('skills') }));
  shape(web.shape); tickClock();
}
desk.init({ go, run, changed: () => { drawDay(); drawBadges(); }, terminal: id => { go('terminal'); showTerminal(id); }, video: id => `/video/${id}` });
async function refresh() { S = await api('state'); await desk.load(S); paint(); drawBadges(); drawHome(); drawSkills(); drawTabs(S.terminals); }
async function loadGraph() { G = S.vaultRoot ? await api('graph') : { notes: [], links: [] }; web.load(G); drawTree(); drawHome(); }

let quietUntil = 0;
function connect() {
  const es = new EventSource('/api/events');
  es.addEventListener('touch', e => web.touch(JSON.parse(e.data).path));
  es.addEventListener('terminals', e => { drawTabs(JSON.parse(e.data)); if (view === 'terminal') showTerminal(); });
  es.addEventListener('vault', guard(async () => { await refresh(); await loadGraph(); }));
  es.addEventListener('answer', e => {
    const m = JSON.parse(e.data); if (m.id !== job?.id) return;
    if (!m.done) return showAnswer({ q: job.q, a: m.text, via: 'Quick answer', busy: true });
    mood('idle');
    if (m.terminal) { hideAnswer(); toast('This needs real work, so I opened a terminal.'); go('terminal'); return showTerminal(m.terminal); }
    showAnswer({ q: job.q, a: m.error ?? m.text, via: 'Quick answer', save: !m.error });
    if (!m.error) say(m.text);
  });
  es.onerror = () => { if (Date.now() > quietUntil) { quietUntil = Date.now() + 60_000; toast('Lost contact with Agentic OS. Start it again in the terminal.'); } };
  es.onopen = () => { if (quietUntil) { quietUntil = 0; refresh(); } };
}
guard(async () => { await refresh(); await loadGraph(); go(S.vaultRoot ? 'home' : 'settings'); connect(); loadVideos(); drawWeek().catch(() => { $('week').hidden = true; }); document.body.dataset.ready = '1'; })();
setInterval(guard(async () => { if (!document.hidden && S) { S.live = (await api('state')).live; await desk.load(S); drawDay(); drawChannels(); drawNews(); } }), 60_000);
