// Builds an invented vault for demos and tests. Nothing in it is real.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const AREAS = {
  'film-studio': ['Storyboard', 'Lighting test', 'Character sheet', 'Voice take', 'Sound pass', 'Colour note', 'Episode idea', 'Edit log'],
  'match-prep': ['Session plan', 'Sprint block', 'Recovery note', 'Opponent report', 'Set piece', 'Strength log', 'Match review'],
  'web-clients': ['Site draft', 'Outreach email', 'Proposal', 'Feedback round', 'Invoice checklist', 'Launch plan'],
  'plugin-lab': ['Filter design', 'Preset batch', 'UI sketch', 'Bug report', 'Release note', 'Listening test'],
  'research': ['Paper summary', 'Model comparison', 'Tool review', 'Prompt pattern', 'Benchmark'],
  'studies': ['Lecture', 'Exam question', 'Reading', 'Essay outline'],
  'travel': ['Packing list', 'City guide', 'Train plan'],
  'home': ['Recipe', 'Repair', 'Shopping list'],
  'people': ['Coach', 'Editor', 'Designer', 'Landlord'],
  'daily': ['Daily note'],
};
const COUNTS = { 'film-studio': 210, 'match-prep': 160, 'web-clients': 130, 'plugin-lab': 120, research: 170, studies: 80, travel: 45, home: 60, people: 40, daily: 180 };

export function build(root) {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pick = a => a[Math.floor(rnd() * a.length)];
  const now = Date.now(), day = 864e5, all = {};
  const put = (rel, text, age = 0) => {
    const f = path.join(root, rel);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, text);
    fs.utimesSync(f, new Date(now - age * day), new Date(now - age * day));
  };
  for (const [area, kinds] of Object.entries(AREAS)) {
    all[area] = Array.from({ length: COUNTS[area] }, (_, i) => area === 'daily'
      ? new Date(now - i * day).toISOString().slice(0, 10) : `${kinds[i % kinds.length]} ${String(i + 1).padStart(3, '0')}`);
  }
  for (const [area, names] of Object.entries(all)) {
    names.forEach((n, i) => {
      const links = new Set([`${area} hub`]);
      for (let k = 0; k < 1 + rnd() * 3; k++) links.add(names[Math.floor(rnd() ** 2 * names.length)]);
      if (rnd() < 0.35) links.add(pick(all[pick(Object.keys(all))]));
      links.delete(n);
      const dir = area === 'daily' ? 'daily' : `wiki/${area}`;
      put(`${dir}/${n}.md`, `---\ntype: note\n---\n# ${n}\n\nAn invented note for the demo vault. It shows how text, lists and links look in the reader.\n\n- First point worth keeping\n- Second point, with a **bold** word\n\n## Related\n\n${[...links].map(l => `- [[${l}]]`).join('\n')}\n`, area === 'daily' ? i : rnd() ** 2 * 300);
    });
    put(`${area === 'daily' ? 'daily' : `wiki/${area}`}/${area} hub.md`, `# ${area}\n\nStart here.\n\n${names.slice(0, 25).map(n => `- [[${n}]]`).join('\n')}\n`, 1);
  }
  put('wiki/hot.md', `# Hot cache

## Current focus

- **Film studio:** two short films wait for a verdict; the lighthouse film ships on Friday ([[film-studio hub]]).
- **Match prep:** four weeks to the first friendly; sprint block two of three ([[match-prep hub]]).
- **Web clients:** three drafts out, one reply. Follow up on Thursday ([[web-clients hub]]).
- **Plugin lab:** delay plugin beta with six testers ([[plugin-lab hub]]).
- **Studies:** essay outline due on the 14th ([[studies hub]]).

## Recent decisions

Films use real paper textures from now on. Outreach stays email only.

## Needs you

1. Watch the lighthouse film v3, then publish or change it ([[film-studio hub]])
2. Pick one of three logo drafts for the bakery site ([[web-clients hub]])
3. Say when the coach can call this week ([[match-prep hub]])
4. Name for the delay plugin: Harbor or Tidal? ([[plugin-lab hub]])
5. Renew the domain, or let it go? ([[web-clients hub]])
6. Choose the essay topic ([[studies hub]])
`);
  put('index.md', `# Index\n\n${Object.keys(AREAS).map(a => `- [[${a} hub]]`).join('\n')}\n- [[hot]]\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '.demo-vault');
  if (!fs.existsSync(root)) build(root);
  console.log('Demo vault:', root);
}
