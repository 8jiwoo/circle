// node --test nlp.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAvailability as p, merge, subtract, DAY } from './nlp.js';

const T = '2026-12-25'; // a Friday

test('the example sentence', () => {
  assert.deepEqual(p("im free on saturday i have school from 7 to 5 on weekdays though", T), [
    { free: true, range: null, days: [6] },
    { free: false, range: [420, 1020], days: [1, 2, 3, 4, 5] },
  ]);
});

test('time formats', () => {
  assert.deepEqual(p('free saturday 2-4pm', T)[0].range, [840, 960]);
  assert.deepEqual(p('free sunday 10 to 2pm', T)[0].range, [600, 840]);
  assert.deepEqual(p('available weekdays after 6', T)[0], { free: true, range: [1080, DAY[1]], days: [1, 2, 3, 4, 5] });
  assert.deepEqual(p('busy friday until 3', T)[0].range, [DAY[0], 900]);
  assert.deepEqual(p('free on weekends in the evening', T)[0], { free: true, range: [1020, 1380], days: [0, 6] });
  assert.deepEqual(p('work 17:00-22:30 on tuesdays', T)[0], { free: false, range: [1020, 1350], days: [2] });
});

test('single dates vs every week', () => {
  assert.deepEqual(p('free tomorrow afternoon', T), [{ free: true, range: [720, 1020], date: '2026-12-26' }]);
  assert.deepEqual(p('busy this sunday', T), [{ free: false, range: null, date: '2026-12-27' }]);
  assert.deepEqual(p('free next friday', T), [{ free: true, range: null, date: '2027-01-01' }]);
  assert.deepEqual(p('free monday to wednesday', T)[0].days, [1, 2, 3]);
});

test('follow-up clause inherits the days', () => {
  assert.deepEqual(p("free saturday, but i can't from 2 to 4", T), [
    { free: true, range: null, days: [6] },
    { free: false, range: [840, 960], days: [6] },
  ]);
});

test('nothing recognisable', () => assert.deepEqual(p('hello there', T), []));

test('slot math', () => {
  assert.deepEqual(merge([[720, 1020], [540, 720], [1100, 1200]]), [[540, 1020], [1100, 1200]]);
  assert.deepEqual(subtract([DAY], [420, 1020]), [[1020, DAY[1]]]);
  assert.deepEqual(subtract([[600, 900]], [700, 800]), [[600, 700], [800, 900]]);
});
