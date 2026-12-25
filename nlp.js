// Free, on-device availability parser. No AI service (so no cost and nothing leaves the phone);
// shortcut: understands common phrasing only — swap in an LLM call here if you ever want looser input.
// Times are minutes after midnight. A "slot" is [start, end].

export const DAY = [8 * 60, 23 * 60]; // what "all day" means
const PARTS = { morning: [540, 720], afternoon: [720, 1020], lunch: [690, 840], evening: [1020, 1380], night: [1020, 1380], tonight: [1020, 1380] };
const NAMES = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
const DAY_RE = /\b(sun(?:day)?|mon(?:day)?|tue(?:s|sday)?|wed(?:s|nesday)?|thu(?:r|rs|rsday)?|fri(?:day)?|sat(?:urday)?)(s)?\b/g;
const BUSY = /\b(busy|school|class(?:es)?|lectures?|work(?:ing)?|job|shifts?|practice|training|lessons?|tutoring|academy|hagwon|can'?t|cannot|not (?:free|available)|unavailable|occupied|booked)\b/;
const FREE = /\b(free|available|open|can hang|down)\b/;

export function merge(slots) {
  const s = slots.map(x => [...x]).sort((a, b) => a[0] - b[0]), out = [];
  for (const x of s) { const l = out[out.length - 1]; if (l && x[0] <= l[1]) l[1] = Math.max(l[1], x[1]); else if (x[1] > x[0]) out.push(x); }
  return out;
}
export function subtract(slots, [a, b]) {
  return merge(slots.flatMap(([x, y]) => [[x, Math.min(y, a)], [Math.max(x, b), y]]).filter(([x, y]) => y > x));
}

const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dayOf = (s, n) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d + n); };

function toMin(h, m, ap) {
  h = +h; m = +(m || 0);
  if (ap?.startsWith('p') && h < 12) h += 12;
  if (ap?.startsWith('a') && h === 12) h = 0;
  return h * 60 + m;
}
const guessPm = h => +h >= 1 && +h <= 6; // "until 3" means 3 PM, "from 9" means 9 AM

function timeIn(c) {
  if (/\b(all ?day|whole day|entire day|any ?time)\b/.test(c)) return DAY;
  const r = c.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm|a|p)?\s*(?:-|–|~|to|till|til|until|and)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm|a|p)?\b/);
  if (r) {
    let [, h1, m1, a1, h2, m2, a2] = r;
    if (!a1 && a2) a1 = a2.startsWith('p') && +h1 < +h2 ? 'pm' : 'am';
    let s = toMin(h1, m1, a1 || (guessPm(h1) ? 'pm' : '')), e = toMin(h2, m2, a2);
    if (!a2) while (e <= s && e < 24 * 60) e += 12 * 60;
    return [s, Math.min(e, 24 * 60)];
  }
  const after = c.match(/\b(?:after|from|since)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/);
  if (after) return [toMin(after[1], after[2], after[3] || (guessPm(after[1]) ? 'pm' : '')), DAY[1]];
  const before = c.match(/\b(?:before|until|till|til)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/);
  if (before) return [DAY[0], toMin(before[1], before[2], before[3] || (guessPm(before[1]) ? 'pm' : ''))];
  for (const k in PARTS) if (new RegExp(`\\b${k}s?\\b`).test(c)) return PARTS[k];
  return null;
}

function daysIn(c, today) {
  const days = new Set(), dates = new Set();
  if (/\b(every ?day|daily|all week|each day)\b/.test(c)) [0, 1, 2, 3, 4, 5, 6].forEach(d => days.add(d));
  if (/\bweek ?days?\b/.test(c)) [1, 2, 3, 4, 5].forEach(d => days.add(d));
  if (/\bweek ?ends?\b/.test(c)) [0, 6].forEach(d => days.add(d));
  if (/\b(today|tonight)\b/.test(c)) dates.add(today);
  if (/\btomorrow\b/.test(c)) dates.add(ymd(dayOf(today, 1)));
  const found = [...c.matchAll(DAY_RE)].map(m => ({ d: NAMES[m[1].slice(0, 3)], i: m.index, end: m.index + m[0].length }));
  found.forEach((f, k) => {
    const g = found[k + 1];
    // "monday to wednesday" → fill the range
    if (g && /^\s*(?:-|–|to|through|thru|until|till)\s*$/.test(c.slice(f.end, g.i))) { for (let d = f.d; d !== g.d; d = (d + 1) % 7) days.add(d); }
    const pre = c.slice(Math.max(0, f.i - 6), f.i);
    if (/\b(this|next)\s+$/.test(pre)) { // a single date, not every week
      const t = dayOf(today, 0).getDay();
      let n = (f.d - t + 7) % 7;
      if (/next\s+$/.test(pre)) n += 7;
      dates.add(ymd(dayOf(today, n)));
    } else days.add(f.d);
  });
  return { days: [...days].sort(), dates: [...dates].sort() };
}

// Returns a list of { free, range|null, days?:[0-6] (every week), date?:'YYYY-MM-DD' }.
export function parseAvailability(text, today) {
  const clauses = text.toLowerCase().replace(/[’`]/g, "'")
    .split(/[.;!?\n]+|,|\bbut\b|\bthough\b|\bhowever\b|\balthough\b|\balso\b|\band\s+(?=i\b|i'm\b|im\b)|(?=\bi\b|\bi'm\b|\bim\b|\bi have\b)/)
    .map(s => (s || '').trim()).filter(Boolean);
  const ops = [];
  let last = null, lastFree = true;
  for (const c of clauses) {
    const free = BUSY.test(c) ? false : FREE.test(c) ? true : lastFree;
    const range = timeIn(c);
    let { days, dates } = daysIn(c, today);
    if (!days.length && !dates.length) {
      if (!range || !last) { lastFree = free; continue; } // nothing we can place
      ({ days, dates } = last); // "free saturday, but busy 2 to 4" → saturday
    }
    if (days.length) ops.push({ free, range, days });
    dates.forEach(date => ops.push({ free, range, date }));
    last = { days, dates }; lastFree = free;
  }
  return ops;
}
