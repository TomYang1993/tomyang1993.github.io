// node --test _tools/traffic/worker.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calendarStart } from './github.mjs';
import { summarize } from './counters.mjs';

const live = {
  week: { updated: '2026-12-31T12:23:00Z', visits: [1, 2, 3, 4, 5, 6, 7], views: 70, requests: [20, 21, 22, 23, 24, 25, 26] },
  credits: { visits: 128, requests: 300 },
  history: { through: '2026-12-31', countries: { US: 19, CA: 22 }, browsers: { Safari: 4 } }
};
const archive = { countries: { US: 7, UK: 2 }, browsers: { Chrome: 3 } };

test('publishes direct zone totals and merges each historical count once', () => {
  const data = { ...live, days: [{ visits: 999 }], debug: 'excluded' };
  const result = summarize(data, archive);
  assert.deepEqual(result, {
    ...live,
    history: { through: '2026-12-31', countries: { US: 26, CA: 22, UK: 2 }, browsers: { Safari: 4, Chrome: 3 } }
  });
  assert.equal(Object.keys(result.history.countries)[0], 'US');
  assert.deepEqual(summarize(data, archive), result);
  assert.equal(archive.countries.US, 7);
  assert.equal(live.history.countries.US, 19);
});

test('weekly counters work while country totals are unavailable', () => {
  const { week, credits } = live;
  assert.deepEqual(summarize({ week, credits }, archive), { week, credits });
});

test('a missing day, negative counts and invalid history cannot replace good data', () => {
  assert.throws(() => summarize({ ...live, week: { ...live.week, visits: [2] } }, archive));
  assert.throws(() => summarize({ ...live, credits: { visits: -1, requests: 300 } }, archive));
  assert.throws(() => summarize(live, { ...archive, countries: { US: 'bad input' } }));
});

test('three calendar months account for leap years and short months', () => {
  assert.equal(calendarStart(Date.parse('2026-12-29')), Date.parse('2026-09-29'));
  assert.equal(calendarStart(Date.parse('2026-05-31')), Date.parse('2026-02-28'));
  assert.equal(calendarStart(Date.parse('2024-05-31')), Date.parse('2024-02-29'));
  assert.equal(calendarStart(Date.parse('2027-02-01')), Date.parse('2026-11-01'));
});
