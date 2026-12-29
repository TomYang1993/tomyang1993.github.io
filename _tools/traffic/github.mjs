const day = 86400000;
const date = ms => new Date(ms).toISOString().slice(0, 10);

export function calendarStart(end) {
  // Subtract calendar months, clamping e.g. May 31 to the end of February.
  const month = new Date(end);
  const n = month.getUTCDate();
  month.setUTCMonth(month.getUTCMonth() - 2, 0);
  month.setUTCDate(Math.min(n, month.getUTCDate()));
  return month.getTime();
}

// GitHub searches by UTC instant, but its calendar uses the author's local date.
// Pad both ends, then bucket by the dates carried on the public commits.
export async function commits(end) {
  const start = calendarStart(end);
  const days = Array((end - start) / day).fill(0);
  const query = 'author:TomYang1993 author-date:' + date(start - day) + '..' + date(end);
  const seen = new Set();
  for (let page = 1; page <= 10; page++) {
    const url = new URL('https://api.github.com/search/commits');
    url.search = new URLSearchParams({ q: query, sort: 'author-date', order: 'asc', per_page: 100, page });
    const res = await fetch(url, {
      headers: { 'User-Agent': 'tomyang-portfolio-activity', Accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(8000)
    });
    if (!res.ok) throw Error('GitHub returned ' + res.status);
    const data = await res.json();
    if (data.incomplete_results || data.total_count > 1000) break;
    for (const item of data.items) {
      if (seen.has(item.sha)) continue;
      seen.add(item.sha);
      const i = (Date.parse(item.commit.author.date.slice(0, 10)) - start) / day;
      if (i >= 0 && i < days.length) days[i]++;
    }
    if (seen.size === data.total_count) return { start: date(start), days };
    if (data.items.length < 100) break;
  }
  throw Error('Incomplete GitHub results');
}
