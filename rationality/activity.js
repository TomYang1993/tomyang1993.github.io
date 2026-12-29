import land from './world.js';

const find = selector => document.querySelector(selector);
const sum = values => values.reduce((a, b) => a + b, 0);
const number = value => value.toLocaleString('en-US');
const percent = (value, total) => {
  if (!total) return '—';
  const n = value / total * 100;
  return n > 0 && n < 1 ? '<1%' : Math.round(n) + '%';
};
const hour = 3600000, day = 24 * hour;
const date = (ms, withHour = false) => new Date(ms).toLocaleString('en-US', {
  month: 'short', day: 'numeric', timeZone: 'UTC',
  ...(withHour && { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
});
const region = new Intl.DisplayNames('en', { type: 'region' });
const periods = document.querySelectorAll('[data-days]');
const inspector = find('#inspect');
const output = find('.trend output');

function plot(views, end, hourly) {
  const top = Math.max(1, ...views);
  const step = 400 / (views.length - 1);
  const height = value => 96 - 90 * value / top;
  let curve = 'M0 ' + height(views[0]);
  for (let i = 1; i < views.length; i++) {
    const m = (i - .5) * step;
    curve += ` C${m} ${height(views[i - 1])} ${m} ${height(views[i])} ${i * step} ${height(views[i])}`;
  }
  find('#curve').setAttribute('d', curve);
  find('#area').setAttribute('d', curve + ' V96 H0 Z');
  inspector.max = views.length - 1;
  inspector.value = inspector.max;
  function show(i) {
    const time = end - (views.length - i) * (hourly ? hour : day);
    const label = date(time, hourly) + (hourly ? ' UTC' : '') + ' · ' + number(views[i]) + ' pageviews';
    output.textContent = label;
    inspector.setAttribute('aria-valuetext', label);
    output.hidden = false;
  }
  show(+inspector.value);
  output.hidden = true;
  inspector.oninput = inspector.onfocus = () => show(+inspector.value);
  inspector.onpointermove = event => {
    if (event.pointerType !== 'mouse') return;
    inspector.value = Math.round(event.offsetX / inspector.clientWidth * (views.length - 1));
    show(+inspector.value);
  };
  inspector.onblur = inspector.onpointerleave = () => { output.hidden = true; };
}

function github(values, end) {
  find('#commits').textContent = number(sum(values));
  const calendar = find('.squares');
  const peak = Math.max(8, ...values);
  for (let row = 7; row >= 0; row--) {
    for (const value of values) {
      const square = document.createElement('i');
      if (value > row * peak / 8) {
        square.className = 'filled';
        square.style.setProperty('--fill', (52 + 48 * value / peak) + '%');
      }
      calendar.append(square);
    }
  }
  find('.commits').title = 'Public GitHub commits, ' + date(end - 28 * day) + ' – ' + date(end - day);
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

function volume(requests, bytes) {
  find('#requests').textContent = number(sum(requests));
  const gb = bytes >= 1e9;
  const amount = (bytes / (gb ? 1e9 : 1e6)).toLocaleString('en-US', { maximumSignificantDigits: 3 });
  find('#delivery').textContent = amount + (gb ? ' GB' : ' MB') + ' delivered';
  const peak = Math.max(1, ...requests);
  find('.bars').replaceChildren(...requests.map(count => {
    const bar = document.createElement('i');
    bar.style.height = count / peak * 100 + '%';
    bar.title = number(count) + ' requests';
    return bar;
  }));
}

function start(data) {
  github(data.commits, Date.parse(data.periods[28].end));
  if (data.credits) {
    find('#launch-visits').textContent = number(data.credits.visits);
    find('#launch-requests').textContent = number(data.credits.requests);
    find('.launch').hidden = false;
  }

  function render(days) {
    const stats = data.periods[days];
    const end = Date.parse(stats.end);
    const hourly = days === 1;
    const range = hourly ? '24 hours ending ' + date(end, true) : date(end - days * day) + ' – ' + date(end - day);
    find('#period').textContent = range + ' UTC';
    find('#views').textContent = number(sum(stats.views));
    find('#arrivals').textContent = number(stats.visits);
    plot(stats.views, end, hourly);
    volume(stats.requests, stats.bytes);
    geography(stats.countries);
    breakdown(stats.browsers);
    for (const button of periods) button.setAttribute('aria-pressed', +button.dataset.days === days);
  }

  for (const button of periods) button.addEventListener('click', () => render(+button.dataset.days));
  render(1);
  find('.activity').hidden = false;
}

fetch(new URL('activity.json?v=2', import.meta.url))
  .then(response => {
    if (!response.ok) throw Error(response.statusText);
    return response.json();
  })
  .then(start)
  .catch(error => console.warn('Activity snapshot unavailable', error));
