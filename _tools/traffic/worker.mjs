// Deploy with wrangler deploy --config _tools/traffic/wrangler.jsonc.
import { readCounters } from './counters.mjs';
import snapshot from '../../rationality/activity.json' with { type: 'json' };
import { commits } from './github.mjs';

const DAY = 86400000;
const dayOf = ms => Math.floor(ms / DAY);

export class Traffic {
  constructor(state) {
    this.state = state;
    this.storage = state.storage;
    state.blockConcurrencyWhile(async () => {
      this.calendar = await this.storage.get('calendar') || snapshot.github;
      // Older versions sampled the cumulative counter at midnight. The source
      // now supplies each day's visits directly.
      if (await this.storage.getAlarm() !== null) await this.storage.deleteAlarm();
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
      this.pending = readCounters(snapshot.archive);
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
