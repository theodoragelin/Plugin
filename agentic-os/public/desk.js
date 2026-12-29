/* Calendar and to-dos, video review, body log and money. */
import { $, el, svg, X, api, toast, guard, dayKey, dayOf, addDays, clock } from './dom.js';

const PLUS = '<path d="M12 6v12M6 12h12"/>', TICK = '<path d="m7 12.5 3.4 3.4L17.5 8.5"/>', LEFT = '<path d="m14 6-6 6 6 6"/>', RIGHT = '<path d="m10 6 6 6-6 6"/>';
const today = () => dayKey(new Date());
const nice = (key, opts = { weekday: 'short', day: 'numeric', month: 'short' }) => dayOf(key).toLocaleDateString('en-GB', opts);
const when = key => key === today() ? 'Today' : key === addDays(today(), 1) ? 'Tomorrow' : key === addDays(today(), -1) ? 'Yesterday' : nice(key);
const inText = key => /^[TY][oe][^ ]*$/.test(when(key)) ? when(key).toLowerCase() : when(key);
const iconBtn = (label, d, onclick) => el('button', { type: 'button', className: 'round', ariaLabel: label, title: label, onclick }, svg(d));
const btn = (text, onclick, main) => el('button', { type: 'button', className: 'btn' + (main ? ' main' : ''), textContent: text, onclick });
const quiet = text => el('p', { className: 'quiet', textContent: text });
const toggle = (label, options, value, pick) => el('div', { className: 'pills', role: 'group', ariaLabel: label }, ...options.map(([v, t]) => el('button', { type: 'button', textContent: t, ariaPressed: String(v === value), onclick: () => pick(v) })));

let D = null, S = null, hooks = {};
export const desk = {
  init(h) { hooks = h; },
  get open() { return D ? D.tasks.filter(t => !t.done && t.date && t.date <= today()) : []; },
  async load(state) { S = state; D = await api('desk'); draw(); },
  show(view) { if (view === 'review') loadVideos(); draw(view); },
  tick: t => finish(t),
};
const reload = async () => { D = await api('desk'); draw(); hooks.changed(); };
function draw(view = document.body.dataset.view) {
  if (!D) return;
  if (view === 'calendar') drawCalendar(); if (view === 'log') drawLog(); if (view === 'money') drawMoney();
}
const put = async (type, item, extra = {}) => { const r = await api('desk', { type, item, ...extra }); await reload(); if (r.warning) toast(r.warning); return r; };
const remove = guard(async (type, item) => {
  await api('desk/delete', { type, id: item.id }); await reload();
  toast('Deleted.', { label: 'Undo', run: guard(() => put(type, item, { undo: true })) });
});

/* ---------- one small form for everything ---------- */
/** fields: [name, label, kind, options]. kind: text, long, day, time, number, or a list of [value, text]. */
function form(title, fields, item, { save, onDelete }) {
  const box = $('dialog'), f = el('form', { method: 'dialog' });
  const inputs = fields.map(([name, label, kind, o = {}]) => {
    const input = Array.isArray(kind) ? el('select', {}, ...kind.map(([v, t]) => el('option', { value: v, textContent: t })))
      : kind === 'long' ? el('textarea', { rows: 3 }) : el('input', { type: { day: 'date', time: 'time', number: 'number', check: 'checkbox' }[kind] ?? 'text' });
    input.name = name; input.id = 'f-' + name;
    if (kind === 'number') Object.assign(input, { min: o.min ?? 0, step: o.step ?? 'any', inputMode: 'decimal' }); if (o.max !== undefined) input.max = o.max;
    if (o.required) input.required = true; if (o.hint) input.placeholder = o.hint;
    if (kind === 'check') input.checked = !!item[name]; else input.value = item[name] ?? (Array.isArray(kind) ? kind[0][0] : '');
    return [name, kind, input, el('label', { className: `f ${o.wide || kind === 'long' ? 'wide' : ''} ${kind === 'check' ? 'check' : ''}` }, el('span', { textContent: label }), input)];
  });
  f.append(el('header', {}, el('h2', { textContent: title }), iconBtn('Close', X, () => box.close())), el('div', { className: 'fs' }, ...inputs.map(i => i[3])),
    el('footer', { className: 'row' }, el('button', { className: 'btn main', textContent: 'Save' }), onDelete && btn('Delete', () => { box.close(); onDelete(); })));
  f.onsubmit = async e => {
    e.preventDefault();
    const out = { ...item };
    for (const [name, kind, input] of inputs) out[name] = kind === 'check' ? input.checked || null : kind === 'number' ? (input.value === '' ? null : input.valueAsNumber) : input.value.trim() || null;
    try { await save(out); box.close(); } catch (err) { toast(err.message); }
  };
  box.replaceChildren(f); box.showModal(); inputs[0][2].focus();
}

/* ---------- calendar, to-dos and content ---------- */
const STAGES = [['idea', 'Idea'], ['making', 'Making'], ['ready', 'Ready'], ['scheduled', 'Scheduled'], ['posted', 'Posted']];
let month = null, day = null, list = 'tasks', showDone = false;
const REPEATS = [['', 'Never'], ['day', 'Every day'], ['week', 'Every week'], ['month', 'Every month']];
const editTask = (t, title = 'To-do') => form(title, [['title', 'What', 'text', { required: true, wide: true }], ['date', 'Day', 'day'], ['time', 'Time', 'time'], ['repeat', 'Repeats', REPEATS]], t, { save: x => put('tasks', x), onDelete: t.id && (() => remove('tasks', t)) });
const editPost = (p, title = 'Content') => form(title, [['title', 'What', 'text', { required: true, wide: true }], ['stage', 'Stage', STAGES], ['where', 'Where', 'text', { hint: 'YouTube, TikTok' }], ['date', 'Day', 'day'], ['time', 'Time', 'time']], p, { save: x => put('posts', x), onDelete: p.id && (() => remove('posts', p)) });
const finish = guard(async t => {
  const { item } = await put('tasks', { ...t, done: !t.done });
  if (!t.done) toast(item.done ? 'Done.' : `Done. Next one is ${inText(item.date)}.`, { label: 'Undo', run: guard(() => put('tasks', t)) });
});
const byTime = (a, b) => (a.time ?? '99') < (b.time ?? '99') ? -1 : 1;

export function booked(state, key = 'events') {
  return (Array.isArray(state?.live?.[key]) ? state.live[key] : []).map(e => {
    const at = new Date(/^\d{4}-\d\d-\d\d$/.test(e?.start) ? e.start + 'T00:00' : e?.start), end = new Date(/^\d{4}-\d\d-\d\d$/.test(e?.end) ? e.end + 'T00:00' : e?.end);
    return { title: e?.title, where: e?.where, at, end, allDay: !!e?.allDay || /^\d{4}-\d\d-\d\d$/.test(e?.start) };
  }).filter(e => typeof e.title === 'string' && !isNaN(e.at));
}
function onDay(key) {
  const start = dayOf(key), next = dayOf(addDays(key, 1));
  const events = booked(S).filter(e => e.at < next && (e.at >= start || (e.end > start))).map(e => ({ kind: 'event', title: e.title, time: e.allDay || e.at < start ? null : clock(e.at) }));
  const planned = booked(S, 'scheduled').filter(e => dayKey(e.at) === key && !D.posts.some(p => p.title === e.title && p.date === key)).map(e => ({ kind: 'post', title: e.title, time: clock(e.at), where: typeof e.where === 'string' ? e.where : '' }));
  const own = (type, kind) => D[type].filter(x => x.date === key).map(x => ({ kind, title: x.title, time: x.time, item: x, done: x.done || x.stage === 'posted' }));
  return [...events, ...own('posts', 'post'), ...planned, ...own('tasks', 'task')].sort((a, b) => !!a.done - !!b.done || byTime(a, b));
}
const editAny = x => x.kind === 'task' ? editTask(x.item) : editPost(x.item);

function drawCalendar() {
  day ??= today(); month ??= day.slice(0, 7);
  const first = dayOf(month + '-01'), start = addDays(month + '-01', -((first.getDay() + 6) % 7)), last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const cells = Math.ceil(((first.getDay() + 6) % 7 + last) / 7) * 7;
  const move = n => { const d = new Date(first.getFullYear(), first.getMonth() + n, 1); month = dayKey(d).slice(0, 7); drawCalendar(); };
  const head = el('div', { className: 'sheet-head' }, el('h2', { textContent: first.toLocaleDateString('en', { month: 'long', year: 'numeric' }) }),
    el('div', { className: 'row keys', style: 'margin-left:auto' }, el('span', { className: 'key' }, el('i', { className: 'event' }), 'Booked'), el('span', { className: 'key' }, el('i', { className: 'task' }), 'To-do'), el('span', { className: 'key' }, el('i', { className: 'post' }), 'Content')),
    el('div', { className: 'row', style: 'flex-wrap:nowrap' }, iconBtn('Previous month', LEFT, () => move(-1)), btn('Today', () => { day = today(); month = day.slice(0, 7); drawCalendar(); }), iconBtn('Next month', RIGHT, () => move(1))));
  const grid = el('div', { className: 'month-grid' }, ...['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => el('span', { className: 'wd', textContent: d })), ...Array.from({ length: cells }, (_, i) => {
    const key = addDays(start, i), all = onDay(key);
    const cell = el('button', { type: 'button', className: `cell${key.slice(0, 7) !== month ? ' out' : ''}${key === today() ? ' now' : ''}`, ariaPressed: String(key === day), ariaLabel: `${nice(key, { weekday: 'long', day: 'numeric', month: 'long' })}, ${all.length} item${all.length === 1 ? '' : 's'}`,
      onclick: () => { day = key; if (key.slice(0, 7) !== month) month = key.slice(0, 7); drawCalendar(); } }, el('b', { textContent: Number(key.slice(8)) }),
    ...all.slice(0, all.length > 3 ? 2 : 3).map(x => { const c = el('span', { className: `chip ${x.kind}${x.done ? ' done' : ''}`, textContent: x.title, title: [x.time, x.title].filter(Boolean).join(' ') }); if (x.item) { c.draggable = true; c.ondragstart = e => e.dataTransfer.setData('text/plain', `${x.kind}:${x.item.id}`); } return c; }),
    all.length > 3 && el('span', { className: 'more', textContent: `${all.length - 2} more` }));
    cell.ondragover = e => { e.preventDefault(); cell.classList.add('drop'); }; cell.ondragleave = () => cell.classList.remove('drop');
    cell.ondrop = guard(async e => {
      e.preventDefault(); cell.classList.remove('drop');
      const [kind, id] = e.dataTransfer.getData('text/plain').split(':'), type = { task: 'tasks', post: 'posts' }[kind], item = D[type]?.find(x => x.id === id);
      if (item && item.date !== key) { await put(type, { ...item, date: key }); toast(`Moved to ${inText(key)}.`, { label: 'Undo', run: guard(() => put(type, item)) }); }
    });
    return cell;
  }));
  const side = el('aside', { className: 'side' }, toggle('List', [['tasks', 'To-do'], ['posts', 'Content']], list, v => { list = v; drawCalendar(); }), quickAdd(), el('div', { className: 'scroll' }, ...(list === 'tasks' ? taskList() : postList())));
  const keep = document.activeElement?.id === 'quick', at = $('calendar').querySelector('.scroll')?.scrollTop ?? 0;
  $('calendar').firstElementChild.replaceChildren(side, el('div', { className: 'main' }, head, grid));
  $('calendar').querySelector('.scroll').scrollTop = at; if (keep) $('quick').focus();
}
function quickAdd() {
  const input = el('input', { id: 'quick', autocomplete: 'off', placeholder: list === 'tasks' ? 'Call Kari tomorrow at 14:00' : 'A new video idea', ariaLabel: list === 'tasks' ? 'New to-do' : 'New content' });
  const f = el('form', { className: 'find add' }, input, el('button', { className: 'round', ariaLabel: 'Add' }, svg(PLUS)));
  f.onsubmit = guard(async e => {
    e.preventDefault(); if (!input.value.trim()) return;
    const base = day !== today() ? { date: day } : {}; // a day you picked counts, unless the text names one
    const quick = input.value; input.value = '';
    try { const { item } = await put(list, list === 'tasks' ? base : { ...base, stage: 'idea' }, { quick }); toast(item.date ? `Added for ${inText(item.date)}${item.time ? ` at ${item.time}` : ''}.` : 'Added.'); }
    catch (err) { $('quick').value = quick; throw err; }
  });
  return f;
}
const lineTask = t => el('li', { className: t.done ? 'done' : '' }, el('button', { type: 'button', className: 'tick', ariaLabel: `${t.done ? 'Reopen' : 'Finish'}: ${t.title}`, ariaPressed: String(!!t.done), onclick: () => finish(t) }, svg(TICK)),
  el('button', { type: 'button', className: 'what', onclick: () => editTask(t) }, t.title, el('small', { textContent: [t.date && when(t.date), t.time, t.repeat && REPEATS.find(r => r[0] === t.repeat)[1].toLowerCase()].filter(Boolean).join(', ') })));
const group = (title, rows, late) => rows.length ? [el('h3', { className: late ? 'late' : '', textContent: `${title} (${rows.length})` }), el('ul', { className: 'lines' }, ...rows)] : [];
const byDate = (a, b) => (a.date ?? '9') + (a.time ?? '99') < (b.date ?? '9') + (b.time ?? '99') ? -1 : 1;
function taskList() {
  const open = D.tasks.filter(t => !t.done).sort(byDate), now = today(), picked = day !== now ? onDay(day) : onDay(now).filter(x => x.kind !== 'task');
  const done = D.tasks.filter(t => t.done).sort((a, b) => a.doneAt < b.doneAt ? 1 : -1);
  const rest = open.filter(t => day === now || t.date !== day);
  const out = [...group(day === now ? 'Booked today' : when(day), picked.map(x => x.kind === 'task' ? lineTask(x.item) : el('li', {}, el('i', { className: `mark ${x.kind}` }), el(x.item ? 'button' : 'div', { className: 'what', ...(x.item && { type: 'button', onclick: () => editAny(x) }) }, x.title, el('small', { textContent: [x.time, x.where].filter(Boolean).join(', ') }))))),
    ...group('Late', rest.filter(t => t.date && t.date < now).map(lineTask), true), ...group(day === now ? 'To do today' : 'Today', rest.filter(t => t.date === now).map(lineTask)),
    ...group('Coming up', rest.filter(t => t.date > now).map(lineTask)), ...group('No date', rest.filter(t => !t.date).map(lineTask))];
  if (!out.length) out.push(quiet('Nothing to do. Add something above, or say “remind me to …”.'));
  if (done.length) { out.push(btn(showDone ? 'Hide finished' : `Show finished (${done.length})`, () => { showDone = !showDone; drawCalendar(); })); if (showDone) out.push(el('ul', { className: 'lines' }, ...done.slice(0, 50).map(lineTask))); }
  return out;
}
function postList() {
  const rows = STAGES.flatMap(([id, title]) => group(title, D.posts.filter(p => p.stage === id).sort(byDate).slice(0, id === 'posted' ? 15 : undefined).map(p => {
    const next = STAGES[STAGES.findIndex(s => s[0] === id) + 1];
    return el('li', {}, el('i', { className: 'mark post' }), el('button', { type: 'button', className: 'what', onclick: () => editPost(p) }, p.title, el('small', { textContent: [p.where, p.date && when(p.date), p.time].filter(Boolean).join(', ') })),
      next && el('button', { type: 'button', className: 'next', textContent: next[1], title: `Move to ${next[1]}`, onclick: guard(async () => { if (next[0] === 'scheduled' && !p.date) return editPost({ ...p, stage: 'scheduled' }, 'When does it go out?'); await put('posts', { ...p, stage: next[0] }); }) }));
  })));
  return rows.length ? rows : [quiet('No content planned yet. Add an idea above, then move it along: Making, Ready, Scheduled, Posted.')];
}

/* ---------- video review ---------- */
let videos = null, chosen = null, only = 'open', drafts = new Map();
const verdictText = { publish: 'Publish', change: 'Change', drop: 'Dropped' };
export const waiting = () => videos?.groups.filter(g => !g.versions[0].review).length ?? 0;
const loadVideos = guard(async () => {
  try { videos = await api('videos'); } catch (e) { videos = { folder: null, groups: [], error: e.message }; }
  drawReview(); hooks.changed();
});
export { loadVideos };
function drawReview() {
  const box = $('review').firstElementChild; if (!videos) return box.replaceChildren(quiet('Looking for videos…'));
  if (!videos.folder) return box.replaceChildren(el('div', { className: 'empty' }, el('h2', { textContent: 'Review your videos here' }), quiet(videos.error ?? 'Choose the folder your finished videos land in. You watch each one, then publish it, ask for changes or drop it.'), btn('Choose folder', () => hooks.go('settings'), true)));
  const shown = videos.groups.filter(g => only === 'all' || !g.versions[0].review === (only === 'open'));
  if (!shown.some(g => g.versions.some(v => v.id === chosen))) chosen = shown[0]?.versions[0].id ?? null;
  const g = shown.find(x => x.versions.some(v => v.id === chosen)), v = g?.versions.find(x => x.id === chosen);
  const pick = id => { chosen = id; drawReview(); };
  const side = el('aside', { className: 'side' }, toggle('Show', [['open', `Waiting (${waiting()})`], ['done', 'Decided'], ['all', 'All']], only, x => { only = x; chosen = null; drawReview(); }),
    el('div', { className: 'scroll' }, shown.length ? el('ul', { className: 'lines' }, ...shown.slice(0, 80).map(x => el('li', { className: x === g ? 'on' : '' }, el('button', { type: 'button', className: 'what', ariaCurrent: x === g ? 'true' : null, onclick: () => pick(x.versions[0].id) }, x.title,
      el('small', { textContent: [x.versions[0].version && `v${x.versions[0].version}`, new Date(x.versions[0].mtime).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }), x.versions[0].review && verdictText[x.versions[0].review.verdict]].filter(Boolean).join(', ') }))))) : quiet(videos.groups.length ? 'Nothing is waiting for you here.' : `No videos in ${videos.folder} yet.`)));
  if (!v) return box.replaceChildren(side, el('div', { className: 'main' }));
  let player = box.querySelector('video');
  if (player?.dataset.id !== v.id) { player?.pause(); player = v.offloaded ? null : el('video', { controls: true, playsInline: true, preload: 'metadata', src: hooks.video(v.id) }); if (player) { player.dataset.id = v.id; player.onerror = () => toast('This browser can’t play that video.'); } }
  const note = el('textarea', { id: 'note', rows: 6, placeholder: 'What should change? You can also just say what works.', ariaLabel: 'Your notes', value: drafts.get(v.id) ?? v.review?.comment ?? '' });
  note.oninput = () => drafts.set(v.id, note.value);
  const send = verdict => guard(async () => {
    if (verdict === 'change' && !note.value.trim()) { note.focus(); return toast('Write what to change first.'); }
    await api('review', { id: v.id, verdict, comment: note.value }); drafts.delete(v.id);
    if (only === 'open') only = 'all'; // stay on this one, so the next step is in reach
    await loadVideos(); toast(verdict === 'drop' ? 'Marked as dropped. The file is still there.' : 'Saved to your vault inbox.', { label: 'Undo', run: guard(async () => { await api('review', { id: v.id, verdict: null }); await loadVideos(); toast('Verdict removed here. The inbox note stays.'); }) });
  });
  const job = guard(async () => { const r = await api('review/job', { id: v.id }); hooks.terminal(r.terminal); });
  box.replaceChildren(side, el('div', { className: 'main watch' }, el('div', { className: 'screen' }, player ?? el('p', { className: 'quiet', textContent: 'This video is in iCloud and not on this Mac. Open it in Finder to download it.' })),
    el('div', { className: 'judge' }, el('h2', { textContent: g.title }), g.versions.length > 1 ? toggle('Version', g.versions.slice(0, 6).map(x => [x.id, x.version ? `v${x.version}` : new Date(x.mtime).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })]), v.id, pick) : null,
      el('p', { className: 'quiet', textContent: [v.name, v.dir, v.size && `${(v.size / 1e6).toFixed(1)} MB`].filter(Boolean).join(', ') }), note,
      player && el('button', { type: 'button', className: 'btn', textContent: 'Add the time', title: 'Puts the current time of the video in your notes', onclick: () => { player.pause(); const t = player.currentTime, stamp = `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')} `; note.value = (note.value.trimEnd() ? note.value.trimEnd() + '\n' : '') + stamp; note.oninput(); note.focus(); } }),
      el('div', { className: 'row' }, ...[['publish', 'Publish'], ['change', 'Change'], ['drop', 'Drop']].map(([id, t]) => el('button', { type: 'button', className: `btn verdict${(v.review ? v.review.verdict === id : id === 'publish') ? ' main' : ''}`, textContent: t, onclick: send(id) }))),
      v.review && el('div', { className: 'then' }, quiet({ publish: 'You said publish. Nothing has been posted yet.', change: 'Your notes are saved.', drop: 'You dropped this one. The file is still there.' }[v.review.verdict]),
        v.review.verdict !== 'drop' && btn(v.review.verdict === 'publish' ? 'Prepare the post with Claude' : 'Have Claude make the changes', job, true)))));
}

/* ---------- body log ---------- */
const KINDS = { rehab: 'Rehab', training: 'Training', match: 'Match' };
const scale = (from, to) => [['', 'Not set'], ...Array.from({ length: to - from + 1 }, (_, i) => [String(from + i), String(from + i)])];
const asNumbers = e => { for (const k of ['pain', 'effort', 'rating']) if (e[k] != null) e[k] = Number(e[k]); return e; };
const LOG = {
  rehab: [['minutes', 'Minutes', 'number', { max: 1000 }], ['pain', 'Pain, 0 to 10', scale(0, 10)]],
  training: [['minutes', 'Minutes', 'number', { max: 1000 }], ['effort', 'Effort, 1 to 10', scale(1, 10)], ['pain', 'Pain, 0 to 10', scale(0, 10)]],
  match: [['opponent', 'Opponent', 'text'], ['result', 'Result', 'text', { hint: '2-1' }], ['minutes', 'Minutes', 'number', { max: 1000 }], ['goals', 'Goals', 'number', { max: 50, step: 1 }], ['assists', 'Assists', 'number', { max: 50, step: 1 }], ['rating', 'Own rating, 1 to 10', scale(1, 10)], ['pain', 'Pain, 0 to 10', scale(0, 10)]],
};
const editLog = e => form(e.id ? `Edit ${KINDS[e.kind].toLowerCase()}` : `Log ${KINDS[e.kind].toLowerCase()}`, [['date', 'Day', 'day', { required: true }], ...LOG[e.kind], ['note', e.kind === 'rehab' ? 'What you did and how it felt' : 'Notes', 'long']], { ...e, date: e.date ?? today() },
  { save: async x => { const { file, warning } = await put('log', asNumbers(x)); if (!warning) toast(file ? 'Logged, and saved to your vault inbox.' : 'Saved.'); }, onDelete: e.id && (() => remove('log', e)) });
const summary = e => [e.minutes != null && `${e.minutes} min`, e.pain != null && `pain ${e.pain}`, e.effort != null && `effort ${e.effort}`, e.goals && `${e.goals} goal${e.goals === 1 ? '' : 's'}`, e.assists && `${e.assists} assist${e.assists === 1 ? '' : 's'}`, e.rating != null && `rated ${e.rating}`].filter(Boolean).join(', ');
const tile = (label, value, sub) => el('div', { className: 'tile' }, el('div', { textContent: label }), el('div', { className: 'huge', textContent: value }), sub && el('div', { className: 'quiet', textContent: sub }));
function drawLog() {
  const log = [...D.log].sort((a, b) => a.date < b.date ? 1 : -1), now = today(), monday = addDays(now, -((dayOf(now).getDay() + 6) % 7));
  const c = S.config.countdowns.filter(x => x.end >= now).sort((a, b) => a.end < b.end ? -1 : 1)[0], week = log.filter(e => e.date >= monday && e.date <= now), mins = week.reduce((s, e) => s + (e.minutes ?? 0), 0);
  const pain = log.filter(e => e.pain != null && e.date > addDays(now, -84)).reverse(), days = new Map(); for (const e of pain) days.set(e.date, Math.max(days.get(e.date) ?? 0, e.pain));
  const from = addDays(monday, -77), counts = Map.groupBy(log, e => e.date);
  const heat = el('div', { className: 'heat', role: 'img', ariaLabel: `${log.filter(e => e.date >= from).length} sessions in the last 12 weeks` }, ...Array.from({ length: 84 }, (_, i) => {
    const key = addDays(from, i), es = counts.get(key) ?? [], names = es.map(e => KINDS[e.kind]).join(', ');
    return el('i', { className: key > now ? 'later' : es.some(e => e.kind === 'match') ? 'match' : es.length ? 'some' : '', title: `${nice(key)}: ${names || (key > now ? 'coming' : 'nothing logged')}` });
  }));
  const chart = el('div', { className: 'plot' });
  $('log').firstElementChild.replaceChildren(
    el('div', { className: 'sheet-head' }, el('h2', { textContent: 'Body' }), el('div', { className: 'pills' }, ...Object.entries(KINDS).map(([k, t]) => btn(`Log ${t.toLowerCase()}`, () => editLog({ kind: k }), k === 'rehab')))),
    el('div', { className: 'scroll' }, el('div', { className: 'tiles' }, c ? tile(c.label, `${Math.max(0, Math.round((dayOf(c.end) - dayOf(now)) / 864e5))} days`, nice(c.end, { day: 'numeric', month: 'long', year: 'numeric' })) : el('div', { className: 'tile' }, el('div', { textContent: 'Countdown' }), quiet('Add a date in Settings, such as when you’re ready to play.'), btn('Add one', () => hooks.go('settings'))),
      tile('This week', String(week.length), `session${week.length === 1 ? '' : 's'}${mins ? `, ${mins} minutes` : ''}`), tile('Latest pain', pain.length ? String(pain.at(-1).pain) : '–', pain.length ? `of 10, ${inText(pain.at(-1).date)}` : 'Not logged yet')),
    el('div', { className: 'two' }, el('section', {}, el('h3', { textContent: 'Pain over time, 0 to 10' }), days.size > 1 ? chart : quiet('Log pain on two different days to see the line.')), el('section', {}, el('h3', { textContent: 'Last 12 weeks' }), heat, el('div', { className: 'row keys' }, el('span', { className: 'key' }, el('i', { className: 'sq some' }), 'Rehab or training'), el('span', { className: 'key' }, el('i', { className: 'sq match' }), 'Match')))),
    el('h3', { textContent: 'Entries' }), log.length ? el('ul', { className: 'lines entries' }, ...log.slice(0, 100).map(e => el('li', {}, el('time', { textContent: when(e.date) }), el('button', { type: 'button', className: 'what', onclick: () => editLog(e) }, [KINDS[e.kind], e.opponent, e.result].filter(Boolean).join(' '), el('small', { textContent: [summary(e), e.note].filter(Boolean).join('. ') }))))) : quiet('Nothing logged yet. Start with today’s rehab.')));
  if (days.size > 1) line(chart, [...days].map(([d, v]) => ({ x: +dayOf(d), y: v, label: nice(d) })), 10);
}

/* ---------- charts ---------- */
const NS = 'http://www.w3.org/2000/svg';
const node = (tag, attrs, text) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); if (text != null) n.textContent = text; return n; };
function tip(e, title, rows) {
  const t = $('tip'); t.hidden = !rows; if (!rows) return;
  t.replaceChildren(...rows.map(([v, k]) => el('div', {}, el('b', { textContent: v }), k && ` ${k}`)), el('small', { textContent: title }));
  const r = t.getBoundingClientRect(); t.style.left = `${Math.min(e.clientX + 14, innerWidth - r.width - 8)}px`; t.style.top = `${Math.max(8, e.clientY - r.height - 12)}px`;
}
const hide = () => { $('tip').hidden = true; };
function line(box, pts, max) {
  const W = Math.max(260, box.clientWidth), H = 170, l = 26, r = 26, t = 12, b = 26, a = pts[0].x, z = pts.at(-1).x;
  const x = p => l + (p.x - a) / (z - a) * (W - l - r), y = v => t + (1 - v / max) * (H - t - b);
  const s = node('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-label': pts.map(p => `${p.label}: ${p.y}`).join(', ') });
  for (const v of [0, 5, 10]) s.append(node('line', { x1: l, x2: W - r, y1: y(v), y2: y(v), class: 'gridl' }), node('text', { x: l - 9, y: y(v) + 4, 'text-anchor': 'end' }, v));
  const cross = node('line', { y1: t, y2: H - b, class: 'gridl', visibility: 'hidden' }), dot = node('circle', { r: 4.5, class: 'dot' }), last = pts.at(-1);
  s.append(cross, node('path', { d: pts.map((p, i) => `${i ? 'L' : 'M'}${x(p)} ${y(p.y)}`).join(''), class: 'data' }), dot, node('text', { x: x(last) + 10, y: y(last.y) + 4 }, last.y),
    node('text', { x: l, y: H - 6 }, pts[0].label), node('text', { x: W - r, y: H - 6, 'text-anchor': 'end' }, last.label));
  const at = p => { dot.setAttribute('cx', x(p)); dot.setAttribute('cy', y(p.y)); }; at(last);
  s.onpointermove = e => { const m = (e.clientX - s.getBoundingClientRect().left) * W / s.clientWidth, p = pts.reduce((q, c) => Math.abs(x(c) - m) < Math.abs(x(q) - m) ? c : q); at(p); cross.setAttribute('x1', x(p)); cross.setAttribute('x2', x(p)); cross.setAttribute('visibility', 'visible'); tip(e, p.label, [[String(p.y), 'of 10']]); };
  s.onpointerleave = () => { hide(); at(last); cross.setAttribute('visibility', 'hidden'); };
  box.replaceChildren(s);
}

/* ---------- money ---------- */
let secret = false; try { secret = localStorage.getItem('hide-money') === '1'; } catch { /* private window */ }
const MONEY = { account: 'Account', debt: 'Debt', bill: 'Bill', expected: 'Money coming in', goal: 'Savings goal' };
const EVERY = [['month', 'Every month'], ['week', 'Every week'], ['quarter', 'Every 3 months'], ['year', 'Every year']];
const FORMS = {
  account: [['amount', 'Balance', 'number', { min: '' }]],
  debt: [['amount', 'Still owed', 'number'], ['monthly', 'Paid each month', 'number'], ['date', 'Next payment', 'day'], ['focus', 'Pay this one off first', 'check']],
  bill: [['amount', 'Amount', 'number'], ['every', 'How often', EVERY], ['date', 'Next payment', 'day']],
  expected: [['amount', 'Amount', 'number'], ['date', 'Day', 'day']],
  goal: [['amount', 'Saved so far', 'number'], ['target', 'Goal', 'number', { required: true }], ['date', 'By', 'day']],
};
const editMoney = (kind, item = {}) => form(item.id ? `Edit ${MONEY[kind].toLowerCase()}` : `Add ${MONEY[kind].toLowerCase()}`, [['name', 'Name', 'text', { required: true, wide: true }], ...FORMS[kind]], { kind, ...item }, { save: x => put('money', kind === 'account' ? { ...x, updated: today() } : x), onDelete: item.id && (() => remove('money', item)) });
/** Paying the same sum each month. No interest, and the page says so. */
export const monthsLeft = d => d.amount > 0 && d.monthly > 0 ? Math.ceil(d.amount / d.monthly) : null;
const perMonth = b => b.amount * { week: 52 / 12, month: 1, quarter: 1 / 3, year: 1 / 12 }[b.every ?? 'month'];
function roll(item) { // a bill keeps coming, so an old date is moved forward
  let d = item.date; const now = today(), every = item.every ?? 'month'; if (!d) return null;
  const [y, m, dd] = d.split('-').map(Number); if (every === 'week') { while (d < now) d = addDays(d, 7); return d; }
  const step = { month: 1, quarter: 3, year: 12 }[every];
  for (let i = 1; d < now; i++) { const last = new Date(y, m + i * step, 0).getDate(); d = dayKey(new Date(y, m - 1 + i * step, Math.min(dd, last))); }
  return d;
}
const paidOff = n => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth() + n, 1).toLocaleDateString('en', { month: 'long', year: 'numeric' }); };
function drawMoney() {
  const own = D.money, live = D.live, taken = new Set(own.map(i => i.kind + i.name.toLowerCase()));
  const all = [...own, ...(live?.items ?? []).filter(i => !taken.has(i.kind + i.name.toLowerCase()))], of = k => all.filter(i => i.kind === k);
  const fmt = new Intl.NumberFormat('nb-NO', { style: 'currency', currency: live?.currency ?? 'NOK', currencyDisplay: 'narrowSymbol', maximumFractionDigits: 0 });
  const cash = n => secret ? '•••' : n == null ? 'Unknown' : fmt.format(n), sum = list => list.reduce((s, i) => s + (i.amount ?? 0), 0), unknown = list => list.filter(i => i.amount == null).length;
  const accounts = of('account'), debts = of('debt'), bills = of('bill'), goals = of('goal'), now = today();
  const focus = debts.find(d => d.focus) ?? [...debts].filter(d => d.amount > 0).sort((a, b) => a.amount - b.amount)[0];
  const missing = (list, base) => unknown(list) ? `${unknown(list)} balance${unknown(list) === 1 ? '' : 's'} unknown` : base;
  const row = (i, sub, right = cash(i.amount)) => el('li', {}, el(i.id ? 'button' : 'div', { className: 'what', ...(i.id && { type: 'button', onclick: () => editMoney(i.kind, i) }) }, i.name, el('small', { textContent: sub ?? '' })), el('span', { className: 'sum', textContent: right }));
  const block = (title, kind, rows, empty) => el('section', {}, el('header', {}, el('h3', { textContent: title }), kind && iconBtn(`Add ${MONEY[kind].toLowerCase()}`, PLUS, () => editMoney(kind))), rows.length ? el('ul', { className: 'lines' }, ...rows) : quiet(empty));
  const next = [...bills.map(b => ({ ...b, date: roll(b), out: true })), ...debts.filter(d => d.monthly && d.date).map(d => ({ ...d, date: roll(d), amount: d.monthly, out: true, sub: 'debt payment' })), ...of('expected')]
    .filter(i => i.date && i.date >= now && i.date <= addDays(now, 30)).sort(byDate);
  const tiles = [tile('In accounts', accounts.length ? cash(sum(accounts)) : '–', accounts.length ? missing(accounts, `${accounts.length} account${accounts.length === 1 ? '' : 's'}`) : 'None added yet'), tile('Owed', debts.length ? cash(sum(debts)) : '–', debts.length ? missing(debts, `${debts.length} debt${debts.length === 1 ? '' : 's'}`) : 'None added yet'), tile('Bills each month', bills.length ? cash(bills.reduce((s, b) => s + (b.amount == null ? 0 : perMonth(b)), 0)) : '–', bills.length ? missing(bills, `${bills.length} bill${bills.length === 1 ? '' : 's'}`).replace('balance', 'amount') : 'None added yet')];
  const left = focus && monthsLeft(focus), chart = el('div', { className: 'plot' }), months = live?.months ?? [];
  const hero = focus && el('section', { className: 'focus ink' }, el('div', {}, el('h3', { textContent: 'Paying off first' }), el('div', { className: 'name', textContent: focus.name }), el('div', { className: 'huge', textContent: cash(focus.amount) })),
    el('div', {}, el('div', { className: 'huge', textContent: left ? `${left} month${left === 1 ? '' : 's'}` : '–' }), quiet(left ? `left at ${cash(focus.monthly)} a month, before interest` : 'Add the balance and what you pay each month to see how long is left.'), focus.id && btn('Update', () => editMoney('debt', focus))),
    left && el('div', {}, el('div', { className: 'huge', textContent: paidOff(left) }), quiet('when it’s paid off')));
  $('money').firstElementChild.replaceChildren(
    el('div', { className: 'sheet-head' }, el('div', {}, el('h2', { textContent: 'Money' }), quiet(live?.error ?? (live ? `Refreshed ${inText(dayKey(new Date(live.savedAt)))}. Stays on this computer.` : 'Stays on this computer. Refresh reads it from where you already track it.'))),
      el('div', { className: 'pills' }, btn(secret ? 'Show amounts' : 'Hide amounts', () => { secret = !secret; try { localStorage.setItem('hide-money', secret ? '1' : '0'); } catch { /* private window */ } drawMoney(); }), btn('Refresh money', () => hooks.run('flow:refresh-money'), true))),
    el('div', { className: 'scroll' }, el('div', { className: 'tiles' }, ...tiles), hero, el('div', { className: 'two' },
      block('Debts', 'debt', [...debts].sort((a, b) => (b === focus) - (a === focus) || (a.amount ?? 1e15) - (b.amount ?? 1e15)).map(d => row(d, [d.monthly && `${cash(d.monthly)} a month`, monthsLeft(d) && !secret && `${monthsLeft(d)} months left`, d.updated && `checked ${nice(d.updated, { day: 'numeric', month: 'short' })}`].filter(Boolean).join(', '))), 'No debts added.'),
      block('Next 30 days', 'expected', next.map(i => row(i, [when(i.date), i.sub].filter(Boolean).join(', '), i.amount == null ? 'Unknown' : secret ? '•••' : (i.out ? '−' : '+') + fmt.format(i.amount))), 'Bills and money coming in show up here once they have a date.'),
      months.length ? el('section', {}, el('header', {}, el('h3', { textContent: 'In and out' }), el('div', { className: 'row' }, el('span', { className: 'key' }, el('i', { className: 'sq some' }), 'In'), el('span', { className: 'key' }, el('i', { className: 'sq match' }), 'Out'))), chart) : null,
      block('Goals', 'goal', goals.map(g => { const p = g.target ? Math.min(1, (g.amount ?? 0) / g.target) : 0, li = row(g, g.date ? `by ${nice(g.date, { day: 'numeric', month: 'short', year: 'numeric' })}` : '', secret ? `${Math.round(p * 100)}%` : `${fmt.format(g.amount ?? 0)} of ${fmt.format(g.target ?? 0)}`); li.className = 'goal'; li.append(el('div', { className: 'meter' }, el('i', { style: `width:${p * 100}%` }))); return li; }), 'Save towards something: a deposit, a trip, a buffer.'),
      block('Accounts', 'account', accounts.map(a => row(a, a.updated && `checked ${nice(a.updated, { day: 'numeric', month: 'short' })}`)), 'No accounts added.'),
      block('Bills and subscriptions', 'bill', [...bills].sort((a, b) => (b.amount == null ? 0 : perMonth(b)) - (a.amount == null ? 0 : perMonth(a))).map(b => row(b, [EVERY.find(e => e[0] === (b.every ?? 'month'))[1], b.date && `next ${nice(roll(b), { day: 'numeric', month: 'short' })}`].filter(Boolean).join(', '))), 'No bills added.'))));
  if (months.length) bars(chart, months, v => secret ? '•••' : fmt.format(v));
}
function bars(box, months, fmt) {
  const W = Math.max(260, box.clientWidth), H = 190, l = secret ? 8 : 46, b = 24, t = 10, top = Math.max(...months.flatMap(m => [m.in, m.out]), 1);
  const p = 10 ** Math.floor(Math.log10(top)), step = [1, 2, 5, 10].map(k => k * p / 2).find(k => top / k <= 4), max = Math.ceil(top / step) * step;
  const y = v => t + (1 - v / max) * (H - t - b), slot = (W - l) / months.length, w = Math.min(22, slot * .34);
  const s = node('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-label': secret ? 'Amounts are hidden' : months.map(m => `${m.month}: in ${fmt(m.in)}, out ${fmt(m.out)}`).join('; ') });
  const short = new Intl.NumberFormat('en', { notation: 'compact' });
  for (let v = 0; v <= max; v += step) s.append(node('line', { x1: l, x2: W, y1: y(v), y2: y(v), class: 'gridl' }), ...(secret ? [] : [node('text', { x: l - 8, y: y(v) + 4, 'text-anchor': 'end' }, short.format(v))]));
  const bar = (x, v, cls) => { const h = Math.max(1, y(0) - y(v)), r = Math.min(4, h); return node('path', { class: cls, d: `M${x} ${y(0)}V${y(0) - h + r}q0 ${-r} ${r} ${-r}h${w - 2 * r}q${r} 0 ${r} ${r}V${y(0)}z` }); };
  months.forEach((m, i) => {
    const c = l + slot * (i + .5), name = dayOf(m.month + '-01').toLocaleDateString('en', { month: 'short' }), g = node('g', {});
    g.append(node('rect', { x: l + slot * i, y: 0, width: slot, height: H, fill: 'transparent' }), bar(c - w - 1, m.in, 'b-in'), bar(c + 1, m.out, 'b-out'), node('text', { x: c, y: H - 6, 'text-anchor': 'middle' }, name));
    g.onpointermove = e => tip(e, dayOf(m.month + '-01').toLocaleDateString('en', { month: 'long', year: 'numeric' }), [[fmt(m.in), 'in'], [fmt(m.out), 'out']]); g.onpointerleave = hide;
    s.append(g);
  });
  box.replaceChildren(s);
}
let resized; addEventListener('resize', () => { clearTimeout(resized); resized = setTimeout(() => { if (['log', 'money'].includes(document.body.dataset.view)) draw(); }, 150); });
