// Use the site's zone-visit feed. The ordinary /api/visitors?days=1 endpoint
// reports browser beacons instead. No Cloudflare credentials are needed here.
const source = 'https://aifreecredits.online/api/visitors?portfolio=1';
const count = value => Number.isSafeInteger(value) && value >= 0;

function merge(archive, current) {
  const counts = new Map();
  for (const group of [archive, current]) {
    for (const [key, value] of Object.entries(group)) {
      if (!count(value)) throw Error('Invalid history');
      counts.set(key, (counts.get(key) || 0) + value);
    }
  }
  return Object.fromEntries([...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));
}

export function summarize({ week, credits, history }, archive) {
  if (!count(week?.views) || !count(credits?.visits) || !count(credits?.requests) ||
      ![week.visits, week.requests].every(series => Array.isArray(series) && series.length === 7 && series.every(count))) {
    throw Error('Invalid weekly counters');
  }
  // Archive contains only the other zones. Merge from scratch on every read.
  const data = {
    week: { updated: week.updated, visits: week.visits, requests: week.requests, views: week.views },
    credits: { visits: credits.visits, requests: credits.requests }
  };
  if (Number.isFinite(Date.parse(history?.through))) {
    data.history = {
      through: history.through,
      countries: merge(archive.countries, history.countries),
      browsers: merge(archive.browsers, history.browsers)
    };
  }
  return data;
}

export async function readCounters(archive) {
  const response = await fetch(source, { signal: AbortSignal.timeout(9000) });
  if (!response.ok) throw Error('Traffic source unavailable');
  const data = summarize(await response.json(), archive);
  const age = Date.now() - Date.parse(data.week.updated);
  if (!Number.isFinite(age) || age > 15 * 60000) throw Error('Stale counters');
  return data;
}
