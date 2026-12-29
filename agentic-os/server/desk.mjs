import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { localDay } from './vault.mjs';

/** To-dos, content plan, body log and money. Kept in data/desk.json, on this computer only. */
const text = (max, required) => v => typeof v === 'string' && v.length <= max && (!required || !!v.trim());
const number = (min, max) => v => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
const oneOf = (...list) => v => list.includes(v);
const flag = v => typeof v === 'boolean';
export const isDay = v => typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) && new Date(v + 'T00:00Z').toJSON()?.slice(0, 10) === v;
const time = v => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

const FIELDS = {
  tasks: { need: ['title'], title: text(300, true), date: isDay, time, done: flag, doneAt: text(40), repeat: oneOf('day', 'week', 'month') },
  posts: { need: ['title', 'stage'], title: text(300, true), date: isDay, time, stage: oneOf('idea', 'making', 'ready', 'scheduled', 'posted'), where: text(120) },
  log: {
    need: ['kind', 'date'], kind: oneOf('rehab', 'training', 'match'), date: isDay, minutes: number(0, 1000), pain: number(0, 10), effort: number(1, 10),
    opponent: text(120), result: text(40), goals: number(0, 50), assists: number(0, 50), rating: number(1, 10), note: text(5000),
  },
  money: {
    need: ['kind', 'name'], kind: oneOf('account', 'debt', 'bill', 'expected', 'goal'), name: text(120, true), amount: number(-1e10, 1e10), date: isDay,
    every: oneOf('week', 'month', 'quarter', 'year'), monthly: number(0, 1e10), target: number(0, 1e10), focus: flag, updated: isDay,
  },
};
const bad = message => Object.assign(new Error(message), { status: 400 });

export function clean(type, item) {
  const rules = FIELDS[type];
  if (!Object.hasOwn(FIELDS, type) || !item || typeof item !== 'object') throw bad('Unknown list.');
  const out = {};
  for (const [key, ok] of Object.entries(rules)) {
    if (key === 'need' || item[key] === undefined || item[key] === null || item[key] === '') continue;
    if (!ok(item[key])) throw bad(`"${key}" isn’t valid.`);
    out[key] = item[key];
  }
  for (const key of rules.need) if (out[key] === undefined) throw bad(`Fill in the ${key}.`);
  return out;
}

export function nextDate(day, every) {
  const [y, m, d] = day.split('-').map(Number);
  if (every === 'day' || every === 'week') return localDay(new Date(y, m - 1, d + (every === 'day' ? 1 : 7)));
  const months = { month: 1, quarter: 3, year: 12 }[every];
  const last = new Date(y, m - 1 + months + 1, 0).getDate(); // 31 January + 1 month is the last day of February
  return localDay(new Date(y, m - 1 + months, Math.min(d, last)));
}

export function createDesk(dataDir) {
  const file = path.join(dataDir, 'desk.json');
  let data = { tasks: [], posts: [], log: [], money: [], reviews: {} };
  if (fs.existsSync(file)) {
    try { data = { ...data, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; }
    catch (e) { throw new Error(`${file} is not valid JSON (${e.message}). Fix it or move it away, then start again.`); }
  }
  const save = () => { fs.writeFileSync(file + '.tmp', JSON.stringify(data, null, 1)); fs.renameSync(file + '.tmp', file); };
  return {
    get data() { return data; },
    put(type, item) {
      const next = clean(type, item), list = data[type];
      const at = list.findIndex(x => x.id === item.id);
      const id = typeof item.id === 'string' && /^[\w-]{8,40}$/.test(item.id) ? item.id : crypto.randomUUID();
      if (type === 'tasks' && next.done && next.repeat) { // a repeating to-do moves on instead of closing
        const today = localDay(new Date());
        let date = next.date ?? today;
        do date = nextDate(date, next.repeat); while (date <= today);
        Object.assign(next, { date, done: false });
      }
      if (type === 'tasks') { if (next.done) next.doneAt ??= new Date().toISOString(); else delete next.doneAt; }
      if (type === 'money' && next.focus) for (const x of list) delete x.focus;
      const saved = { id, ...next };
      if (at < 0) list.push(saved); else list[at] = saved;
      save();
      return { item: saved, created: at < 0 };
    },
    remove(type, id) {
      if (!Object.hasOwn(FIELDS, type)) throw bad('Unknown list.');
      const gone = data[type].find(x => x.id === id);
      data[type] = data[type].filter(x => x !== gone); save();
      return gone ?? null;
    },
    review(id, value) { if (value) data.reviews[id] = value; else delete data.reviews[id]; save(); },
  };
}

/** What "Refresh money" wrote. Claude wrote it, so every row is checked and bad rows are left out. */
export async function readMoney(file) {
  try {
    const { mtimeMs } = await fsp.stat(file);
    const raw = JSON.parse(await fsp.readFile(file, 'utf8'));
    const items = (Array.isArray(raw.items) ? raw.items : []).flatMap(i => { try { return [clean('money', i)]; } catch { return []; } });
    const months = (Array.isArray(raw.months) ? raw.months : [])
      .filter(m => /^\d{4}-(0[1-9]|1[0-2])$/.test(m?.month) && Number.isFinite(m.in) && Number.isFinite(m.out) && m.in >= 0 && m.out >= 0)
      .map(m => ({ month: m.month, in: m.in, out: m.out })).sort((a, b) => a.month < b.month ? -1 : 1).slice(-12);
    return { items, months, currency: /^[A-Z]{3}$/.test(raw.currency) ? raw.currency : null, savedAt: mtimeMs };
  } catch (e) {
    return e.code === 'ENOENT' ? null : { items: [], months: [], currency: null, error: 'The last refresh wrote a file I can’t read. Run Refresh money again.' };
  }
}

const DAYS = ['sunday|søndag', 'monday|mandag', 'tuesday|tirsdag', 'wednesday|onsdag', 'thursday|torsdag', 'friday|fredag', 'saturday|lørdag'];

/** "call Kari tomorrow at 14:00" -> title, date and time. Only looks at the end of the text. */
export function parseWhen(raw, now = new Date()) {
  let title = raw.trim(), date, clock;
  const day = add => localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() + add));
  const eat = re => { const m = re.exec(title); if (!m || !title.slice(0, m.index).trim()) return null; title = title.slice(0, m.index).trim().replace(/[,;]$/, ''); return m; };
  for (let i = 0; i < 2; i++) {
    let m;
    if (!clock && (m = eat(/\s(?:(?:at|kl\.?|klokka)\s+(\d{1,2})(?:[:.](\d\d))?|(\d{1,2}):(\d\d))\s*(am|pm)?$/i))) {
      let h = Number(m[1] ?? m[3]); if (/pm/i.test(m[5]) && h < 12) h += 12; if (/am/i.test(m[5]) && h === 12) h = 0;
      const t = `${String(h).padStart(2, '0')}:${m[2] ?? m[4] ?? '00'}`;
      if (time(t)) clock = t; else title += m[0];
    }
    if (date) continue;
    if (eat(/\s(?:today|i dag|tonight|i kveld)$/i)) date = day(0);
    else if (eat(/\s(?:tomorrow|i morgen)$/i)) date = day(1);
    else if ((m = eat(/\s(?:on |den )?(\d{4}-\d\d-\d\d)$/i))) { if (isDay(m[1])) date = m[1]; else title += m[0]; }
    else for (const [n, names] of DAYS.entries()) if (eat(new RegExp(`\\s(?:(?:on|next|by|på|til|neste) )?(?:${names})$`, 'i'))) { date = day((n - now.getDay() + 7) % 7 || 7); break; }
  }
  if (clock && !date) date = day(0);
  return { title, ...(date && { date }), ...(clock && { time: clock }) };
}

/** Finished videos in one folder, newest version first. Files in iCloud are listed but never opened. */
export class Videos {
  files = new Map();
  constructor(platform = process.platform) { this.platform = platform; }
  async scan(root) {
    const found = [];
    const walk = async (dir, depth) => {
      const entries = await fsp.readdir(dir, { withFileTypes: true }).catch(e => { if (depth) return []; throw Object.assign(new Error(e.code === 'ENOENT' ? `The video folder "${root}" doesn't exist.` : `I can't open the video folder (${e.code}).`), { status: 409 }); });
      for (const e of entries) {
        const stub = /^\.(.+\.(?:mp4|m4v|mov|webm))\.icloud$/i.exec(e.name);
        if (!stub && (e.name.startsWith('.') || e.name === 'node_modules')) continue;
        const full = path.join(dir, e.name);
        if (e.isDirectory()) { if (depth < 6) await walk(full, depth + 1); }
        else if (e.isFile() && (stub || /\.(mp4|m4v|mov|webm)$/i.test(e.name))) {
          const s = await fsp.stat(full).catch(() => null);
          if (s) found.push({ full, name: stub?.[1] ?? e.name, dir: path.relative(root, dir), size: stub ? 0 : s.size, mtime: Math.round(s.mtimeMs), offloaded: !!stub || (this.platform === 'darwin' && s.size > 0 && s.blocks === 0) });
        }
      }
    };
    await walk(root, 0);
    this.files = new Map(found.map(f => {
      const stem = f.name.replace(/\.\w+$/, ''), v = /^(.*?)[\s._-]+v(\d+)\b(.*)$/i.exec(stem);
      const title = (v ? v[1] : stem).replace(/[_-]+/g, ' ').trim() || stem;
      // The time is part of the id, so a new render under the same name asks for a new verdict.
      return [crypto.createHash('sha1').update(`${path.relative(root, f.full)}|${f.mtime}`).digest('hex').slice(0, 16), { ...f, title, version: v ? Number(v[2]) : null }];
    }));
    const groups = Map.groupBy([...this.files].map(([id, { full, ...f }]) => ({ id, ...f })), f => f.title.toLowerCase());
    return [...groups.values()].map(g => g.sort((a, b) => (b.version ?? 0) - (a.version ?? 0) || b.mtime - a.mtime))
      .map(versions => ({ title: versions[0].title, versions })).sort((a, b) => b.versions[0].mtime - a.versions[0].mtime);
  }
}
