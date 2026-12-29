// Deploy with wrangler deploy --config _tools/traffic/wrangler.jsonc.
// No analytics credentials. Read the public counters of the one currently active
// traffic source. Keep seven UTC day boundaries, never individual visitor data.
import snapshot from '../../rationality/activity.json' with { type: 'json' };
import { commits } from './github.mjs';

const DAY = 86400000;
const dayOf = ms => Math.floor(ms / DAY);
const source = 'https://aifreecredits.online/api/visitors?days=1';
const count = value => Number.isSafeInteger(value) && value >= 0;

// The public feed's days[].visits counts JS beacons. The cumulative counter
// measures Cloudflare zone visits, so take differences of that counter instead.
export function seed({ week, credits }) {
  const history = {};
  let next = credits.visits;
  let day = dayOf(Date.parse(week.updated));
  for (const visits of week.visits.toReversed()) {
    next -= visits;
    history[day--] = next;
  }
  return history;
}

export function summarize(data, history) {
  const { updated, days, visitsSinceLaunch: visits, requestsSinceLaunch: requests } = data;
  const today = dayOf(Date.parse(updated));
  if (![today, visits, requests].every(count) || !Array.isArray(days)) throw Error('Missing traffic counters');
  const week = { updated, visits: [], views: 0, requests: [] };
  for (let day = today - 6; day <= today; day++) {
    const end = day === today ? visits : history[day + 1];
    const delta = end - history[day];
    const row = days.find(d => dayOf(Date.parse(d.date)) === day);
    if (![delta, row?.pageViews, row?.requests].every(count)) throw Error('Incomplete week');
    week.visits.push(delta);
    week.views += row.pageViews;
    week.requests.push(row.requests);
  }
  return { week, credits: { visits, requests } };
}

async function readCounters() {
  const response = await fetch(source, { signal: AbortSignal.timeout(9000) });
  if (!response.ok) throw Error('Traffic source unavailable');
  const data = await response.json();
  const age = Date.now() - Date.parse(data.updated);
  if (!Number.isFinite(age) || age > 15 * 60000 || !count(data.visitsSinceLaunch)) throw Error('Stale counters');
  return data;
}

export class Traffic {
  constructor(state) {
    this.state = state;
    this.storage = state.storage;
    state.blockConcurrencyWhile(async () => {
      const saved = await this.storage.get('history');
      this.calendar = await this.storage.get('calendar') || snapshot.github;
      this.history = saved || seed(snapshot);
      if (!saved) await this.storage.put('history', this.history);
      if (await this.storage.getAlarm() === null) {
        await this.storage.setAlarm((dayOf(Date.now()) + 1) * DAY);
      }
    });
  }

  // GitHub is independent of live traffic. Keep the previous calendar while
  // loading a new one and retry later if the public search API is rate-limited.
  async updateCalendar(end) {
    try {
      const calendar = await commits(end);
      await this.storage.put('calendar', calendar);
      this.calendar = calendar;
    } catch {
      console.warn('Keeping the previous public commit calendar');
    }
  }

  // Read at UTC midnight even if nobody has the portfolio open. Cloudflare
  // reports with a small delay, so a few visits can move between dates.
  async alarm() {
    const today = dayOf(Date.now());
    try {
      const data = await readCounters();
      this.history[today] = data.visitsSinceLaunch;
      for (const key in this.history) if (+key < today - 7) delete this.history[key];
      await this.storage.put('history', this.history);
      await this.storage.setAlarm((today + 1) * DAY);
    } catch {
      await this.storage.setAlarm(Date.now() + 60000);
    }
  }

  async fetch() {
    // Wait until the previous author date has also closed on the West Coast.
    const midnight = dayOf(Date.now() - 8 * 3600000) * DAY;
    const through = Date.parse(this.calendar.start) + this.calendar.days.length * DAY;
    if (through < midnight && Date.now() >= (this.retryAt || 0)) {
      this.retryAt = Date.now() + 3600000;
      this.state.waitUntil(this.updateCalendar(midnight));
    }
    // One shared origin request per minute regardless of portfolio traffic.
    if (!this.pending || Date.now() >= this.next) {
      this.next = Date.now() + 60000;
      this.pending = readCounters().then(data => summarize(data, this.history));
    }
    try {
      return Response.json({ ...await this.pending, github: this.calendar }, { headers: {
        'Access-Control-Allow-Origin': 'https://tomyang1993.github.io',
        'Cache-Control': 'no-store'
      } });
    } catch {
      return new Response(null, { status: 503 });
    }
  }
}

export default {
  fetch(request, env) {
    if (request.method !== 'GET' || new URL(request.url).pathname !== '/') {
      return new Response(null, { status: 404 });
    }
    return env.TRAFFIC.getByName('week').fetch(request);
  }
};
