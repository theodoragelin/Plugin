// Builds preview/: the real interface with invented data and no server, to look at on a phone.
import fs from 'node:fs';
import path from 'node:path';
import { build } from '../test/demo-vault.mjs';
import { buildData } from '../test/demo-data.mjs';
import { start } from '../server/index.mjs';

const root = path.resolve(import.meta.dirname, '..'), out = path.join(root, 'preview'), tmp = path.join(root, 'test/.demo-preview');
for (const d of [out, tmp]) fs.rmSync(d, { recursive: true, force: true });
build(path.join(tmp, 'vault')); buildData(path.join(tmp, 'data'), path.join(tmp, 'videos'));
const app = await start({ port: 0, vault: path.join(tmp, 'vault'), dataDir: path.join(tmp, 'data') });
const get = async p => (await fetch(`http://127.0.0.1:${app.port}/api/${p}`)).json();
const state = await get('state'), graph = await get('graph'), desk = await get('desk'), videos = await get('videos');
state.vaultRoot = 'Demo vault'; state.knownVaults = []; state.skills = state.skills.filter(s => s.source === 'Workflow'); state.installed = { claude: true, codex: true };
state.config.vault = ''; state.config.videoFolder = 'Demo videos'; videos.folder = 'Demo videos'; desk.publishSkill = null;
const usage = { sessions: 23, total: 412000, days: [38, 61, 44, 90, 72, 55, 52].map((k, i) => ({ day: new Date(Date.now() - (6 - i) * 864e5).toISOString().slice(0, 10), tokens: k * 1000 })) };
fs.mkdirSync(path.join(out, 'video'), { recursive: true });
for (const [id, v] of app.videos.files) fs.copyFileSync(v.full, path.join(out, 'video', id + '.mp4'));
await app.close();

const write = (f, s) => { fs.mkdirSync(path.dirname(path.join(out, f)), { recursive: true }); fs.writeFileSync(path.join(out, f), s); };
write('demo.json', JSON.stringify({ state, graph, desk, videos, usage, made: desk.log.at(-1) && new Date().toISOString().slice(0, 10) }));
const libs = ['three/build/three.module.js', 'three/build/three.core.js', '@xterm/xterm/lib/xterm.mjs', '@xterm/xterm/css/xterm.css', '@xterm/addon-fit/lib/addon-fit.mjs', 'marked/lib/marked.esm.js', 'dompurify/dist/purify.es.mjs'];
for (const l of libs) write('lib/' + l.replaceAll('@', '').replace(/\.mjs$/, '.js'), fs.readFileSync(path.join(root, 'node_modules', l), 'utf8').replace(/^\/\/# sourceMappingURL=.*$/m, ''));
let fonts = '';
for (const [pkg, file, family] of [['red-hat-display', 'red-hat-display-latin-wght-normal.woff2', 'Red Hat Display Variable'], ['jetbrains-mono', 'jetbrains-mono-latin-wght-normal.woff2', 'JetBrains Mono Variable']]) {
  const data = fs.readFileSync(path.join(root, 'node_modules/@fontsource-variable', pkg, 'files', file)).toString('base64');
  fonts += `@font-face{font-family:'${family}';font-weight:100 900;font-display:swap;src:url(data:font/woff2;base64,${data}) format('woff2')}\n`;
}
write('fonts.css', fonts);
for (const f of ['app.js', 'desk.js', 'dom.js', 'web.js', 'voice.js', 'voice-worker.js', 'styles.css', 'icon.svg']) {
  write(f, fs.readFileSync(path.join(root, 'public', f), 'utf8').replace(/(['"])\/lib\/([^'"]+)\1/g, (_, q, p) => `${q}./lib/${p.replaceAll('@', '').replace(/\.mjs$/, '.js')}${q}`).replace('`/video/${id}`', '`video/${id}.mp4`'));
}
write('demo.js', fs.readFileSync(path.join(root, 'scripts/preview-demo.js'), 'utf8'));
write('index.html', fs.readFileSync(path.join(root, 'public/index.html'), 'utf8')
  .replace(/<link rel="stylesheet" href="\/lib\/@fontsource[^>]*>\n/g, '').replace('/lib/@xterm', 'lib/xterm')
  .replace('<title>Agentic OS</title>', '<title>Agentic OS preview</title>\n<meta name="claude:search" content="A tappable preview of a personal agentic OS dashboard with invented data: a vault of notes drawn as a web, a calendar with to-dos and content plan, video review, a body log and a money page. Frosted glass over soft room light.">')
  .replace('<link rel="stylesheet" href="styles.css">', '<link rel="stylesheet" href="fonts.css">\n<link rel="stylesheet" href="styles.css">\n<script src="demo.js"></script>'));
fs.rmSync(tmp, { recursive: true, force: true });
console.log('Built', out);
