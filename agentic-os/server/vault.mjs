import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

const SKIP = new Set(['node_modules', '__pycache__']);

/** Parse the few frontmatter shapes we use: `key: value`, `[a, b]` and `- item` lists. */
export function frontmatter(text) {
  const m = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
  if (!m) return { data: {}, body: text };
  const data = {};
  let key = null;
  for (const line of m[1].split(/\r?\n/)) {
    const item = /^\s*-\s+(.*)$/.exec(line);
    if (item && key) { data[key] = [].concat(data[key] || [], unquote(item[1])); continue; }
    const pair = /^([\w-]+):\s*(.*)$/.exec(line);
    if (!pair) continue;
    key = pair[1];
    const v = pair[2].trim();
    data[key] = /^\[.*\]$/.test(v) ? v.slice(1, -1).split(',').map(s => unquote(s.trim())).filter(Boolean) : unquote(v);
  }
  return { data, body: text.slice(m[0].length) };
}
const unquote = s => s.trim().replace(/^(['"])(.*)\1$/, '$2');

export function extractLinks(body) {
  const clean = body.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '');
  const out = [];
  for (const m of clean.matchAll(/\[\[([^\]|#^]+)[^\]]*\]\]/g)) out.push(m[1].replace(/\\$/, '').trim());
  for (const m of clean.matchAll(/\]\((?!\w+:)([^)\s#]+\.md)[^)]*\)/g)) {
    try { out.push(decodeURIComponent(m[1])); } catch { out.push(m[1]); }
  }
  return [...new Set(out)];
}

export class Vault {
  constructor(root, { platform = process.platform } = {}) {
    this.root = path.resolve(root);
    this.platform = platform;
    this.cache = new Map();
    this.notes = [];
    this.links = [];
    this.listeners = new Set();
  }

  /** On macOS an iCloud-offloaded file has a size but no blocks. Reading it would force a download. */
  isOffloaded(stat) { return this.platform === 'darwin' && stat.size > 0 && stat.blocks === 0; }

  async scan() {
    const found = [];
    const walk = async dir => {
      const entries = await fsp.readdir(path.join(this.root, dir), { withFileTypes: true }).catch(e => {
        if (!dir) throw e;
        return [];
      });
      const stats = [];
      for (const e of entries) {
        const rel = dir ? `${dir}/${e.name}` : e.name;
        const stub = /^\.(.+\.md)\.icloud$/.exec(e.name);
        if (stub) { found.push({ path: dir ? `${dir}/${stub[1]}` : stub[1], size: 0, mtime: 0, offloaded: true }); continue; }
        if (e.name.startsWith('.') || SKIP.has(e.name)) continue;
        if (e.isDirectory()) await walk(rel);
        else if (e.isFile() && /\.md$/i.test(e.name)) stats.push(rel);
      }
      await Promise.all(stats.map(async rel => {
        const s = await fsp.stat(path.join(this.root, rel)).catch(() => null);
        if (s) found.push({ path: rel, size: s.size, mtime: Math.round(s.mtimeMs), offloaded: this.isOffloaded(s) });
      }));
    };
    await walk('');

    const next = new Map();
    for (let i = 0; i < found.length; i += 64) {
      await Promise.all(found.slice(i, i + 64).map(async f => {
        const old = this.cache.get(f.path);
        if (old && old.mtime === f.mtime && old.size === f.size && old.offloaded === f.offloaded) { next.set(f.path, old); return; }
        const base = path.posix.basename(f.path).replace(/\.md$/i, '');
        // An offloaded note keeps the links we read before it was offloaded.
        const note = { ...f, base, title: old?.title ?? base, targets: old?.targets ?? [] };
        if (!f.offloaded) {
          const text = await fsp.readFile(path.join(this.root, f.path), 'utf8').catch(() => '');
          const { data, body } = frontmatter(text);
          note.title = (typeof data.title === 'string' && data.title) || base;
          note.targets = extractLinks(body);
        }
        next.set(f.path, note);
      }));
    }
    this.cache = next;
    this.build();
    return this;
  }

  build() {
    this.notes = [...this.cache.values()].sort((a, b) => a.path < b.path ? -1 : 1)
      .map((n, id) => ({ ...n, id, degree: 0 }));
    this.byPath = new Map(this.notes.map(n => [n.path.toLowerCase(), n]));
    this.byBase = new Map();
    for (const n of this.notes) {
      const k = n.base.toLowerCase();
      this.byBase.set(k, [...(this.byBase.get(k) ?? []), n]);
    }
    const seen = new Set();
    this.links = [];
    for (const n of this.notes) for (const t of n.targets) {
      const to = this.resolve(t, n.path);
      if (!to || to === n) continue;
      const key = n.id < to.id ? `${n.id}-${to.id}` : `${to.id}-${n.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      this.links.push([n.id, to.id]);
      n.degree++; to.degree++;
    }
    assignGroups(this.notes, this.links);
  }

  /** Obsidian's order: exact path, relative path, then nearest note with that name. */
  resolve(target, from = '') {
    const t = target.toLowerCase().replace(/\.md$/, '').replace(/^\//, '');
    const dir = path.posix.dirname(from.toLowerCase());
    const direct = this.byPath.get(t + '.md') ?? this.byPath.get(path.posix.normalize(path.posix.join(dir, t + '.md')));
    if (direct) return direct;
    const same = (this.byBase.get(path.posix.basename(t)) ?? [])
      .filter(n => !t.includes('/') || n.path.toLowerCase().endsWith('/' + t + '.md'));
    return same.find(n => path.posix.dirname(n.path.toLowerCase()) === dir)
      ?? same.sort((a, b) => a.path.length - b.path.length)[0];
  }

  graph() {
    return {
      name: path.basename(this.root),
      notes: this.notes.map(({ id, path, title, mtime, degree, group, offloaded }) => ({ id, path, title, mtime, degree, group, offloaded })),
      links: this.links,
    };
  }

  find(notePath) { return this.byPath?.get(String(notePath).toLowerCase()); }

  async read(notePath) {
    const note = this.find(notePath); // only indexed notes can be read, so no path can escape the vault
    if (!note) throw Object.assign(new Error('That note is not in the vault.'), { status: 404 });
    const near = new Map();
    for (const [a, b] of this.links) {
      if (a === note.id) near.set(b, this.notes[b]);
      if (b === note.id) near.set(a, this.notes[a]);
    }
    const linked = [...near.values()].sort((a, b) => b.degree - a.degree).slice(0, 40).map(n => ({ path: n.path, title: n.title }));
    const meta = { path: note.path, title: note.title, mtime: note.mtime, offloaded: note.offloaded, linked };
    if (note.offloaded) return { ...meta, body: '' };
    const text = await fsp.readFile(path.join(this.root, note.path), 'utf8');
    return { ...meta, body: frontmatter(text).body };
  }

  hotNote(configured) {
    if (configured) return this.find(configured);
    return this.find('wiki/hot.md') ?? this.byBase?.get('hot')?.[0];
  }

  async hot(configured) {
    const note = this.hotNote(configured);
    if (!note || note.offloaded) return { path: note?.path ?? null, offloaded: !!note?.offloaded, focus: [], needs: [], decisions: '' };
    const parsed = parseHot(await fsp.readFile(path.join(this.root, note.path), 'utf8'));
    const attach = item => {
      const hits = item.refs.map(r => this.resolve(r, note.path)).filter(Boolean);
      return { ...item, refs: undefined, notes: [...new Set(hits)].map(n => n.path) };
    };
    return { path: note.path, offloaded: false, focus: parsed.focus.map(attach), needs: parsed.needs.map(attach), decisions: parsed.decisions };
  }

  /** The app's only write into the vault: one new file in the inbox. Never overwrites. */
  async drop(folder, { title, type, body }) {
    const dir = path.resolve(this.root, folder);
    if (dir !== this.root && !dir.startsWith(this.root + path.sep)) throw new Error('The inbox folder must be inside the vault.');
    await fsp.mkdir(dir, { recursive: true });
    const now = new Date();
    const stamp = `${localDay(now)}-${now.toTimeString().slice(0, 8).replaceAll(':', '')}`;
    const slug = title.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 48) || 'note';
    const text = `---\ntitle: ${JSON.stringify(title)}\ntype: ${type}\nauthor: Agentic OS\ncreated: ${now.toISOString()}\nstatus: new\n---\n\n${body.trim()}\n`;
    for (let i = 0; ; i++) {
      const file = path.join(dir, `${stamp}-${slug}${i ? `-${i}` : ''}.md`);
      try { await fsp.writeFile(file, text, { flag: 'wx' }); return path.relative(this.root, file).split(path.sep).join('/'); }
      catch (e) { if (e.code !== 'EEXIST') throw e; }
    }
  }

  watch(onChange) {
    const again = () => { clearTimeout(this.timer); this.timer = setTimeout(() => this.scan().then(onChange, e => console.error('Vault rescan failed:', e.message)), 800); };
    try {
      this.watcher = fs.watch(this.root, { recursive: true }, (_e, file) => {
        if (!file || (/\.md$/i.test(file) && !/(^|[\\/])\./.test(file))) again();
      });
      this.watcher.on('error', e => console.error('Vault watch stopped:', e.message));
    } catch (e) { console.error('Live vault updates are off:', e.message); }
  }
  close() { clearTimeout(this.timer); this.watcher?.close(); }
}

export const localDay = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Folder groups. A folder holding most of the vault is split by subfolder, or by link cluster when it is flat. */
export function assignGroups(notes, links) {
  const parts = notes.map(n => n.path.split('/').slice(0, -1));
  notes.forEach((n, i) => { n.group = parts[i][0] ?? 'root'; });
  const sizes = Map.groupBy(notes, n => n.group);
  for (const members of sizes.values()) {
    if (members.length < 60 || members.length < notes.length * 0.4) continue;
    const subs = new Set(members.map(n => parts[n.id][1]).filter(Boolean));
    const inSub = members.filter(n => parts[n.id][1]).length;
    if (subs.size >= 3 && inSub > members.length / 2) {
      for (const n of members) if (parts[n.id][1]) n.group = parts[n.id][1];
    } else clusterByLinks(members, links);
  }
  // Keep the picture readable: only the 14 largest groups keep a name of their own.
  const ranked = [...Map.groupBy(notes, n => n.group)].sort((a, b) => b[1].length - a[1].length);
  for (const [, members] of ranked.slice(14)) for (const n of members) n.group = 'other';
}

function clusterByLinks(members, links) {
  const inside = new Map(members.map(n => [n.id, n]));
  const near = new Map(members.map(n => [n.id, []]));
  for (const [a, b] of links) if (inside.has(a) && inside.has(b)) { near.get(a).push(b); near.get(b).push(a); }
  const hubs = [...members].sort((a, b) => b.degree - a.degree)
    .filter(n => n.degree > 3 && !/^(_?index|hot|log|readme|_master-index)$/i.test(n.base)).slice(0, 12);
  const label = new Map(hubs.map(h => [h.id, h.id]));
  let frontier = hubs.map(h => h.id);
  while (frontier.length) {
    const next = [];
    for (const id of frontier) for (const o of near.get(id)) if (!label.has(o)) { label.set(o, label.get(id)); next.push(o); }
    frontier = next;
  }
  for (const n of members) if (label.has(n.id)) n.group = inside.get(label.get(n.id)).title;
}

/** Reads the "hot cache" note: Current focus, Recent decisions and the numbered "Needs …" list. */
export function parseHot(text) {
  const { body } = frontmatter(text);
  const sections = {};
  let cur = null;
  for (const line of body.split(/\r?\n/)) {
    const h = /^#{1,3}\s+(.*)$/.exec(line);
    if (h) { cur = h[1].trim().toLowerCase(); sections[cur] = []; } else if (cur) sections[cur].push(line);
  }
  const section = re => sections[Object.keys(sections).find(k => re.test(k))] ?? [];
  const items = lines => lines.map(l => /^\s*(?:[-*]|\d+[.)])\s+(?:\[[ x]\]\s+)?(.*\S)/.exec(l)?.[1]).filter(Boolean);
  const refs = s => {
    const wiki = [...s.matchAll(/\[\[([^\]|#]+)[^\]]*\]\]/g)].map(m => m[1].trim());
    const paren = [...s.matchAll(/\(([\w, -]+)\)/g)].flatMap(m => m[1].split(',')).map(x => x.trim()).filter(x => /^[\w-]+$/.test(x));
    return [...new Set([...wiki, ...paren])];
  };
  const plain = s => s
    .replace(/\s*\((?:\s*(?:see\s+)?\[\[[^\]]+\]\]\s*,?)+\)/g, '')
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2').replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/[*`]|<\/?b>/g, '').replace(/\\([$~])/g, '$1').trim();
  return {
    focus: items(section(/focus/)).map(raw => {
      const m = /^\*\*(.+?):?\*\*:?\s*(.*)$/.exec(raw) ?? /^([^:]{2,30}):\s+(.*)$/.exec(raw);
      return { label: plain(m ? m[1] : raw).replace(/:$/, '').slice(0, 40), text: plain(m ? m[2] : raw), refs: refs(raw) };
    }),
    needs: items(section(/^needs\b/)).map(raw => ({ text: plain(raw), refs: refs(raw) })),
    decisions: plain(section(/decisions/).join(' ').trim()),
  };
}
