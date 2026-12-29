import land from './world.js';

const find = selector => document.querySelector(selector);
const sum = values => values.reduce((a, b) => a + b, 0);
const number = value => value.toLocaleString('en-US');
const percent = (value, total) => {
  if (!total) return '—';
  const n = value / total * 100;
  return n > 0 && n < 1 ? '<1%' : Math.round(n) + '%';
};
const day = 86400000;
const date = ms => new Date(ms).toLocaleDateString('en-US', {
  month: 'short', day: 'numeric', timeZone: 'UTC'
});
const region = new Intl.DisplayNames('en', { type: 'region' });
const inspector = find('#inspect');
const output = find('.trend output');

function plot(visits, start) {
  const top = Math.max(1, ...visits);
  const step = 400 / (visits.length - 1);
  const height = value => 96 - 90 * value / top;
  let curve = 'M0 ' + height(visits[0]);
  for (let i = 1; i < visits.length; i++) {
    const m = (i - .5) * step;
    curve += ` C${m} ${height(visits[i - 1])} ${m} ${height(visits[i])} ${i * step} ${height(visits[i])}`;
  }
  find('#curve').setAttribute('d', curve);
  find('#area').setAttribute('d', curve + ' V96 H0 Z');
  const exploring = !output.hidden;
  inspector.max = visits.length - 1;
  if (!exploring) inspector.value = inspector.max;
  function show(i) {
    const label = date(start + i * day) + ' · ' + number(visits[i]) + ' visits';
    output.textContent = label;
    inspector.setAttribute('aria-valuetext', label);
    output.hidden = false;
  }
  show(+inspector.value);
  output.hidden = !exploring;
  inspector.oninput = inspector.onfocus = () => show(+inspector.value);
  inspector.onpointermove = event => {
    if (event.pointerType !== 'mouse') return;
    inspector.value = Math.round(event.offsetX / inspector.clientWidth * (visits.length - 1));
    show(+inspector.value);
  };
  inspector.onblur = inspector.onpointerleave = () => { output.hidden = true; };
}

function github({ start, days }) {
  const first = Date.parse(start);
  find('#commits').textContent = number(sum(days));
  const calendar = find('.squares');
  const peak = Math.max(1, ...days);
  const offset = new Date(first).getUTCDay();
  const squares = days.map((value, i) => {
    const square = document.createElement('i');
    if (i === 0) square.style.gridRowStart = offset + 1;
    if (value) {
      square.className = 'filled';
      square.style.setProperty('--fill', (25 + 75 * Math.sqrt(value / peak)) + '%');
    }
    square.title = date(first + i * day) + ' · ' + value + (value === 1 ? ' commit' : ' commits');
    return square;
  });
  calendar.replaceChildren(...squares);
  const stale = Date.now() - (first + days.length * day) > 2 * day;
  find('.commits .range').textContent = stale ? '3 months to ' + date(first + (days.length - 1) * day) : 'Last 3 months';
  find('.commits').title = 'Public GitHub commits, ' + date(first) + ' – ' + date(first + (days.length - 1) * day);
}

function row(name, share, bar = false) {
  const li = document.createElement('li');
  const label = document.createElement('span');
  label.textContent = name;
  label.title = name;
  const value = document.createElement('b');
  value.textContent = share;
  li.append(label);
  if (bar) li.append(document.createElement('i'));
  li.append(value);
  return li;
}

function geography(countries) {
  const places = Object.entries(countries).filter(([key]) => key !== 'Unknown');
  const total = sum(Object.values(countries));
  const max = Math.max(...Object.values(countries), 1);
  const strength = count => count ? .32 + .68 * Math.sqrt(count / max) : .17;
  find('#countries').textContent = places.length + (places.length === 1 ? ' country' : ' countries');
  const list = find('#places');
  list.replaceChildren();
  for (const [code, count] of places.slice(0, 4)) {
    const li = row(region.of(code), percent(count, total));
    li.style.setProperty('--strength', strength(count));
    list.append(li);
  }
  const ctx = find('.geo canvas').getContext('2d');
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.fillStyle = '#286bd6';
  for (const [code, points] of Object.entries(land)) {
    ctx.globalAlpha = strength(countries[code]);
    for (const point of points) {
      ctx.beginPath();
      ctx.arc(4 + point % 104 * 8, 4 + Math.floor(point / 104) * 8, 3.25, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function breakdown(browsers) {
  const list = find('#browsers');
  const total = sum(Object.values(browsers));
  const rows = Object.entries(browsers).filter(([name]) => name !== 'Other').slice(0, 4);
  const rest = total - sum(rows.map(([, count]) => count));
  if (rest) rows.push(['Other', rest]);
  list.replaceChildren();
  for (const [name, count] of rows) {
    const li = row(name, percent(count, total), true);
    li.style.setProperty('--share', count / total * 100 + '%');
    list.append(li);
  }
  if (!total) list.textContent = 'No pageviews recorded';
}

let historyThrough = 0;
function renderHistory(history) {
  const through = Date.parse(history?.through);
  if (!Number.isFinite(through) || through <= historyThrough) return;
  geography(history.countries);
  breakdown(history.browsers);
  const cutoff = new Date(through - day).toLocaleDateString('en-US', { timeZone: 'UTC', dateStyle: 'medium' });
  for (const label of document.querySelectorAll('.geo .range, .agents .range')) {
    label.title = 'Cloudflare history through ' + cutoff;
  }
  historyThrough = through;
}

function volume(requests, start) {
  find('#requests').textContent = number(sum(requests));
  const peak = Math.max(1, ...requests);
  find('.bars').replaceChildren(...requests.map((count, i) => {
    const bar = document.createElement('i');
    bar.style.height = count / peak * 100 + '%';
    bar.title = date(start + i * day) + ' · ' + number(count) + ' requests';
    return bar;
  }));
}

let updated = 0;
function renderTraffic({ week, credits }) {
  const time = Date.parse(week.updated);
  const valid = n => Number.isSafeInteger(n) && n >= 0;
  if (!Number.isFinite(time) || time <= updated || !valid(week.views) ||
      ![week.visits, week.requests].every(series => Array.isArray(series) && series.length === 7 && series.every(valid))) return;
  const start = Math.floor(time / day) * day - 6 * day;
  const stale = Date.now() - time > day;
  for (const label of document.querySelectorAll('.traffic .range, .volume .range')) {
    label.textContent = stale ? 'Week ending ' + date(time) : 'Last week';
  }
  find('#views').textContent = number(week.views);
  find('#arrivals').textContent = number(sum(week.visits));
  plot(week.visits, start);
  volume(week.requests, start);
  if (valid(credits?.visits) && valid(credits?.requests)) {
    find('#launch-visits').textContent = number(credits.visits);
    find('#launch-requests').textContent = number(credits.requests);
    find('.launch').hidden = false;
  }
  updated = time;
}

async function load(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw Error(response.statusText);
  return response.json();
}

async function start() {
  const data = await load(new URL('activity.json?v=4', import.meta.url));
  github(data.github);
  let through = Date.parse(data.github.start) + data.github.days.length * day;
  renderHistory(data.history);
  renderTraffic(data);
  find('.activity').hidden = false;

  // Keep the last successful reading during upstream outages. Pause when hidden.
  let pending = false;
  async function refresh() {
    if (document.hidden || pending) return;
    pending = true;
    try {
      const live = await load('https://tomyang-portfolio-activity.ycghost123.workers.dev/');
      renderTraffic(live);
      renderHistory(live.history);
      const calendar = live.github;
      if (Array.isArray(calendar?.days) && calendar.days.length >= 89 && calendar.days.length <= 92 &&
          calendar.days.every(n => Number.isSafeInteger(n) && n >= 0)) {
        const end = Date.parse(calendar.start) + calendar.days.length * day;
        if (end > through) {
          github(calendar);
          through = end;
        }
      }
    } catch (error) {
      console.warn('Live activity unavailable', error);
    } finally {
      pending = false;
    }
  }
  refresh();
  document.addEventListener('visibilitychange', refresh);
  setInterval(refresh, 60000);
}

start().catch(error => console.warn('Activity snapshot unavailable', error));
