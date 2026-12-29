export const $ = id => document.getElementById(id);
export const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter(k => k != null && k !== false)); return n; };
export const svg = d => { const t = document.createElement('template'); t.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`; return t.content.firstChild; };
export const X = '<path d="m6 6 12 12M18 6 6 18"/>';
export async function api(path, body) {
  let r;
  try { r = await fetch('/api/' + path, body ? { method: 'POST', body: JSON.stringify(body) } : undefined); }
  catch { throw new Error('Agentic OS isn’t running. Start it again in the terminal.'); }
  const data = await r.json();
  if (!r.ok) throw new Error(data.error);
  return data;
}
let timer;
/** action: { label, run } adds one button, used for Undo. */
export function toast(text, action) {
  const box = $('toast'); clearTimeout(timer);
  box.replaceChildren(text, ...(action ? [el('button', { textContent: action.label, onclick: () => { box.hidden = true; action.run(); } })] : []));
  box.hidden = false; timer = setTimeout(() => { box.hidden = true; }, action ? 8000 : 4500);
}
export const guard = fn => async (...a) => { try { return await fn(...a); } catch (e) { toast(e.message); } };
export const dayKey = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const dayOf = key => new Date(key + 'T00:00');
export const addDays = (key, n) => { const d = dayOf(key); d.setDate(d.getDate() + n); return dayKey(d); };
export const clock = d => d.toLocaleTimeString('nb-NO', { hour: '2-digit', minute: '2-digit' });
