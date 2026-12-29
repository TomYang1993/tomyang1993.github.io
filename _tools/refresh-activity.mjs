// Run from the repo root with authenticated wrangler on PATH.
// Only aggregate counts are published. Keep credentials and API replies local.
import { commits } from './traffic/github.mjs';
import { execFileSync } from 'node:child_process';
import { readFile, rename, writeFile } from 'node:fs/promises';

const day = 86400000;
const now = Date.now();
const midnight = Math.floor(now / day) * day;
const iso = ms => new Date(ms).toISOString().slice(0, 19) + 'Z';
const date = ms => iso(ms).slice(0, 10);
const sum = values => values.reduce((a, b) => a + b, 0);
const target = new URL('../rationality/activity.json', import.meta.url);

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

function group(previous, rows, getKey, getCount) {
  const totals = new Map(Object.entries(previous || {}));
  for (const row of rows) {
    const key = getKey(row);
    const count = getCount(row);
    if (!Number.isSafeInteger(count) || count < 0) throw Error('Invalid traffic count');
    if (count) totals.set(key, (totals.get(key) || 0) + count);
  }
  return Object.fromEntries([...totals].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));
}

function country(code) {
  return /^[A-Z]{2}$/.test(code) && !['XX', 'ZZ'].includes(code) ? code : 'Unknown';
}

function browser(name = '') {
  if (!name || /unknown|other(s)?$/i.test(name)) return 'Unknown';
  if (/bot|crawler|spider/i.test(name)) return 'Bots';
  for (const label of ['Edge', 'Opera', 'Firefox', 'Chrome', 'Safari', 'Samsung']) {
    if (name.toLowerCase().includes(label.toLowerCase())) return label;
  }
  return 'Other';
}

async function cloudflare(history) {
  const token = process.env.CLOUDFLARE_API_TOKEN || cli('wrangler', 'auth', 'token', '--json').token;
  const cf = (path, query) => request('https://api.cloudflare.com/client/v4/' + path, token, query);
  const domains = ['aifreecredits.online', 'liuzi.win', 'wtfinterview.com'];
  const results = await Promise.all(domains.map(name => cf('zones?name=' + name)));
  const zones = results.flatMap(r => r.result).filter(zone => zone.status === 'active');
  if (!zones.length) throw Error('No active portfolio zones');

  // Cloudflare retains daily groups longer than its detailed event data. Append
  // only complete UTC days to the saved breakdowns, even on repeated refreshes.
  const since = history?.through || date(Math.min(...zones.map(z => Date.parse(z.created_on))));
  if (Date.parse(since) < midnight - 364 * day) throw Error('Missing historical Cloudflare coverage');
  const start = midnight - 6 * day;
  const from = date(Math.min(start, Date.parse(since)));
  const reports = await Promise.all(zones.map(async zone => {
    const { data } = await cf('graphql', `{viewer{zones(filter:{zoneTag:"${zone.id}"}){
      daily:httpRequests1dGroups(limit:365,filter:{date_geq:"${from}", date_leq:"${date(now)}"}) {
        dimensions{date}
        sum{requests pageViews countryMap{clientCountryName requests} browserMap{uaBrowserFamily pageViews}}
      }
      pages:httpRequestsAdaptiveGroups(limit:7,filter:{
        datetime_geq:"${iso(start)}",datetime_lt:"${iso(now)}",requestSource:"eyeball",
        edgeResponseContentTypeName:"html",edgeResponseStatus_geq:200,edgeResponseStatus_lt:300
      }){dimensions{date} sum{visits}}
    }}}`);
    return data.viewer.zones[0];
  }));
  const daily = reports.flatMap(r => r.daily);
  const pages = reports.flatMap(r => r.pages);
  const closed = daily.filter(r => r.dimensions.date >= since && r.dimensions.date < date(midnight));
  const countries = closed.flatMap(row => row.sum.countryMap);
  const browsers = closed.flatMap(row => row.sum.browserMap);
  if (sum(countries.map(c => c.requests)) !== sum(closed.map(r => r.sum.requests)) ||
      sum(browsers.map(b => b.pageViews)) !== sum(closed.map(r => r.sum.pageViews))) {
    throw Error('Incomplete Cloudflare breakdowns');
  }

  const days = Array.from({ length: 7 }, (_, i) => date(start + i * day));
  const weekly = daily.filter(row => days.includes(row.dimensions.date));
  const series = (rows, key) => days.map(d => sum(rows.filter(row => row.dimensions.date === d).map(row => row.sum[key])));
  if (!weekly.length || !pages.length) throw Error('Missing weekly Cloudflare data');
  return {
    week: {
      updated: iso(now),
      visits: series(pages, 'visits'),
      views: sum(weekly.map(row => row.sum.pageViews)),
      requests: series(weekly, 'requests')
    },
    history: {
      through: date(midnight),
      countries: group(history?.countries, countries, row => country(row.clientCountryName), row => row.requests),
      browsers: group(history?.browsers, browsers, row => browser(row.uaBrowserFamily), row => row.pageViews)
    }
  };
}

async function launchTotals() {
  const response = await fetch('https://aifreecredits.online/api/visitors', { signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw Error('Launch totals unavailable');
  const { visitsSinceLaunch: visits, requestsSinceLaunch: requests } = await response.json();
  if (![visits, requests].every(Number.isSafeInteger)) throw Error('Invalid launch totals');
  return { visits, requests };
}

const previous = JSON.parse(await readFile(target, 'utf8'));
const snapshot = { github: await commits(midnight), ...await cloudflare(previous.history) };
snapshot.credits = await launchTotals();
console.log(snapshot.github.start, 'commits', sum(snapshot.github.days), 'visits', sum(snapshot.week.visits),
  'requests', sum(snapshot.week.requests), 'countries', Object.keys(snapshot.history.countries).length);
const temp = new URL('activity.json.tmp', target);
await writeFile(temp, JSON.stringify(snapshot, null, 2) + '\n');
await rename(temp, target);
