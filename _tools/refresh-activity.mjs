// From the repo root with authenticated wrangler and gh CLIs on PATH:
// node _tools/refresh-activity.mjs
// The optional CLOUDFLARE_API_TOKEN replaces wrangler.
// Only grouped, public-facing totals go into the static site. Never publish API replies.
import { execFileSync } from 'node:child_process';
import { rename, writeFile } from 'node:fs/promises';

const hour = 3600000, day = 24 * hour;
// Allow five minutes for providers to finish aggregating the previous hour.
const lastHour = Math.floor((Date.now() - 5 * 60000) / hour) * hour;
const midnight = Math.floor(lastHour / day) * day;
const iso = ms => new Date(ms).toISOString().replace('.000Z', 'Z');
const date = ms => iso(ms).slice(0, 10);
const periods = [1, 7, 28].map(days => {
  const end = days === 1 ? lastHour : midnight;
  return { days, start: end - days * day, end };
});
const sum = values => values.reduce((a, b) => a + b, 0);

function cli(command, ...args) {
  return JSON.parse(execFileSync(command, args, {
    encoding: 'utf8', maxBuffer: 8e6, stdio: ['ignore', 'pipe', 'inherit']
  }));
}

async function request(url, token, query) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(30000),
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    ...(query && { method: 'POST', body: JSON.stringify({ query }) })
  });
  const body = await response.json();
  if (!response.ok || body.errors?.length) {
    throw new Error(body.errors?.[0].message || response.statusText);
  }
  return body;
}

function group(rows, getKey, getCount) {
  const totals = new Map();
  for (const row of rows) {
    const key = getKey(row);
    const count = getCount(row);
    if (!Number.isSafeInteger(count) || count < 0) throw Error('Invalid traffic count');
    if (count) totals.set(key, (totals.get(key) || 0) + count);
  }
  return Object.fromEntries([...totals].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));
}

function trend(period, rows, time, count) {
  const step = period.days === 1 ? hour : day;
  const series = Array((period.end - period.start) / step).fill(0);
  for (const row of rows) {
    const index = (Date.parse(time(row)) - period.start) / step;
    if (!Number.isInteger(index) || index < 0 || index >= series.length) throw Error('Unexpected analytics window');
    series[index] += count(row);
  }
  return series;
}

function country(code) {
  return /^[A-Z]{2}$/.test(code) && !['XX', 'ZZ', 'T1'].includes(code) ? code : 'Unknown';
}

// Keep raw user agents, uncommon identifiers and other high-cardinality values out of the snapshot.
function browser(name = '') {
  if (!name || /unknown|other(s)?$/i.test(name)) return 'Unknown';
  if (/bot|crawler|spider/i.test(name)) return 'Bots';
  for (const label of ['Edge', 'Opera', 'Firefox', 'Chrome', 'Safari', 'Samsung']) {
    if (name.toLowerCase().includes(label.toLowerCase())) return label;
  }
  return 'Other';
}

async function cloudflare() {
  const token = process.env.CLOUDFLARE_API_TOKEN || cli('wrangler', 'auth', 'token', '--json').token;
  const cf = (path, query) => request('https://api.cloudflare.com/client/v4/' + path, token, query);
  const domains = ['aifreecredits.online', 'liuzi.win', 'wtfinterview.com'];
  const results = await Promise.all(domains.map(name => cf('zones?name=' + name)));
  const zones = results.flatMap(r => r.result).filter(zone => zone.status === 'active');
  if (!zones.length) throw Error('No active portfolio zones');
  // Cloudflare samples longer windows more aggressively. Reuse the same weeks
  // across the two daily charts, and derive all breakdowns from the same counts.
  const weeks = new Map();
  async function collect(zone, start, end, time) {
    const window = `datetime_geq:"${iso(start)}",datetime_lt:"${iso(end)}",requestSource:"eyeball"`;
    // Zone Visitors uses successful HTML responses. It includes non-JS clients and may include bots.
    const pages = window + ',edgeResponseContentTypeName:"html",edgeResponseStatus_geq:200,edgeResponseStatus_lt:300';
    const { data } = await cf('graphql', `{viewer{zones(filter:{zoneTag:"${zone.id}"}){
      series:httpRequestsAdaptiveGroups(limit:10000,filter:{${pages}}){count sum{visits} dimensions{${time} clientCountryName userAgentBrowser}}
      traffic:httpRequestsAdaptiveGroups(limit:50,filter:{${window}}){count sum{edgeResponseBytes} dimensions{${time}}}
    }}}`);
    const { series, traffic } = data.viewer.zones[0];
    if (series.length >= 10000) throw Error('Cloudflare group limit reached');
    return { series, traffic };
  }
  return async period => {
    const time = period.days === 1 ? 'datetimeHour' : 'date';
    const step = Math.min(period.days, 7) * day;
    const series = [], traffic = [];
    for (let start = period.start; start < period.end; start += step) {
      const key = time + start;
      if (!weeks.has(key)) weeks.set(key, await Promise.all(zones.map(z => collect(z, start, start + step, time))));
      for (const batch of weeks.get(key)) {
        series.push(...batch.series);
        traffic.push(...batch.traffic);
      }
    }
    if (!traffic.length) throw Error('No Cloudflare data for ' + date(period.start));
    return {
      views: trend(period, series, row => row.dimensions[time], row => row.count),
      visits: sum(series.map(row => row.sum.visits)),
      requests: trend(period, traffic, row => row.dimensions[time], row => row.count),
      bytes: sum(traffic.map(row => row.sum.edgeResponseBytes)),
      countries: group(series, row => country(row.dimensions.clientCountryName), row => row.count),
      browsers: group(series, row => browser(row.dimensions.userAgentBrowser), row => row.count)
    };
  };
}

async function launchTotals() {
  const response = await fetch('https://aifreecredits.online/api/visitors', { signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw Error('Launch totals unavailable');
  const { visitsSinceLaunch: visits, requestsSinceLaunch: requests } = await response.json();
  if (![visits, requests].every(Number.isSafeInteger)) throw Error('Invalid launch totals');
  return { visits, requests };
}

function commits() {
  const period = periods.at(-1);
  const result = cli('gh', 'api', 'graphql', '-f', `query={
    user(login:"TomYang1993"){
      contributionsCollection(from:"${iso(period.start)}",to:"${iso(period.end - 1000)}"){
        commitContributionsByRepository(maxRepositories:100){
          repository{isPrivate} contributions(first:100){nodes{occurredAt commitCount}}
        }
      }
    }
  }`);
  const repos = result.data.user.contributionsCollection.commitContributionsByRepository;
  const publicDays = repos.filter(r => !r.repository.isPrivate).flatMap(r => r.contributions.nodes);
  return trend(period, publicDays, row => row.occurredAt.slice(0, 10), row => row.commitCount);
}

const traffic = await cloudflare();
const snapshot = { commits: commits(), periods: {} };
for (const period of periods) {
  const stats = await traffic(period);
  const total = sum(stats.views);
  if (total !== sum(Object.values(stats.countries)) || total !== sum(Object.values(stats.browsers))) {
    throw Error('Pageview breakdowns disagree. Keeping the existing activity snapshot.');
  }
  snapshot.periods[period.days] = { end: iso(period.end), ...stats };
  console.log(iso(period.end), period.days + 'd', 'pageviews', total, 'requests', sum(stats.requests), 'bytes', stats.bytes);
}
try {
  snapshot.credits = await launchTotals();
} catch (error) {
  console.warn('Skipping optional AI Free Credits card:', error.message);
}
const target = new URL('../rationality/activity.json', import.meta.url);
const temp = new URL('activity.json.tmp', target);
await writeFile(temp, JSON.stringify(snapshot, null, 2) + '\n');
await rename(temp, target);
