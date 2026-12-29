// Invented data for the calendar, review, body and money pages. Nothing in it is real.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function buildData(dir, videoDir) {
  fs.mkdirSync(dir, { recursive: true }); fs.mkdirSync(videoDir, { recursive: true });
  const day = (n, now = new Date()) => { const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const at = (n, t) => new Date(`${day(n)}T${t}`).toISOString();
  let n = 0; const id = () => `demo-${String(++n).padStart(6, '0')}`;
  const write = (f, v) => fs.writeFileSync(path.join(dir, f), JSON.stringify(v, null, 1));
  const task = (title, d, more) => ({ id: id(), title, ...(d !== null && { date: day(d) }), done: false, ...more });
  const post = (title, stage, d, where, more) => ({ id: id(), title, stage, ...(d !== null && { date: day(d) }), ...(where && { where }), ...more });
  const pains = [6, 6, 5, 6, 5, 4, 5, 4, 4, 3, 4, 3, 3, 2, 3, 2, 2, 2];
  write('desk.json', {
    tasks: [task('Send the bakery site draft', -1), task('Shoulder exercises', 0, { repeat: 'day', time: '08:30' }), task('Call the coach', 0, { time: '14:00' }), task('Pick the logo', 2), task('Renew the domain', 5), task('Hand in the essay outline', 9), task('Order new boots', null), task('Clean up the sound library', null), task('Book the physio', -2, { done: true, doneAt: at(-2, '10:00') })],
    posts: [post('Lighthouse film', 'ready', 1, 'YouTube, TikTok', { time: '18:00' }), post('The clockmaker', 'making', 4, 'YouTube'), post('Paper boat in the storm', 'scheduled', 6, 'Instagram', { time: '17:30' }), post('How the paper look is made', 'idea', null), post('Snow globe short', 'idea', null), post('The last tram', 'posted', -3, 'YouTube')],
    log: [...pains.map((pain, i) => ({ id: id(), kind: 'rehab', date: day(-3 * (pains.length - 1 - i) - 1), minutes: 25 + (i % 4) * 5, pain, note: i % 3 ? 'Band work and slow raises' : 'Felt stiff at first, better after' })), { id: id(), kind: 'training', date: day(-4), minutes: 60, effort: 6, pain: 2, note: 'Running and ball work, no contact' }, { id: id(), kind: 'match', date: day(-60), opponent: 'Harbour FC', result: '2-1', minutes: 74, goals: 1, rating: 7 }],
    money: [{ id: id(), kind: 'goal', name: 'New camera', amount: 6500, target: 18000, date: day(150) }], reviews: {},
  });
  write('live.json', { events: [{ title: 'Physio', start: at(0, '11:00'), end: at(0, '12:00') }, { title: 'Editor call', start: at(0, '15:30'), end: at(0, '16:00') }, { title: 'Team dinner', start: at(3, '19:00'), end: at(3, '21:00') }, { title: 'Train to Bergen', start: at(8, '09:25'), end: at(8, '16:10') }, { title: 'Weekend trip', start: day(11), end: day(13), allDay: true }],
    channels: [{ name: 'Paper films', platform: 'YouTube', followers: 12840, previousFollowers: 12610, views28d: 418000 }, { name: 'Paper films', platform: 'TikTok', followers: 30200, previousFollowers: 29800, views28d: 960000 }], headlines: [] });
  const month = k => { const d = new Date(); return day(0, new Date(d.getFullYear(), d.getMonth() - k, 1)).slice(0, 7); };
  write('money.json', { currency: 'NOK', items: [
    { kind: 'account', name: 'Everyday', amount: 12400, updated: day(-1) }, { kind: 'account', name: 'Savings', amount: 31000, updated: day(-1) },
    { kind: 'debt', name: 'Credit card', amount: 9600, monthly: 2400, date: day(12), focus: true, updated: day(-1) }, { kind: 'debt', name: 'Laptop loan', amount: 14200, monthly: 900, date: day(16), updated: day(-20) }, { kind: 'debt', name: 'Store card' },
    { kind: 'bill', name: 'Rent', amount: 7800, every: 'month', date: day(3) }, { kind: 'bill', name: 'Phone', amount: 449, every: 'month', date: day(9) }, { kind: 'bill', name: 'Editing software', amount: 2990, every: 'year', date: day(80) }, { kind: 'bill', name: 'Gym', amount: 399, every: 'month', date: day(20) },
    { kind: 'expected', name: 'Salary', amount: 24500, date: day(14) }, { kind: 'expected', name: 'Site invoice', amount: 6000, date: day(22) }],
    months: [[24500, 23100], [27200, 21800], [24500, 25900], [31000, 22400], [25400, 20900], [28100, 21300]].map(([i, o], k) => ({ month: month(6 - k), in: i, out: o })) });
  write('config.json', { videoFolder: videoDir, countdowns: [{ label: 'Match-ready', start: day(-60), end: day(107) }] });
  const films = [['Lighthouse film v2', '#24384f', '#f0b45a'], ['Lighthouse film v3', '#1d2f45', '#ffc870'], ['The clockmaker v1', '#3b2a22', '#d98a52'], ['Paper boat v4-final', '#2b4a4f', '#e8e2cf']];
  films.forEach(([name, a, b], i) => {
    const f = path.join(videoDir, name + '.mp4');
    try { execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `gradients=s=360x640:d=6:r=24:c0=${a}:c1=${b}:speed=0.03:seed=${i + 3}`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '30', '-movflags', '+faststart', f]); }
    catch { return console.log('No demo videos: ffmpeg is not installed.'); }
    const t = new Date(Date.now() - (films.length - i) * 7e6); fs.utimesSync(f, t, t);
  });
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const here = path.dirname(fileURLToPath(import.meta.url)), dir = path.join(here, '.demo-data');
  if (!fs.existsSync(dir)) buildData(dir, path.join(here, '.demo-videos'));
}
