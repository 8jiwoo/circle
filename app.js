import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';
import { parseAvailability, merge, subtract, DAY } from './nlp.js';

// ---------- helpers ----------
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => crypto.randomUUID();
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const today = () => ymd(new Date());
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return ymd(d); };
const nextDays = n => Array.from({ length: n }, (_, i) => addDays(today(), i));
const diffDays = (a, b) => Math.round((parse(b) - parse(a)) / 864e5);
const fmt = (s, o) => parse(s).toLocaleDateString(undefined, o);
const hm = m => `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`;
const toMin = s => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
const fmtTime = t => t ? new Date(`2000-01-01T${t}`).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : '';
const fmtMin = m => fmtTime(hm(m));
const fmtRange = ([a, b]) => `${fmtMin(a)} – ${fmtMin(b)}`;
const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
const rel = s => {
  const n = diffDays(today(), s);
  return n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n > 1 && n < 7 ? fmt(s, { weekday: 'long' }) : fmt(s, { weekday: 'short', month: 'short', day: 'numeric' });
};
const bdayText = b => fmt(b.replace(/^\d+/, '2000'), { month: 'long', day: 'numeric' });
const safeUrl = u => { try { return ['http:', 'https:'].includes(new URL(u).protocol); } catch { return false; } };
const initials = n => (n || '?').trim().split(/\s+/).slice(0, 2).map(w => [...w][0] || '').join('').toUpperCase();
const firstName = n => (n || '').trim().split(/\s+/)[0];
const H24 = new Date(2000, 0, 1, 13).toLocaleTimeString(undefined, { hour: 'numeric' }).includes('13');
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const COLORS = ['#FF3B30', '#FF9500', '#FFCC00', '#34C759', '#30B0C7', '#007AFF', '#5856D6', '#AF52DE', '#FF2D55', '#8E8E93'];
const color = c => COLORS.includes(c) ? c : '#8E8E93'; // data comes from friends: never put raw strings into style=""

// fixed-date holidays (Korean couple days included). shortcut: lunar holidays (Seollal, Chuseok) move every year, so they're not listed.
const HOLIDAYS = { '01-01': 'New Year’s Day', '02-14': 'Valentine’s Day', '03-14': 'White Day', '04-14': 'Black Day', '05-05': 'Children’s Day',
  '10-31': 'Halloween', '11-11': 'Pepero Day', '12-24': 'Christmas Eve', '12-25': 'Christmas', '12-31': 'New Year’s Eve' };
const OCCASIONS = [['birthday', 'Birthday'], ['christmas', 'Christmas'], ['santa', 'Secret Santa'], ['valentine', 'Valentine’s Day'], ['any', 'Anytime']];
const PRESETS = { morning: [540, 720, 'Morning', '9 AM – 12 PM'], afternoon: [720, 1020, 'Afternoon', '12 – 5 PM'], evening: [1020, 1380, 'Evening', '5 – 11 PM'] };
const ACTS = [ // suggested plans: when they fit and how long they need
  { name: 'Coffee', icon: 'cup', c: '#A2845E', from: 540, to: 720, min: 60 },
  { name: 'Brunch', icon: 'cup', c: '#FF9500', from: 600, to: 840, min: 120, weekend: true },
  { name: 'Lunch', icon: 'fork', c: '#FF9500', from: 690, to: 870, min: 90 },
  { name: 'Day Out', icon: 'sun', c: '#34C759', from: 600, to: 1140, min: 360 },
  { name: 'Afternoon Hangout', icon: 'sun', c: '#30B0C7', from: 780, to: 1080, min: 120 },
  { name: 'Dinner', icon: 'fork', c: '#FF3B30', from: 1080, to: 1320, min: 90 },
  { name: 'Movie Night', icon: 'film', c: '#5856D6', from: 1140, to: 1380, min: 150 },
];

const svg = (body, cls = 'ic') => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
const I = {
  home: '<path d="M3.5 10.5 12 3.8l8.5 6.7V20a1 1 0 0 1-1 1H15v-6.2H9V21H4.5a1 1 0 0 1-1-1z"/>',
  bell: '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15z"/><path d="M10 20.5a2.2 2.2 0 0 0 4 0"/>',
  calendar: '<rect x="3" y="4.5" width="18" height="16.5" rx="3.5"/><path class="keep" d="M3.8 9.5h16.4"/><path d="M8 2.8v3.4M16 2.8v3.4"/>',
  gift: '<rect x="3" y="8" width="18" height="5" rx="1.2"/><path d="M5 13v6.8a1.2 1.2 0 0 0 1.2 1.2h11.6a1.2 1.2 0 0 0 1.2-1.2V13"/><path class="keep" d="M12 9v11.5M4.5 13h15"/><path d="M12 8c-1.5-3.8-6.3-5-6.3-2s4 2 6.3 2zm0 0c1.5-3.8 6.3-5 6.3-2s-4 2-6.3 2z"/>',
  people: '<circle cx="9" cy="8" r="3.6"/><path d="M2.5 20.5c.5-3.6 3.2-5.8 6.5-5.8s6 2.2 6.5 5.8z"/><circle cx="17.2" cy="9" r="2.7"/><path d="M16.8 14.8c2.6.3 4.4 2 4.8 5h-4.2"/>',
  photo: '<rect x="3" y="5" width="18" height="15" rx="3"/><circle class="keep" cx="8.5" cy="10" r="1.6"/><path class="keep" d="m4.5 18 5-4.5 3.5 3 3-2.5 3.5 3"/>',
  cup: '<path d="M4 9h12v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z"/><path d="M16 10.5h1.5a2.5 2.5 0 0 1 0 5H16M8 3.5c-.6 1 .6 2-.2 3M12 3.5c-.6 1 .6 2-.2 3"/>',
  fork: '<path d="M7 3v7a2 2 0 0 0 2 2v9M11 3v7a2 2 0 0 1-2 2M9 3v6M17 21V3c-2.2 1.2-3 3.5-3 6.5V13h3"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
  film: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M10 9.5v5l4.5-2.5z"/>',
  moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  bubble: '<path d="M12 4c4.7 0 8.5 3 8.5 6.8s-3.8 6.7-8.5 6.7c-.9 0-1.8-.1-2.6-.3L5 19.5l1-3.4c-1.6-1.2-2.5-3-2.5-5C3.5 7 7.3 4 12 4z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  back: '<path d="m14.5 5-7 7 7 7"/>',
  chevR: '<path d="m9.5 5 7 7-7 7"/>',
  down: '<path d="m7 10 5 5 5-5"/>',
  link: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  more: '<circle cx="5" cy="12" r=".8"/><circle cx="12" cy="12" r=".8"/><circle cx="19" cy="12" r=".8"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  x: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  share: '<path d="M12 3v12M7.5 7.5 12 3l4.5 4.5"/><path d="M8 10H6a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1h-2"/>',
  trash: '<path d="M4 7h16M9.5 7V4.5h5V7M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13"/>',
  up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  pin: '<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  route: '<circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="6" r="2.5"/><path d="M8.5 18H15a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h6.5"/>',
};
const ic = k => svg(I[k]);
const big = k => `<svg viewBox="0 0 24 24" aria-hidden="true">${I[k]}</svg>`;
const CHEV = '<svg class="chev" viewBox="0 0 8 14" aria-hidden="true"><path d="m1.5 1.5 5 5.5-5 5.5"/></svg>';

// ---------- local storage (IndexedDB: photos don't fit in localStorage) ----------
const idb = (() => {
  let dbp;
  const open = () => dbp ??= new Promise((res, rej) => {
    const r = indexedDB.open('circle', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('items', { keyPath: 'id' }).createIndex('grp', 'grp');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  const tx = async (mode, fn) => { const db = await open(); return new Promise((res, rej) => { const t = db.transaction('items', mode), q = fn(t.objectStore('items')); t.oncomplete = () => res(q?.result); t.onerror = () => rej(t.error); }); };
  return { all: g => tx('readonly', s => s.index('grp').getAll(g)), put: rows => tx('readwrite', s => { rows.forEach(r => s.put(r)); }) };
})();

// ---------- data ----------
// Every record is one row: { id, grp, kind, data, updated_at }. grp = circle code.
// Kinds: circle, member, avail, event, rsvp, wish, santa, album, photo, deleted.
const cloud = !!(SUPABASE_URL && SUPABASE_ANON_KEY);
let sb = null, channel = null;
let circles = JSON.parse(localStorage.getItem('circle:circles') || '[]'); // [{ code, me, name }]
let profile = JSON.parse(localStorage.getItem('circle:profile') || 'null'); // shared across circles
if (!circles.length && localStorage.getItem('circle:group')) { // v1 → v2
  circles = [{ code: localStorage.getItem('circle:group'), me: localStorage.getItem('circle:me') }];
  localStorage.setItem('circle:current', circles[0].code);
}
let group = localStorage.getItem('circle:current');
let me = circles.find(c => c.code === group)?.me;
const items = new Map();
const saveCircles = () => localStorage.setItem('circle:circles', JSON.stringify(circles));
const saveProfile = () => localStorage.setItem('circle:profile', JSON.stringify(profile));

// Each phone signs in anonymously (no account, nothing to type). The database only lets a phone
// read and write circles it has joined, so the public key alone can't read anyone's data.
let sbReady = null;
function getSb() {
  return sbReady ??= (async () => {
    const c = (await import('https://esm.sh/@supabase/supabase-js@2')).createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    const { data } = await c.auth.getSession();
    if (!data.session) { const { error } = await c.auth.signInAnonymously(); if (error) throw error; }
    return (sb = c);
  })().catch(e => { sbReady = null; throw e; });
}
// joins this phone to a circle on the server; returns the circle's id, or null (no such code, or removed)
async function joinRemote(code, create) {
  const { data, error } = await (await getSb()).rpc('join_circle', { code, make: create });
  if (error) throw error;
  return data;
}
const cur = () => circles.find(c => c.code === group) || {}; // { code (circle id), me, name, invite, owner, profileCode }
// invite code (the owner can change it), whether you made this circle, and your profile code
async function refreshInfo() {
  const c = circles.find(x => x.code === group);
  if (!cloud || !c) return;
  try {
    const s = await getSb();
    const [{ data: ci }, { data: own }, { data: pc }] = await Promise.all([
      s.from('circles').select('code').eq('grp', group).maybeSingle(),
      s.rpc('is_owner', { g: group }),
      s.from('profile_codes').select('code').eq('grp', group).maybeSingle()]);
    Object.assign(c, { invite: ci?.code || c.invite, owner: typeof own === 'boolean' ? own : c.owner, profileCode: pc?.code || c.profileCode || '' });
    saveCircles();
  } catch (e) { console.warn(e); }
}

// ---------- 3. changes made offline wait here until they reach the server ----------
const outbox = {
  get: () => { try { return JSON.parse(localStorage.getItem('circle:outbox')) || {}; } catch { return {}; } },
  set: o => localStorage.setItem('circle:outbox', JSON.stringify(o)),
  add(row) { const o = this.get(); o[row.id] = row; this.set(o); },
};
let offlineWarned = false;
async function flush() {
  if (!cloud) return true;
  const known = new Set(circles.map(c => c.code)), pending = Object.values(outbox.get()).filter(r => known.has(r.grp));
  if (!pending.length) { outbox.set({}); return true; }
  try {
    const { error } = await (await getSb()).from('items').upsert(pending);
    if (error && error.code === '42501') { // one of these was refused (a circle you left, someone else's profile): send one by one, drop only those
      for (const r of pending) { const { error: e } = await sb.from('items').upsert(r); if (e && e.code !== '42501') throw e; if (e) console.warn('dropped refused change', r.id, e); }
    } else if (error) throw error;
  } catch (e) { console.warn(e); return false; }
  const now = outbox.get(); // keep anything changed again while sending
  pending.forEach(r => { if (now[r.id]?.updated_at === r.updated_at) delete now[r.id]; });
  outbox.set(now); offlineWarned = false;
  return true;
}
addEventListener('online', () => { if (cloud && group && items.has(me)) load().then(render); });
async function load() {
  items.clear();
  const legacy = localStorage.getItem('circle:items:' + group);
  if (legacy) { await idb.put(JSON.parse(legacy)); localStorage.removeItem('circle:items:' + group); }
  (await idb.all(group)).forEach(i => items.set(i.id, i));
  if (cloud && circles.some(c => c.code === group)) {
    try {
      if (!(await joinRemote(group, false))) return dropCircle('You’re no longer in this circle'); // removed by the owner
      await flush();
      const { data, error } = await (await getSb()).from('items').select('*').eq('grp', group);
      if (error) throw error;
      items.clear(); data.forEach(i => items.set(i.id, i)); idb.put(data);
      await refreshInfo();
    } catch (e) { toast('Offline — showing saved data'); console.warn(e); }
    // anything not sent yet still shows, and goes up next time
    Object.values(outbox.get()).filter(r => r.grp === group).forEach(r => items.set(r.id, r));
  } else if (cloud) {
    try {
      const { data, error } = await (await getSb()).from('items').select('*').eq('grp', group);
      if (error) throw error;
      items.clear(); data.forEach(i => items.set(i.id, i)); idb.put(data);
    } catch (e) { console.warn(e); }
  }
  const c = circles.find(x => x.code === group), n = items.get('circle:' + group)?.data.name;
  if (c && (n || 'My Circle') !== c.name) { c.name = n || 'My Circle'; saveCircles(); }
}
function subscribe() {
  if (!cloud || !sb || channel) return;
  channel = sb.channel('grp:' + group)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'items', filter: `grp=eq.${group}` }, p => {
      if (p.new?.id) { items.set(p.new.id, p.new); idb.put([p.new]); render(); }
    }).subscribe();
}
async function put(kind, id, data, grp = group) {
  const row = { id, grp, kind, data, updated_at: new Date().toISOString() };
  if (grp === group) { items.set(id, row); render(); }
  idb.put([row]);
  if (!cloud) return;
  outbox.add(row);
  if (!(await flush()) && !offlineWarned) { offlineWarned = true; toast('Saved on this phone. It’ll sync when you’re back online.'); }
}
const del = id => put('deleted', id, {}); // soft delete: realtime can't filter hard deletes by circle

const all = kind => [...items.values()].filter(i => i.kind === kind).map(i => ({ ...i.data, id: i.id }));
const members = () => all('member').sort((a, b) => a.name.localeCompare(b.name));
const friends = () => members().filter(m => m.id !== me);
const member = id => { const i = items.get(id); return i?.kind === 'member' ? { ...i.data, id } : { id, name: 'Someone', color: '' }; };
const circleName = () => items.get('circle:' + group)?.data.name || 'My Circle';
const events = () => all('event').sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
const upcoming = () => events().filter(e => e.date >= today());
const rsvps = eid => all('rsvp').filter(r => r.event === eid);
const wishes = owner => all('wish').filter(w => w.owner === owner).sort((a, b) => (a.created || '').localeCompare(b.created || ''));
const stopsOf = eid => all('stop').filter(s => s.event === eid).sort((a, b) => (a.time || '99').localeCompare(b.time || '99') || (a.created || '').localeCompare(b.created || ''));
// Apple Maps links are free and open the Maps app on iPhone
// Apple Maps: on iPhone/iPad the maps:// scheme opens the Maps app directly (no Safari bounce); elsewhere the web link.
// Leaving out the travel mode lets Maps use the person's usual one (walk, drive, transit).
const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const MAPS = IOS ? 'maps://' : 'https://maps.apple.com/';
const mapsUrl = q => `${MAPS}?q=${encodeURIComponent(q)}`;
const dirUrl = (a, b) => `${MAPS}?${a ? `saddr=${encodeURIComponent(a)}&` : ''}daddr=${encodeURIComponent(b)}`; // no start = from where you are
const mapAttrs = IOS ? '' : 'target="_blank" rel="noopener noreferrer"';
const photosIn = album => all('photo').filter(p => p.album === album).sort((a, b) => (a.created || '').localeCompare(b.created || ''));
const daysToBirthday = b => {
  const [, m, d] = b.split('-').map(Number), now = parse(today());
  const next = new Date(now.getFullYear(), m - 1, d);
  if (next < now) next.setFullYear(now.getFullYear() + 1);
  return Math.round((next - now) / 864e5);
};

// availability: an explicit day entry wins, otherwise the person's usual week
function slotsOf(mid, date) {
  const a = items.get(`${mid}:${date}`)?.data;
  if (a?.status === 'busy') return [];
  if (a?.status === 'free') return a.slots?.length ? merge(a.slots) : [DAY];
  return merge(member(mid).weekly?.[parse(date).getDay()] || []);
}
const isFree = (mid, date, a, b) => slotsOf(mid, date).some(([x, y]) => x <= a && y >= b);
const freeOn = (mid, date) => slotsOf(mid, date).length > 0;
const isAllDay = s => s.length === 1 && s[0][0] <= DAY[0] && s[0][1] >= DAY[1];
const slotText = s => !s.length ? 'Busy' : isAllDay(s) ? 'Free all day' : 'Free ' + s.map(fmtRange).join(', ');
function availText(mid, date) {
  const a = items.get(`${mid}:${date}`)?.data, s = slotsOf(mid, date), usual = member(mid).weekly?.[parse(date).getDay()];
  if (!a?.status && !usual) return 'Not set';
  return slotText(s) + (a?.status ? '' : ' · usual');
}

function suggestions(dates, limit = 3, onePerDay = true) {
  const ms = members(), out = [];
  if (ms.length < 2) return [];
  for (const date of dates) for (const a of ACTS) {
    if (a.weekend && ![0, 6].includes(parse(date).getDay())) continue;
    let best = null;
    for (let t = a.from; t + a.min <= a.to; t += 30) {
      if (date === today() && t < nowMin()) continue;
      const who = ms.filter(m => isFree(m.id, date, t, t + a.min));
      if (who.length >= 2 && (!best || who.length > best.who.length)) best = { ...a, date, t, who };
    }
    if (best) out.push(best);
  }
  out.sort((x, y) => y.who.length - x.who.length || x.date.localeCompare(y.date) || y.min - x.min);
  if (!onePerDay) return out.slice(0, limit);
  // one per day, and different kinds of plans before repeating one
  const days = new Set(), kinds = new Set(), pick = [];
  for (const pass of [true, false]) for (const s of out) {
    if (pick.length >= limit || days.has(s.date) || (pass && kinds.has(s.name))) continue;
    pick.push(s); days.add(s.date); kinds.add(s.name);
  }
  return pick.sort((x, y) => x.date.localeCompare(y.date));
}

function importantOn(date) {
  const md = date.slice(5), out = [];
  if (HOLIDAYS[md]) out.push({ kind: 'holiday', label: HOLIDAYS[md], short: HOLIDAYS[md] });
  members().forEach(m => {
    if (m.birthday?.slice(5) === md) out.push({ kind: 'birthday', id: m.id, label: m.id === me ? 'Your Birthday' : `${firstName(m.name)}’s Birthday`, short: m.id === me ? 'You' : firstName(m.name) });
  });
  return out;
}
const comingUp = (n = 60, limit = 4) => nextDays(n).flatMap(date => importantOn(date).map(x => ({ ...x, date }))).slice(0, limit);

// ---------- photos ----------
const blobUrls = new Map();
const photoOk = p => typeof p === 'string' && p.length < 400000 && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(p);
function dataUrlSrc(d) {
  if (!blobUrls.has(d)) {
    let src = '';
    if (photoOk(d)) { const bin = atob(d.split(',')[1]), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); src = URL.createObjectURL(new Blob([u], { type: 'image/jpeg' })); }
    blobUrls.set(d, src);
  }
  return blobUrls.get(d);
}
function photoSrc(p) {
  if (p.blob instanceof Blob) { if (!blobUrls.has(p.id)) blobUrls.set(p.id, URL.createObjectURL(p.blob)); return blobUrls.get(p.id); }
  return typeof p.url === 'string' && p.url.startsWith(SUPABASE_URL + '/storage/') ? p.url : '';
}
function pickFiles(multiple) {
  return new Promise(res => {
    const inp = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*', multiple, hidden: true });
    inp.onchange = () => { res([...inp.files]); inp.remove(); };
    document.body.append(inp); inp.click();
  });
}
async function shrink(file, max, square) {
  const bmp = await createImageBitmap(file);
  let w = bmp.width, h = bmp.height, sx = 0, sy = 0, sw = w, sh = h;
  if (square) { const s = Math.min(w, h); sx = (w - s) / 2; sy = (h - s) / 2; sw = sh = s; w = h = max; }
  else { const k = Math.min(1, max / Math.max(w, h)); w = Math.round(w * k); h = Math.round(h * k); }
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
  c.getContext('2d').drawImage(bmp, sx, sy, sw, sh, 0, 0, w, h);
  return new Promise(r => c.toBlob(r, 'image/jpeg', .82));
}
const blobToDataUrl = b => new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); });

// ---------- UI state ----------
const TABS = [['home', 'Home', 'home'], ['calendar', 'Calendar', 'calendar'], ['hangouts', 'Plans', 'people'], ['albums', 'Albums', 'photo'], ['wishlists', 'Wishlists', 'gift']];
let tab = 'home', cal = new Date(), selDay = today(), pushed = null, calAnim = '';
cal.setDate(1);

// ---------- components ----------
const avatar = (m, s = 34) => {
  const src = m.photo && dataUrlSrc(m.photo);
  return `<span class="av" style="--c:${color(m.color)};--s:${s}px" aria-hidden="true">${src ? `<img src="${src}" alt="">` : esc(initials(m.name))}</span>`;
};
const stack = (ms, s = 26) => ms.length ? `<span class="stack">${ms.slice(0, 5).map(m => avatar(m, s)).join('')}</span>` : '';
const names = ms => { const n = ms.map(m => m.id === me ? 'You' : esc(firstName(m.name))); return n.length <= 2 ? n.join(' and ') : `${n.slice(0, 2).join(', ')} and ${n.length - 2} more`; };
const dateTile = (d, boxed) => `<div class="dtile ${boxed ? 'boxed' : ''}"><small>${fmt(d, { weekday: 'short' })}</small><b>${parse(d).getDate()}</b></div>`;
const HUES = ['#5856D6', '#FF2D55', '#FF9500', '#30B0C7', '#34C759', '#AF52DE', '#007AFF'];
const hue = id => HUES[[...String(id)].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7) % HUES.length];
const tile = (k, c) => `<span class="atile" style="--c:${c}">${ic(k)}</span>`;
const seg = (act, opts, cur, data = {}) => {
  const i = opts.findIndex(o => o[0] === cur);
  const attrs = Object.entries(data).map(([k, v]) => `data-${k}="${esc(v)}"`).join(' ');
  return `<div class="seg ${i < 0 ? 'none' : ''}" style="--n:${opts.length};--i:${Math.max(i, 0)}" role="radiogroup">${opts.map(([v, l], j) =>
    `<button type="button" role="radio" aria-checked="${j === i}" data-act="${act}" data-v="${v}" data-j="${j}" ${attrs}>${l}</button>`).join('')}</div>`;
};
const radioSeg = (name, opts, cur) => `<div class="seg radios" style="--n:${opts.length};--i:0">${opts.map(([v, l]) =>
  `<label><input type="radio" name="${name}" value="${v}" ${v === cur ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>`;
// every screen: nav bar, a small context line, the large title, then sections
const page = (title, body, right = '', left = '', eyebrow = '') => `
  <header class="nav"><div class="nav-side">${left}</div><div class="nav-title">${title}</div><div class="nav-side right">${right}</div></header>
  <div class="head"><div class="eyebrow">${eyebrow || '&nbsp;'}</div><h1 class="large">${title}</h1></div>${body}`;
const going = id => rsvps(id).filter(r => r.answer === 'yes').map(r => member(r.member));
const RSVP_L = { yes: 'Going', maybe: 'Maybe', no: 'Can’t go' };
// a plan, featured: same card on Home and in Plans
function planCard(e) {
  const g = going(e.id), mine = items.get(`${e.id}:${me}`)?.data.answer;
  return `<button class="hero" data-act="plan" data-id="${e.id}" style="--c:${hue(e.id)}">
    <div class="hero-top"><span class="pill">${rel(e.date)}${e.time ? ' · ' + fmtTime(e.time) : ''}</span>${mine ? `<span class="pill soft">${RSVP_L[mine]}</span>` : ''}</div>
    <div class="hero-title">${esc(e.title)}</div>
    ${e.place ? `<div class="hero-place">${ic('pin')}<span class="ellipsis">${esc(e.place)}</span></div>` : ''}
    <div class="hero-foot">${stack(g, 26)}<span>${g.length ? names(g) + ' going' : mine ? 'Tap for itinerary and photos' : 'Tap to RSVP'}</span></div>
  </button>`;
}
// a plan, in a list: date tile tinted with the plan's colour
const planRow = (e, sub) => `<button class="row" data-act="plan" data-id="${e.id}"><div class="dtile tinted" style="--c:${hue(e.id)}"><small>${fmt(e.date, { weekday: 'short' })}</small><b>${parse(e.date).getDate()}</b></div>
  <div class="grow"><div class="ellipsis">${esc(e.title)}</div><div class="sub ellipsis">${sub ?? `${fmtTime(e.time) || 'All day'}${e.place ? ' · ' + esc(e.place) : ''}`}</div></div>${CHEV}</button>`;
const suggRail = sugg => `<div class="rail">${sugg.map(s => `<button class="stile" style="--c:${s.c}" data-act="newEvent" data-date="${s.date}" data-time="${hm(s.t)}" data-title="${esc(s.name)}">
    <span class="stile-ic">${ic(s.icon)}</span><span class="stile-name">${s.name}</span>
    <span class="stile-when">${rel(s.date)}<br>${fmtRange([s.t, s.t + s.min])}</span>${stack(s.who, 22)}</button>`).join('')}</div>`;
const section = (title, body, action = '') => `<section class="sec"><div class="h2">${title}${action}</div>${body}</section>`;
const navBack = (title, right = '') => `<header class="nav"><div class="nav-side"><button class="cbtn glass" data-act="back" aria-label="Back">${ic('back')}</button></div><div class="nav-title">${title}</div><div class="nav-side right">${right}</div></header>`;
const plusBtn = (act, label, id = '') => `<button class="cbtn glass" data-act="${act}" ${id ? `data-id="${id}"` : ''} aria-label="${label}">${ic('plus')}</button>`;
const empty = (icon, title, text, btn = '') => `<div class="empty">${big(icon)}<b>${title}</b><p>${text}</p>${btn}</div>`;
const field = (label, name, val = '', type = 'text', ph = '', req = false, extra = '') =>
  `<label class="field"><span>${label}</span><input name="${name}" type="${type}" value="${esc(val)}" placeholder="${ph}" ${req ? 'required' : ''} ${extra}></label>`;
const select = (label, name, opts, cur) => `<label class="field"><span>${label}</span><select name="${name}">${opts.map(([v, l]) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`;
const toggle = (name, label, on, sub = '') => `<label class="row"><div class="grow">${label}${sub ? `<div class="sub">${sub}</div>` : ''}</div><input type="checkbox" class="sw" name="${name}" ${on ? 'checked' : ''}></label>`;
const swatches = cur => `<div class="swatches">${COLORS.map(c =>
  `<label><input type="radio" name="color" value="${c}" ${c === cur ? 'checked' : ''} aria-label="Color ${c}"><span style="background:${c}"></span></label>`).join('')}</div>`;
const tintRow = (act, label, data = '') => `<button type="button" class="row tint" data-act="${act}" ${data}>${label}</button>`;

// ---------- views ----------
function homeView() {
  const t = today(), ms = [member(me), ...friends()];
  const next = upcoming()[0], sugg = suggestions(nextDays(14)), up = comingUp();
  return `
    <header class="nav"><div class="nav-side"></div><div class="nav-title">${esc(circleName())}</div>
      <div class="nav-side right"><button class="cbtn glass" data-act="settings" aria-label="Settings">${avatar(member(me), 30)}</button></div></header>
    <div class="head"><div class="eyebrow">${fmt(t, { weekday: 'long', month: 'long', day: 'numeric' })}</div>
      <button class="large title-btn" data-act="circles" aria-label="Switch circle">${esc(circleName())}${svg(I.down)}</button></div>

    <div class="strip">${ms.map(m => `<button class="person" data-act="person" data-id="${m.id}">
        <span class="pav">${avatar(m, 60)}${freeOn(m.id, t) ? '<i class="free-badge" aria-label="Free today"></i>' : ''}</span>
        <span class="pname">${m.id === me ? 'You' : esc(firstName(m.name))}</span></button>`).join('')}
      <button class="person" data-act="share"><span class="av add" style="--s:60px">${svg(I.plus)}</span><span class="pname">Invite</span></button>
    </div>

    ${section('Up Next', next ? planCard(next) : empty('calendar', 'No Plans Yet', 'Pick a suggestion below or plan something.', '<button class="link" data-act="newEvent">Plan a Hangout</button>'),
      next ? '<button data-act="tab" data-tab="hangouts">See All</button>' : '')}

    ${section('Suggested Plans', sugg.length ? suggRail(sugg) + '<p class="foot">Based on when everyone’s free. Tap one to plan it.</p>'
      : empty('sun', 'No Suggestions Yet', 'Add when you’re free and Circle will suggest plans when friends’ times overlap.', '<button class="link" data-act="chat">Set Availability</button>'))}

    ${section('Today', `<div class="pad">
      ${seg('avail', [['free', 'I’m Free'], ['busy', 'Busy']], items.get(`${me}:${t}`)?.data.status, { date: t })}
      <div class="avail-line"><span class="sub">${esc(availText(me, t))}</span><button class="link" data-act="editAvail" data-date="${t}">Set Times</button></div></div>`)}

    ${up.length ? section('Coming Up', `<div class="list tiles">${up.map(x => `
      <button class="row" data-act="${x.kind === 'birthday' ? 'person' : 'tab'}" data-id="${x.id || ''}" data-tab="wishlists">${dateTile(x.date)}
        <div class="grow"><div>${esc(x.label)}</div><div class="sub">${x.date === t ? 'Today' : `In ${diffDays(t, x.date)} day${diffDays(t, x.date) > 1 ? 's' : ''}`}</div></div>${CHEV}</button>`).join('')}</div>`) : ''}`;
}

function calendarView() {
  const y = cal.getFullYear(), mo = cal.getMonth(), t = today(), ms = members();
  const start = new Date(y, mo, 1).getDay(), days = new Date(y, mo + 1, 0).getDate(), evs = events();
  let cells = '';
  for (let i = 0; i < start; i++) cells += '<span class="mday blank"></span>';
  for (let d = 1; d <= days; d++) {
    // Calendar-style cell: the number, then at most three dots. A soft green wash marks days most of the circle is free.
    const ds = ymd(new Date(y, mo, d)), free = ms.filter(m => freeOn(m.id, ds)).length, imp = importantOn(ds), plans = evs.filter(e => e.date === ds);
    const dots = [plans.length && 'ev', imp.some(x => x.kind === 'birthday') && 'birthday', imp.some(x => x.kind === 'holiday') && 'holiday'].filter(Boolean);
    const good = ms.length > 1 && free >= Math.max(2, Math.ceil(ms.length / 2)) && ds >= t;
    const cls = [ds === t && 'today', ds === selDay && 'sel', ds < t && 'past', good && 'good'].filter(Boolean).join(' ');
    const what = [...imp.map(x => x.label), ...plans.map(e => e.title)].map(esc).join(', ');
    cells += `<button class="mday ${cls}" data-act="pickDay" data-date="${ds}" aria-label="${fmt(ds, { weekday: 'long', month: 'long', day: 'numeric' })}. ${free} free${what ? '. ' + what : ''}">
      <span class="n">${d}</span><span class="dots">${dots.map(k => `<i class="${k}"></i>`).join('')}</span></button>`;
  }
  const d = selDay, dayEvs = evs.filter(e => e.date === d), imp = importantOn(d), sugg = suggestions([d], 3, false);
  // the month is the title, like Calendar; arrows live in the bar
  return page(cal.toLocaleDateString(undefined, { month: 'long' }), `
    <div class="mgrid ${calAnim}">${WD.map(w => `<span class="wd">${w[0]}</span>`).join('')}${cells}</div>
    <div class="legend"><span><i class="good-key"></i>Most friends free</span><span><i class="dot ev"></i>Plan</span><span><i class="dot birthday"></i>Birthday</span><span><i class="dot holiday"></i>Holiday</span></div>

    ${section(fmt(d, { weekday: 'long', month: 'long', day: 'numeric' }), `<div class="list tiles">
      ${imp.map(x => `<button class="row" data-act="${x.kind === 'birthday' ? 'person' : 'tab'}" data-id="${x.id || ''}" data-tab="wishlists">
        ${tile('gift', x.kind === 'birthday' ? '#FF2D55' : '#FF3B30')}<div class="grow">${esc(x.label)}</div><span class="val">Wishlist</span>${CHEV}</button>`).join('')}
      ${dayEvs.map(e => planRow(e)).join('')}
      <button class="row" data-act="editAvail" data-date="${d}">${tile('clock', '#007AFF')}<div class="grow"><div>Your Availability</div><div class="sub">${esc(availText(me, d))}</div></div>${CHEV}</button>
      <button class="row" data-act="chat">${tile('bubble', '#34C759')}<div class="grow"><div>Tell Circle When You’re Free</div><div class="sub">Type it like a message</div></div>${CHEV}</button>
    </div>`)}
    ${section('Who’s Free', timeline(d))}
    ${sugg.length ? section('Ideas for This Day', suggRail(sugg)) : ''}
    <div class="actions"><button class="btn" data-act="newEvent" data-date="${d}">Plan a Hangout</button></div>`,
    `<button class="cbtn glass" data-act="month" data-n="-1" aria-label="Previous month">${ic('back')}</button><button class="cbtn glass" data-act="month" data-n="1" aria-label="Next month">${ic('chevR')}</button>`,
    `<button class="tbtn glass" data-act="goToday">Today</button>`, `${y} · ${members().filter(m => freeOn(m.id, t)).length} free today`);
}

function timeline(date) {
  const ms = [member(me), ...friends()], S = 480, E = 1440, W = E - S;
  const pct = m => ((Math.min(Math.max(m, S), E) - S) / W * 100).toFixed(2);
  const bars = (sl, c) => sl.map(([a, b]) => `<i style="left:${pct(a)}%;width:${(pct(b) - pct(a)).toFixed(2)}%;--c:${c}"></i>`).join('');
  let ov = '';
  for (let m = S; m < E; m += 30) {
    const n = ms.filter(x => isFree(x.id, date, m, m + 30)).length;
    if (n >= 2) ov += `<i style="left:${pct(m)}%;width:${(30 / W * 100).toFixed(2)}%;opacity:${(.3 + .7 * n / ms.length).toFixed(2)}"></i>`;
  }
  const hours = [8, 12, 16, 20, 24];
  return `<div class="tl">
    <div class="tl-row"><span class="tl-name"><b>Everyone</b></span><div class="tl-track ov">${ov}</div></div>
    ${ms.map(m => `<div class="tl-row"><span class="tl-name ellipsis">${m.id === me ? 'You' : esc(firstName(m.name))}</span><div class="tl-track">${bars(slotsOf(m.id, date), color(m.color))}</div></div>`).join('')}
    <div class="tl-axis">${hours.map(h => `<span style="left:${pct(h * 60)}%">${H24 ? `${h}:00` : new Date(2000, 0, 1, h % 24).toLocaleTimeString(undefined, { hour: 'numeric' })}</span>`).join('')}</div>
  </div>`;
}

function wishRow(w) {
  const mine = w.owner === me, domain = safeUrl(w.url) ? new URL(w.url).hostname.replace(/^www\./, '') : '';
  const claim = mine ? '' : !w.claimedBy ? `<button class="cap" data-act="claim" data-id="${w.id}" aria-label="Claim ${esc(w.title)}">Claim</button>`
    : w.claimedBy === me ? `<button class="cap done" data-act="claim" data-id="${w.id}" aria-label="Unclaim ${esc(w.title)}">${ic('check')}Claimed</button>`
    : '<span class="cap off">Taken</span>';
  return `<div class="wish ${!mine && w.claimedBy ? 'claimed' : ''}">
    <button class="wish-main" ${mine ? `data-act="editWish" data-id="${w.id}"` : 'disabled'}>
      <div class="grow"><div class="t">${esc(w.title)}</div>
        ${w.price || domain ? `<div class="sub">${[esc(w.price), esc(domain)].filter(Boolean).join(' · ')}</div>` : ''}
        ${w.note ? `<div class="sub note">${esc(w.note)}</div>` : ''}</div>${mine ? CHEV : ''}
    </button>
    ${domain && !mine ? `<a class="ibtn" href="${esc(w.url)}" target="_blank" rel="noopener noreferrer" aria-label="Open link">${ic('link')}</a>` : ''}${claim}</div>`;
}
const wishGroups = list => OCCASIONS.map(([k, l]) => [l, list.filter(w => (w.occasion || 'any') === k)]).filter(g => g[1].length)
  .map(([l, ws]) => `<div class="sub-h">${l}</div><div class="list">${ws.map(wishRow).join('')}</div>`).join('');

const activeSanta = () => all('santa').filter(s => s.date >= addDays(today(), -3)).sort((a, b) => (b.created || '').localeCompare(a.created || ''))[0];
function santaCard() {
  const s = activeSanta();
  if (!s) return `<div class="list tiles"><button class="row" data-act="santa">${tile('gift', '#FF3B30')}<div class="grow"><div>Start a Secret Santa</div><div class="sub">Draw names so everyone gives one gift</div></div>${CHEV}</button></div>`;
  const to = s.pairs?.[me], who = to && member(to);
  return `<div class="hero santa" style="--c:#E0352B">
    <div class="hero-top"><span class="pill">${s.budget ? `${esc(s.budget)} · ` : ''}${fmt(s.date, { month: 'short', day: 'numeric' })} · ${Object.keys(s.pairs || {}).length} people</span>
      ${s.by === me ? `<button class="pill btnpill" data-act="santa" data-id="${s.id}">Edit</button>` : ''}</div>
    ${s.title && s.title !== 'Secret Santa' ? `<div class="hero-sub">${esc(s.title)}</div>` : ''}
    ${who ? `<button class="santa-to" data-act="person" data-id="${to}">${avatar(who, 40)}<div class="grow"><div class="hero-label">You’re getting a gift for</div><div class="hero-title">${esc(firstName(who.name))}</div></div>${ic('chevR')}</button>`
      : `<p class="hero-label">You weren’t in the draw. Ask ${esc(firstName(member(s.by).name))} to draw names again.</p>`}
  </div>`;
}

function wishlistsView() {
  const mine = wishes(me), fr = friends();
  return page('Wishlists', `
    ${section('Secret Santa', santaCard())}
    ${section('My Lists', mine.length ? wishGroups(mine) + '<p class="foot">Friends can claim items so nobody buys the same thing. You won’t see what’s been claimed.</p>'
      : empty('gift', 'No Items Yet', 'Add things you’d like for birthdays, Christmas, Secret Santa and more.', '<button class="link" data-act="editWish">Add Item</button>'),
      '<button data-act="editWish">Add</button>')}
    ${section('Friends', fr.length ? `<div class="list people">${fr.map(f => {
      const n = wishes(f.id).length, b = f.birthday && daysToBirthday(f.birthday);
      return `<button class="row" data-act="person" data-id="${f.id}">${avatar(f)}
        <div class="grow"><div>${esc(f.name)}</div><div class="sub">${n} item${n === 1 ? '' : 's'}${f.birthday && b <= 30 ? ` · Birthday ${b === 0 ? 'today' : `in ${b} days`}` : ''}</div></div>${CHEV}</button>`;
    }).join('')}</div>` : empty('people', 'No Friends Yet', 'Invite friends to see their wishlists.', '<button class="link" data-act="share">Invite Friends</button>'))}`,
    plusBtn('editWish', 'Add item'), '', `${mine.length} item${mine.length === 1 ? '' : 's'} on your list`);
}

function personView(id) {
  const f = member(id), ws = wishes(id), b = f.birthday && daysToBirthday(f.birthday), days = nextDays(7);
  return `${navBack(esc(f.name))}
    <div class="profile-head">${avatar(f, 84)}<h1>${esc(f.name)}</h1>
      ${f.birthday ? `<div class="sub">${b === 0 ? 'Birthday today' : `Birthday ${bdayText(f.birthday)} · in ${b} days`}</div>` : ''}</div>
    <div class="h2">This Week</div>
    <div class="week">${days.map(d => { const s = slotsOf(id, d); return `<div class="wk ${s.length ? 'on' : ''}"><small>${fmt(d, { weekday: 'narrow' })}</small><b>${parse(d).getDate()}</b><span>${s.length ? (isAllDay(s) ? 'All day' : fmtMin(s[0][0]).replace(':00', '')) : '–'}</span></div>`; }).join('')}</div>
    <div class="h2">Wishlist</div>
    ${ws.length ? wishGroups(ws) + `<p class="foot">${esc(firstName(f.name))} can’t see which items are claimed.</p>` : empty('gift', 'No Items', `${esc(firstName(f.name))} hasn’t added anything yet.`)}
    ${cloud && cur().owner && id !== me && items.get(id)?.kind === 'member' ? `<div class="list inset gap"><button class="row danger" data-act="removeMember" data-id="${esc(id)}">Remove from ${esc(circleName())}</button></div>` : ''}`;
}

function hangoutsView() {
  const up = upcoming(), past = events().filter(e => e.date < today()).reverse().slice(0, 8), sugg = suggestions(nextDays(14));
  return page('Plans', `
    ${up.length ? `<div class="stackv">${up.map(planCard).join('')}</div>` : empty('people', 'No Plans', 'Plan something and your friends can RSVP.', '<button class="link" data-act="newEvent">New Plan</button>')}
    ${sugg.length ? section('Ideas', suggRail(sugg) + '<p class="foot">Times when most of your circle is free.</p>') : ''}
    ${past.length ? section('Past', `<div class="list tiles">${past.map(e => planRow(e, `${photosIn('album:' + e.id).length} photos`)).join('')}</div>`) : ''}`,
    plusBtn('newEvent', 'New plan'), '', up.length ? `${up.length} upcoming` : '');
}

function planView(id) {
  const e = items.get(id)?.kind === 'event' ? { ...items.get(id).data, id } : null;
  if (!e) return navBack('Plan') + empty('people', 'Plan Deleted', 'This plan no longer exists.');
  const st = stopsOf(id), g = going(id), n = photosIn('album:' + id).length;
  return `${navBack(esc(e.title), e.by === me ? `<button class="tbtn glass" data-act="editEvent" data-id="${id}">Edit</button>` : '')}
    <div class="band" style="--c:${hue(id)}">
      <div class="eyebrow">${fmt(e.date, { weekday: 'long', month: 'long', day: 'numeric' })}${e.time ? ' · ' + fmtTime(e.time) : ''}</div>
      <h1 class="large">${esc(e.title)}</h1>
      ${e.place ? `<div class="band-maps"><a class="hero-place" href="${mapsUrl(e.place)}" ${mapAttrs}>${ic('pin')}<span class="ellipsis">${esc(e.place)}</span></a>
        <a class="pill" href="${dirUrl('', st[0]?.place || e.place)}" ${mapAttrs}>Directions</a></div>` : ''}
      ${e.note ? `<p class="band-note">${esc(e.note)}</p>` : ''}
    </div>
    ${section('Are You Going?', `<div class="pad">
      ${seg('rsvp', [['yes', 'Going'], ['maybe', 'Maybe'], ['no', 'Can’t Go']], items.get(`${id}:${me}`)?.data.answer, { event: id })}
      <div class="ev-going">${stack(g)}<span class="sub">${g.length ? `${names(g)} ${g.length === 1 ? 'is' : 'are'} going` : 'Nobody has said they’re going yet'}</span></div></div>`)}
    <section class="sec"><div class="h2">Itinerary ${st.length ? `<button data-act="addStop" data-id="${id}">Add Stop</button>` : ''}</div>
    ${st.length ? `<div class="itin">${st.map((s, i) => {
      const prev = st[i - 1];
      return `${prev?.place && s.place ? `<a class="leg" href="${dirUrl(prev.place, s.place)}" ${mapAttrs}>${ic('route')}<span>Directions from ${esc(prev.place)}</span></a>` : ''}
      <div class="stop">
        <div class="stop-time">${s.time ? fmtTime(s.time) : ''}</div><i class="stop-dot" aria-hidden="true"></i>
        <button class="stop-body" data-act="editStop" data-id="${s.id}" data-event="${id}"><b>${esc(s.title)}</b>${s.place ? `<div class="sub">${esc(s.place)}</div>` : ''}${s.note ? `<div class="sub note">${esc(s.note)}</div>` : ''}</button>
        ${s.place ? `<a class="ibtn" href="${mapsUrl(s.place)}" ${mapAttrs} aria-label="Open ${esc(s.place)} in Maps">${ic('pin')}</a>` : ''}
      </div>`;
    }).join('')}</div><p class="foot">Anyone in the circle can add or change stops. Tap a stop to edit it.</p>`
      : empty('route', 'No Stops Yet', 'Add where you’ll meet, where you’re going next and what you’ll do there.', `<button class="link" data-act="addStop" data-id="${id}">Add First Stop</button>`)}
    </section>
    ${section('Reminder', `<div class="list tiles">
      <label class="row">${tile('bell', '#FF3B30')}<div class="grow">Remind Me</div>
        <select class="remind" data-id="${id}" aria-label="Remind me">${REMIND.map(([v, l]) => `<option value="${v}" ${v === remindOf(e) ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <button class="row" data-act="addCal" data-id="${id}">${tile('calendar', '#007AFF')}<div class="grow">Add to Calendar</div>${CHEV}</button>
    </div><p class="foot">${remindNote()}</p>`)}
    ${section('Photos', `<div class="list tiles"><button class="row" data-act="album" data-id="album:${id}">${tile('photo', '#FF9500')}<div class="grow">Shared Album</div><span class="val">${n ? `${n} photo${n > 1 ? 's' : ''}` : 'Add photos'}</span>${CHEV}</button></div>`)}`;
}

function stopSheet({ id, event }) {
  const s = (id && items.get(id)?.data) || {}, e = items.get(event)?.data || {}, last = stopsOf(event).at(-1);
  openSheet({
    title: id ? 'Edit Stop' : 'New Stop', done: id ? 'Save' : 'Add',
    body: `<div class="list">${field('What', 'title', s.title, 'text', 'Coffee, Meet up, Karaoke…', true)}${field('Time', 'time', s.time || (!id && !last ? e.time : ''), 'time')}</div>
    <div class="list">${field('Place', 'place', s.place, 'text', 'Name or address')}${field('Notes', 'note', s.note, 'text', 'Book a table, bring cash…')}</div>
    <p class="foot">Add a place to get directions from the previous stop in Apple Maps.</p>
    ${id ? `<button type="button" class="btn red" data-act="delStop" data-id="${id}">Delete Stop</button>` : ''}`,
    onDone: v => put('stop', id || uid(), { ...s, ...v, event, by: s.by || me, created: s.created || new Date().toISOString() }),
  });
}

function albumMeta(id) {
  const a = items.get(id)?.kind === 'album' ? items.get(id).data : null;
  if (a) return a;
  const e = id.startsWith('album:') && items.get(id.slice(6))?.data;
  return e ? { title: e.title, event: id.slice(6), created: e.date } : { title: 'Album' };
}
function albumsView() {
  const ids = new Set([...all('album').map(a => a.id), ...all('photo').map(p => p.album)]);
  const list = [...ids].map(id => { const ps = photosIn(id); return { id, ...albumMeta(id), ps, last: ps.at(-1)?.created || albumMeta(id).created || '' }; })
    .sort((a, b) => b.last.localeCompare(a.last));
  return page('Albums', list.length ? `<div class="albums">${list.map(a => `<button class="album" data-act="album" data-id="${a.id}">
      <span class="cover">${a.ps.length ? `<img src="${photoSrc(a.ps.at(-1))}" alt="" loading="lazy">` : big('photo')}</span>
      <b class="ellipsis">${esc(a.title)}</b><span class="sub">${a.ps.length} photo${a.ps.length === 1 ? '' : 's'}</span></button>`).join('')}</div>`
    : empty('photo', 'No Albums', 'Make an album or add photos to a plan to share them with your circle.', '<button class="link" data-act="newAlbum">New Album</button>'),
    plusBtn('newAlbum', 'New album'), '', list.length ? `${list.length} album${list.length === 1 ? '' : 's'}` : '');
}
function albumView(id) {
  const a = albumMeta(id), ps = photosIn(id);
  const on = sel?.album === id;
  if (!on) warmBlobs(ps);
  const nav = on
    ? `<header class="nav"><div class="nav-side"><button class="tbtn glass" data-act="selAll">${sel.ids.size === ps.length ? 'Deselect All' : 'Select All'}</button></div><div class="nav-title" style="opacity:1;transform:none">${sel.ids.size ? `${sel.ids.size} Selected` : 'Select Items'}</div><div class="nav-side right"><button class="tbtn glass" data-act="selDone">Cancel</button></div></header>`
    : navBack(esc(a.title), `${ps.length ? '<button class="tbtn glass" data-act="selStart">Select</button>' : ''}${plusBtn('addPhotos', 'Add photos', id)}`);
  return `${nav}
    <div class="head"><div class="eyebrow">${ps.length} photo${ps.length === 1 ? '' : 's'}${a.event ? ' · ' + fmt(items.get(a.event)?.data.date || today(), { month: 'long', day: 'numeric' }) : ''}</div><h1 class="large">${esc(a.title)}</h1></div>
    ${ps.length ? `<div class="pgrid ${on ? 'selecting' : ''}">${ps.map((p, i) => `<button data-act="${on ? 'selToggle' : 'viewPhoto'}" data-id="${id}" data-i="${i}" data-pid="${p.id}"
        class="${on && sel.ids.has(p.id) ? 'picked' : ''}" aria-label="Photo ${i + 1}" ${on ? `aria-pressed="${sel.ids.has(p.id)}"` : ''}><img src="${photoSrc(p)}" alt="" loading="lazy"><i class="check" aria-hidden="true">${ic('check')}</i></button>`).join('')}</div>
      ${on ? '' : `<p class="foot">Tap Select to save or delete several photos at once.</p>`}`
      : empty('photo', 'No Photos', 'Add photos so everyone in the circle can see and save them.', `<button class="link" data-act="addPhotos" data-id="${id}">Add Photos</button>`)}`;
}

function settingsView() {
  const p = member(me), t = localStorage.getItem('circle:theme') || 'system';
  const set = Object.keys(profile?.weekly || {}).filter(d => profile.weekly[d]?.length).length;
  return `${navBack('Settings')}<div class="head"><div class="eyebrow">${circles.length} circle${circles.length === 1 ? '' : 's'}</div><h1 class="large">Settings</h1></div>
    <div class="list inset"><button class="row prof" data-act="profile">${avatar(p, 56)}<div class="grow"><div class="title">${esc(p.name)}</div><div class="sub">Name, Photo, Birthday</div></div>${CHEV}</button></div>
    <div class="sec-h">Appearance</div>
    <div class="pad">${seg('theme', [['system', 'Automatic'], ['light', 'Light'], ['dark', 'Dark']], t)}</div>
    <div class="sec-h">Availability</div>
    <div class="list inset">
      <button class="row" data-act="week">${tile('clock', '#007AFF')}<div class="grow">Usual Week</div><span class="val">${set ? `${set} day${set > 1 ? 's' : ''}` : 'Not set'}</span>${CHEV}</button>
      <button class="row" data-act="chat">${tile('bubble', '#34C759')}<div class="grow">Availability Assistant</div>${CHEV}</button>
    </div>
    <div class="sec-h">Circles</div>
    <div class="list inset">${circles.map(c => `<button class="row" data-act="switchCircle" data-code="${esc(c.code)}">${tile('people', '#5856D6')}<div class="grow">${esc(c.name || (c.code === group ? circleName() : 'My Circle'))}</div>${c.code === group ? `<span class="tick">${ic('check')}</span>` : ''}</button>`).join('')}
      ${tintRow('newCircle', 'New Circle…')}${tintRow('joinCircle', 'Join a Circle…')}</div>
    <div class="sec-h">${esc(circleName())}</div>
    <div class="list inset">
      <button class="row" data-act="renameCircle"><div class="grow">Name</div><span class="val">${esc(circleName())}</span>${CHEV}</button>
      <div class="row"><div class="grow">Invite Code</div><span class="code">${esc(cur().invite || group)}</span></div>
      ${tintRow('share', 'Invite Friends…')}${cloud && cur().owner ? tintRow('changeCode', 'Change Invite Code…') : ''}
    </div>
    ${cloud && cur().profileCode ? `<div class="list inset gap"><div class="row"><div class="grow">Your Profile Code</div><span class="code">${esc(cur().profileCode)}</span></div></div>
    <p class="foot">Keep this private. You’ll need it to get your profile back on a new phone, or after adding Circle to your Home Screen.</p>` : ''}
    <p class="foot">${cloud ? 'Synced with your circles.' : 'Data is stored on this device only. Add Supabase keys in config.js to sync with friends.'}</p>
    <div class="list inset gap"><button class="row danger" data-act="leave">Leave ${esc(circleName())}</button></div>`;
}

const PUSH = { person: personView, album: albumView, settings: settingsView, plan: planView };

function render() {
  if (!group || !items.has(me)) return;
  $('#home').innerHTML = homeView();
  $('#calendar').innerHTML = calendarView();
  $('#hangouts').innerHTML = hangoutsView();
  $('#albums').innerHTML = albumsView();
  $('#wishlists').innerHTML = wishlistsView();
  if (pushed) $('#detail').innerHTML = PUSH[pushed.view](pushed.id);
  calAnim = '';
  scheduleReminders();
}

function renderTabs() {
  $('.tabbar').innerHTML = `<div class="tabs" style="--n:${TABS.length}"><span class="tab-ind"></span>${TABS.map(([id, l, k]) =>
    `<button data-act="tab" data-tab="${id}" aria-label="${l}"><svg viewBox="0 0 24 24" aria-hidden="true">${I[k]}</svg></button>`).join('')}</div>`;
  lens.x = null; syncTabs(); lensGestures();
}
// The selection "lens": glides on a spring, stretches with its speed like liquid, and can be dragged along the bar.
const lens = { x: null, run: 0 };
const lensW = () => ($('.tabs').clientWidth - 8) / TABS.length;
function setLens(x, v = 0, lift = false) {
  const st = Math.min(.45, Math.abs(v) / 2500);
  $('.tab-ind').style.transform = `translateX(${x}px) scale(${(1 + st) * (lift ? 1.12 : 1)}, ${(1 - st * .35) * (lift ? 1.12 : 1)})`;
  lens.x = x;
}
function moveLens(i) {
  const to = i * lensW(), run = ++lens.run;
  if (lens.x === null || matchMedia('(prefers-reduced-motion: reduce)').matches) return setLens(to);
  let px = lens.x, pt = performance.now();
  spring(lens.x, to, 0, x => {
    if (run !== lens.run) return;
    const now = performance.now(), v = (x - px) / Math.max(1, now - pt) * 1000; px = x; pt = now;
    setLens(x, v);
  }, { response: .5, bounce: .22 });
}
function lensGestures() {
  const bar = $('.tabs'); let g = null, swallow = false;
  bar.addEventListener('pointerdown', e => { g = { x0: e.clientX, on: false, px: e.clientX, pt: e.timeStamp }; $('.tab-ind').classList.add('lift'); setLens(lens.x, 0, true); });
  bar.addEventListener('pointermove', e => {
    if (!g) return;
    if (!g.on && Math.abs(e.clientX - g.x0) < 8) return;
    if (!g.on) { g.on = true; bar.setPointerCapture(e.pointerId); lens.run++; }
    const r = bar.getBoundingClientRect(), w = lensW();
    const raw = e.clientX - r.left - 4 - w / 2, max = w * (TABS.length - 1);
    const x = raw < 0 ? -rubber(-raw, 12) : raw > max ? max + rubber(raw - max, 12) : raw; // resists past the ends
    const v = (e.clientX - g.px) / Math.max(1, e.timeStamp - g.pt) * 1000; g.px = e.clientX; g.pt = e.timeStamp;
    setLens(x, v, true);
  });
  const up = e => {
    if (!g) return;
    $('.tab-ind').classList.remove('lift');
    if (g.on) {
      const r = bar.getBoundingClientRect(), i = Math.max(0, Math.min(TABS.length - 1, Math.floor((e.clientX - r.left - 4) / lensW())));
      swallow = true; TABS[i][0] === tab ? moveLens(i) : showTab(TABS[i][0]);
    } else setLens(lens.x);
    g = null;
  };
  bar.addEventListener('pointerup', up); bar.addEventListener('pointercancel', up);
  bar.addEventListener('click', e => { if (swallow) { swallow = false; e.stopPropagation(); } }, true);
}
addEventListener('resize', () => { if ($('.tab-ind')) { lens.x = null; syncTabs(); } });
function syncTabs() {
  moveLens(TABS.findIndex(t => t[0] === tab));
  document.querySelectorAll('.tabs button').forEach(b => { const on = b.dataset.tab === tab; b.classList.toggle('on', on); on ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'); });
}

// ---------- sheet ----------
let sheetDone = null;
function openSheet({ title, body, done = 'Done', onDone, hideDone }) {
  $('#sheet-title').textContent = title;
  $('#sheet-done').setAttribute('aria-label', done);
  $('#sheet-done').hidden = !!hideDone;
  $('#sheet-body').innerHTML = body;
  $('#sheet-body').scrollTop = 0;
  sheetDone = onDone;
  document.body.classList.add('sheet-open');
}
function closeSheet() {
  document.activeElement?.blur(); document.body.classList.remove('sheet-open');
  if (pickResolve) { const r = pickResolve; pickResolve = null; r(undefined); } // closed without choosing
}
// "Is one of these you?" when joining a circle that already has people in it
let pickResolve = null;
function whoAreYou(ms) {
  return new Promise(resolve => {
    openSheet({
      title: 'Join Circle', hideDone: true,
      body: `<p class="lead">Been in this circle before, on another phone or in Safari? Tap your name and enter your profile code to keep your profile, wishlist and plans. Lost it? Join as new and ask the person who made the circle to remove your old profile.</p>
        <div class="list people">${ms.sort((a, b) => a.name.localeCompare(b.name)).map(m => `<button type="button" class="row" data-act="pickMe" data-id="${m.id}">${avatar(m)}<div class="grow">${esc(m.name)}</div>${CHEV}</button>`).join('')}</div>
        <div class="list">${tintRow('pickMe', 'I’m New Here', 'data-id=""')}</div>`,
    });
    pickResolve = resolve;
  });
}
$('#sheet').addEventListener('submit', async e => {
  e.preventDefault();
  const bad = e.target.querySelector(':invalid');
  if (bad) { bad.focus(); return toast(`${bad.closest('label')?.querySelector('span')?.textContent || 'A field'} is required`); }
  const v = Object.fromEntries(new FormData(e.target));
  for (const k in v) if (typeof v[k] === 'string' && k !== 'photo') v[k] = v[k].trim().slice(0, 500);
  if ((await sheetDone?.(v)) !== false) closeSheet();
});

function editWish({ id } = {}) {
  const w = (id && items.get(id)?.data) || {};
  openSheet({
    title: id ? 'Edit Item' : 'New Item', done: id ? 'Save' : 'Add',
    body: `<div class="list">
      ${field('Item', 'title', w.title, 'text', 'Required', true)}
      ${select('For', 'occasion', OCCASIONS, w.occasion || 'any')}
    </div>
    <div class="list">
      ${field('Price', 'price', w.price, 'text', 'Optional')}
      ${field('Link', 'url', w.url, 'url', 'https://', false, 'inputmode="url" autocapitalize="off" autocorrect="off"')}
      ${field('Notes', 'note', w.note, 'text', 'Size, color…')}
    </div>
    ${id ? `<button type="button" class="btn red" data-act="delWish" data-id="${id}">Delete Item</button>` : ''}`,
    onDone: v => {
      if (v.url && !safeUrl(v.url)) { toast('Links must start with https://'); return false; }
      if (!OCCASIONS.some(o => o[0] === v.occasion)) v.occasion = 'any';
      put('wish', id || uid(), { ...w, ...v, owner: me, created: w.created || new Date().toISOString() });
    },
  });
}

function editEvent({ id, date, time, title } = {}) {
  const e = (id && items.get(id)?.data) || { date: date || today(), time: time || '', title: title || '' };
  const ms = members(), free = ms.filter(m => freeOn(m.id, e.date)).length;
  openSheet({
    title: id ? 'Edit Plan' : 'New Plan', done: id ? 'Save' : 'Add',
    body: `<div class="list">${field('Title', 'title', e.title, 'text', 'Required', true)}${field('Location', 'place', e.place, 'text', 'Optional')}</div>
    <div class="list">${field('Date', 'date', e.date, 'date', '', true)}${field('Time', 'time', e.time, 'time')}</div>
    <div class="list">${field('Notes', 'note', e.note, 'text', 'Optional')}</div>
    ${id ? '' : `<p class="foot">${free} of ${ms.length} people are free on ${fmt(e.date, { month: 'long', day: 'numeric' })}.</p>`}
    ${id ? `<button type="button" class="btn red" data-act="delEvent" data-id="${id}">Delete Plan</button>` : ''}`,
    onDone: v => {
      const eid = id || uid();
      put('event', eid, { ...e, ...v, by: e.by || me });
      if (!id) {
        put('rsvp', `${eid}:${me}`, { event: eid, member: me, answer: 'yes' });
        if (v.place) put('stop', uid(), { event: eid, title: 'Meet up', time: v.time, place: v.place, by: me, created: new Date().toISOString() });
        setTimeout(() => push('plan', eid), 350);
      }
    },
  });
}

function editAvail(date) {
  const a = items.get(`${me}:${date}`)?.data || {}, slots = a.slots || [];
  const has = k => slots.some(s => s[0] === PRESETS[k][0] && s[1] === PRESETS[k][1]);
  const custom = slots.find(s => !Object.values(PRESETS).some(p => p[0] === s[0] && p[1] === s[1]));
  openSheet({
    title: fmt(date, { weekday: 'short', month: 'short', day: 'numeric' }), done: 'Save',
    body: `<div class="pad">${radioSeg('mode', [['', 'Usual'], ['free', 'Free'], ['busy', 'Busy']], a.status || '')}</div>
    <p class="foot mode-usual">${esc(availText(me, date).replace(' · usual', ''))} — from your usual week.</p>
    <div class="times">
      <div class="sec-h">When are you free?</div>
      <div class="list">${toggle('allday', 'All Day', a.status === 'free' && !slots.length)}
        ${Object.entries(PRESETS).map(([k, p]) => toggle(k, p[2], has(k), p[3])).join('')}</div>
      <div class="sec-h">Custom Time</div>
      <div class="list">${field('From', 'from', custom ? hm(custom[0]) : '', 'time')}${field('To', 'to', custom ? hm(custom[1]) : '', 'time')}</div>
    </div>`,
    onDone: v => {
      const key = `${me}:${date}`;
      if (v.mode !== 'free') return put('avail', key, { member: me, date, status: v.mode === 'busy' ? 'busy' : '', slots: [] });
      const s = v.allday ? [] : Object.keys(PRESETS).filter(k => v[k]).map(k => PRESETS[k].slice(0, 2));
      if (!v.allday && v.from && v.to) {
        const f = toMin(v.from), t = toMin(v.to) || 1440;
        if (t <= f) { toast('End time must be after start time'); return false; }
        s.push([f, t]);
      }
      put('avail', key, { member: me, date, status: 'free', slots: merge(s) }); // no slots = all day
    },
  });
}

async function updateProfile(patch) {
  profile = { ...profile, ...patch }; saveProfile();
  await Promise.all(circles.map(c => put('member', c.me, { ...(c.code === group ? items.get(me)?.data : {}), ...profile }, c.code)));
}

function editWeek() {
  const w = profile.weekly || {};
  const on = (d, k) => (w[d] || []).some(s => s[0] <= PRESETS[k][0] && s[1] >= PRESETS[k][1]);
  openSheet({
    title: 'Usual Week', done: 'Save',
    body: `<p class="foot">When are you usually free? Days you set on the calendar override this.</p>
    <div class="list">${[1, 2, 3, 4, 5, 6, 0].map(d => `<div class="row"><div class="grow">${WD[d]}</div>
      <div class="chips">${Object.entries(PRESETS).map(([k, p]) => `<label><input type="checkbox" name="w${d}${k}" ${on(d, k) ? 'checked' : ''}><span>${p[2]}</span></label>`).join('')}</div></div>`).join('')}</div>
    <div class="list">${tintRow('chat', 'Describe It in Words Instead…')}</div>`,
    onDone: v => {
      const weekly = {};
      for (let d = 0; d < 7; d++) { const s = Object.keys(PRESETS).filter(k => v[`w${d}${k}`]).map(k => PRESETS[k].slice(0, 2)); if (s.length) weekly[d] = merge(s); }
      updateProfile({ weekly });
    },
  });
}

function profileSheet() {
  const m = { ...profile, ...items.get(me).data };
  openSheet({
    title: 'Profile', done: 'Save',
    body: `<div class="profile-head">${avatar(m, 88)}
      <div class="photo-btns"><button type="button" class="link" data-act="pickAvatar">${m.photo ? 'Change Photo' : 'Add Photo'}</button>${m.photo ? '<button type="button" class="link" data-act="removeAvatar">Remove</button>' : ''}</div>
      <input type="hidden" name="photo" value="${esc(photoOk(m.photo) ? m.photo : '')}"></div>
    <div class="list">${field('Name', 'name', m.name, 'text', 'Required', true)}${field('Birthday', 'birthday', m.birthday, 'date')}</div>
    <div class="sec-h">Color</div><div class="list">${swatches(color(m.color))}</div>`,
    onDone: v => updateProfile({ name: v.name.slice(0, 40), birthday: v.birthday, color: color(v.color), photo: photoOk(v.photo) ? v.photo : '' }),
  });
}
async function pickAvatar(d, el) {
  const form = el.closest('form'), [f] = await pickFiles(false);
  if (!f) return;
  const url = await blobToDataUrl(await shrink(f, 240, true));
  form.photo.value = url;
  form.querySelector('.av').innerHTML = `<img src="${dataUrlSrc(url)}" alt="">`;
}

function santaSheet({ id } = {}) {
  const s = (id && items.get(id)?.data) || { title: 'Secret Santa', date: `${today().slice(0, 4)}-12-24` };
  if (!id && s.date < today()) s.date = addDays(s.date, 365);
  openSheet({
    title: id ? 'Secret Santa' : 'New Secret Santa', done: id ? 'Draw Again' : 'Draw Names',
    body: `<div class="list">${field('Name', 'title', s.title, 'text', 'Required', true)}${field('Budget', 'budget', s.budget, 'text', '$30')}${field('Exchange', 'date', s.date, 'date', '', true)}</div>
    <div class="sec-h">Who’s Playing</div>
    <div class="list">${members().map(m => toggle('p_' + m.id, `${esc(m.name)}${m.id === me ? ' (You)' : ''}`, !id || !!s.pairs?.[m.id])).join('')}</div>
    <p class="foot">Everyone only sees who they’re buying for. ${id ? 'Saving draws new names.' : ''}</p>
    ${id ? `<button type="button" class="btn red" data-act="delSanta" data-id="${id}">Delete Secret Santa</button>` : ''}`,
    onDone: v => {
      const ids = members().map(m => m.id).filter(i => v['p_' + i]);
      if (ids.length < 3) { toast('Secret Santa needs at least 3 people'); return false; }
      for (let i = ids.length - 1; i > 0; i--) { const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1); [ids[i], ids[j]] = [ids[j], ids[i]]; }
      const pairs = Object.fromEntries(ids.map((g, i) => [g, ids[(i + 1) % ids.length]])); // one loop → nobody draws themselves
      put('santa', id || uid(), { title: v.title, budget: v.budget, date: v.date, pairs, by: me, created: new Date().toISOString() });
    },
  });
}

// ---------- availability assistant (free, on-device) ----------
let chat = [], pending = null;
const bubble = m => `<div class="msg ${m.bot ? 'bot' : 'you'}"><div class="bub">${esc(m.text)}${m.lines ? `<ul>${m.lines.map(l => `<li>${esc(l)}</li>`).join('')}</ul>` : ''}</div>
  ${m.actions ? `<div class="msg-actions"><button type="button" class="cap" data-act="chatApply">Add to Calendar</button><button type="button" class="cap off" data-act="chatCancel">Cancel</button></div>` : ''}</div>`;
function renderChat() { const el = $('#chat'); if (!el) return; el.innerHTML = chat.map(bubble).join(''); $('#sheet-body').scrollTop = 1e6; }
function openChat() {
  if (!chat.length) chat = [{ bot: true, text: 'Tell me when you’re free and I’ll fill in your calendar. For example: “I’m free on Saturdays. I have school from 8 to 4 on weekdays.” Say “this Saturday” for just one day.' }];
  openSheet({
    title: 'Availability', hideDone: true,
    body: `<div class="chat" id="chat"></div>
      <div class="composer"><input name="msg" placeholder="Message" autocomplete="off" enterkeyhint="send" aria-label="Message"><button type="submit" class="send" aria-label="Send">${svg(I.up)}</button></div>`,
    onDone: v => { if (v.msg) chatSend(v.msg); return false; },
  });
  renderChat();
}
function chatSend(text) {
  chat.forEach(m => delete m.actions);
  chat.push({ text });
  const ops = parseAvailability(text, today());
  if (!ops.length) chat.push({ bot: true, text: 'I couldn’t find any days or times in that. Try something like “free Saturday afternoon” or “busy weekdays 9 to 5”.' });
  else { pending = previewOps(ops); chat.push({ bot: true, text: 'Here’s what I understood:', lines: pending.lines, actions: true }); }
  $('#sheet [name=msg]').value = '';
  renderChat();
}
function previewOps(ops) {
  const weekly = JSON.parse(JSON.stringify(profile.weekly || {})), dates = {}, touched = new Set();
  for (const op of ops) {
    const r = op.range || DAY;
    op.days?.forEach(d => { touched.add(d); weekly[d] = op.free ? merge([...(weekly[d] || []), r]) : subtract(weekly[d]?.length ? weekly[d] : [DAY], r); });
    if (op.date) { const cur = dates[op.date] ?? slotsOf(me, op.date); dates[op.date] = op.free ? merge([...cur, r]) : subtract(cur.length ? cur : [DAY], r); }
  }
  const groups = [];
  [1, 2, 3, 4, 5, 6, 0].filter(d => touched.has(d)).forEach(d => {
    const txt = slotText(weekly[d] || []), g = groups.find(x => x.txt === txt);
    g ? g.days.push(d) : groups.push({ txt, days: [d] });
  });
  const label = ds => ds.join() === '1,2,3,4,5' ? 'Weekdays' : ds.join() === '6,0' ? 'Weekends' : ds.length === 7 ? 'Every day' : ds.map(d => ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'][d]).join(', ');
  return { weekly, dates, lines: [...groups.map(g => `${label(g.days)}: ${g.txt}`), ...Object.entries(dates).map(([d, s]) => `${fmt(d, { weekday: 'short', month: 'short', day: 'numeric' })}: ${slotText(s)}`)] };
}
async function chatApply() {
  if (!pending) return;
  const { weekly, dates } = pending; pending = null;
  await updateProfile({ weekly });
  for (const [date, s] of Object.entries(dates)) put('avail', `${me}:${date}`, { member: me, date, status: s.length ? 'free' : 'busy', slots: isAllDay(s) ? [] : s });
  chat.forEach(m => delete m.actions);
  chat.push({ bot: true, text: 'Done — your calendar is updated. Anything else?' });
  renderChat();
}

// ---------- circles ----------
const makeCode = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), b => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('');
// forget the current circle on this phone (left it, or was removed), then show another or start over
async function dropCircle(msg) {
  if (msg) toast(msg);
  if (channel) { sb.removeChannel(channel); channel = null; }
  circles = circles.filter(c => c.code !== group); saveCircles();
  if (circles.length) { await switchCircle(circles[0].code); showTab('home', true); }
  else { localStorage.removeItem('circle:current'); location.href = location.pathname; }
}
async function switchCircle(code) {
  if (channel) { sb.removeChannel(channel); channel = null; }
  group = code; me = circles.find(c => c.code === code).me;
  localStorage.setItem('circle:current', code);
  await load(); subscribe(); back(); render();
}
async function enterCircle(code, isNew, name) {
  if (circles.some(c => c.code === code || c.invite === code)) { await switchCircle(circles.find(c => c.code === code || c.invite === code).code); return true; }
  if (cloud) {
    try { code = await joinRemote(code, isNew); if (!code) { toast('No circle with that code'); return false; } }
    catch (e) { console.warn(e); toast('Couldn’t reach Circle. Check your connection.'); return false; }
    if (circles.some(c => c.code === code)) { await switchCircle(code); return true; }
  }
  const prev = group;
  group = code; await load();
  const restore = async () => { group = prev; if (prev) await load(); };
  if (!isNew && cloud && !all('member').length) { await restore(); toast('No circle with that code'); return false; }
  // already in this circle on another phone, or in Safari before adding to the Home Screen? pick yourself instead of appearing twice
  const pick = isNew || !all('member').length ? null : await whoAreYou(all('member'));
  if (pick === undefined) { await restore(); return false; }
  if (pick && cloud) { // prove it's you: the profile code is in Settings on your other phone (or in Safari)
    const pc = prompt(`Enter ${firstName(items.get(pick).data.name)}’s profile code. It’s in Settings → ${circleName()} on the phone you used before.`);
    if (!pc) { await restore(); return false; }
    let ok = false;
    try { ok = (await (await getSb()).rpc('claim_profile', { g: code, member_id: pick, profile_code: pc })).data === true; } catch (e) { console.warn(e); }
    if (!ok) { await restore(); toast('That profile code doesn’t match'); return false; }
  }
  if (channel) { sb.removeChannel(channel); channel = null; }
  me = pick || uid();
  circles.push({ code, me, name: isNew ? name : items.get('circle:' + code)?.data.name }); saveCircles();
  localStorage.setItem('circle:current', code);
  if (pick) { // their saved profile comes back with them
    const { name: n, color: c, birthday, photo, weekly } = items.get(pick).data;
    profile = { ...profile, name: n, color: c, birthday: birthday || profile?.birthday || '', photo: photo || profile?.photo || '', weekly: weekly || profile?.weekly || {} };
    saveProfile();
  }
  await put('member', me, { ...(pick ? items.get(pick).data : {}), ...profile });
  if (isNew) await put('circle', 'circle:' + code, { name });
  await refreshInfo();
  subscribe(); back(); render();
  return true;
}
function circleSheet(kind) {
  openSheet({
    title: kind === 'new' ? 'New Circle' : 'Join a Circle', done: kind === 'new' ? 'Create' : 'Join',
    body: `<div class="list">${kind === 'new' ? field('Name', 'name', '', 'text', 'Uni Friends', true) : field('Code', 'code', '', 'text', '6 letters', true, 'maxlength="6" autocapitalize="characters" autocomplete="off"')}</div>
      <p class="foot">${kind === 'new' ? 'You’ll get a code to invite friends.' : 'Ask a friend for their circle’s invite code.'}</p>`,
    onDone: v => {
      if (kind === 'new') return enterCircle(makeCode(), true, v.name.slice(0, 40));
      const code = v.code.toUpperCase();
      if (!/^[A-Z0-9]{6}$/.test(code)) { toast('Codes are 6 letters or numbers'); return false; }
      return enterCircle(code, false);
    },
  });
}
function circlesSheet() {
  openSheet({
    title: 'Circles', hideDone: true,
    body: `<div class="list">${circles.map(c => `<button type="button" class="row" data-act="switchCircle" data-code="${esc(c.code)}">${tile('people', '#5856D6')}<div class="grow">${esc(c.name || (c.code === group ? circleName() : 'My Circle'))}</div>${c.code === group ? `<span class="tick">${ic('check')}</span>` : ''}</button>`).join('')}</div>
      <div class="list">${tintRow('newCircle', 'New Circle…')}${tintRow('joinCircle', 'Join a Circle…')}</div>`,
  });
}

// ---------- onboarding ----------
const feat = (k, t, p) => `<div class="feat">${big(k)}<div><b>${t}</b><p>${p}</p></div></div>`;
function onboarding(step = 1) {
  const ob = $('#onboard'), join = (new URLSearchParams(location.search).get('join') || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  ob.hidden = false;
  ob.innerHTML = step === 1 ? `<div class="ob">
      <img class="ob-icon" src="icon.svg" alt="">
      <h1>Welcome to Circle</h1>
      ${feat('calendar', 'See Who’s Free', 'Share when you’re free and get plan ideas when everyone’s times line up.')}
      ${feat('gift', 'Wishlists for Every Occasion', 'Birthdays, Christmas, Secret Santa. Friends claim gifts so nobody doubles up.')}
      ${feat('photo', 'Shared Albums', 'Keep everyone’s photos from each hangout in one place.')}
      <div class="spacer"></div>
      <button class="btn" data-act="obNext">Continue</button>
    </div>`
    : `<form class="ob" id="obform" novalidate>
      <h1>Create Your Profile</h1>
      <p>Friends in your circles will see this.</p>
      <div class="profile-head">${avatar({ name: '', color: '#8E8E93' }, 88)}
        <div class="photo-btns"><button type="button" class="link" data-act="pickAvatar">Add Photo</button></div><input type="hidden" name="photo"></div>
      <div class="list">${field('Name', 'name', '', 'text', 'Required', true, 'autocomplete="given-name"')}${field('Birthday', 'birthday', '', 'date')}</div>
      <div class="spacer"></div>
      ${join ? '' : '<button class="btn" name="mode" value="create">Create a Circle</button><div class="or">Or join a friend’s circle</div>'}
      <div class="join"><input name="code" placeholder="Code" maxlength="6" value="${join}" aria-label="Circle code" autocapitalize="characters" autocomplete="off"><button class="btn ${join ? '' : 'gray'}" name="mode" value="join">Join</button></div>
      ${cloud ? '' : '<button class="link" name="mode" value="demo">Try with Sample Data</button>'}
    </form>`;
  $('#obform')?.addEventListener('submit', onboardSubmit);
}
async function onboardSubmit(e) {
  e.preventDefault();
  const v = Object.fromEntries(new FormData(e.target)), mode = e.submitter?.value || 'join';
  const name = v.name.trim().slice(0, 40);
  if (!name) { e.target.name.focus(); return toast('Enter your name'); }
  const code = mode === 'join' ? v.code.trim().toUpperCase() : makeCode();
  if (!/^[A-Z0-9]{6}$/.test(code)) return toast('Codes are 6 letters or numbers');
  profile = { name, birthday: v.birthday, color: COLORS[Math.floor(Math.random() * 9)], photo: photoOk(v.photo) ? v.photo : '', weekly: {} };
  saveProfile();
  if (!(await enterCircle(code, mode !== 'join', `${name}’s Circle`))) return;
  if (mode === 'demo') seedDemo();
  history.replaceState(null, '', location.pathname);
  renderTabs(); showTab('home', true);
  $('#onboard').hidden = true;
}

function seedDemo() {
  const bd = n => { const d = parse(addDays(today(), n)); return `2000-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const P = PRESETS, ids = [['Maya Chen', '#FF9500', 9, { 6: [[600, 1380]], 0: [[600, 1380]] }], ['Leo Park', '#34C759', 41, { 1: [[1020, 1380]], 3: [[1020, 1380]], 5: [[1020, 1380]], 6: [[540, 1380]] }],
    ['Sora Kim', '#FF2D55', 120, { 6: [[720, 1380]], 0: [[720, 1200]], 5: [[1080, 1380]] }], ['Jun Lee', '#5856D6', 200, { 0: [[540, 1380]], 6: [[540, 1020]], 2: [[1020, 1380]] }]]
    .map(([name, color, b, weekly]) => { const id = uid(); put('member', id, { name, color, birthday: bd(b), weekly }); return id; });
  put('avail', `${ids[0]}:${addDays(today(), 1)}`, { member: ids[0], date: addDays(today(), 1), status: 'free', slots: [P.afternoon.slice(0, 2), P.evening.slice(0, 2)] });
  put('avail', `${ids[2]}:${addDays(today(), 2)}`, { member: ids[2], date: addDays(today(), 2), status: 'busy', slots: [] });
  [[0, 'Polaroid Go camera', '$99', 'https://www.polaroid.com', 'birthday'], [0, 'Matcha whisk set', '$25', '', 'christmas'], [1, 'Mario Kart 8', '$59', '', 'christmas'],
   [2, 'Linen bucket hat', '$38', '', 'birthday', 'Beige or olive'], [3, 'Blonde on vinyl', '$35', '', 'santa'], [1, 'Fuzzy socks', '$15', '', 'santa']].forEach(([o, title, price, url, occasion, note], i) =>
    put('wish', uid(), { owner: ids[o], title, price, url, occasion, note: note || '', claimedBy: i === 1 ? ids[2] : null, created: String(i) }));
  const eid = uid();
  put('event', eid, { title: 'Korean BBQ', date: addDays(today(), 3), time: '19:00', place: 'Kang Ho-dong', by: ids[0] });
  [[0, 'yes'], [1, 'yes'], [2, 'maybe']].forEach(([k, answer]) => put('rsvp', `${eid}:${ids[k]}`, { event: eid, member: ids[k], answer }));
  updateProfile({ weekly: { 6: [[600, 1380]], 0: [[600, 1380]], 5: [[1020, 1380]] } });
}

// ---------- navigation ----------
function showTab(t, force) {
  if (t === tab && !force) { $('#' + t).scrollTo({ top: 0, behavior: 'smooth' }); return back(); }
  tab = t; back(); syncTabs();
  document.querySelectorAll('.page:not(.detail)').forEach(p => p.hidden = p.id !== t); // tab switches are instant on iOS
}
function push(view, id) {
  pushed = { view, id };
  $('#detail').innerHTML = PUSH[view](id); $('#detail').scrollTop = 0; $('#detail').classList.remove('scrolled');
  requestAnimationFrame(() => $('#app').classList.add('pushed'));
}
function back() {
  if (sel) { sel = null; selBar(); }
  if (!pushed) return;
  $('#app').classList.remove('pushed');
  setTimeout(() => { if (!$('#app').classList.contains('pushed')) pushed = null; }, 500);
}

let toastT;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.className = 'glass show';
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2400);
}
async function share() {
  const code = cur().invite || group;
  const url = `${location.origin}${location.pathname}?join=${code}`, text = `Join “${circleName()}” on Circle. Code: ${code}`;
  if (navigator.share) { try { await navigator.share({ title: 'Circle', text, url }); } catch { /* cancelled */ } return; }
  try { await navigator.clipboard.writeText(`${text}\n${url}`); toast('Invite Link Copied'); } catch { toast(`Your code is ${code}`); }
}

// ---------- photo albums ----------
async function addPhotos(albumId) {
  const files = await pickFiles(true);
  if (!files.length) return;
  if (!items.has(albumId)) await put('album', albumId, { ...albumMeta(albumId), by: me, created: new Date().toISOString() });
  toast(`Adding ${files.length} photo${files.length > 1 ? 's' : ''}…`);
  for (const f of files) {
    try {
      const blob = await shrink(f, 1600), id = uid(), data = { album: albumId, by: me, created: new Date().toISOString() };
      if (cloud) {
        const path = `${group}/${id}.jpg`, store = (await getSb()).storage.from('photos');
        const { error } = await store.upload(path, blob, { contentType: 'image/jpeg' });
        if (error) throw error;
        data.url = store.getPublicUrl(path).data.publicUrl;
      } else data.blob = blob;
      await put('photo', id, data);
    } catch (e) { console.warn(e); toast('A photo couldn’t be added'); }
  }
}
// the stored file goes too, so deleting frees space; the photo is hidden for everyone either way
// shortcut: if the file can't be removed (no signal), it stays in storage; a cleanup job would catch those
async function delPhotos(ps) {
  if (cloud) try { await (await getSb()).storage.from('photos').remove(ps.map(p => `${group}/${p.id}.jpg`)); } catch (e) { console.warn(e); }
  ps.forEach(p => del(p.id));
}
// blobs are fetched ahead of time so Save can open the share sheet straight from the tap (iOS needs that)
const blobCache = new Map();
function warmBlobs(ps) { ps.forEach(p => { if (!p.blob && p.url && !blobCache.has(p.id)) blobCache.set(p.id, fetch(p.url).then(r => r.blob()).catch(() => null)); }); }
const photoBlob = async p => p.blob || await blobCache.get(p.id) || await (await fetch(p.url)).blob();
// Saving to the phone: the iOS share sheet's "Save N Images" puts them straight into Photos.
// shortcut: browsers can't write to the photo library silently, so one tap on Save is always needed.
async function savePhotos(list) {
  if (!list.length) return;
  const files = (await Promise.all(list.map(photoBlob))).filter(Boolean)
    .map((b, i) => new File([b], `circle-${i + 1}.jpg`, { type: b.type || 'image/jpeg' }));
  if (navigator.canShare?.({ files })) {
    try { await navigator.share({ files }); } catch (e) { if (e.name !== 'AbortError') toast('Couldn’t open Save'); }
    return;
  }
  files.forEach((f, i) => setTimeout(() => {
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(f), download: f.name });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }, i * 250));
  toast(`Saving ${files.length} photo${files.length > 1 ? 's' : ''}`);
}

// select mode, like Photos: tap or drag across photos, then Save or Delete from the bottom bar
let sel = null;
function selBar() {
  const bar = $('#selbar'), n = sel?.ids.size || 0;
  document.body.classList.toggle('selecting', !!sel);
  if (!sel) return bar.classList.remove('open');
  bar.innerHTML = `<button class="cbtn glass" data-act="selSave" aria-label="Save to Photos" ${n ? '' : 'disabled'}>${ic('share')}</button>
    <span>${n ? `${n} Photo${n > 1 ? 's' : ''} Selected` : 'Select Items'}</span>
    <button class="cbtn glass" data-act="selDelete" aria-label="Delete" ${n ? '' : 'disabled'}>${ic('trash')}</button>`;
  bar.classList.add('open');
}
function selRefresh() {
  if (!sel) return;
  document.querySelectorAll('#detail .pgrid button').forEach(b => { const on = sel.ids.has(b.dataset.pid); b.classList.toggle('picked', on); b.setAttribute('aria-pressed', on); });
  const ps = photosIn(sel.album), t = $('#detail .nav-title'), all = $('#detail [data-act=selAll]');
  if (t) t.textContent = sel.ids.size ? `${sel.ids.size} Selected` : 'Select Items';
  if (all) all.textContent = sel.ids.size === ps.length ? 'Deselect All' : 'Select All';
  selBar();
}
function setSel(album) { sel = album ? { album, ids: new Set() } : null; $('#detail').innerHTML = albumView(pushed.id); selBar(); }
// drag across the grid to select a run of photos (vertical drags still scroll)
{
  let drag = null;
  document.addEventListener('pointerdown', e => {
    const b = sel && e.target.closest('#detail .pgrid button');
    if (b) drag = { x: e.clientX, y: e.clientY, add: !sel.ids.has(b.dataset.pid), on: false, last: null };
  });
  document.addEventListener('pointermove', e => {
    if (!drag) return;
    if (!drag.on) { if (Math.abs(e.clientX - drag.x) < 10) return; if (Math.abs(e.clientY - drag.y) > Math.abs(e.clientX - drag.x)) { drag = null; return; } drag.on = true; }
    const b = document.elementFromPoint(e.clientX, e.clientY)?.closest('#detail .pgrid button');
    if (b && b !== drag.last) { drag.last = b; drag.add ? sel.ids.add(b.dataset.pid) : sel.ids.delete(b.dataset.pid); selRefresh(); }
  });
  const end = () => { if (drag?.on) drag.swallow = true; setTimeout(() => (drag = null)); };
  document.addEventListener('pointerup', end); document.addEventListener('pointercancel', () => (drag = null));
  document.addEventListener('click', e => { if (drag?.swallow && e.target.closest('.pgrid')) { e.stopPropagation(); drag = null; } }, true);
}

let lb = null;
function showPhoto() {
  const p = lb.list[lb.i], el = $('#lightbox');
  if (!p) return closePhoto();
  el.innerHTML = `<div class="lb-top"><button class="cbtn glass" data-act="closePhoto" aria-label="Close">${ic('x')}</button>
      <div class="lb-meta"><b>${esc(member(p.by).name)}</b><span>${new Date(p.created).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })}</span></div>
      <span class="lb-count">${lb.i + 1} of ${lb.list.length}</span></div>
    <img src="${photoSrc(p)}" alt="Photo by ${esc(member(p.by).name)}">
    <div class="lb-bottom"><button class="cbtn glass" data-act="sharePhoto" aria-label="Save to Photos or share">${ic('share')}</button>
      ${p.by === me ? `<button class="cbtn glass" data-act="delPhoto" aria-label="Delete photo">${ic('trash')}</button>` : ''}</div>`;
  el.classList.add('open');
}
const closePhoto = () => { $('#lightbox').classList.remove('open'); lb = null; };
const sharePhoto = () => savePhotos([lb.list[lb.i]]);

// ---------- hangout reminders ----------
// Two layers, both free: a calendar event with an alert (rings even when Circle is closed),
// and a notification from Circle itself while it's open or recently used.
// shortcut: true push to a closed web app needs a push server; add one (e.g. a Supabase Edge Function) to go further.
const REMIND = [['', 'None'], ['0', 'At Time of Plan'], ['15', '15 Minutes Before'], ['60', '1 Hour Before'], ['180', '3 Hours Before'], ['1440', '1 Day Before']];
const remindPrefs = () => { try { return JSON.parse(localStorage.getItem('circle:remind')) || {}; } catch { return {}; } };
// plans you're going to remind you an hour before unless you change it
const remindOf = e => { const p = remindPrefs(); return e.id in p ? p[e.id] : items.get(`${e.id}:${me}`)?.data.answer === 'yes' ? '60' : ''; };
const startOf = e => new Date(`${e.date}T${e.time || '09:00'}`);
const remindNote = () => !('Notification' in window) ? 'Add to Calendar so your iPhone reminds you even when Circle is closed. On iPhone, add Circle to your Home Screen to get notifications too.'
  : Notification.permission === 'denied' ? 'Notifications are off for Circle. Add to Calendar to get a reminder from your iPhone instead.'
  : 'Circle sends a notification when it’s open. Add to Calendar so your iPhone reminds you even when it’s closed.';
async function setRemind(id, v) {
  const p = remindPrefs(); p[id] = v; localStorage.setItem('circle:remind', JSON.stringify(p));
  if (v !== '' && 'Notification' in window && Notification.permission === 'default') { try { await Notification.requestPermission(); } catch { /* unsupported */ } }
  localStorage.removeItem('circle:notified:' + id);
  render(); toast(v === '' ? 'Reminder Off' : `Reminder: ${REMIND.find(r => r[0] === v)[1]}`);
}
let remindTimers = [];
function scheduleReminders() {
  remindTimers.forEach(clearTimeout); remindTimers = [];
  const now = Date.now();
  for (const e of upcoming()) {
    const m = remindOf(e); if (m === '') continue;
    const start = startOf(e).getTime(), at = start - m * 60000, key = 'circle:notified:' + e.id;
    if (localStorage.getItem(key) === String(at) || now > start) continue;
    if (now >= at) remindNow(e, key, at);
    else if (at - now < 864e5) remindTimers.push(setTimeout(() => remindNow(e, key, at), at - now));
  }
}
async function remindNow(e, key, at) {
  localStorage.setItem(key, String(at));
  const mins = Math.round((startOf(e) - Date.now()) / 60000);
  const when = mins <= 1 ? 'Starting now' : mins < 60 ? `In ${mins} minutes` : e.date === today() ? `Today at ${fmtTime(e.time || '09:00')}` : `${rel(e.date)}${e.time ? ' at ' + fmtTime(e.time) : ''}`;
  const body = `${when}${e.place ? ' · ' + e.place : ''}`;
  if ('Notification' in window && Notification.permission === 'granted') {
    try {
      const reg = await navigator.serviceWorker?.ready;
      await reg.showNotification(e.title, { body, tag: e.id, icon: 'icon-180.png', data: { url: `${location.pathname}?plan=${e.id}` } });
      return;
    } catch { /* fall back to the banner */ }
  }
  toast(`${e.title}: ${body}`);
}
// a calendar file the iPhone opens in Calendar, with the alert you picked and the itinerary in the notes
function addToCalendar(id) {
  const e = { ...items.get(id).data, id }, m = remindOf(e), st = stopsOf(id);
  const pad = n => String(n).padStart(2, '0');
  const stamp = d => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
  const txt = v => String(v || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/[,;]/g, c => '\\' + c);
  const start = startOf(e), lastStop = st.filter(x => x.time).at(-1);
  const end = new Date(Math.max(start.getTime() + 2 * 36e5, lastStop ? new Date(`${e.date}T${lastStop.time}`).getTime() + 36e5 : 0));
  const notes = [e.note, ...st.map(x => `${x.time ? fmtTime(x.time) + ' ' : ''}${x.title}${x.place ? ' – ' + x.place : ''}`)].filter(Boolean).join('\n');
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Circle//EN', 'BEGIN:VEVENT', `UID:${id}@circle`, `DTSTAMP:${stamp(new Date())}`,
    e.time ? `DTSTART:${stamp(start)}` : `DTSTART;VALUE=DATE:${e.date.replace(/-/g, '')}`,
    e.time ? `DTEND:${stamp(end)}` : `DTEND;VALUE=DATE:${addDays(e.date, 1).replace(/-/g, '')}`,
    `SUMMARY:${txt(e.title)}`, e.place && `LOCATION:${txt(e.place)}`, notes && `DESCRIPTION:${txt(notes)}`,
    ...(m !== '' ? ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${txt(e.title)}`, `TRIGGER:-PT${m}M`, 'END:VALARM'] : []),
    'END:VEVENT', 'END:VCALENDAR'].filter(Boolean).join('\r\n');
  const a = Object.assign(document.createElement('a'), {
    href: URL.createObjectURL(new Blob([ics], { type: 'text/calendar' })),
    download: `${e.title.replace(/[^\w ]+/g, '').trim() || 'plan'}.ics`,
  });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

// ---------- theme ----------
const dark = matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
  const t = localStorage.getItem('circle:theme') || 'system', d = t === 'dark' || (t === 'system' && dark.matches);
  document.documentElement.dataset.theme = d ? 'dark' : 'light';
  $('meta[name=theme-color]').content = d ? '#000000' : '#F2F2F7';
}
dark.addEventListener('change', applyTheme);

// ---------- actions ----------
const actions = {
  tab: d => showTab(d.tab),
  closeSheet,
  obNext: () => onboarding(2),
  settings: () => push('settings'),
  profile: profileSheet,
  person: d => d.id === me ? profileSheet() : push('person', d.id),
  share,
  circles: circlesSheet,
  switchCircle: d => { closeSheet(); if (d.code !== group) switchCircle(d.code); },
  newCircle: () => circleSheet('new'),
  joinCircle: () => circleSheet('join'),
  renameCircle: () => openSheet({ title: 'Circle Name', done: 'Save', body: `<div class="list">${field('Name', 'name', circleName(), 'text', 'Required', true)}</div>`, onDone: v => put('circle', 'circle:' + group, { name: v.name.slice(0, 40) }) }),
  newEvent: d => editEvent({ date: d.date, time: d.time, title: d.title }),
  editEvent: d => editEvent({ id: d.id }),
  editWish: d => editWish({ id: d.id }),
  editAvail: d => editAvail(d.date),
  week: editWeek,
  chat: openChat,
  chatApply,
  chatCancel: () => { pending = null; chat.forEach(m => delete m.actions); chat.push({ bot: true, text: 'No problem, nothing was changed.' }); renderChat(); },
  santa: d => santaSheet({ id: d.id }),
  delSanta: d => { if (confirm('Delete this Secret Santa? Everyone’s pairings will be lost.')) { del(d.id); closeSheet(); } },
  back,
  avail: d => put('avail', `${me}:${d.date}`, { member: me, date: d.date, status: items.get(`${me}:${d.date}`)?.data.status === d.v ? '' : d.v, slots: [] }),
  rsvp: d => put('rsvp', `${d.event}:${me}`, { event: d.event, member: me, answer: d.v }),
  theme: d => { localStorage.setItem('circle:theme', d.v); applyTheme(); render(); },
  pickDay: d => { selDay = d.date; render(); },
  month: d => moveMonth(+d.n),
  goToday: () => { const n = cal.getMonth() !== new Date().getMonth() || cal.getFullYear() !== new Date().getFullYear(); cal = new Date(); cal.setDate(1); selDay = today(); if (n) calAnim = 'prev'; render(); },
  claim: d => {
    const w = items.get(d.id).data, mine = w.claimedBy === me;
    if (w.claimedBy && !mine) return;
    put('wish', d.id, { ...w, claimedBy: mine ? null : me });
  },
  pickAvatar,
  removeAvatar: (d, el) => { const f = el.closest('form'); f.photo.value = ''; f.querySelector('.av').textContent = initials(f.name.value); },
  album: d => push('album', d.id),
  plan: d => push('plan', d.id),
  addStop: d => stopSheet({ event: d.id }),
  editStop: d => stopSheet({ id: d.id, event: d.event }),
  delStop: d => { if (confirm('Delete this stop?')) { del(d.id); closeSheet(); } },
  newAlbum: () => openSheet({ title: 'New Album', done: 'Create', body: `<div class="list">${field('Name', 'title', '', 'text', 'Summer Trip', true)}</div>`,
    onDone: v => { const id = uid(); put('album', id, { title: v.title.slice(0, 60), by: me, created: new Date().toISOString() }); setTimeout(() => push('album', id), 350); } }),
  addPhotos: d => addPhotos(d.id),
  selStart: () => setSel(pushed.id),
  selDone: () => setSel(null),
  selToggle: d => { sel.ids.has(d.pid) ? sel.ids.delete(d.pid) : sel.ids.add(d.pid); selRefresh(); },
  selAll: () => { const ps = photosIn(sel.album); sel.ids = sel.ids.size === ps.length ? new Set() : new Set(ps.map(p => p.id)); selRefresh(); },
  selSave: () => savePhotos(photosIn(sel.album).filter(p => sel.ids.has(p.id))),
  selDelete: () => {
    const picked = photosIn(sel.album).filter(p => sel.ids.has(p.id)), mine = picked.filter(p => p.by === me);
    if (!mine.length) return toast('You can only delete photos you added');
    const n = mine.length, extra = picked.length - n;
    if (!confirm(`Delete ${n} photo${n > 1 ? 's' : ''} for everyone?${extra ? ` ${extra} added by friends will be kept.` : ''}`)) return;
    delPhotos(mine); setSel(null);
  },
  addCal: d => addToCalendar(d.id),
  pickMe: d => { const r = pickResolve; pickResolve = null; closeSheet(); r?.(d.id || null); },
  viewPhoto: d => { lb = { list: photosIn(d.id), i: +d.i }; showPhoto(); },
  closePhoto,
  sharePhoto,
  delPhoto: () => { const p = lb.list[lb.i]; if (!confirm('Delete this photo for everyone?')) return; delPhotos([p]); lb.list.splice(lb.i, 1); lb.i = Math.min(lb.i, lb.list.length - 1); showPhoto(); },
  delWish: d => { if (confirm('Delete this item?')) { del(d.id); closeSheet(); } },
  delEvent: d => { if (confirm('Delete this plan for everyone?')) { del(d.id); closeSheet(); back(); } },
  leave: async () => {
    if (!confirm(`Leave ${circleName()} on this device? You can rejoin with the invite code.`)) return;
    if (cloud) { try { await (await getSb()).from('joins').delete().eq('grp', group); } catch (e) { console.warn(e); } }
    await dropCircle();
  },
  removeMember: async d => {
    const name = member(d.id).name;
    if (!confirm(`Remove ${name} from ${circleName()}? They lose access on all their phones and can’t rejoin with the code. Their old plans and photos stay.`)) return;
    let ok = false;
    try { ok = (await (await getSb()).rpc('remove_member', { g: group, member_id: d.id })).data === true; } catch (e) { console.warn(e); }
    if (!ok) return toast('Couldn’t remove. Check your connection.');
    back(); await load(); render(); toast(`${firstName(name)} Removed`);
  },
  changeCode: async () => {
    if (!confirm('Change the invite code? The old code and invite links stop working. Nobody already in the circle is removed.')) return;
    let code = null;
    try { code = (await (await getSb()).rpc('change_code', { g: group })).data; } catch (e) { console.warn(e); }
    if (!code) return toast('Couldn’t change the code. Check your connection.');
    Object.assign(cur(), { invite: code }); saveCircles(); render(); toast(`New Code: ${code}`);
  },
};
function moveMonth(n) { cal = new Date(cal.getFullYear(), cal.getMonth() + n, 1); calAnim = n > 0 ? 'next' : 'prev'; render(); }

document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  const fn = el && actions[el.dataset.act];
  if (!fn) return;
  e.preventDefault();
  const segEl = el.closest('.seg');
  // slide the segmented thumb first, then re-render once it has landed
  if (segEl) { segEl.classList.remove('none'); segEl.style.setProperty('--i', el.dataset.j); setTimeout(() => fn(el.dataset, el), 250); }
  else fn(el.dataset, el);
});
// radio segmented controls (inside forms) move their thumb without JS state
document.addEventListener('change', e => {
  const s = e.target.closest('.seg.radios');
  if (s) s.style.setProperty('--i', [...s.querySelectorAll('input')].indexOf(e.target));
  if (e.target.matches('select.remind')) setRemind(e.target.dataset.id, e.target.value);
});

// gestures: swipe months, edge-swipe back, swipe photos, drag sheet down to dismiss
function onSwipe(el, fn) {
  let s;
  el.addEventListener('touchstart', e => { s = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: e.target }; }, { passive: true });
  el.addEventListener('touchend', e => {
    const dx = e.changedTouches[0].clientX - s.x, dy = e.changedTouches[0].clientY - s.y;
    if (Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(dy)) fn(dx, s);
  });
}
onSwipe($('#calendar'), (dx, s) => s.t.closest('.mgrid') && moveMonth(dx < 0 ? 1 : -1));
onSwipe($('#lightbox'), dx => { if (!lb) return; lb.i = Math.max(0, Math.min(lb.list.length - 1, lb.i + (dx < 0 ? 1 : -1))); showPhoto(); });
// ---------- motion: springs, rubber-banding, finger-tracking gestures ----------
// Damped spring (unit mass). response = seconds per oscillation, bounce 0 = no overshoot. Velocity in px/s.
function spring(from, to, v, set, { response = .42, bounce = 0 } = {}) {
  return new Promise(done => {
    const w = 2 * Math.PI / response, k = w * w, c = 2 * (1 - bounce) * w;
    let x = from, vel = v, last = performance.now();
    const step = now => {
      const dt = Math.min(.032, (now - last) / 1000); last = now;
      for (let i = 0; i < 4; i++) { const a = -k * (x - to) - c * vel; vel += a * dt / 4; x += vel * dt / 4; }
      set(x);
      if (Math.abs(vel) < 4 && Math.abs(x - to) < .5) { set(to); return done(); }
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}
// the same spring, sampled into a CSS easing curve so plain transitions feel physical too
function springEase(response, bounce, dur) {
  const w = 2 * Math.PI / response, z = 1 - bounce, pts = [];
  for (let i = 0; i <= 50; i++) {
    const t = i / 50 * dur;
    const x = z >= 1 ? 1 - (1 + w * t) * Math.exp(-w * t)
      : 1 - Math.exp(-z * w * t) * (Math.cos(w * Math.sqrt(1 - z * z) * t) + z / Math.sqrt(1 - z * z) * Math.sin(w * Math.sqrt(1 - z * z) * t));
    pts.push(i === 50 ? 1 : +x.toFixed(4));
  }
  return `linear(${pts.join(',')})`;
}
if (CSS.supports('transition-timing-function', 'linear(0, 1)')) {
  document.documentElement.style.setProperty('--ease', springEase(.5, 0, .5));
  document.documentElement.style.setProperty('--snap', springEase(.42, .18, .5));
}
const rubber = (d, lim) => lim * (1 - 1 / (d / lim * .55 + 1)); // resistance past an edge, like iOS
const velocity = h => { const a = h[0], b = h.at(-1); return a && b && b[0] > a[0] ? (b[1] - a[1]) / (b[0] - a[0]) * 1000 : 0; };
const settleStyles = (els, props) => requestAnimationFrame(() => {
  els.forEach(el => props.forEach(p => p.startsWith('--') ? el.style.removeProperty(p) : (el.style[p] = '')));
  requestAnimationFrame(() => els.forEach(el => (el.style.transition = '')));
});

// sheet: drag down from the header (or from the top of its content) to dismiss
{
  const sheet = $('#sheet'), app = $('#app'), bd = $('.backdrop'), body = $('#sheet-body');
  let g = null;
  const setY = y => {
    const p = Math.max(0, Math.min(1, 1 - y / sheet.offsetHeight));
    sheet.style.transform = `translateY(${y}px)`;
    app.style.transform = `translateY(calc(var(--top) * ${p} + ${10 * p}px)) scale(${1 - .08 * p})`;
    app.style.borderRadius = `${16 * p}px`;
    bd.style.opacity = p;
  };
  sheet.addEventListener('touchstart', e => {
    const head = !!e.target.closest('.sheet-head');
    if (!head && (body.scrollTop > 0 || e.target.closest('input, select, textarea, .composer'))) return;
    g = { y0: e.touches[0].clientY, y: 0, h: [], on: head };
  }, { passive: true });
  sheet.addEventListener('touchmove', e => {
    if (!g) return;
    const dy = e.touches[0].clientY - g.y0;
    if (!g.on) { if (dy > 8 && body.scrollTop <= 0) g.on = true; else { if (Math.abs(dy) > 8) g = null; return; } }
    if (e.cancelable) e.preventDefault();
    g.y = dy >= 0 ? dy : -rubber(-dy, 50);
    g.h.push([e.timeStamp, g.y]); if (g.h.length > 5) g.h.shift();
    sheet.style.transition = app.style.transition = bd.style.transition = 'none';
    setY(g.y);
  }, { passive: false });
  const end = async () => {
    if (!g?.on) { g = null; return; }
    const y = g.y, v = velocity(g.h), close = y > sheet.offsetHeight * .3 || v > 700; g = null;
    await spring(y, close ? sheet.offsetHeight : 0, v, setY, { response: close ? .38 : .45, bounce: close ? 0 : .1 });
    if (close) closeSheet();
    settleStyles([sheet, app, bd], ['transform', 'borderRadius', 'opacity']);
  };
  sheet.addEventListener('touchend', end); sheet.addEventListener('touchcancel', end);
}

// pushed pages: swipe from the left edge to go back, the page underneath slides in behind
{
  const det = $('#detail');
  let g = null;
  const under = () => $('#' + tab);
  const setX = x => {
    const p = Math.max(0, Math.min(1, x / innerWidth)), u = under();
    det.style.transform = `translateX(${Math.max(0, x)}px)`;
    u.style.transform = `translateX(${-30 * (1 - p)}%)`;
    u.style.setProperty('--dim', (.12 * (1 - p)).toFixed(3));
  };
  det.addEventListener('touchstart', e => { const t = e.touches[0]; if (pushed && t.clientX < 32) g = { x0: t.clientX, y0: t.clientY, x: 0, h: [], on: false }; }, { passive: true });
  det.addEventListener('touchmove', e => {
    if (!g) return;
    const dx = e.touches[0].clientX - g.x0, dy = e.touches[0].clientY - g.y0;
    if (!g.on) { if (Math.abs(dy) > Math.abs(dx)) { g = null; return; } if (dx < 6) return; g.on = true; }
    if (e.cancelable) e.preventDefault();
    g.x = dx > 0 ? dx : -rubber(-dx, 20);
    g.h.push([e.timeStamp, g.x]); if (g.h.length > 5) g.h.shift();
    det.style.transition = under().style.transition = 'none';
    setX(g.x);
  }, { passive: false });
  const end = async () => {
    if (!g?.on) { g = null; return; }
    const x = g.x, v = velocity(g.h), go = x > innerWidth * .4 || v > 500; g = null;
    await spring(x, go ? innerWidth : 0, v, setX, { response: .4 });
    const u = under();
    if (go) { det.style.transition = u.style.transition = 'none'; back(); }
    settleStyles([det, u], ['transform', '--dim']);
  };
  det.addEventListener('touchend', end); det.addEventListener('touchcancel', end);
}

// large titles collapse into the bar, and stretch a little when you pull past the top
document.querySelectorAll('.page').forEach(p => p.addEventListener('scroll', () => {
  p.classList.toggle('scrolled', p.scrollTop > 40);
  const t = p.querySelector('.large');
  if (t) t.style.transform = p.scrollTop < 0 ? `scale(${1 + Math.min(.1, -p.scrollTop / 900)})` : '';
}, { passive: true }));
document.addEventListener('keydown', e => {
  if (lb && ['ArrowLeft', 'ArrowRight'].includes(e.key)) { lb.i = Math.max(0, Math.min(lb.list.length - 1, lb.i + (e.key === 'ArrowRight' ? 1 : -1))); return showPhoto(); }
  if (e.key === 'Escape') lb ? closePhoto() : document.body.classList.contains('sheet-open') ? closeSheet() : back();
});
// iOS suspends sockets in the background: refetch when the app comes back
document.addEventListener('visibilitychange', () => { if (!document.hidden && cloud && group && items.has(me)) load().then(render); });

// ---------- boot ----------
applyTheme();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
(async () => {
  if (group && me) {
    await load();
    if (items.has(me)) {
      if (!profile) { const { name, color: c, birthday, photo, weekly } = items.get(me).data; profile = { name, color: c, birthday, photo, weekly }; saveProfile(); }
      subscribe(); renderTabs(); render();
      // opened from a reminder notification: go straight to that plan
      const pid = new URLSearchParams(location.search).get('plan');
      if (pid && items.get(pid)?.kind === 'event') { history.replaceState(null, '', location.pathname); showTab('hangouts'); push('plan', pid); }
      return;
    }
  }
  onboarding();
})();
