import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

// ---------- helpers ----------
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => crypto.randomUUID();
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const today = () => ymd(new Date());
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return ymd(d); };
const diffDays = (a, b) => Math.round((parse(b) - parse(a)) / 864e5);
const fmt = (s, o) => parse(s).toLocaleDateString(undefined, o);
const fmtTime = t => t ? new Date(`2000-01-01T${t}`).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : '';
const rel = s => {
  const n = diffDays(today(), s);
  return n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n > 1 && n < 7 ? fmt(s, { weekday: 'long' }) : fmt(s, { weekday: 'short', month: 'short', day: 'numeric' });
};
const bdayText = b => fmt(b.replace(/^\d+/, '2000'), { month: 'long', day: 'numeric' });
const safeUrl = u => { try { return ['http:', 'https:'].includes(new URL(u).protocol); } catch { return false; } };
const initials = n => (n || '?').trim().split(/\s+/).slice(0, 2).map(w => [...w][0] || '').join('').toUpperCase();

const COLORS = ['#FF3B30', '#FF9500', '#FFCC00', '#34C759', '#30B0C7', '#007AFF', '#5856D6', '#AF52DE', '#FF2D55', '#8E8E93'];
const color = c => COLORS.includes(c) ? c : '#8E8E93'; // data comes from friends: never put raw strings into style=""

const svg = (body, cls = 'ic') => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
const ICON = {
  home: '<path d="M3.5 10.5 12 3.8l8.5 6.7V20a1 1 0 0 1-1 1H15v-6.2H9V21H4.5a1 1 0 0 1-1-1z"/>',
  calendar: '<rect x="3" y="4.5" width="18" height="16.5" rx="3.5"/><path class="keep" d="M3.8 9.5h16.4"/><path d="M8 2.8v3.4M16 2.8v3.4"/>',
  gift: '<rect x="3" y="8" width="18" height="5" rx="1.2"/><path d="M5 13v6.8a1.2 1.2 0 0 0 1.2 1.2h11.6a1.2 1.2 0 0 0 1.2-1.2V13"/><path class="keep" d="M12 9v11.5M4.5 13h15"/><path d="M12 8c-1.5-3.8-6.3-5-6.3-2s4 2 6.3 2zm0 0c1.5-3.8 6.3-5 6.3-2s-4 2-6.3 2z"/>',
  people: '<circle cx="9" cy="8" r="3.6"/><path d="M2.5 20.5c.5-3.6 3.2-5.8 6.5-5.8s6 2.2 6.5 5.8z"/><circle cx="17.2" cy="9" r="2.7"/><path d="M16.8 14.8c2.6.3 4.4 2 4.8 5h-4.2"/>',
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  back: svg('<path d="m14.5 5-7 7 7 7"/>'),
  chevL: svg('<path d="m14.5 5-7 7 7 7"/>'),
  chevR: svg('<path d="m9.5 5 7 7-7 7"/>'),
  chev: '<svg class="chev" viewBox="0 0 8 14" aria-hidden="true"><path d="m1.5 1.5 5 5.5-5 5.5"/></svg>',
  link: svg('<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>'),
  more: svg('<circle cx="5" cy="12" r=".8"/><circle cx="12" cy="12" r=".8"/><circle cx="19" cy="12" r=".8"/>'),
  check: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
};
const big = body => `<svg viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;

// ---------- data store ----------
// Every record is one row: { id, grp, kind, data, updated_at }. Kinds: member, wish, avail, event, rsvp, deleted.
// Availability and RSVPs get their own rows (id = "<thing>:<member>") so two friends never overwrite each other.
const cloud = !!(SUPABASE_URL && SUPABASE_ANON_KEY);
let sb = null, channel = null;
let group = localStorage.getItem('circle:group');
let me = localStorage.getItem('circle:me');
const items = new Map();
const lsKey = () => 'circle:items:' + group;
const saveLocal = () => localStorage.setItem(lsKey(), JSON.stringify([...items.values()]));

async function load() {
  items.clear();
  JSON.parse(localStorage.getItem(lsKey()) || '[]').forEach(i => items.set(i.id, i)); // instant start + offline copy
  if (!cloud) return;
  try {
    if (!sb) sb = (await import('https://esm.sh/@supabase/supabase-js@2')).createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    const { data, error } = await sb.from('items').select('*').eq('grp', group);
    if (error) throw error;
    items.clear();
    data.forEach(i => items.set(i.id, i));
    saveLocal();
  } catch (e) { toast('Offline — showing saved data'); console.warn(e); }
}

function subscribe() {
  if (!cloud || !sb || channel) return;
  channel = sb.channel('grp:' + group)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'items', filter: `grp=eq.${group}` }, p => {
      if (p.new?.id) items.set(p.new.id, p.new);
      saveLocal(); render();
    }).subscribe();
}

async function put(kind, id, data) {
  const row = { id, grp: group, kind, data, updated_at: new Date().toISOString() };
  items.set(id, row); saveLocal(); render();
  if (!cloud) return;
  const { error } = await sb.from('items').upsert(row);
  if (error) toast('Not saved — check your connection');
}
const del = id => put('deleted', id, {}); // soft delete: realtime can't filter hard deletes by group

const all = kind => [...items.values()].filter(i => i.kind === kind).map(i => ({ ...i.data, id: i.id }));
const members = () => all('member').sort((a, b) => a.name.localeCompare(b.name));
const friends = () => members().filter(m => m.id !== me);
const member = id => { const i = items.get(id); return i?.kind === 'member' ? { ...i.data, id } : { id, name: 'Someone', color: '' }; };
const statusOf = (mid, d) => items.get(`${mid}:${d}`)?.data.status || '';
const events = () => all('event').sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
const upcoming = () => events().filter(e => e.date >= today());
const rsvps = eid => all('rsvp').filter(r => r.event === eid);
const wishes = owner => all('wish').filter(w => w.owner === owner).sort((a, b) => (a.created || '').localeCompare(b.created || ''));
const daysToBirthday = b => {
  const [, m, d] = b.split('-').map(Number), now = parse(today());
  const next = new Date(now.getFullYear(), m - 1, d);
  if (next < now) next.setFullYear(now.getFullYear() + 1);
  return Math.round((next - now) / 864e5);
};
const birthdays = () => members().filter(m => m.birthday).map(m => ({ ...m, days: daysToBirthday(m.birthday) })).sort((a, b) => a.days - b.days);
function bestDays(n = 21) {
  const ms = members(), out = [];
  for (let i = 0; i < n; i++) {
    const date = addDays(today(), i), free = ms.filter(m => statusOf(m.id, date) === 'free');
    if (free.length >= Math.max(2, Math.ceil(ms.length / 2))) out.push({ date, free });
  }
  return out.sort((a, b) => b.free.length - a.free.length || a.date.localeCompare(b.date)).slice(0, 3);
}

// ---------- UI state ----------
const TABS = [['home', 'Today', 'home'], ['calendar', 'Calendar', 'calendar'], ['wishlists', 'Wishlists', 'gift'], ['hangouts', 'Hangouts', 'people']];
let tab = 'home', cal = new Date(), selDay = today(), pushed = null, calAnim = '';
cal.setDate(1);

// ---------- components ----------
const avatar = (m, s = 34) => `<span class="av" style="--c:${color(m.color)};--s:${s}px" aria-hidden="true">${esc(initials(m.name))}</span>`;
const stack = (ms, s = 26) => ms.length ? `<span class="stack">${ms.slice(0, 5).map(m => avatar(m, s)).join('')}</span>` : '';
const names = ms => { const n = ms.map(m => esc(m.name)); return n.length <= 2 ? n.join(' and ') : `${n.slice(0, 2).join(', ')} and ${n.length - 2} more`; };
const dateTile = (d, boxed) => `<div class="dtile ${boxed ? 'boxed' : ''}"><small>${fmt(d, { weekday: 'short' })}</small><b>${parse(d).getDate()}</b></div>`;
const statusText = s => `<span class="st ${s || 'none'}">${s === 'free' ? 'Free' : s === 'busy' ? 'Busy' : 'No answer'}</span>`;
const seg = (act, opts, cur, data = {}) => {
  const i = opts.findIndex(o => o[0] === cur);
  const attrs = Object.entries(data).map(([k, v]) => `data-${k}="${esc(v)}"`).join(' ');
  return `<div class="seg ${i < 0 ? 'none' : ''}" style="--n:${opts.length};--i:${Math.max(i, 0)}" role="radiogroup">${opts.map(([v, l], j) =>
    `<button type="button" role="radio" aria-checked="${j === i}" data-act="${act}" data-v="${v}" data-j="${j}" ${attrs}>${l}</button>`).join('')}</div>`;
};
const page = (title, body, right = '', left = '', eyebrow = '') => `
  <header class="nav"><div class="nav-side">${left}</div><div class="nav-title">${title}</div><div class="nav-side right">${right}</div></header>
  ${eyebrow ? `<div class="eyebrow">${eyebrow}</div>` : ''}<h1 class="large">${title}</h1>${body}`;
const plusBtn = (act, label) => `<button class="cbtn glass" data-act="${act}" aria-label="${label}">${ICON.plus}</button>`;
const empty = (icon, title, text, btn = '') => `<div class="card empty">${big(icon)}<b>${title}</b><p>${text}</p>${btn}</div>`;
const field = (label, name, val = '', type = 'text', ph = '', req = false, extra = '') =>
  `<label class="field"><span>${label}</span><input name="${name}" type="${type}" value="${esc(val)}" placeholder="${ph}" ${req ? 'required' : ''} ${extra}></label>`;
const swatches = cur => `<div class="swatches">${COLORS.map(c =>
  `<label><input type="radio" name="color" value="${c}" ${c === cur ? 'checked' : ''} aria-label="Color ${c}"><span style="background:${c}"></span></label>`).join('')}</div>`;
const inviteRow = '<button class="row" data-act="share" style="color:var(--tint)">Invite Friends…</button>';

// ---------- views ----------
function homeView() {
  const t = today(), ms = members();
  const freeToday = friends().filter(x => statusOf(x.id, t) === 'free');
  const next = upcoming()[0], best = bestDays(), bdays = birthdays().filter(b => b.id !== me && b.days <= 60).slice(0, 3);
  const going = next ? rsvps(next.id).filter(r => r.answer === 'yes').map(r => member(r.member)) : [];
  return page('Today', `
    <div class="h2">Up Next</div>
    ${next ? `<button class="card upnext" data-act="tab" data-tab="hangouts">
      ${dateTile(next.date)}
      <div class="grow">
        <div class="kicker">${rel(next.date)}${next.time ? ' · ' + fmtTime(next.time) : ''}</div>
        <div class="title">${esc(next.title)}</div>
        ${next.place ? `<div class="sub ellipsis">${esc(next.place)}</div>` : ''}
        ${stack(going)}
      </div>${ICON.chev}
    </button>` : empty(ICON.calendar, 'No Plans Yet', 'Find a day when everyone’s free.', '<button class="link" data-act="newEvent">Plan a Hangout</button>')}

    <div class="h2">Availability</div>
    <div class="card">
      <div class="lbl">Are you free today?</div>
      ${seg('avail', [['free', 'Free'], ['busy', 'Busy']], statusOf(me, t), { date: t })}
      <div class="sub" style="margin-top:12px">${freeToday.length ? `${names(freeToday)} ${freeToday.length === 1 ? 'is' : 'are'} free today.` : 'None of your friends have marked today yet.'}</div>
    </div>

    ${best.length ? `<div class="h2">Best Days</div><div class="list tiles">${best.map(b => `
      <button class="row" data-act="newEvent" data-date="${b.date}">
        ${dateTile(b.date)}
        <div class="grow"><div>${rel(b.date)}</div><div class="sub">${b.free.length} of ${ms.length} free</div></div>
        ${stack(b.free, 24)}${ICON.chev}
      </button>`).join('')}</div>` : ''}

    ${bdays.length ? `<div class="h2">Birthdays</div><div class="list people">${bdays.map(b => `
      <button class="row" data-act="openList" data-id="${b.id}">
        ${avatar(b)}<div class="grow"><div>${esc(b.name)}</div><div class="sub">${b.days === 0 ? 'Today' : `In ${b.days} day${b.days > 1 ? 's' : ''} · ${bdayText(b.birthday)}`}</div></div>${ICON.chev}
      </button>`).join('')}</div>` : ''}

    <div class="h2">Circle</div>
    <div class="list">
      <div class="row"><div class="grow">Members</div>${stack(ms, 24)}<span class="val">${ms.length}</span></div>
      <div class="row"><div class="grow">Invite Code</div><span class="code">${esc(group)}</span></div>
      ${inviteRow}
    </div>`,
    `<button class="cbtn glass" data-act="profile" aria-label="Your profile">${avatar(member(me), 36)}</button>`, '',
    fmt(t, { weekday: 'long', month: 'long', day: 'numeric' }));
}

function calendarView() {
  const y = cal.getFullYear(), mo = cal.getMonth(), t = today(), ms = friends();
  const start = new Date(y, mo, 1).getDay(), days = new Date(y, mo + 1, 0).getDate();
  const evDates = new Set(events().map(e => e.date));
  let cells = '';
  for (let i = 0; i < start; i++) cells += '<span></span>';
  for (let d = 1; d <= days; d++) {
    const ds = ymd(new Date(y, mo, d)), free = ms.filter(m => statusOf(m.id, ds) === 'free').length;
    const cls = [ds === t && 'today', ds === selDay && 'sel', ds < t && 'past'].filter(Boolean).join(' ');
    cells += `<button class="day ${cls}" data-act="pickDay" data-date="${ds}" aria-label="${fmt(ds, { month: 'long', day: 'numeric' })}, ${free} friends free${evDates.has(ds) ? ', hangout' : ''}">
      <span class="n">${d}</span><span class="dots">${evDates.has(ds) ? '<i class="dot ev"></i>' : ''}${'<i class="dot free"></i>'.repeat(Math.min(free, 3))}</span></button>`;
  }
  const d = selDay, evs = events().filter(e => e.date === d);
  const order = ['free', 'busy', ''], fr = friends().sort((a, b) => order.indexOf(statusOf(a.id, d)) - order.indexOf(statusOf(b.id, d)));
  return page('Calendar', `
    <div class="month">
      <h2>${cal.toLocaleDateString(undefined, { month: 'long' })} <span>${y}</span></h2>
      <div class="nav-side"><button class="cbtn" data-act="month" data-n="-1" aria-label="Previous month">${ICON.chevL}</button><button class="cbtn" data-act="month" data-n="1" aria-label="Next month">${ICON.chevR}</button></div>
    </div>
    <div class="grid ${calAnim}">${['S', 'M', 'T', 'W', 'T', 'F', 'S'].map(w => `<span class="wd">${w}</span>`).join('')}${cells}</div>
    <div class="legend"><span><i class="dot free"></i>Friends free</span><span><i class="dot ev"></i>Hangout</span></div>

    <div class="h2">${fmt(d, { weekday: 'long', month: 'long', day: 'numeric' })}</div>
    <div class="card"><div class="lbl">Your Status</div>${seg('avail', [['free', 'Free'], ['busy', 'Busy']], statusOf(me, d), { date: d })}</div>
    ${evs.length ? `<div class="list tiles" style="margin-bottom:12px">${evs.map(e => `<button class="row" data-act="tab" data-tab="hangouts">
      ${dateTile(e.date, true)}<div class="grow"><div class="ev-t">${esc(e.title)}</div><div class="sub">${fmtTime(e.time) || 'All day'}${e.place ? ' · ' + esc(e.place) : ''}</div></div>${ICON.chev}</button>`).join('')}</div>` : ''}
    ${fr.length ? `<div class="list people">${fr.map(f => `<div class="row">${avatar(f)}<div class="grow">${esc(f.name)}</div>${statusText(statusOf(f.id, d))}</div>`).join('')}</div>`
      : empty(ICON.people, 'No Friends Yet', 'Invite friends to see when they’re free.', '<button class="link" data-act="share">Invite Friends</button>')}
    <div class="list" style="margin-top:12px"><button class="row" data-act="newEvent" data-date="${d}" style="color:var(--tint)">Plan a Hangout on This Day</button></div>`,
    '', `<button class="tbtn glass" data-act="goToday">Today</button>`);
}

function wishRow(w) {
  const mine = w.owner === me, domain = safeUrl(w.url) ? new URL(w.url).hostname.replace(/^www\./, '') : '';
  const claim = mine ? '' : !w.claimedBy ? `<button class="cap" data-act="claim" data-id="${w.id}" aria-label="Claim ${esc(w.title)}">Claim</button>`
    : w.claimedBy === me ? `<button class="cap done" data-act="claim" data-id="${w.id}" aria-label="Unclaim ${esc(w.title)}">${ICON.check}Claimed</button>`
    : `<span class="cap off">Taken</span>`;
  return `<div class="wish ${!mine && w.claimedBy ? 'claimed' : ''}">
    <button class="wish-main" ${mine ? `data-act="editWish" data-id="${w.id}"` : 'disabled'}>
      <div class="grow">
        <div class="t">${esc(w.title)}</div>
        ${w.price || domain ? `<div class="sub">${[esc(w.price), esc(domain)].filter(Boolean).join(' · ')}</div>` : ''}
        ${w.note ? `<div class="sub note">${esc(w.note)}</div>` : ''}
      </div>${mine ? ICON.chev : ''}
    </button>
    ${domain && !mine ? `<a class="ibtn" href="${esc(w.url)}" target="_blank" rel="noopener noreferrer" aria-label="Open link">${ICON.link}</a>` : ''}
    ${claim}</div>`;
}

function wishlistsView() {
  const mine = wishes(me), fr = friends();
  return page('Wishlists', `
    <div class="h2">My List</div>
    ${mine.length ? `<div class="list">${mine.map(wishRow).join('')}</div><p class="foot">Friends can claim items to let others know they’re buying them. You won’t see what’s been claimed.</p>`
      : empty(ICON.gift, 'Your List Is Empty', 'Add things you’d like so friends know what to get you.', '<button class="link" data-act="editWish">Add Item</button>')}
    <div class="h2">Friends</div>
    ${fr.length ? `<div class="list people">${fr.map(f => {
      const n = wishes(f.id).length, b = f.birthday && daysToBirthday(f.birthday);
      return `<button class="row" data-act="openList" data-id="${f.id}">${avatar(f)}
        <div class="grow"><div>${esc(f.name)}</div><div class="sub">${n} item${n === 1 ? '' : 's'}${f.birthday && b <= 30 ? ` · Birthday ${b === 0 ? 'today' : `in ${b} days`}` : ''}</div></div>${ICON.chev}</button>`;
    }).join('')}</div>` : empty(ICON.people, 'No Friends Yet', 'Invite friends to see their wishlists.', '<button class="link" data-act="share">Invite Friends</button>')}`,
    plusBtn('editWish', 'Add item'));
}

function detailView() {
  const f = member(pushed), ws = wishes(pushed), b = f.birthday && daysToBirthday(f.birthday);
  return `<header class="nav"><div class="nav-side"><button class="cbtn glass" data-act="back" aria-label="Back to Wishlists">${ICON.back}</button></div><div class="nav-title">${esc(f.name)}</div><div class="nav-side right"></div></header>
    <div class="profile-head">${avatar(f, 76)}<h1>${esc(f.name)}</h1>
      ${f.birthday ? `<div class="sub">${b === 0 ? 'Birthday today' : `Birthday ${bdayText(f.birthday)} · in ${b} days`}</div>` : ''}</div>
    ${ws.length ? `<div class="list">${ws.map(wishRow).join('')}</div><p class="foot">${esc(f.name)} can’t see which items are claimed.</p>`
      : empty(ICON.gift, 'No Items', `${esc(f.name)} hasn’t added anything yet.`)}`;
}

function eventCard(e) {
  const rs = rsvps(e.id), going = rs.filter(r => r.answer === 'yes').map(r => member(r.member)), maybe = rs.filter(r => r.answer === 'maybe').length;
  const free = members().filter(m => statusOf(m.id, e.date) === 'free').length;
  return `<div class="card">
    <div class="ev-top">
      ${dateTile(e.date, true)}
      <div class="grow"><div class="ev-t">${esc(e.title)}</div>
        <div class="sub">${rel(e.date)}${e.time ? ' · ' + fmtTime(e.time) : ''}</div>
        ${e.place ? `<div class="sub ellipsis">${esc(e.place)}</div>` : ''}</div>
      ${e.by === me ? `<button class="ibtn" data-act="editEvent" data-id="${e.id}" aria-label="Edit hangout">${ICON.more}</button>` : ''}
    </div>
    ${e.note ? `<p class="ev-note">${esc(e.note)}</p>` : ''}
    <div class="ev-going">${stack(going)}<span class="sub">${going.length} going${maybe ? `, ${maybe} maybe` : ''} · ${free} free that day</span></div>
    ${seg('rsvp', [['yes', 'Going'], ['maybe', 'Maybe'], ['no', 'Can’t Go']], items.get(`${e.id}:${me}`)?.data.answer, { event: e.id })}
  </div>`;
}

function hangoutsView() {
  const up = upcoming(), past = events().filter(e => e.date < today()).reverse().slice(0, 5);
  return page('Hangouts', `
    ${up.length ? up.map(eventCard).join('') : empty(ICON.people, 'No Hangouts', 'Plan something and your friends can RSVP.', '<button class="link" data-act="newEvent">New Hangout</button>')}
    ${past.length ? `<div class="h2">Past</div><div class="list tiles">${past.map(e => `<div class="row">${dateTile(e.date)}
      <div class="grow"><div>${esc(e.title)}</div><div class="sub">${rsvps(e.id).filter(r => r.answer === 'yes').length} went</div></div></div>`).join('')}</div>` : ''}`,
    plusBtn('newEvent', 'New hangout'));
}

function render() {
  if (!group || !items.has(me)) return;
  $('#home').innerHTML = homeView();
  $('#calendar').innerHTML = calendarView();
  $('#wishlists').innerHTML = wishlistsView();
  $('#hangouts').innerHTML = hangoutsView();
  if (pushed) $('#detail').innerHTML = detailView();
  calAnim = '';
}

function renderTabs() {
  $('.tabbar').innerHTML = `<div class="tabs glass" style="--i:0"><span class="tab-ind"></span>${TABS.map(([id, l, ic]) =>
    `<button data-act="tab" data-tab="${id}" aria-label="${l}"><svg viewBox="0 0 24 24" aria-hidden="true">${ICON[ic]}</svg>${l}</button>`).join('')}</div>`;
  syncTabs();
}
function syncTabs() {
  $('.tabs').style.setProperty('--i', TABS.findIndex(t => t[0] === tab));
  document.querySelectorAll('.tabs button').forEach(b => { const on = b.dataset.tab === tab; b.classList.toggle('on', on); on ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'); });
}

// ---------- sheet ----------
let sheetDone = null;
function openSheet({ title, body, done = 'Done', onDone }) {
  $('#sheet-title').textContent = title;
  $('#sheet-done').setAttribute('aria-label', done);
  $('#sheet-body').innerHTML = body;
  $('#sheet-body').scrollTop = 0;
  sheetDone = onDone;
  document.body.classList.add('sheet-open');
}
function closeSheet() { document.activeElement?.blur(); document.body.classList.remove('sheet-open'); }
$('#sheet').addEventListener('submit', e => {
  e.preventDefault();
  const bad = e.target.querySelector(':invalid');
  if (bad) { bad.focus(); return toast(`${bad.closest('label')?.querySelector('span')?.textContent || 'A field'} is required`); }
  const v = Object.fromEntries(new FormData(e.target));
  for (const k in v) if (typeof v[k] === 'string') v[k] = v[k].trim().slice(0, 500);
  if (sheetDone?.(v) !== false) closeSheet();
});

function editWish({ id } = {}) {
  const w = (id && items.get(id)?.data) || {};
  openSheet({
    title: id ? 'Edit Item' : 'New Item', done: id ? 'Save' : 'Add',
    body: `<div class="list">
      ${field('Item', 'title', w.title, 'text', 'Required', true)}
      ${field('Price', 'price', w.price, 'text', 'Optional')}
      ${field('Link', 'url', w.url, 'url', 'https://', false, 'inputmode="url" autocapitalize="off" autocorrect="off"')}
      ${field('Notes', 'note', w.note, 'text', 'Size, color…')}
    </div>
    ${id ? `<button type="button" class="btn red" data-act="delWish" data-id="${id}">Delete Item</button>` : ''}`,
    onDone: v => {
      if (v.url && !safeUrl(v.url)) { toast('Links must start with https://'); return false; }
      put('wish', id || uid(), { ...w, ...v, owner: me, created: w.created || new Date().toISOString() });
    },
  });
}

function editEvent({ id, date } = {}) {
  const e = (id && items.get(id)?.data) || { date: date || today() };
  const ms = members(), free = ms.filter(m => statusOf(m.id, e.date) === 'free').length;
  openSheet({
    title: id ? 'Edit Hangout' : 'New Hangout', done: id ? 'Save' : 'Add',
    body: `<div class="list">
      ${field('Title', 'title', e.title, 'text', 'Required', true)}
      ${field('Location', 'place', e.place, 'text', 'Optional')}
    </div>
    <div class="list" style="margin-top:24px">
      ${field('Date', 'date', e.date, 'date', '', true)}
      ${field('Time', 'time', e.time, 'time')}
    </div>
    <div class="list" style="margin-top:24px">${field('Notes', 'note', e.note, 'text', 'Optional')}</div>
    ${id ? '' : `<p class="foot">${free} of ${ms.length} people are free on ${fmt(e.date, { month: 'long', day: 'numeric' })}.</p>`}
    ${id ? `<button type="button" class="btn red" data-act="delEvent" data-id="${id}">Delete Hangout</button>` : ''}`,
    onDone: v => {
      const eid = id || uid();
      put('event', eid, { ...e, ...v, by: e.by || me });
      if (!id) put('rsvp', `${eid}:${me}`, { event: eid, member: me, answer: 'yes' });
    },
  });
}

function profile() {
  const m = items.get(me).data;
  openSheet({
    title: 'Profile', done: 'Save',
    body: `<div class="profile-head">${avatar(m, 68)}<h1>${esc(m.name)}</h1></div>
    <div class="list">${field('Name', 'name', m.name, 'text', 'Required', true)}${field('Birthday', 'birthday', m.birthday, 'date')}</div>
    <div class="sec-h">Color</div><div class="list">${swatches(color(m.color))}</div>
    <div class="sec-h">Circle</div>
    <div class="list"><div class="row"><div class="grow">Invite Code</div><span class="code">${esc(group)}</span></div>${inviteRow.replace('class="row"', 'type="button" class="row"')}</div>
    <p class="foot">${cloud ? 'Synced with your circle.' : 'Data is stored on this device only. Add Supabase keys in config.js to sync with friends.'}</p>
    <button type="button" class="btn red" data-act="leave">Leave Circle</button>`,
    onDone: v => put('member', me, { ...m, ...v }),
  });
}

// ---------- onboarding ----------
const makeCode = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), b => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('');
const feat = (icon, t, p) => `<div class="feat">${big(icon)}<div><b>${t}</b><p>${p}</p></div></div>`;

function onboarding(step = 1) {
  const ob = $('#onboard'), join = (new URLSearchParams(location.search).get('join') || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  ob.hidden = false;
  ob.innerHTML = step === 1 ? `<div class="ob">
      <img class="ob-icon" src="icon.svg" alt="">
      <h1>Welcome to Circle</h1>
      ${feat(ICON.calendar, 'See Who’s Free', 'Mark the days you’re available and find the ones that work for everyone.')}
      ${feat(ICON.gift, 'Share Wishlists', 'Friends can claim gifts so nobody buys the same thing. You won’t see what’s claimed.')}
      ${feat(ICON.people, 'Plan Hangouts', 'Suggest a time and place, and see who’s going.')}
      <div class="spacer"></div>
      <button class="btn" data-act="obNext">Continue</button>
    </div>`
    : `<form class="ob" id="obform" novalidate>
      <h1>Create Your Profile</h1>
      <p>Your name is shown to friends in your circle.</p>
      <div class="sec-h">About You</div>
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
  group = code;
  await load();
  if (mode === 'join' && cloud && !all('member').length) { group = null; return toast('No circle with that code'); }
  me = uid();
  localStorage.setItem('circle:group', group);
  localStorage.setItem('circle:me', me);
  await put('member', me, { name, color: COLORS[Math.floor(Math.random() * 9)], birthday: v.birthday });
  if (mode === 'demo') seedDemo();
  history.replaceState(null, '', location.pathname);
  subscribe(); renderTabs(); render(); showTab('home', true);
  $('#onboard').hidden = true;
}

function seedDemo() {
  const bd = n => { const d = parse(addDays(today(), n)); return `2000-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const ids = [['Maya Chen', '#FF9500', 9], ['Leo Park', '#34C759', 41], ['Sora Kim', '#FF2D55', 120], ['Jun Lee', '#5856D6', 200]]
    .map(([name, color, b]) => { const id = uid(); put('member', id, { name, color, birthday: bd(b) }); return id; });
  for (let i = 0; i < 28; i++) {
    const date = addDays(today(), i);
    ids.forEach((id, k) => { if ((i * 7 + k * 3) % 5 < 3) put('avail', `${id}:${date}`, { member: id, date, status: (i + k) % 4 ? 'free' : 'busy' }); });
  }
  [[0, 'Polaroid Go camera', '$99', 'https://www.polaroid.com'], [0, 'Matcha whisk set', '$25', ''], [1, 'Mario Kart 8', '$59', ''],
   [2, 'Linen bucket hat', '$38', '', 'Beige or olive'], [3, 'Blonde on vinyl', '$35', '']].forEach(([o, title, price, url, note], i) =>
    put('wish', uid(), { owner: ids[o], title, price, url, note: note || '', claimedBy: i === 1 ? ids[2] : null, created: String(i) }));
  const eid = uid();
  put('event', eid, { title: 'Korean BBQ', date: addDays(today(), 3), time: '19:00', place: 'Kang Ho-dong', by: ids[0] });
  [[0, 'yes'], [1, 'yes'], [2, 'maybe']].forEach(([k, answer]) => put('rsvp', `${eid}:${ids[k]}`, { event: eid, member: ids[k], answer }));
}

// ---------- navigation ----------
function showTab(t, force) {
  if (t === tab && !force) { $('#' + t).scrollTo({ top: 0, behavior: 'smooth' }); return back(); }
  tab = t; back(); syncTabs();
  document.querySelectorAll('.page:not(.detail)').forEach(p => p.hidden = p.id !== t); // tab switches are instant on iOS
}
function openList(id) {
  if (id === me) return showTab('wishlists');
  if (tab !== 'wishlists') showTab('wishlists');
  pushed = id; $('#detail').innerHTML = detailView(); $('#detail').scrollTop = 0;
  requestAnimationFrame(() => $('#app').classList.add('pushed'));
}
function back() {
  if (!pushed) return;
  $('#app').classList.remove('pushed');
  setTimeout(() => { if (!$('#app').classList.contains('pushed')) pushed = null; }, 500);
}

let toastT;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.className = 'glass show';
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2200);
}

async function share() {
  const url = `${location.origin}${location.pathname}?join=${group}`, text = `Join my circle on Circle. Code: ${group}`;
  if (navigator.share) { try { await navigator.share({ title: 'Circle', text, url }); } catch { /* user cancelled */ } return; }
  try { await navigator.clipboard.writeText(`${text}\n${url}`); toast('Invite Link Copied'); } catch { toast(`Your code is ${group}`); }
}

const actions = {
  tab: d => showTab(d.tab),
  closeSheet,
  obNext: () => onboarding(2),
  profile,
  share,
  newEvent: d => editEvent({ date: d.date }),
  editEvent: d => editEvent({ id: d.id }),
  editWish: d => editWish({ id: d.id }),
  openList: d => openList(d.id),
  back,
  avail: d => put('avail', `${me}:${d.date}`, { member: me, date: d.date, status: statusOf(me, d.date) === d.v ? '' : d.v }),
  rsvp: d => put('rsvp', `${d.event}:${me}`, { event: d.event, member: me, answer: d.v }),
  pickDay: d => { selDay = d.date; render(); },
  month: d => moveMonth(+d.n),
  goToday: () => { const n = cal.getMonth() !== new Date().getMonth() || cal.getFullYear() !== new Date().getFullYear(); cal = new Date(); cal.setDate(1); selDay = today(); if (n) calAnim = 'prev'; render(); },
  claim: d => {
    const w = items.get(d.id).data, mine = w.claimedBy === me;
    if (w.claimedBy && !mine) return;
    put('wish', d.id, { ...w, claimedBy: mine ? null : me });
  },
  delWish: d => { if (confirm('Delete this item?')) { del(d.id); closeSheet(); } },
  delEvent: d => { if (confirm('Delete this hangout for everyone?')) { del(d.id); closeSheet(); } },
  leave: () => {
    if (!confirm('Leave this circle on this device? You can rejoin with the invite code.')) return;
    localStorage.removeItem('circle:group'); localStorage.removeItem('circle:me'); location.href = location.pathname;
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
  if (segEl) { segEl.classList.remove('none'); segEl.style.setProperty('--i', el.dataset.j); setTimeout(() => fn(el.dataset), 250); }
  else fn(el.dataset, el);
});

// gestures: swipe months, edge-swipe back, drag sheet down to dismiss
function onSwipe(el, fn) {
  let s;
  el.addEventListener('touchstart', e => { s = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: e.target }; }, { passive: true });
  el.addEventListener('touchend', e => {
    const dx = e.changedTouches[0].clientX - s.x, dy = e.changedTouches[0].clientY - s.y;
    if (Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(dy)) fn(dx, s);
  });
}
onSwipe($('#calendar'), (dx, s) => s.t.closest('.grid') && moveMonth(dx < 0 ? 1 : -1));
onSwipe($('#detail'), (dx, s) => dx > 0 && s.x < 50 && back());
{
  const sheet = $('#sheet'), head = $('.sheet-head'); let sy = 0;
  head.addEventListener('touchstart', e => { sy = e.touches[0].clientY; sheet.style.transition = 'none'; }, { passive: true });
  head.addEventListener('touchmove', e => { sheet.style.transform = `translateY(${Math.max(0, e.touches[0].clientY - sy)}px)`; }, { passive: true });
  head.addEventListener('touchend', e => {
    sheet.style.transition = ''; sheet.style.transform = '';
    if (e.changedTouches[0].clientY - sy > 110) closeSheet();
  });
}
document.querySelectorAll('.page').forEach(p => p.addEventListener('scroll', () => p.classList.toggle('scrolled', p.scrollTop > 40), { passive: true }));
document.addEventListener('keydown', e => { if (e.key === 'Escape') document.body.classList.contains('sheet-open') ? closeSheet() : back(); });
window.addEventListener('storage', e => { if (e.key === lsKey()) { load().then(render); } });
// iOS suspends sockets in the background: refetch when the app comes back
document.addEventListener('visibilitychange', () => { if (!document.hidden && cloud && group && items.has(me)) load().then(render); });

// ---------- boot ----------
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
(async () => {
  if (group && me) {
    await load();
    if (items.has(me)) { subscribe(); renderTabs(); render(); return; }
  }
  onboarding();
})();
