import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const DEFAULTS = {
  name: '',
  vault: '',
  hotNote: '',          // blank = look for wiki/hot.md, then any hot.md
  inboxFolder: 'inbox', // the only folder this app ever writes notes to
  videoFolder: '',      // finished videos to review, outside or inside the vault
  logToVault: true,     // each new body log entry also becomes one inbox note
  theme: 'room',
  provider: 'claude',
  speak: true,
  voice: 'bm_george',
  countdowns: [],       // [{ label, start: 'YYYY-MM-DD', end: 'YYYY-MM-DD' }]
};

const EDITABLE = {
  name: isStr, vault: isStr, hotNote: isStr, inboxFolder: isStr, voice: isStr, videoFolder: isStr,
  logToVault: v => typeof v === 'boolean',
  theme: v => ['room', 'moss', 'paper'].includes(v),
  provider: v => ['claude', 'codex'].includes(v),
  speak: v => typeof v === 'boolean',
  countdowns: v => Array.isArray(v) && v.length <= 12 && v.every(c =>
    isStr(c?.label) && c.label.trim() && isDay(c.start) && isDay(c.end) && c.start < c.end),
};
function isStr(v) { return typeof v === 'string' && v.length <= 1000; }
function isDay(v) { return typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) && !Number.isNaN(Date.parse(v)); }

/** Vaults Obsidian itself knows about, the open one first. */
export function knownVaults(home = os.homedir()) {
  const files = [
    path.join(home, 'Library/Application Support/obsidian/obsidian.json'),
    path.join(home, '.config/obsidian/obsidian.json'),
    path.join(home, 'AppData/Roaming/obsidian/obsidian.json'),
  ];
  for (const file of files) {
    try {
      return Object.values(JSON.parse(fs.readFileSync(file, 'utf8')).vaults ?? {})
        .filter(v => v?.path && fs.existsSync(v.path))
        .sort((a, b) => Number(!!b.open) - Number(!!a.open) || (b.ts ?? 0) - (a.ts ?? 0))
        .map(v => v.path);
    } catch { /* not this platform */ }
  }
  return [];
}

export function createStore(dataDir, overrides = {}) {
  fs.mkdirSync(dataDir, { recursive: true });
  const configFile = path.join(dataDir, 'config.json');
  const stateFile = path.join(dataDir, 'state.json');
  const readJson = file => {
    if (!fs.existsSync(file)) return {};
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
    catch (e) { throw new Error(`${file} is not valid JSON (${e.message}). Fix or delete it, then start again.`); }
  };
  const writeJson = (file, value) => {
    fs.writeFileSync(file + '.tmp', JSON.stringify(value, null, 2));
    fs.renameSync(file + '.tmp', file);
  };
  let saved = readJson(configFile);
  const state = { answered: {}, ...readJson(stateFile) };
  return {
    dataDir,
    liveFile: path.join(dataDir, 'live.json'),
    moneyFile: path.join(dataDir, 'money.json'),
    state,
    saveState: () => writeJson(stateFile, state),
    get config() { return { ...DEFAULTS, ...saved, ...overrides }; },
    update(patch) {
      for (const [key, value] of Object.entries(patch)) {
        if (!EDITABLE[key]?.(value)) throw new Error(`Setting "${key}" isn't valid.`);
      }
      saved = { ...saved, ...patch };
      writeJson(configFile, saved);
    },
  };
}
