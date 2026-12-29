/**
 * Three tiers, cheapest first:
 *   1  local rules, no AI: open a note, read the list, switch view, save a thought
 *   2  small fast model that can only read the vault
 *   3  a real Claude Code (or Codex) terminal
 * English and Norwegian.
 */
const norm = s => s.toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}\s-]/gu, ' ').replace(/\s+/g, ' ').trim();
const words = s => norm(s).replace(/-/g, ' ').split(' ').filter(w => w && !STOP.has(w));
const STOP = new Set('the a an my me please note notes page file up about on for min mitt mine meg om notatet notat siden'.split(' '));

export function bestMatch(query, items, name) {
  const q = words(query);
  if (!q.length) return null;
  let best = null, top = 0;
  for (const item of items) {
    const w = words(name(item));
    if (!w.length) continue;
    const hit = q.filter(x => w.some(y => y === x || (x.length > 3 && y.startsWith(x)))).length;
    const score = hit / q.length + 0.5 * hit / w.length + Math.min(item.degree ?? 0, 50) / 1000;
    if (hit === q.length && score > top) { top = score; best = item; }
  }
  return best;
}

const VIEWS = [
  [/^(home|today|dashboard|hjem|i dag)$/, 'home'], [/^(vault|web|graph|brain|hvelvet|nettet)$/, 'vault'],
  [/^(calendar|to ?-?dos?( list)?|tasks|content( calendar| plan)?|kalender(en)?|oppgaver|huskeliste(n)?|innholdsplan(en)?)$/, 'calendar'],
  [/^(review|videos?|review screen|videoer)$/, 'review'], [/^(body|rehab|body log|match log|rehab log|logg(en)?|kroppen)$/, 'log'], [/^(money|finances?|financial page|budget|økonomi(en)?|penger)$/, 'money'],
  [/^(skills|workflows)$/, 'skills'], [/^(terminals?|terminalen)$/, 'terminal'], [/^(settings|innstillinger)$/, 'settings'],
  [/^galaxy( view)?$|^galakse$/, 'galaxy'], [/^sphere( view)?$|^kule$/, 'sphere'],
];
const OPEN = /^(?:(?:can|could) you |kan du |go ahead and )?(?:open|show(?: me)?|bring up|pull up|go to|åpne|vis(?: meg)?|gå til)\s+(.+)$/;
const RUN = /^(?:run|start|launch|kjør)\s+(.+)$/;
const SAVE = /^(?:remember(?: that)?|note(?: down)?|save(?: this)?|husk(?: at)?|noter)[:,]?\s+(\S[\s\S]*)$/i;
const TODO = /^(?:add (?:a )?(?:new )?(?:to-?do|task)|new (?:to-?do|task)|to-?do|remind me(?: to)?|remember to|husk å|minn meg på(?: å)?|legg til (?:en )?oppgave|ny oppgave)(?:\s*[:,]\s*|\s+)(\S[\s\S]*)$/i;
const TODO_END = /^(?:add|put|legg til|sett)\s+(\S.*?)\s+(?:to|on|på|i|til)\s+(?:my |the )?(?:to-?do(?: list)?|task list|huskelisten?(?: min)?|oppgavelisten?(?: min)?)[.!]?$/i;
const NEEDS = /^(what|which|who|hva|show|vis)\b.*\b(needs? me|need from me|priorit\p{L}*|waiting (on|for) me|venter på meg|trenger meg|må jeg( gjøre)?)( most| first| now| today| først| nå| i dag)*$/u;
const WORK = /^(?:(?:please|ok|okay|hey|hei) )*(?:(?:can|could|will) you |kan du |i want you to |jeg vil at du skal )?(?:please )?(create|make|build|write|draft|research|generate|design|edit|fix|update|clean|organi[sz]e|analy[sz]e|send|schedule|publish|refactor|code|install|lag|bygg|skriv|rett|oppdater|undersøk|rydd|publiser|analyser)\b/;

export function route(text, { notes = [], skills = [] } = {}) {
  const raw = text.trim(), q = norm(raw);
  const todo = TODO.exec(raw) ?? TODO_END.exec(raw);
  if (todo && !/^(list|page|app|calendar)s?\b/i.test(todo[1])) return { tier: 1, action: 'todo', text: todo[1].trim().replace(/[.!]$/, '') };
  const save = SAVE.exec(raw);
  if (save) return { tier: 1, action: 'save', text: save[1].trim() };
  if (NEEDS.test(q)) return { tier: 1, action: 'needs' };
  const open = OPEN.exec(q);
  const target = (open?.[1] ?? q).replace(/^(the|my) /, '');
  const view = VIEWS.find(([re]) => re.test(target));
  if (view) return { tier: 1, action: 'view', view: view[1] };
  if (open) {
    const note = bestMatch(target, notes, n => `${n.title}`);
    if (note) return { tier: 1, action: 'open', path: note.path, title: note.title };
  }
  const run = RUN.exec(q);
  if (run || skills.some(s => norm(s.name) === q || norm(s.title ?? '') === q)) {
    const skill = bestMatch(run?.[1] ?? q, skills, s => s.title ?? s.name);
    if (skill) return { tier: 3, action: 'skill', skill: skill.id, title: skill.title };
  }
  if (WORK.test(q)) return { tier: 3, action: 'work', text: raw };
  return { tier: 2, action: 'ask', text: raw };
}
