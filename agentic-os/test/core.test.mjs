import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Vault, extractLinks, frontmatter, parseHot } from '../server/vault.mjs';
import { route } from '../server/router.mjs';
import { filesIn } from '../server/agent.mjs';
import { build } from './demo-vault.mjs';
import { start } from '../server/index.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aos-'));
const root = path.join(tmp, 'vault');
let app;
before(async () => {
  build(root);
  fs.writeFileSync(path.join(tmp, 'secret.md'), 'outside');
  app = await start({ port: 0, vault: root, dataDir: path.join(tmp, 'data') });
});
after(async () => { await app.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

const call = (method, url, body, headers = {}) => new Promise((resolve, reject) => {
  const own = `127.0.0.1:${app.port}`;
  const req = http.request({ port: app.port, host: '127.0.0.1', method, path: url, headers: { Host: own, ...(method === 'POST' ? { Origin: `http://${own}` } : {}), ...headers } }, res => {
    let s = ''; res.on('data', d => s += d); res.on('end', () => resolve({ status: res.statusCode, body: s, json: () => JSON.parse(s) }));
  });
  req.on('error', reject); req.end(body && JSON.stringify(body));
});

test('links: wiki, alias, heading, markdown; code is ignored', () => {
  assert.deepEqual(extractLinks('[[A|b]] [[C#h]] ![[D]] [x](e%20f.md) [y](https://a.b/c.md) `[[no]]`\n```\n[[no2]]\n```'), ['A', 'C', 'D', 'e f.md']);
});
test('frontmatter lists and quotes', () => {
  assert.deepEqual(frontmatter('---\ntitle: "Hi: you"\ntags:\n  - a\n  - b\n---\nbody').data, { title: 'Hi: you', tags: ['a', 'b'] });
});
test('hot note: wikilinks, plain slugs and escapes', () => {
  const h = parseHot('## Current focus\n- **Shop:** 3 drafts at \\~5 pm ([[shop-page]]).\n- **Lab:** beta (lab-notes, other)\n## Needs Someone\n1. (Dec 5) Pick one (shop-page)\n2. Two');
  assert.deepEqual(h.focus.map(f => [f.label, f.text]), [['Shop', '3 drafts at ~5 pm.'], ['Lab', 'beta (lab-notes, other)']]);
  assert.deepEqual(h.focus[1].refs, ['lab-notes', 'other']);
  assert.equal(h.needs.length, 2);
  assert.deepEqual(h.needs[0].refs, ['shop-page']);
});
test('vault graph: links resolve and big folders split into groups', () => {
  const g = app.vault.graph();
  assert.ok(g.notes.length > 1000 && g.links.length > g.notes.length);
  assert.ok(new Set(g.notes.map(n => n.group)).size >= 8);
  assert.ok(g.links.every(([a, b]) => g.notes[a] && g.notes[b] && a !== b));
});
test('a flat vault is grouped by its link clusters', async () => {
  const flat = path.join(tmp, 'flat'); fs.mkdirSync(flat);
  for (const hub of ['Alpha', 'Beta', 'Gamma']) { for (let i = 0; i < 30; i++) fs.writeFileSync(path.join(flat, `${hub}${i}.md`), `[[${hub}]]`); fs.writeFileSync(path.join(flat, `${hub}.md`), 'x'); }
  const v = await new Vault(flat).scan();
  assert.deepEqual([...new Set(v.notes.map(n => n.group))].sort(), ['Alpha', 'Beta', 'Gamma']);
});
test('offloaded iCloud notes are listed but never read', async () => {
  const dir = path.join(tmp, 'cloud'); fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'Here.md'), '[[Away]]');
  fs.writeFileSync(path.join(dir, '.Away.md.icloud'), 'stub');
  fs.writeFileSync(path.join(dir, 'Sparse.md'), ''); fs.truncateSync(path.join(dir, 'Sparse.md'), 9000); // size without blocks
  const v = await new Vault(dir, { platform: 'darwin' }).scan();
  assert.equal(v.find('Away.md').offloaded, true);
  assert.equal(v.find('Sparse.md').offloaded, true);
  assert.equal((await v.read('Sparse.md')).body, '');
  assert.equal(v.links.length, 1);
});
test('inbox writes never overwrite and never leave the vault', async () => {
  const v = app.vault;
  const [a, b] = await Promise.all([v.drop('inbox', { title: 'Same', type: 'note', body: '1' }), v.drop('inbox', { title: 'Same', type: 'note', body: '2' })]);
  assert.notEqual(a, b);
  await assert.rejects(v.drop('../out', { title: 'x', type: 'note', body: 'x' }));
  const c = await v.drop('inbox', { title: '../../æøå "q"', type: 'note', body: 'x' });
  assert.match(c, /^inbox\/[^/]+\.md$/);
});
test('router tiers, English and Norwegian', () => {
  const ctx = { notes: [{ path: 'a.md', title: 'Morning intel brief', degree: 1 }, { path: 'b.md', title: 'Brief history', degree: 9 }], skills: [{ id: 'flow:plan', name: 'plan-today', title: 'Plan today' }] };
  const t = (s, tier, action, more = {}) => { const r = route(s, ctx); assert.deepEqual({ tier: r.tier, action: r.action }, { tier, action }, s); for (const k in more) assert.equal(r[k], more[k], s); };
  t('Go ahead and bring up the morning intel brief', 1, 'open', { path: 'a.md' });
  t('åpne morning intel', 1, 'open', { path: 'a.md' });
  t('What needs me today?', 1, 'needs');
  t('hva må jeg gjøre i dag', 1, 'needs');
  t('Hva må jeg bestemme for nettsidene?', 2, 'ask');
  t('show me the galaxy', 1, 'view', { view: 'galaxy' });
  t('husk at jeg må ringe Kari', 1, 'save', { text: 'jeg må ringe Kari' });
  t('Notes on what happened in May?', 2, 'ask');
  t('run plan today', 3, 'skill', { skill: 'flow:plan' });
  t('Can you create a report about delays', 3, 'work');
  t('lag en rapport', 3, 'work');
  t('What did I decide about pricing?', 2, 'ask');
  t('show me what we decided about pricing', 2, 'ask');
});
test('files an agent touches stay inside the vault', () => {
  const m = { content: [{ type: 'tool_use', input: { file_path: '/v/a/b.md' } }, { type: 'tool_use', input: { file_path: '/etc/passwd' } }, { type: 'text' }] };
  assert.deepEqual(filesIn(m, '/v'), ['a/b.md']);
});
test('http: notes outside the vault, foreign hosts and foreign origins are refused', async () => {
  assert.equal((await call('GET', '/api/note?path=' + encodeURIComponent('../secret.md'))).status, 404);
  assert.equal((await call('GET', '/api/note?path=index.md')).status, 200);
  assert.equal((await call('GET', '/api/state', null, { Host: 'evil.example' })).status, 403);
  assert.equal((await call('POST', '/api/terminal', { provider: 'shell' }, { Origin: 'https://evil.example' })).status, 403);
  assert.equal((await call('POST', '/api/terminal', { provider: 'shell' }, { Origin: '' })).status, 403);
  for (const p of ['/..%2fpackage.json', '/lib/ws/package.json', '/lib/three/build/..%2f..%2fws/package.json', '/../data/config.json']) assert.equal((await call('GET', p)).status, 404, p);
  assert.equal((await call('POST', '/api/config', { theme: 'nope' })).status, 400);
});
test('http: answering an open item writes one inbox note and clears it', async () => {
  const s = (await call('GET', '/api/state')).json();
  const item = s.hot.needs[1];
  const r = await call('POST', '/api/answer', { id: item.id, verdict: 'reply', comment: 'Number two' });
  assert.equal(r.status, 200, r.body);
  const text = fs.readFileSync(path.join(root, r.json().file), 'utf8');
  assert.match(text, /Number two/); assert.match(text, /\[\[wiki\/web-clients\/web-clients hub\]\]/);
  const after = (await call('GET', '/api/state')).json();
  assert.ok(!after.hot.needs.some(n => n.id === item.id));
  assert.equal(after.hot.needs.length, s.hot.needs.length - 1);
});
