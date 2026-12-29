// node --test _tools/traffic/worker.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calendarStart } from './github.mjs';
import { seed, summarize } from './worker.mjs';

const day = 86400000;
const iso = time => new Date(time).toISOString();
const today = Date.parse('2026-12-31T00:00:00Z');
const snapshot = {
  week: { updated: iso(today), visits: [1, 2, 3, 4, 5, 6, 7] },
  credits: { visits: 128 }
};

function counters(time, visits) {
  return {
    updated: iso(time),
    visitsSinceLaunch: visits,
    requestsSinceLaunch: 1010,
    // The page's browser-only visit count must never replace zone visits.
    days: Array.from({ length: 7 }, (_, i) => ({
      date: iso(time - (6 - i) * day).slice(0, 10), visits: 999, pageViews: 10, requests: 20 + i
    }))
  };
}

test('publishes only aggregate counters and handles repeat reads without double-counting', () => {
  const history = seed(snapshot);
  const data = counters(today, 131);
  const live = summarize(data, history);
  assert.deepEqual(live, {
    week: { updated: iso(today), visits: [1, 2, 3, 4, 5, 6, 10], views: 70, requests: [20, 21, 22, 23, 24, 25, 26] },
    credits: { visits: 131, requests: 1010 }
  });
  assert.deepEqual(summarize(data, history), live);
});

test('midnight drops the oldest day and starts the new one at zero', () => {
  const history = seed(snapshot);
  history[today / day + 1] = 132;
  const result = n => summarize(counters(today + day, n), history).week.visits;
  assert.deepEqual(result(132), [2, 3, 4, 5, 6, 11, 0]);
  assert.deepEqual(result(140), [2, 3, 4, 5, 6, 11, 8]);
});

test('incomplete and decreasing counters cannot replace valid data', () => {
  const history = seed(snapshot);
  assert.throws(() => summarize(counters(today, 2), history));
  assert.throws(() => summarize(counters(today + day, 144), history));
  const partial = counters(today, 128);
  partial.days.pop();
  assert.throws(() => summarize(partial, history));
});

test('three calendar months account for leap years and short months', () => {
  assert.equal(calendarStart(Date.parse('2026-12-29')), Date.parse('2026-09-29'));
  assert.equal(calendarStart(Date.parse('2026-05-31')), Date.parse('2026-02-28'));
  assert.equal(calendarStart(Date.parse('2024-05-31')), Date.parse('2024-02-29'));
  assert.equal(calendarStart(Date.parse('2027-02-01')), Date.parse('2026-11-01'));
});
