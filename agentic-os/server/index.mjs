import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { parseArgs } from 'node:util';
import { WebSocketServer } from 'ws';
import { APP_DIR, createStore, knownVaults } from './config.mjs';
import { Vault } from './vault.mjs';
import { route } from './router.mjs';
import { createDesk, parseWhen, readMoney, Videos } from './desk.mjs';
import { ask, findBinary, followSessions, listSkills, Terminals, weekUsage } from './agent.mjs';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm' };
const LIBS = ['three/build/', '@fontsource-variable/', '@xterm/', 'marked/lib/', 'dompurify/dist/'];
const CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' blob: https://cdn.jsdelivr.net; worker-src 'self' blob:; connect-src 'self' blob: data: https://cdn.jsdelivr.net https://huggingface.co https://*.huggingface.co https://*.hf.co; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
const fail = (status, message) => Object.assign(new Error(message), { status });
const hash = s => crypto.createHash('sha1').update(s).digest('hex').slice(0, 12);

/** One log entry as a short vault note. */
function logNote(e) {
  const kind = { rehab: 'Rehab', training: 'Training', match: 'Match' }[e.kind];
  const facts = [['Date', e.date], ['Minutes', e.minutes], ['Pain, 0 to 10', e.pain], ['Effort, 1 to 10', e.effort], ['Opponent', e.opponent], ['Result', e.result], ['Goals', e.goals], ['Assists', e.assists], ['Own rating, 1 to 10', e.rating]];
  return { title: `${kind} ${e.date}${e.opponent ? `: ${e.opponent}` : ''}`, type: 'log', body: `${facts.filter(f => f[1] !== undefined).map(([k, v]) => `- ${k}: ${v}`).join('\n')}\n\n${e.note ?? ''}` };
}

function sendVideo(req, res, v) {
  if (v.offloaded) throw fail(409, 'This video is in iCloud and not on this computer.');
  const { size } = fs.statSync(v.full, { throwIfNoEntry: false }) ?? {};
  if (size === undefined) throw fail(404, 'That video has moved. Reload the list.');
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
  let from = 0, to = size - 1;
  if (m && (m[1] || m[2])) {
    if (m[1]) { from = Number(m[1]); if (m[2]) to = Math.min(to, Number(m[2])); } else from = Math.max(0, size - Number(m[2]));
    if (from > to) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); return res.end(); }
  }
  res.writeHead(m ? 206 : 200, { 'Content-Type': TYPES[path.extname(v.name).toLowerCase()], 'Accept-Ranges': 'bytes', 'Content-Length': Math.max(0, to - from + 1), 'Cache-Control': 'no-store', ...(m && { 'Content-Range': `bytes ${from}-${to}/${size}` }) });
  if (!size) return res.end();
  const stream = fs.createReadStream(v.full, { start: from, end: to });
  stream.on('error', () => res.destroy()); res.on('close', () => stream.destroy());
  stream.pipe(res);
}

export async function start({ port = 3217, vault: vaultArg, dataDir = path.join(APP_DIR, 'data') } = {}) {
  const store = createStore(dataDir, vaultArg ? { vault: path.resolve(vaultArg) } : {});
  const desk = createDesk(dataDir), videos = new Videos();
  const terminals = new Terminals();
  const streams = new Set();
  const emit = (type, data) => { const msg = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`; for (const s of streams) s.write(msg); };
  let vault = null, vaultError = null, skills = [], usage = null, running = null;

  async function loadVault() {
    vault?.close(); vault = null; vaultError = null;
    const configured = store.config.vault;
    const root = configured || knownVaults().sort((a, b) => Number(fs.existsSync(path.join(b, 'wiki/hot.md'))) - Number(fs.existsSync(path.join(a, 'wiki/hot.md'))))[0];
    if (!root) { vaultError = 'No Obsidian vault found yet. Choose the folder in Settings.'; }
    else try {
      const v = await new Vault(root).scan();
      v.watch(() => emit('vault', {}));
      vault = v;
    } catch (e) { vaultError = e.code === 'ENOENT' ? `The vault folder "${root}" doesn't exist.` : e.message; }
    skills = await listSkills(APP_DIR, vault?.root);
  }
  await loadVault();
  const needVault = () => { if (!vault) throw fail(409, vaultError); return vault; };
  const stopFollowing = followSessions(() => vault?.root, file => emit('touch', { path: file }));

  function launch({ provider, prompt, title, addDir }) {
    const id = terminals.open({
      provider, title, cwd: needVault().root,
      prompt: prompt?.replaceAll('{{LIVE_FILE}}', store.liveFile).replaceAll('{{MONEY_FILE}}', store.moneyFile).replaceAll('{{INBOX}}', store.config.inboxFolder),
      addDir: addDir ?? (/\{\{(LIVE|MONEY)_FILE\}\}/.test(prompt) ? store.dataDir : undefined),
      onExit: () => emit('terminals', terminals.list()),
    });
    emit('terminals', terminals.list());
    return id;
  }
  function runSkill(id) {
    const skill = skills.find(s => s.id === id);
    if (!skill) throw fail(404, 'That skill no longer exists.');
    return launch({ provider: store.config.provider, prompt: skill.prompt, title: skill.title });
  }
  async function needsList() {
    const hot = await needVault().hot(store.config.hotNote);
    return { ...hot, needs: hot.needs.map(n => ({ ...n, id: hash(n.text) })).filter(n => !store.state.answered[n.id]) };
  }

  const videoRoot = () => store.config.videoFolder.replace(/^~(?=\/|$)/, os.homedir());
  async function deskState() {
    return { ...desk.data, live: await readMoney(store.moneyFile), publishSkill: publishSkill()?.title ?? null };
  }
  const publishSkill = () => skills.find(s => s.source !== 'Workflow' && /publish/i.test(s.name));
  const videoAt = id => { const v = videos.files.get(id); if (!v) throw fail(404, 'That video has moved or changed. Reload the list.'); return v; };
  const versionName = v => v.version ? `${v.title} v${v.version}` : v.title;

  const api = {
    'GET /api/desk': deskState,
    'POST /api/desk': async ({ type, item, quick, undo }) => {
      if (quick !== undefined) { if (typeof quick !== 'string' || !quick.trim()) throw fail(400, 'Write what to do first.'); item = { ...item, ...parseWhen(quick) }; }
      const { item: saved, created } = desk.put(type, item);
      let file = null, warning = null;
      if (type === 'log' && created && !undo && store.config.logToVault && vault) {
        try { file = await vault.drop(store.config.inboxFolder, logNote(saved)); } catch (e) { warning = `Saved here, but not in the vault: ${e.message}`; }
      }
      return { item: saved, file, warning };
    },
    'POST /api/desk/delete': ({ type, id }) => ({ item: desk.remove(type, id) }),
    'GET /api/videos': async () => {
      if (!store.config.videoFolder) return { folder: null, groups: [] };
      const groups = await videos.scan(videoRoot());
      return { folder: videoRoot(), groups: groups.map(g => ({ ...g, versions: g.versions.map(v => ({ ...v, review: desk.data.reviews[v.id] ?? null })) })) };
    },
    'POST /api/review': async ({ id, verdict, comment = '' }) => {
      if (![null, 'publish', 'change', 'drop'].includes(verdict) || typeof comment !== 'string' || comment.length > 20_000) throw fail(400, 'Unknown verdict.');
      const v = videoAt(id);
      if (verdict === null) { desk.review(id, null); return { file: null }; }
      if (verdict === 'change' && !comment.trim()) throw fail(400, 'Write what to change first.');
      const label = { publish: 'Publish', change: 'Change', drop: 'Drop' }[verdict];
      const file = await needVault().drop(store.config.inboxFolder, { title: `${label}: ${versionName(v)}`, type: 'verdict', body: `Verdict on the video **${versionName(v)}** (\`${v.name}\`): **${label.toLowerCase()}**.\n\n${comment.trim()}` });
      desk.review(id, { verdict, comment: comment.trim(), at: new Date().toISOString() });
      return { file };
    },
    // Starting the job is its own click, after the verdict. Claude Code still asks before each step.
    'POST /api/review/job': ({ id }) => {
      const v = videoAt(id), r = desk.data.reviews[id], skill = publishSkill();
      if (!r || r.verdict === 'drop') throw fail(400, 'Choose Publish or Change first.');
      const prompt = r.verdict === 'publish'
        ? `${skill ? skill.prompt + ' ' : ''}Publish this finished video: ${v.full}\n${r.comment ? `My notes: ${r.comment}\n` : ''}Show me the caption, the accounts and the time, and wait for my yes before anything goes live.`
        : `Make these changes to the video ${v.full}. Save the result as a new version next to it and keep this one.\n\nMy notes, with times in the video:\n${r.comment}`;
      return { terminal: launch({ provider: store.config.provider, prompt, title: `${r.verdict === 'publish' ? 'Publish' : 'Change'} ${versionName(v)}`.slice(0, 40), addDir: path.dirname(v.full) }) };
    },
    'GET /api/state': async () => {
      let live = null, liveError = null;
      try { const s = await fsp.stat(store.liveFile); live = { ...JSON.parse(await fsp.readFile(store.liveFile, 'utf8')), savedAt: s.mtimeMs }; }
      catch (e) { if (e.code !== 'ENOENT') liveError = 'The last refresh wrote a file I can’t read. Run Refresh again.'; }
      return {
        config: store.config, vaultError, vaultRoot: vault?.root ?? null, knownVaults: knownVaults(),
        hot: vault ? await needsList() : null, live, liveError,
        skills: skills.map(({ prompt, ...s }) => s), terminals: terminals.list(),
        installed: { claude: !!findBinary('claude'), codex: !!findBinary('codex') },
        wallpaper: fs.existsSync(path.join(store.dataDir, 'wallpaper.jpg')),
      };
    },
    'GET /api/graph': () => needVault().graph(),
    'GET /api/note': (_b, q) => needVault().read(q.get('path') ?? ''),
    'GET /api/usage': async () => { if (!usage || Date.now() - usage.at > 600_000) usage = { ...(await weekUsage()), at: Date.now() }; return usage; },
    'POST /api/config': async body => {
      const before = store.config.vault;
      try { store.update(body); } catch (e) { throw fail(400, e.message); }
      if (store.config.vault !== before) { await loadVault(); emit('vault', {}); }
      return { ok: true };
    },
    'POST /api/answer': async ({ id, verdict, comment = '' }) => {
      if (!['done', 'drop', 'reply'].includes(verdict) || typeof comment !== 'string') throw fail(400, 'Unknown answer.');
      const item = (await needsList()).needs.find(n => n.id === id);
      if (!item) throw fail(404, 'That item is no longer on the list.');
      const label = { done: 'Done', drop: 'Drop', reply: 'Reply' }[verdict];
      const file = await vault.drop(store.config.inboxFolder, {
        title: `${label}: ${item.text.slice(0, 80)}`, type: 'status-change',
        body: `Answer to an open item in "Needs" (${vault.hotNote(store.config.hotNote)?.path}):\n\n> ${item.text}\n\n**${label}.** ${comment}\n${item.notes.map(n => `\n- [[${n.replace(/\.md$/, '')}]]`).join('')}`,
      });
      store.state.answered[id] = { verdict, file, at: new Date().toISOString() };
      store.saveState();
      return { file };
    },
    'POST /api/save': async ({ text, title }) => {
      if (typeof text !== 'string' || !text.trim() || text.length > 100_000) throw fail(400, 'There is nothing to save.');
      return { file: await needVault().drop(store.config.inboxFolder, { title: (typeof title === 'string' && title || text).split('\n')[0].slice(0, 90), type: 'note', body: text }) };
    },
    'POST /api/ask': async ({ text }) => {
      if (typeof text !== 'string' || !text.trim() || text.length > 20_000) throw fail(400, 'Say or type something first.');
      const v = needVault(), provider = store.config.provider;
      const r = route(text, { notes: v.notes, skills });
      if (r.action === 'needs') return { ...r, needs: (await needsList()).needs };
      if (r.action === 'todo') return { ...r, item: desk.put('tasks', parseWhen(r.text)).item };
      if (r.action === 'save') return { ...r, file: (await api['POST /api/save']({ text: r.text })).file };
      if (r.action === 'skill') return { ...r, terminal: runSkill(r.skill) };
      if (r.action === 'work') return { ...r, terminal: launch({ provider, prompt: r.text, title: r.text.slice(0, 40) }) };
      if (r.action !== 'ask') return r;
      running?.stop();
      const id = crypto.randomUUID();
      const job = running = ask({ question: r.text, provider, cwd: v.root, onText: t => emit('answer', { id, text: t }), onFile: f => emit('touch', { path: f }) });
      job.done.then(res => {
        if (res.escalate) emit('answer', { id, done: true, terminal: launch({ provider, prompt: r.text, title: r.text.slice(0, 40) }) });
        else emit('answer', { id, done: true, text: res.answer });
      }).catch(e => emit('answer', { id, done: true, error: e.message })).finally(() => { if (running === job) running = null; });
      return { ...r, id };
    },
    'POST /api/stop': () => { running?.stop(); return { ok: true }; },
    'POST /api/run': ({ skill }) => ({ terminal: runSkill(skill) }),
    'POST /api/terminal': ({ provider }) => {
      if (!['claude', 'codex', 'shell'].includes(provider)) throw fail(400, 'Unknown terminal type.');
      return { terminal: launch({ provider }) };
    },
    'POST /api/terminal/close': ({ id }) => { terminals.close(String(id)); emit('terminals', terminals.list()); return { ok: true }; },
  };

  // This server can start agents, so only its own page may talk to it. The Host check stops DNS
  // rebinding and the Origin check stops other websites from posting to localhost.
  const ownHost = req => [`127.0.0.1:${server.address().port}`, `localhost:${server.address().port}`].includes(req.headers.host);
  const ownOrigin = req => ownHost(req) && req.headers.origin === `http://${req.headers.host}`;

  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    const json = (status, value) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(value)); };
    try {
      if (!ownHost(req)) throw fail(403, 'Open this app at http://127.0.0.1.');
      if (req.method !== 'GET' && !ownOrigin(req)) throw fail(403, 'Requests from other pages are not allowed.');
      const url = new URL(req.url, 'http://x');
      if (url.pathname === '/api/events' && req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
        res.write(': hi\n\n'); streams.add(res); req.on('close', () => streams.delete(res));
        return;
      }
      const handler = api[`${req.method} ${url.pathname}`];
      if (handler) {
        let body = {};
        if (req.method === 'POST') {
          let raw = '';
          for await (const chunk of req) { raw += chunk; if (raw.length > 300_000) throw fail(413, 'That is too long.'); }
          try { body = JSON.parse(raw || '{}'); } catch { throw fail(400, 'Bad request.'); }
          if (!body || typeof body !== 'object') throw fail(400, 'Bad request.');
        }
        return json(200, await handler(body, url.searchParams));
      }
      if (req.method !== 'GET' || url.pathname.startsWith('/api/')) throw fail(404, 'Not found.');
      let file, base;
      const name = decodeURIComponent(url.pathname);
      if (name.startsWith('/video/')) return sendVideo(req, res, videoAt(name.slice(7)));
      if (name === '/wallpaper.jpg') { base = store.dataDir; file = path.join(base, 'wallpaper.jpg'); }
      else if (name.startsWith('/lib/')) {
        const lib = LIBS.find(l => name.slice(5).startsWith(l));
        if (!lib) throw fail(404, 'Not found.');
        base = path.join(APP_DIR, 'node_modules', lib.slice(0, -1)); file = path.join(APP_DIR, 'node_modules', name.slice(5));
      } else { base = path.join(APP_DIR, 'public'); file = path.join(base, name === '/' ? 'index.html' : name); }
      if (!file.startsWith(base + path.sep)) throw fail(404, 'Not found.');
      const data = await fsp.readFile(file).catch(() => { throw fail(404, 'Not found.'); });
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'Content-Security-Policy': CSP, 'Cache-Control': name.startsWith('/lib/') ? 'max-age=86400' : 'no-cache' });
      res.end(data);
    } catch (e) {
      if (!e.status) console.error(e);
      if (!res.headersSent) json(e.status ?? 500, { error: e.message });
    }
  });

  const wss = new WebSocketServer({ noServer: true });
  server.on('upgrade', (req, socket, head) => {
    const m = /^\/terminal\/(\d+)$/.exec(req.url);
    if (!m || !ownOrigin(req)) return socket.destroy();
    wss.handleUpgrade(req, socket, head, ws => terminals.attach(m[1], ws));
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
  return {
    server, store, videos, port: server.address().port, get vault() { return vault; }, get vaultError() { return vaultError; },
    async close() { stopFollowing(); running?.stop(); vault?.close(); terminals.closeAll(); for (const s of streams) s.end(); server.closeAllConnections(); await new Promise(r => server.close(r)); },
  };
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === import.meta.filename) {
  const { values } = parseArgs({ options: { port: { type: 'string', default: '3217' }, vault: { type: 'string' }, data: { type: 'string' } } });
  try {
    const app = await start({ port: Number(values.port), vault: values.vault, dataDir: values.data && path.resolve(values.data) });
    console.log(`\n  Agentic OS is running: http://127.0.0.1:${app.port}`);
    console.log(app.vault ? `  Vault: ${app.vault.root} (${app.vault.notes.length} notes, ${app.vault.links.length} links)\n` : `  ${app.vaultError}\n`);
    for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => app.close().then(() => process.exit(0)));
  } catch (e) {
    console.error(e.code === 'EADDRINUSE' ? `Port ${values.port} is already in use. Agentic OS may already be running, or pass --port 3300.` : e);
    process.exit(1);
  }
}
