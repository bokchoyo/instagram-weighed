/* Everything on the page is drawn from window.DATA (data.js, written by build.py). */
if (!window.DATA) {
  document.getElementById('deck').innerHTML = '<section class="slide b-sun on"><div class="in stack"><h2>Nothing on the scale yet</h2><p class="lede">Run <b>python build.py</b> in this folder to weigh your own Instagram export. README.md has the steps.</p></div></section>';
  document.querySelector('.top').remove(); document.querySelector('.step').remove();
  throw new Error('data.js is missing: run python build.py');
}
const D = window.DATA, M = D.msg, A = D.act;
const deck = document.getElementById('deck');
// Two chats can share a display name; number the smaller ones so the tables stay readable.
{ const seen = {}; M.people.forEach((p) => { const k = seen[p.name] = (seen[p.name] || 0) + 1; if (k > 1) p.name += ` (${k})`; }); }
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/* ---------- helpers ---------- */
const f = (n) => Math.round(n).toLocaleString('en-US');
const pct = (a, b) => Math.round((a / b) * 100);
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// U+3164 is an invisible filler some people put in display names; it only leaves odd gaps.
const nm = (s) => `<span class="nm">${esc(String(s).replace(/\u3164/g, ''))}</span>`;
const asDate = (s) => { const [y, m, d] = s.slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
const day = (s) => `${MONTHS[asDate(s).getMonth()]} ${asDate(s).getDate()}`;
const dayNo = (s) => Math.round((asDate(s) - asDate(`${D.year}-01-01`)) / 864e5);
const hour = (h) => `${h % 12 || 12}${h % 24 < 12 ? 'am' : 'pm'}`;
const clockTime = (x) => { const m = Math.round(((x + 12) % 24) * 60); const h = Math.floor(m / 60) % 24; return `${h % 12 || 12}:${String(m % 60).padStart(2, '0')}${h < 12 ? 'am' : 'pm'}`; };
const hm = (min) => `${Math.floor(min / 60)}h ${min % 60}m`;
const count = (n) => `<span data-count="${n}">${f(n)}</span>`;
const hero = (html, cap = 0.34, cls = '') => `<div class="fitbox"><div class="hero ${cls}" data-fit="${cap}">${html}</div></div>`;
const fact = (big, text, i = 0) => `<div class="fact drop" style="--i:${i}"><b>${big}</b><span>${text}</span></div>`;
const tip = (s) => `data-tip="${esc(s)}"`;
const bar = (label, value, max, i, text = f(value), t = '') =>
  `<div class="bar" style="--i:${i}" ${tip(t || `${label}: ${text}`)}><span class="l">${nm(label)}</span><span class="t"><i style="--v:${value / max}"></i></span><span class="n">${text}</span></div>`;
const bar2 = (label, a, b, max, i, ca, cb, names) =>
  `<div class="bar" style="--i:${i}" ${tip(`${label}: ${f(a)} ${names[0]}, ${f(b)} ${names[1]}`)}><span class="l">${label}</span><span class="t"><i style="--v:${a / max};--c:${ca}"></i><i style="--v:${b / max};--c:${cb}"></i></span><span class="n">${f(a + b)}</span></div>`;

const ONE = M.people[0];
const DAYS = M.days, LAST = D.year - 1;
const CMP = M.hasPrev && M.prevTotal > 0; // only compare with last year when the export covers it
document.title = `Instagram, Weighed ${D.year}`;
const perDay = M.total / DAYS;
// Round numbers for the dial, whatever the total: five or six big ticks with five small steps between them.
const DIAL_STEP = (() => { const raw = M.total / 6.5, p = 10 ** Math.floor(Math.log10(raw)); return Math.max(5, [1, 2, 5, 10].find((k) => k * p >= raw) * p); })();
const DIAL_MAX = Math.ceil(M.total / DIAL_STEP) * DIAL_STEP;
const short = (v) => (v >= 1e6 ? `${v / 1e6}M` : v >= 1000 ? `${v / 1000}K` : String(v));
// 45 seconds, 3 minutes, 2 hours
const dur = (x) => { const [n, u] = x < 90 ? [Math.max(1, x), 'second'] : x < 5400 ? [Math.round(x / 60), 'minute'] : [Math.round(x / 3600), 'hour']; return { n, unit: u, text: `${n} ${u}${n === 1 ? '' : 's'}`, brief: `${n}${u === 'second' ? 's' : u === 'minute' ? 'm' : 'h'}` }; };
const brief = (x) => (x == null ? '–' : dur(x).brief);
const word = (n, one, more = `${one}s`) => (n === 1 ? one : more);
const many = (n, one, more) => `${f(n)} ${word(n, one, more)}`;
const inWords = (n) => ['zero', 'one', 'two', 'three', 'four', 'five', 'six'][n] || String(n);
const dayY = (d) => (d.slice(0, 4) === String(D.year) ? day(d) : `${day(d)}, ${d.slice(0, 4)}`);

/* ---------- drawings ---------- */
function dial(live) {
  const at = (deg, r) => [300 + r * Math.sin((deg * Math.PI) / 180), 300 - r * Math.cos((deg * Math.PI) / 180)].map((x) => x.toFixed(1));
  let ticks = '';
  for (let v = 0; v <= DIAL_MAX; v += DIAL_STEP / 5) {
    const deg = -135 + (270 * v) / DIAL_MAX, major = v % DIAL_STEP === 0;
    const [x1, y1] = at(deg, 262), [x2, y2] = at(deg, major ? 226 : 244);
    ticks += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="var(--ink)" stroke-width="${major ? 7 : 3}" stroke-linecap="round"/>`;
    if (major) { const [x, y] = at(deg, 190); ticks += `<text x="${x}" y="${y}">${short(v)}</text>`; }
  }
  const to = -135 + (270 * M.total) / DIAL_MAX;
  return `<svg class="dial" viewBox="0 0 600 600" role="img" aria-label="Scale dial${live ? ` reading ${f(M.total)} messages` : ''}" style="--to:${to}deg">
    <circle cx="300" cy="300" r="292" fill="var(--paper)"/><circle cx="300" cy="300" r="292" fill="none" stroke="var(--ink)" stroke-width="12"/>
    ${ticks}
    <text x="300" y="452" style="font-size:30px">messages</text>
    <g class="needle ${live ? 'live' : ''}"><path d="M291 345 L297 78 Q300 66 303 78 L309 345 Z" fill="var(--mag)"/></g>
    <circle cx="300" cy="300" r="25" fill="var(--ink)"/></svg>`;
}

function balance() {
  // weight area follows the count; the floor keeps the smaller one big enough for its label
  const big = Math.max(M.sent, M.recv), size = (n) => Math.max(118, 183 * Math.sqrt(n / big)), r = size(M.recv), s = size(M.sent), base = 330;
  const tilt = Math.max(-9, Math.min(9, (31 * (M.recv - M.sent)) / M.total)), drop = 270 * Math.sin((tilt * Math.PI) / 180);
  const weight = (x, w, color, n, label, cls) => `
    <g class="${cls}">
      <path d="M${x} 70 L${x - 112} ${base} M${x} 70 L${x + 112} ${base}" stroke="var(--ink)" stroke-width="3" fill="none"/>
      <path d="M${x - w * .5} ${base} L${x - w * .4} ${base - w * .84} Q${x - w * .39} ${base - w * .9} ${x - w * .33} ${base - w * .9} H${x + w * .33} Q${x + w * .39} ${base - w * .9} ${x + w * .4} ${base - w * .84} L${x + w * .5} ${base} Z" fill="${color}"/>
      <path d="M${x - 124} ${base} H${x + 124} Q${x + 104} ${base + 26} ${x + 60} ${base + 26} H${x - 60} Q${x - 104} ${base + 26} ${x - 124} ${base} Z" fill="var(--ink)"/>
      <text x="${x}" y="${base - w * .42}" fill="var(--paper)">${f(n)}</text><text class="sub" x="${x}" y="${base - w * .42 + 24}" fill="var(--paper)">${label}</text>
    </g>`;
  return `<svg class="balance" viewBox="0 0 800 450" role="img" aria-label="Balance scale: ${f(M.sent)} sent on the left, ${f(M.recv)} received on the right" style="--tilt:${tilt.toFixed(2)}deg;--dy:${drop.toFixed(1)}px">
    <path d="M392 70 H408 L414 428 H386 Z" fill="var(--ink)"/><rect x="290" y="424" width="220" height="16" rx="8" fill="var(--ink)"/>
    ${weight(130, s, 'var(--vio)', M.sent, 'you sent', 'pan-l')}${weight(670, r, 'var(--mag)', M.recv, 'you received', 'pan-r')}
    <g class="beam"><rect x="118" y="62" width="564" height="16" rx="8" fill="var(--ink)"/></g><circle cx="400" cy="70" r="20" fill="var(--sun)" stroke="var(--ink)" stroke-width="7"/></svg>`;
}

function clock() {
  const max = Math.max(...M.hours), pt = (deg, r) => `${(300 + r * Math.sin((deg * Math.PI) / 180)).toFixed(1)} ${(300 - r * Math.cos((deg * Math.PI) / 180)).toFixed(1)}`;
  const wedges = M.hours.map((n, h) => {
    const a = h * 15 + 0.8, b = (h + 1) * 15 - 0.8, r = 84 + 174 * (n / max);
    return `<path style="--i:${h};--c:${h < 5 ? 'var(--coral)' : 'var(--sun)'}" ${tip(`${hour(h)} to ${hour(h + 1)}: ${f(n)} sent`)} d="M${pt(a, 78)} L${pt(a, r)} A${r} ${r} 0 0 1 ${pt(b, r)} L${pt(b, 78)} A78 78 0 0 0 ${pt(a, 78)} Z"/>`;
  }).join('');
  const labels = [0, 6, 12, 18].map((h) => { const [x, y] = pt(h * 15, 284).split(' '); return `<text x="${x}" y="${y}">${hour(h)}</text>`; }).join('');
  return `<svg class="clock" viewBox="0 0 600 600" role="img" aria-label="24-hour clock of messages sent, peaking at ${hour(M.hours.indexOf(max))}">${wedges}${labels}</svg>`;
}

// Instagram's own ramp, dark to light, so brighter always means busier.
const RAMP = [[53, 38, 111], [100, 39, 209], [207, 26, 120], [255, 127, 50], [255, 201, 51]];
function heat(t) {
  const x = Math.min(0.9999, t) * (RAMP.length - 1), i = Math.floor(x);
  return `rgb(${RAMP[i].map((c, k) => Math.round(c + (RAMP[i + 1][k] - c) * (x - i))).join(' ')})`;
}

function yearGrid() {
  const max = Math.max(...M.daySeries), hot = dayNo(M.busiest.date), cold = dayNo(M.quietest.date);
  let html = '';
  for (let m = 0; m < 12; m++) {
    html += `<span>${MONTHS[m]}</span>`;
    const len = new Date(D.year, m + 1, 0).getDate();
    for (let d = 1; d <= 31; d++) {
      const i = Math.round((new Date(D.year, m, d) - new Date(D.year, 0, 1)) / 864e5), n = M.daySeries[i];
      if (d > len || n == null) { html += '<i class="void"></i>'; continue; }
      html += `<i class="${i === hot || i === cold ? 'mark' : ''}" style="--c:${heat(Math.sqrt(n / max))}" ${tip(`${MONTHS[m]} ${d}: ${f(n)} messages`)}></i>`;
    }
  }
  return `<div class="year" role="img" aria-label="Messages per day across ${D.year}">${html}</div>`;
}

function wall(columns) {
  const cols = Array.from({ length: columns }, () => []);
  const ids = []; while (ids.length < columns * 5) ids.push(...D.wall); // repeat a short list so the wall stays full
  ids.forEach((id, i) => cols[i % columns].push(id));
  return `<div class="wall" style="--n:${columns}" aria-hidden="true">${cols.map((c) => `<div>${c.map((i) => `<img decoding="async" src="assets/stories/${String(i).padStart(3, '0')}.jpg" alt="">`).join('')}</div>`).join('')}</div>`;
}

/* ---------- derived numbers ---------- */
const shared = (k) => [M.kinds.sent[k] || 0, M.kinds.recv[k] || 0];
const prevRank = (p) => {
  if (!M.hasHistory) return '';
  if (p.new) return 'new this year';
  if (!CMP) return '';
  const i = M.prevTop.findIndex(([n]) => n === p.name);
  return i >= 0 ? `was #${i + 1}` : p.prev ? 'outside top 10' : `silent in ${LAST}`;
};
const MONTHS_IN = M.monthlyTop.map((rows, i) => [i, rows]).filter(([, rows]) => rows.length); // months with any DMs
const eraColor = (() => {
  const tally = {}; MONTHS_IN.forEach(([, [[n]]]) => { tally[n] = (tally[n] || 0) + 1; });
  const lead = Object.entries(tally).sort((a, b) => b[1] - a[1])[0];
  return { lead: lead[0], times: lead[1], distinct: Object.keys(tally).length };
})();
const maxStreak = M.streaks[0], live = M.streaks.find((s) => s.live);
const night = M.late / M.sent;
const novels = M.words.total / 80000;
const topTap = M.reactions.givenTop[0];
const laughs = Object.fromEntries(M.words.laugh);
const emojiShare = (list) => sum(M.words.emoji.filter(([e]) => list.includes(e)).map(([, c]) => c)) / M.words.emojiTotal;
const emojiLine = () => {
  if (emojiShare(['💀', '😭']) > 0.5) return 'most of them were dying or crying';
  if (emojiShare(['💀', '😭', '😂', '🤣', '😆', '😹']) > 0.5) return 'most of them were laughing';
  if (emojiShare([...'❤💕💖💗💓💞💘💙💚💛🧡💜🖤🤍🤎🥰😍😘🫶']) > 0.4) return 'love was the main one';
  return `the favorite was ${M.words.emoji[0][0]}`;
};
// The cover quotes the word that is most yours.
const catchword = (M.words.signature[0] || M.words.top[0] || ['lol'])[0];
const speed = M.reply.me == null ? null : dur(M.reply.me);
const persona = speed ? [`The ${speed.n}-${speed.unit[0].toUpperCase()}${speed.unit.slice(1)}`, 'Texter'] : ['The One-Way', 'Texter'];

/* ---------- slides ----------
   Each one is skipped when the export has nothing for it, so a smaller account just gets a shorter deck. */
const slides = [
  ['cover b-sun', () => `
    <div class="stack"><div class="fitbox"><h1 data-fit="0.25">${D.year},<br>weighed.</h1></div>
      <p class="lede">Every DM, reel, heart and ${M.hours[4] ? '4am' : 'late-night'} “${esc(catchword)}” from a year of ${nm(D.name)}’s Instagram, put on the scale.</p>
      <button class="go" type="button" data-go>Step on</button></div>
    ${dial(false)}`],

  ['b-coral', () => `<div class="split">
    <div class="stack"><h2>Your year came in at</h2>${hero(count(M.total))}<p class="unit">messages</p>
      <p class="lede drop">That’s ${f(perDay)} a day, or one every ${86400 / perDay < 180 ? many(Math.round(86400 / perDay), 'second') : dur(Math.round(86400 / perDay)).text}, around the clock.${CMP ? ` ${M.total > M.prevTotal ? 'Up' : 'Down'} ${Math.abs((M.total / M.prevTotal - 1) * 100).toFixed(1)}% on ${LAST}’s ${f(M.prevTotal)}.` : ''}</p></div>
    ${dial(true)}</div>`],

  ['b-paper', () => `
    <h2>You sent ${pct(M.sent, M.total)}% of it. Everyone else sent the rest.</h2>
    ${balance()}
    <div class="facts">${fact(f(M.dms), `one-on-one ${word(M.dms, 'chat')}`)}${fact(f(M.groups), `group ${word(M.groups, 'chat')}`, 1)}${fact(`${pct(M.dmTotal, M.total)}%`, 'of all messages were in DMs, not groups', 2)}${fact(M.run.avg.toFixed(1), 'messages you send before anyone gets a word in', 3)}</div>`],

  ['b-night', () => `
    <h2>${M.activeDays === DAYS ? `${f(DAYS)} days in, you haven’t skipped one.` : `You texted on ${f(M.activeDays)} of ${f(DAYS)} days.`}</h2>
    ${yearGrid()}
    <div class="scale"><span>quiet</span><u></u><span>loud</span></div>
    <div class="facts">${fact(f(M.busiest.n), `on ${day(M.busiest.date)}, the loudest day. ${f(M.busiest.threads[0][1])} were in ${nm(M.busiest.threads[0][0])}`)}${fact(f(M.myDay.n), `sent by you alone on ${day(M.myDay.date)}, your personal record`, 1)}${fact(f(M.quietest.n), `on ${day(M.quietest.date)}, the quietest day`, 2)}${fact(`${M.silence.hours}h`, `your longest silence, starting ${day(M.silence.from)}`, 3)}</div>`],

  ONE && ['b-mag', () => `
    <h2>Your heaviest chat of the year</h2>
    ${hero(nm(ONE.name), 0.36, 'name')}
    <p class="lede drop">${f(ONE.n)} messages.${!CMP ? '' : ONE.new ? ' You two hadn’t exchanged a single DM before this year.' : !ONE.prev ? ` In ${LAST} it was silent.` : ` In ${LAST} it was ${f(ONE.prev)}${ONE.n >= ONE.prev * 1.95 ? `, so that’s ${Math.round(ONE.n / ONE.prev)} times heavier` : ONE.n >= ONE.prev ? ', and it only got heavier' : ', so even your heaviest got lighter'}.`}</p>
    <div class="facts">${fact(ONE.days, `${word(ONE.days, 'day')} you talked, out of ${DAYS}`)}${fact(f(ONE.ps + ONE.pr), `${word(ONE.ps + ONE.pr, 'photo')} traded`, 1)}${fact(brief(ONE.myReply), `your typical reply. Theirs: ${brief(ONE.theirReply)}`, 2)}${fact(ONE.streak, `${word(ONE.streak, 'day')} in a row at your longest`, 3)}</div>`],

  M.people.length > 2 && ['b-paper', () => `
    <h2>The heaviest chats of ${D.year}</h2>
    <div class="bars">${M.people.slice(0, 10).map((p, i) => `<div class="bar top10" style="--i:${i}" ${tip(`${p.name}: ${f(p.sent)} sent, ${f(p.recv)} received`)}><span class="r">${i + 1}</span><span class="l">${nm(p.name)}</span><span class="t"><i style="--v:${p.n / ONE.n};--c:var(--mag)"></i></span><span class="n">${f(p.n)}</span><span class="was">${prevRank(p)}</span></div>`).join('')}</div>
    ${CMP && M.prevTop[0] ? `<p class="lede">Last year’s number one, ${nm(M.prevTop[0][0])}, held ${f(M.prevTop[0][1])} messages.</p>` : ''}`],

  MONTHS_IN.length > 2 && ['b-vio', () => {
    const max = Math.max(...MONTHS_IN.map(([, m]) => m[0][1]));
    return `<h2>${eraColor.distinct === 1 ? 'Your year had one era' : `Your year in eras: ${eraColor.distinct} people took turns at the top`}</h2>
    <div class="eras" style="--n:${MONTHS_IN.length}">${MONTHS_IN.map(([i, [[n, c], second]]) => `<div class="era" style="--i:${i};--v:${c / max};--c:${n === eraColor.lead ? 'var(--sun)' : 'color-mix(in srgb, var(--paper) 62%, var(--vio))'}" ${tip(`${MONTHS[i]}: ${n} ${f(c)}${second ? `, then ${second[0]} ${f(second[1])}` : ''}`)}><span class="c">${f(c)}</span><div class="p"></div><span class="w">${nm(n)}</span><span class="m">${MONTHS[i]}</span></div>`).join('')}</div>
    <p class="lede">${nm(eraColor.lead)} (yellow) led ${many(eraColor.times, 'month')} out of ${MONTHS_IN.length}. The single heaviest month belongs to ${nm(MONTHS_IN.map(([, m]) => m[0]).sort((a, b) => b[1] - a[1])[0][0])}.</p>`;
  }],

  M.hasHistory && M.newDms > 0 && ['b-tang', () => {
    const max = M.newTop[0][1];
    return `<div class="split"><div class="stack"><h2>New on the scale</h2>${hero(count(M.newDms), 0.3)}<p class="lede">${M.newDms === 1 ? 'person' : 'people'} you’d never DMed before ${D.year}. Together they added ${f(M.newTotal)} messages, ${pct(M.newTotal, M.dmTotal)}% of your DMs.</p></div>
    <div class="names">${M.newTop.slice(0, 5).map(([n, c, d], i) => `<div class="drop" style="--i:${i};--s:${Math.round(30 + 62 * Math.sqrt(c / max))}">${nm(n)}<small>${f(c)} since ${day(d)}</small></div>`).join('')}</div></div>`;
  }],

  maxStreak && maxStreak.streak > 2 && ['b-sun', () => {
    const start = Math.min(...M.streaks.map((s) => dayNo(s.s0))), span = DAYS - start;
    const ticks = []; const every = span > 540 ? 12 : 3; for (let m = -120; m < 12; m += every) { const d = new Date(D.year, m, 1), i = Math.round((d - new Date(D.year, 0, 1)) / 864e5); if (i >= start) ticks.push([(i - start) / span, d.getMonth() === 0 ? String(d.getFullYear()) : MONTHS[d.getMonth()]]); }
    return `<div class="split"><div class="stack"><h2>Longest streak</h2>${hero(count(maxStreak.streak), 0.36)}<p class="lede">days in a row where you and ${nm(maxStreak.name)} both texted, ${dayY(maxStreak.s0)} to ${day(maxStreak.s1)}.${live ? ` Still alive right now: ${nm(live.name)}, day ${live.streak}.` : ''}</p></div>
    <div class="gantt">${M.streaks.map((s, i) => `<div class="row" ${tip(`${s.name}: ${s.streak} days, ${dayY(s.s0)} to ${day(s.s1)}`)}><span class="l">${nm(s.name)}</span><span class="t"><i style="--i:${i};--a:${(dayNo(s.s0) - start) / span};--w:${s.streak / span}"></i></span><span>${s.streak}${s.live ? ' (live)' : ''}</span></div>`).join('')}
      <div class="row axis"><span></span><span class="t">${ticks.map(([a, t]) => `<span style="--a:${a}">${t}</span>`).join('')}</span><span></span></div></div></div>`;
  }],

  M.groupTotal > 0 && ['b-coral', () => {
    const g = M.groupsTop.slice(0, 6), mine = g.filter((x) => x.rank === 1);
    return `<h2>${f(M.groupTotal)} messages happened in group chats</h2>
    <div class="bars" style="--lab:15em;--lab-s:7em">${g.map((x, i) => bar(x.name, x.n, g[0].n, i, f(x.n), `${x.name}: ${x.size} members, loudest is ${x.top[0][0]}`)).join('')}</div>
    <div class="facts">${g.slice(0, 3).filter((x) => x.rank && x !== mine[0]).map((x, i) => fact(`#${x.rank}`, `loudest of ${x.size} in ${nm(x.name)}. First place: ${nm(x.top[0][0])}`, i)).join('')}${mine.length ? fact('#1', `in ${nm(mine[0].name)}. You run that one with ${pct(mine[0].sent, mine[0].n)}% of the messages`, 3) : ''}</div>`;
  }],

  ['b-night', () => `<div class="split">${clock()}
    <div class="stack"><h2>${hour(M.hours.indexOf(Math.max(...M.hours)))} is your loudest hour</h2>
      <p class="lede">${f(M.late)} of your messages (${pct(M.late, M.sent)}%, in red) went out between midnight and 5am.</p>
      <div class="facts">${M.bed == null ? '' : fact(clockTime(M.bed), 'when you typically go quiet') + fact(clockTime(M.wake), 'when you’re typically back', 1)}${fact(M.peakMinute.n, `messages in one minute, your fastest burst (${day(M.peakMinute.at)})`, 2)}</div>
      <p class="note">${D.zones.length > 1 ? 'Local time wherever you were.' : 'In your own time zone.'} ${M.bed == null ? '' : 'Quiet hours are the longest gap between your messages each night, so read them as a hint, not a sleep log.'}</p></div></div>`],

  D.zones.length > 1 && ['b-paper', () => {
    const z = D.zones.slice(0, 4);
    return `<h2>You texted from ${inWords(D.zones.length)} time zones</h2><div class="frames" style="--n:${z.length}">${z.map((x, i) => `<figure class="frame drop" style="--i:${i}">${x.photo ? `<div class="ph"><img src="assets/zone-${i}.jpg" alt="A photo from your ${D.year} stories"></div>` : ''}<figcaption><b>${f(x.n)}</b><span>${x.label === 'Home' ? 'sent from home.' : `sent on ${esc(x.label)} time.`} ${esc(x.caption)}</span></figcaption></figure>`).join('')}</div>`;
  }],

  speed && M.reply.them != null && ['b-tang', () => {
    const [a, b] = M.starts, quick = M.people.slice(0, 20).filter((p) => p.myReply && p.theirReply).sort((x, y) => x.myReply + x.theirReply - y.myReply - y.theirReply).slice(0, 4);
    return `<div class="split"><div class="stack"><h2>You typically reply in</h2>${hero(count(speed.n), 0.36)}<p class="unit">${speed.unit}${speed.n === 1 ? '' : 's'}</p>
      <p class="lede">${speed.text === dur(M.reply.them).text ? 'So does everyone else' : `Everyone else takes ${speed.unit === dur(M.reply.them).unit ? dur(M.reply.them).n : dur(M.reply.them).text}`}. Of your ${f(M.reply.count)} replies, ${pct(M.reply.meFast, 1)}% landed inside a minute.</p></div>
    <div class="stack"><div class="stack" style="gap:12px"><p class="lede"><b>Who texts first</b> after six quiet hours</p>
      <div class="share" role="img" aria-label="You start ${pct(a, a + b)}% of conversations"><div style="--v:${a / (a + b)};--c:var(--ink);--t:var(--paper)">you ${pct(a, a + b)}%</div><div style="--v:${b / (a + b)};--c:var(--paper);--t:var(--ink)">them ${100 - pct(a, a + b)}%</div></div></div>
      <div class="stack" style="gap:12px"><p class="lede"><b>Fastest back-and-forths</b></p>
      <div class="scroller"><table><thead><tr><th>Chat</th><th>You</th><th>Them</th></tr></thead><tbody>${quick.map((p) => `<tr><td>${nm(p.name)}</td><td>${brief(p.myReply)}</td><td>${brief(p.theirReply)}</td></tr>`).join('')}</tbody></table></div></div>
      <p class="lede">${M.run.n > 2 ? `Your longest run without an answer: ${M.run.n} messages in a row to ${nm(M.run.to)}.` : ''}</p></div></div>`;
  }],

  ['b-vio', () => `
    <h2>Words you typed</h2>${hero(count(M.words.total), 0.4)}
    <p class="lede drop">${novels >= 1 ? `Enough for ${novels.toFixed(1)} novels` : `That’s ${Math.max(1, Math.round(novels * 100))}% of a novel`}, delivered ${M.words.avg.toFixed(1)} words at a time.</p>
    <div class="facts">${fact(f(M.words.caps), `messages in ALL CAPS${M.words.caps ? `, 1 in every ${f(M.words.texts / M.words.caps)}` : '. So calm'}`)}${fact(`${((M.words.questions / M.words.texts) * 100).toFixed(1)}%`, M.words.questions && M.words.questions / M.words.texts < 0.04 ? 'of messages had a question mark. You ask, you just don’t punctuate' : 'of messages had a question mark', 1)}${fact(f(M.words.edited), 'messages you went back and edited', 2)}${fact(M.words.longest[0], `words in your longest message, sent ${day(M.words.longest[1])}`, 3)}</div>
    <p class="note">A novel here is 80,000 words.</p>`],

  M.words.signature.length > 2 && ['b-sun', () => {
    const w = M.words.signature.slice(0, 9), max = Math.sqrt(w[0][2]);
    return `<h2>Nobody else types like this</h2>
    <p class="lede">The words that give you away, and how many times more often you use each one than the people you text.</p>
    <div class="words">${w.map(([x, c, r], i) => `<div class="drop" style="--i:${i};--s:${Math.round(38 + 130 * (Math.sqrt(r) / max) ** 1.2)}" ${tip(`“${x}”: ${f(c)} times`)}>${esc(x)}<small>${r < 3 ? r.toFixed(1) : Math.round(r)}×</small></div>`).join('')}</div>
    <p class="lede">And the workhorses: ${M.words.top.slice(0, 5).map(([x, c]) => `<b>${esc(x)}</b> ${f(c)}`).join(', ')}.</p>`;
  }],

  M.words.emoji.length > 2 && ['b-paper', () => {
    const e = M.words.emoji.slice(0, 18), max = e[0][1];
    return `<h2>${f(M.words.emojiTotal)} emoji, and ${emojiLine()}</h2>
    <div class="emoji">${e.map(([x, c], i) => `<div class="drop" style="--i:${i};--s:${Math.round(26 + 150 * Math.sqrt(c / max))}" ${tip(`${x} ${f(c)}`)}>${x}<small>${f(c)}</small></div>`).join('')}</div>
    <p class="lede">${M.words.laugh.length ? `When something was funny: ${M.words.laugh.slice(0, 5).map(([w, c], i) => `${/[a-z]/.test(w) ? `<b>${w}</b>` : w} in ${f(c)}${i ? '' : c === 1 ? ' message' : ' messages'}`).join(', ')}.` : ''}</p>`;
  }],

  M.reels.sent + M.reels.recv > 0 && ['b-mag', () => {
    const r = M.reels, max = Math.max(...r.months.flat()), p = r.partners.filter((q) => q[1] + q[2]).slice(0, 5), pm = Math.max(...p.map((x) => x[1] + x[2]));
    return `<h2>${f(r.sent + r.recv)} reels passed through your chats</h2>
    <div class="split"><div class="stack"><div class="legend"><span style="--c:var(--sun)">you sent ${f(r.sent)}</span><span style="--c:var(--paper)">you got ${f(r.recv)}</span></div>
      <div class="cols" style="--h:26svh">${r.months.map(([a, b], i) => `<div class="col" style="--i:${i}" ${tip(`${MONTHS[i]}: ${a} sent, ${b} received`)}><div class="p"><i style="--v:${a / max};--c:var(--sun)"></i><i style="--v:${b / max};--c:var(--paper)"></i></div>${MONTHS[i][0]}</div>`).join('')}</div></div>
    <div class="stack"><p class="lede"><b>Biggest reel trades</b></p><div class="bars" style="--lab:6.5em">${p.map(([n, a, b], i) => bar2(nm(n), a, b, pm, i, 'var(--sun)', 'var(--paper)', ['sent', 'received'])).join('')}</div>
      <p class="lede">${!CMP ? '' : r.sent + r.recv < r.prev ? `A lighter year: ${LAST} had ${f(r.prev)}.` : `Up from ${f(r.prev)} in ${LAST}.`} ${r.repeat[1] > 1 ? `One reel was so good you sent it ${r.repeat[1] === 2 ? 'twice' : `${r.repeat[1]} times`}.` : ''}</p></div></div>`;
  }],

  A.feed.n > 0 && ['b-night', () => {
    const x = A.feed, max = Math.max(...x.daily), peakH = x.hours.indexOf(Math.max(...x.hours));
    return `<div class="split"><div class="stack"><h2>Reels you watched in the last ${many(x.days, 'day')}</h2>${hero(count(x.n), 0.3)}
      <p class="lede">${f(x.n / x.days)} a day from ${f(x.creators)} creators, busiest around ${hour(peakH)}. Even at 10 seconds each, that’s ${dur(x.n * 10).text}.</p></div>
    <div class="stack"><div class="cols" style="--h:28svh;gap:3px">${x.daily.map((n, i) => { const d = new Date(asDate(x.from).getTime() + i * 864e5 + 36e5); return `<div class="col" style="--i:${i}" ${tip(`${MONTHS[d.getMonth()]} ${d.getDate()}: ${n} reels`)}><div class="p"><i style="--v:${n / max};--c:var(--${n === max ? 'coral' : 'sun'})"></i></div></div>`; }).join('')}</div>
      <p class="lede">Peak: ${f(x.peak[0][1])} reels on ${day(x.peak[0][0])}.${x.tags.length ? ' What they were tagged:' : ''}</p>
      <div class="chips">${x.tags.slice(0, 9).map(([t, c]) => `<span ${tip(`${f(c)} reels`)}>#${esc(t)}</span>`).join('')}</div>
      <p class="note">Instagram only exports the last month of watch history.</p></div></div>`;
  }],

  sum(['photo', 'reel', 'post', 'gif', 'story', 'video', 'voice'].flatMap(shared)) > 0 && ['b-tang', () => {
    const rows = [['Photos', 'photo'], ['Reels', 'reel'], ['Posts', 'post'], ['GIFs, stickers', 'gif'], ['Story replies', 'story'], ['Videos', 'video'], ['Voice notes', 'voice']].map(([l, k]) => [l, ...shared(k)]).filter((r) => r[1] + r[2]);
    const max = Math.max(...rows.map((r) => r[1] + r[2])), ph = shared('photo'), v = shared('voice'), ps = M.photos.partners[0], pk = M.photos.peak[0];
    return `<h2>${many(ph[0] + ph[1], 'photo')}, and everything else that wasn’t text</h2>
    <div class="legend"><span style="--c:var(--ink)">you sent</span><span style="--c:var(--paper)">you received</span></div>
    <div class="bars" style="--lab:9.5em;--lab-s:7.6em">${rows.map(([l, a, b], i) => bar2(l, a, b, max, i, 'var(--ink)', 'var(--paper)', ['sent', 'received'])).join('')}</div>
    <div class="facts">${ps && ps[1] ? fact(f(ps[1]), `${word(ps[1], 'photo')} you sent ${nm(ps[0])}, your biggest photo trade`) : ''}${pk && pk[1] > 1 ? fact(f(pk[1]), `photos on ${day(pk[0])}, the biggest dump of the year`, 1) : ''}${v[0] + v[1] ? fact(`${f(v[0])} vs ${f(v[1])}`, `voice notes sent vs received${v[1] > 10 && v[0] < v[1] / 4 ? '. You listen, you don’t talk' : v[0] > 10 && v[1] < v[0] / 4 ? '. You talk, they listen' : ''}`, 2) : ''}</div>`;
  }],

  D.sent && D.sent.top.length > 2 && ['b-vio', () => {
    const S = D.sent, [first, ...rest] = S.top, all = S.top.every((p) => p.sticker), max = rest[0].n;
    const what = first.sticker ? 'sticker' : 'picture';
    const img = (p) => `<img class="${p.sticker ? '' : 'private-pic'}" decoding="async" src="${p.file}" alt="">`;
    const about = (p) => tip(`Sent ${f(p.n)} times ${p.chats === 1 ? `to ${p.to[0]}` : `in ${p.chats} chats, most to ${p.to[0]} (${p.to[1]})`}`);
    return `<div class="split most"><div class="stack"><h2>The ${what} you sent the most</h2>${hero(count(first.n), 0.3)}
      <p class="lede">${first.chats === 1 ? `times, and every one went to ${nm(first.to[0])}.` : `times, across ${first.chats} different chats. ${nm(first.to[0])} got it ${first.to[1] === 1 ? 'once' : `${first.to[1]} times`}, more than anyone.`}</p></div>
    <div class="best drop" ${about(first)}>${img(first)}</div></div>
    <div class="stack"><p class="lede"><b>The runners-up</b></p>
    <div class="sent">${rest.map((p, i) => `<div class="drop" style="--i:${i + 2};--s:${Math.max(0.55, Math.sqrt(p.n / max)).toFixed(3)}" ${about(p)}>${img(p)}<b>${f(p.n)}</b></div>`).join('')}</div>
    ${S.stickers ? `<p class="note">${all ? `Your top ${S.top.length} are all stickers. ` : ''}You sent ${many(S.stickers, 'sticker')} (${f(S.kinds)} different ${word(S.kinds, 'one')}). Instagram files them as photos, so your photo counts include them.</p>` : ''}</div>`;
  }],

  M.calls.answered > 0 && ['b-sun', () => {
    const c = M.calls, max = Math.max(0.1, c.top[0][1]), hrs = c.hours >= 1.5;
    return `<div class="split"><div class="stack"><h2>On call for</h2>${hero(count(hrs ? Math.round(c.hours) : Math.max(1, Math.round(c.hours * 60))), 0.34)}<p class="unit">${hrs ? 'hours' : 'minutes'}</p><p class="lede">across ${many(c.answered, 'call')} that connected.${c.missed ? ` Another ${f(c.missed)} you missed.` : ''}</p></div>
    <div class="stack"><div class="bars" style="--lab:7em">${c.top.filter(([, h]) => h > 0).map(([n, h], i) => bar(n, h, max, i, `${h}h`)).join('')}</div>
      <p class="lede">The longest ran ${c.longest[0] >= 60 ? hm(c.longest[0]) : many(c.longest[0], 'minute')}, with ${nm(c.longest[1])} on ${day(c.longest[2])}.</p></div></div>`;
  }],

  M.reactions.given + A.storyLikes.n + A.likes.n + A.saved.n > 0 && ['b-coral', () => {
    const rows = [['Stories liked', A.storyLikes.n], ['Posts liked', A.likes.n], ['Saves', A.saved.n], ['Comments', A.comments.n]].filter((r) => r[1]);
    const all = M.reactions.given + sum(rows.map((r) => r[1])), sm = Math.max(...A.saved.months), top = Math.max(M.reactions.given, ...rows.map((r) => r[1]));
    return `<div class="split"><div class="stack"><h2>Things you tapped on</h2>${hero(count(all), 0.3)}<p class="lede">${topTap ? `${pct(topTap[1], M.reactions.given)}% of your message reactions were ${topTap[0] === '❤' ? 'a plain red heart' : topTap[0]}. You gave ${f(M.reactions.given)} and got ${f(M.reactions.got)} back.` : ''}</p></div>
    <div class="stack"><div class="bars" style="--lab:9.5em;--lab-s:8.4em">${[...(M.reactions.given ? [['DM reactions', M.reactions.given]] : []), ...rows].map(([l, n], i) => `<div class="bar" style="--i:${i}"><span class="l">${l}</span><span class="t"><i style="--v:${n / top}"></i></span><span class="n">${f(n)}</span></div>`).join('')}</div>
      <p class="lede">${A.likes.top[0] ? `Most-liked account: ${nm('@' + A.likes.top[0][0])} with ${many(A.likes.top[0][1], 'post')}.` : ''} ${A.storyLikes.top[0] ? `Most story likes: ${nm('@' + A.storyLikes.top[0][0])} with ${A.storyLikes.top[0][1]}.` : ''}</p>
      ${sm ? `<p class="lede">You saved ${many(sm, 'post')} in ${MONTHS[A.saved.months.indexOf(sm)]} alone. ${pct(A.saved.reels, A.saved.n)}% of all saves were reels.</p>` : ''}</div></div>`;
  }],

  A.followers.total > 0 && ['b-vio', () => {
    const w = A.followers, max = Math.max(1, ...w.months, ...w.fmonths);
    return `<div class="split"><div class="stack"><h2>New followers who stuck around</h2>${hero('+' + count(w.gained), 0.3)}<p class="lede">You’re at ${f(w.total)} followers and ${f(w.following)} following. ${pct(w.mutual, w.total)}% of your followers get a follow back.</p></div>
    <div class="stack"><div class="legend"><span style="--c:var(--sun)">followed you</span><span style="--c:var(--paper)">you followed</span></div>
      <div class="cols" style="--h:30svh">${w.months.map((n, i) => `<div class="col" style="--i:${i}" ${tip(`${MONTHS[i]}: +${n} followers, ${w.fmonths[i]} followed`)}><div class="p"><i style="--v:${n / max};--c:var(--sun)"></i><i style="--v:${w.fmonths[i] / max};--c:var(--paper)"></i></div>${MONTHS[i][0]}</div>`).join('')}</div>
      <p class="lede">${f(w.total - w.mutual)} people follow you without a follow back. ${f(w.following - w.mutual)} leave you hanging.</p></div></div>`;
  }],

  A.stories.n + A.posts > 0 && ['b-night', () => {
    const s = A.stories, best = Math.max(...s.months), stills = s.n - s.video;
    const kinds = [s.video && many(s.video, 'video'), stills && many(stills, 'photo')].filter(Boolean).join(', ');
    const story = !s.n ? '' : `${A.posts ? 'Your stories were' : 'The grid got nothing all year. Your stories got everything:'} ${kinds}${best > 1 ? `, with ${MONTHS[s.months.indexOf(best)]} the busiest month (${best})` : ''}.`;
    return `${D.wall.length ? wall(innerWidth < 760 ? 4 : Math.min(9, Math.max(4, Math.ceil(D.wall.length / 4)))) : ''}
    <div class="over drop"><h2>${s.n ? `${many(s.n, 'story', 'stories')}. ` : ''}${A.posts ? `${many(A.posts, 'post')}.` : 'Zero posts.'}</h2><p class="lede">${story || 'All grid, no stories.'}</p></div>`;
  }, 'bare'],

  A.ads.lists > 0 && ['b-paper', () => `
    <div class="split"><div class="stack"><h2>What Instagram has on you</h2>${hero(count(A.ads.lists), 0.3)}<p class="lede">${A.ads.lists === 1 ? 'advertiser has' : 'advertisers have'} you on an audience list they uploaded.</p></div>
    <div class="stack">${A.ads.interests.length ? `<p class="lede"><b>Its guesses about your interests</b></p><div class="chips">${A.ads.interests.map((x) => `<span>${esc(x)}</span>`).join('')}</div>` : ''}
      ${A.ads.n ? `<p class="lede"><b>Ads it showed you most</b> (${f(A.ads.n)} in the last ${many(A.ads.days, 'day')})</p>` : ''}
      <div class="bars" style="--lab:12em;--lab-s:11.6em">${A.ads.top.slice(0, 5).map(([u, c, n], i) => `<div class="bar" style="--i:${i}"><span class="l">${esc(n || u)}</span><span class="t"><i style="--v:${c / A.ads.top[0][1]};--c:var(--mag)"></i></span><span class="n">${c}</span></div>`).join('')}</div></div></div>`],

  ['b-mag', () => `
    <h2>Final reading. You are</h2>
    <div class="fitbox"><div class="hero" data-fit="0.24">${persona[0]}</div></div><div class="fitbox"><div class="hero" data-fit="0.24">${persona[1]}</div></div>
    <div class="facts">${fact(`${pct(M.starts[0], sum(M.starts))}%`, 'of conversations start with you')}${fact(`${pct(night, 1)}%`, 'of your messages are sent after midnight', 1)}${laughs['💀'] ? fact(f(laughs['💀']), 'messages with a skull in them', 2) : fact(f(M.words.emojiTotal), 'emoji sent', 2)}${fact(f(A.posts), A.posts ? `grid ${A.posts === 1 ? 'post' : 'posts'}` : 'grid posts. All talk, in the best way', 3)}</div>`],

  ['b-sun', () => `<div class="split"><div class="stack"><h2>One to share</h2><p class="lede">Your year on a single story-sized card. Tap “Hide names” at the top first if you’d rather keep people out of it.</p><button class="go" type="button" id="save">Save image</button></div>
    <div class="cardbox"><canvas id="card" width="1080" height="1920" role="img" aria-label="Summary card of your year"></canvas></div></div>`],

  ['b-paper receipts', receipts],
].filter(Boolean);

/* ---------- receipts ---------- */
const COLS = [['name', 'Chat'], ['n', 'Messages'], ['sent', 'Sent'], ['recv', 'Received'], ...(CMP ? [['prev', String(LAST)]] : []), ['days', 'Days talked'], ['streak', 'Best streak'], ['reels', 'Reels'], ['photos', 'Photos'], ['myReply', 'Your reply'], ['theirReply', 'Their reply'], ['first', 'You text first']];
const people = M.people.map((p) => ({ ...p, reels: p.rs + p.rr, photos: p.ps + p.pr, first: pct(p.startMe, p.startMe + p.startThem) }));
function peopleRows(key) {
  const rows = [...people].sort((a, b) => (key === 'name' ? a.name.localeCompare(b.name) : (b[key] ?? -1) - (a[key] ?? -1)));
  return rows.map((p) => `<tr>${COLS.map(([k]) => `<td>${k === 'name' ? nm(p.name) : p[k] == null ? '–' : k.endsWith('Reply') ? brief(p[k]) : k === 'first' ? `${p[k]}%` : f(p[k])}</td>`).join('')}</tr>`).join('');
}
function receipts() {
  return `<div class="stack"><h2>The receipts</h2><p class="lede">Your top ${people.length === 1 ? 'chat' : `${people.length} chats`}. Click a column to sort.</p>
    <div class="scroller"><table id="people"><thead><tr>${COLS.map(([k, l]) => `<th ${k === 'n' ? 'aria-sort="descending"' : ''}><button type="button" data-sort="${k}">${l}</button></th>`).join('')}</tr></thead><tbody>${peopleRows('n')}</tbody></table></div></div>
  <div class="stack"><p class="unit">Month by month</p><div class="scroller"><table><thead><tr><th>Month</th><th>Sent</th><th>Received</th><th>Top chat</th><th>Reels traded</th><th>Posts liked</th><th>Stories liked</th><th>Saves</th><th>New followers</th><th>Stories posted</th></tr></thead><tbody>
    ${MONTHS.map((m, i) => (sum(M.months[i]) ? `<tr><td>${m}</td><td>${f(M.months[i][0])}</td><td>${f(M.months[i][1])}</td><td>${M.monthlyTop[i][0] ? nm(M.monthlyTop[i][0][0]) : '–'}</td><td>${f(sum(M.reels.months[i]))}</td><td>${A.likes.months[i]}</td><td>${A.storyLikes.months[i]}</td><td>${A.saved.months[i]}</td><td>${A.followers.months[i]}</td><td>${A.stories.months[i]}</td></tr>` : '')).join('')}</tbody></table></div></div>
  <div class="stack"><p class="unit">How it was weighed</p><div class="method">
    <p>Covers ${day(M.firstDay)} to ${day(M.lastDay)}, ${D.year}. ${CMP ? `The ${LAST} comparisons use the full year.` : `This export doesn’t reach back through all of ${LAST}, so there are no comparisons with it.`}</p>
    <p>“Liked a message” and “Reacted to your message” lines count as reactions, not messages. Call, theme and member notices are left out.</p>
    <p>${D.timeNote ? esc(D.timeNote) : D.zones.length > 1 ? `Times are converted to where you were (${D.zones.map((z) => esc(z.label)).join(', ')}), using the dates in settings.json.` : 'Times use the time zone of the computer this page was built on.'}</p>
    <p>Reply times are medians, for one-on-one chats, ignoring gaps over 12 hours. A conversation restarts after 6 quiet hours.</p>
    <p>Reels watched comes from a file Instagram labels “stories viewed”, though nearly every link in it is a reel. It covers about a month. Ads cover about a week.</p>
    <p>A streak needs a message from both of you every day.</p>
    <p>New followers only counts people who still follow you today. Instagram doesn’t export the ones who left.</p></div></div>`;
}

/* ---------- build ---------- */
deck.innerHTML = slides.map(([cls, html, mode], i) => `<section class="slide ${cls}" data-i="${i}">${mode === 'bare' ? html() : `<div class="in">${html()}</div>`}</section>`).join('');
const sections = [...deck.children];
document.getElementById('who-name').innerHTML = nm(D.name);
document.getElementById('who-year').textContent = `${D.year}`;
document.getElementById('segments').innerHTML = sections.map(() => '<i></i>').join('');
const segs = [...document.getElementById('segments').children];

function fitHeroes(root) {
  root.querySelectorAll('[data-fit]').forEach((el) => {
    const box = el.parentElement.clientWidth;
    if (!box) return;
    el.style.fontSize = '100px';
    const byWidth = (box / el.offsetWidth) * 100, byHeight = (innerHeight * el.dataset.fit * (innerWidth <= 760 ? 0.6 : 1)) / 0.82;
    el.style.fontSize = `${Math.floor(Math.min(byWidth * 0.985, byHeight))}px`;
  });
}
/* On short, wide windows, scale a slide's contents down until it fits one screen (never below 65%, so it stays readable). */
function fitAll() {
  sections.forEach((s, i) => {
    const inner = s.querySelector('.in');
    if (inner) inner.style.zoom = inner.style.maxWidth = '';
    fitHeroes(s);
    if (!inner || innerWidth <= 760 || i === sections.length - 1) return;
    let z = 1;
    for (let k = 0; k < 5 && s.offsetHeight > innerHeight + 1 && z > 0.65; k++) {
      z = Math.max(0.65, z * Math.min(0.98, innerHeight / s.offsetHeight));
      inner.style.zoom = z;
      inner.style.maxWidth = `${1240 / z}px`; // keeps the left edge where the other slides have it
      fitHeroes(s);
    }
  });
}

const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
function countUp(el) {
  const n = +el.dataset.count, t0 = performance.now(), ms = 1300;
  if (still || document.hidden) return;
  const tick = (t) => {
    const p = Math.min(1, (t - t0) / ms);
    el.textContent = f(n * (1 - (1 - p) ** 4));
    if (p < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  setTimeout(() => { el.textContent = f(n); }, ms + 200);
}

let current = 0;
function activate(i) {
  current = i;
  const s = sections[i], css = getComputedStyle(s);
  document.body.style.setProperty('--chrome', css.color);
  document.body.style.setProperty('--chromebg', css.backgroundColor);
  segs.forEach((x, k) => x.classList.toggle('done', k <= i));
  document.getElementById('prev').disabled = i === 0;
  document.getElementById('next').disabled = i === sections.length - 1;
  if (!s.classList.contains('on')) { s.classList.add('on'); s.querySelectorAll('[data-count]').forEach(countUp); }
}
deck.addEventListener('scroll', () => {
  const mid = deck.scrollTop + innerHeight / 2;
  let i = sections.findIndex((s) => s.offsetTop <= mid && s.offsetTop + s.offsetHeight > mid);
  if (i < 0) i = sections.length - 1;
  if (i !== current) activate(i);
}, { passive: true });
/* Slide changes are animated by hand: native smooth scrolling and snap points interrupt each other.
   aim = where we're heading, so quick presses add up. The timeout lands it even if frames are throttled. */
let aim = null, frame = 0, timer = 0;
const land = () => { cancelAnimationFrame(frame); clearTimeout(timer); aim = null; deck.style.scrollSnapType = ''; };
const go = (i) => {
  land();
  aim = Math.max(0, Math.min(sections.length - 1, i));
  const from = deck.scrollTop, to = sections[aim].offsetTop, ms = 480, t0 = performance.now();
  const arrive = () => { const at = aim; deck.scrollTop = to; land(); if (at !== current) activate(at); };
  deck.style.scrollSnapType = 'none';
  if (still || Math.abs(aim - current) > 3) return arrive();
  const tick = (t) => {
    const p = Math.max(0, Math.min(1, (t - t0) / ms));
    if (p === 1) return arrive();
    deck.scrollTop = from + (to - from) * (1 - (1 - p) ** 3);
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
  timer = setTimeout(arrive, ms + 120);
};
const step = (by) => go((aim ?? current) + by);
['wheel', 'touchstart'].forEach((e) => deck.addEventListener(e, () => { if (aim !== null) land(); }, { passive: true }));

document.getElementById('next').onclick = () => step(1);
document.getElementById('prev').onclick = () => step(-1);
document.querySelector('[data-go]').onclick = () => go(1);
addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || (e.target.closest('button') && (e.key === ' ' || e.key === 'Enter'))) return;
  const inReceipts = current === sections.length - 1;
  const fwd = ['ArrowRight', 'ArrowDown', 'PageDown', ' '].includes(e.key), back = ['ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.key);
  if (fwd && !inReceipts) { e.preventDefault(); step(1); }
  if (back && !(inReceipts && deck.scrollTop > sections[current].offsetTop + 5 && e.key !== 'ArrowLeft')) { e.preventDefault(); step(-1); }
  if (e.key === 'Home') go(0);
  if (e.key === 'End') go(sections.length - 1);
});

document.getElementById('people').addEventListener('click', (e) => {
  const b = e.target.closest('[data-sort]');
  if (!b) return;
  e.currentTarget.querySelectorAll('th').forEach((th) => th.removeAttribute('aria-sort'));
  b.parentElement.setAttribute('aria-sort', b.dataset.sort === 'name' ? 'ascending' : 'descending');
  e.currentTarget.tBodies[0].innerHTML = peopleRows(b.dataset.sort);
});

/* tooltips; names stay hidden here too when "Hide names" is on */
const tipEl = document.getElementById('tip');
addEventListener('pointermove', (e) => {
  const t = e.target.closest && e.target.closest('[data-tip]');
  const secret = document.body.classList.contains('private') && t && (t.querySelector('.nm') || t.closest('.eras, .most, .sent'));
  tipEl.classList.toggle('show', !!t && !secret);
  if (!t || secret) return;
  tipEl.textContent = t.dataset.tip;
  const w = tipEl.offsetWidth, h = tipEl.offsetHeight;
  tipEl.style.transform = `translate(${Math.max(8, Math.min(innerWidth - w - 8, e.clientX - w / 2))}px, ${e.clientY - h - 14 < 8 ? e.clientY + 18 : e.clientY - h - 14}px)`;
}, { passive: true });

/* ---------- share card ---------- */
function drawCard() {
  const c = document.getElementById('card'), x = c.getContext('2d'), css = getComputedStyle(document.documentElement);
  const col = (n) => css.getPropertyValue(`--${n}`).trim(), hidden = document.body.classList.contains('private');
  const name = (s) => (hidden ? `${[...s][0]}•••••` : s);
  const text = (s, px, py, size, weight = 800, color = col('ink'), align = 'left', maxW = 900) => {
    x.fillStyle = color; x.textAlign = align; x.textBaseline = 'alphabetic';
    x.font = `${weight} ${size}px ${css.getPropertyValue(weight >= 800 ? '--display' : '--text')}`;
    const w = x.measureText(s).width;
    if (w > maxW) x.font = x.font.replace(`${size}px`, `${Math.floor((size * maxW) / w)}px`);
    x.fillText(s, px, py);
  };
  x.fillStyle = col('coral'); x.fillRect(0, 0, 1080, 1920);
  // dial, cropped by the right edge
  const cx = 860, cy = 330, R = 400;
  x.fillStyle = col('paper'); x.beginPath(); x.arc(cx, cy, R, 0, 7); x.fill();
  x.strokeStyle = col('ink'); x.lineCap = 'round'; x.lineWidth = 14; x.stroke();
  for (let v = 0; v <= DIAL_MAX; v += DIAL_STEP / 5) {
    const a = ((-135 + (270 * v) / DIAL_MAX - 90) * Math.PI) / 180, big = v % DIAL_STEP === 0;
    x.lineWidth = big ? 9 : 4; x.beginPath();
    x.moveTo(cx + Math.cos(a) * (R - 30), cy + Math.sin(a) * (R - 30)); x.lineTo(cx + Math.cos(a) * (R - (big ? 78 : 56)), cy + Math.sin(a) * (R - (big ? 78 : 56))); x.stroke();
  }
  const a = ((-135 + (270 * M.total) / DIAL_MAX - 90) * Math.PI) / 180;
  x.strokeStyle = col('mag'); x.lineWidth = 18; x.beginPath(); x.moveTo(cx, cy); x.lineTo(cx + Math.cos(a) * (R - 95), cy + Math.sin(a) * (R - 95)); x.stroke();
  x.fillStyle = col('ink'); x.beginPath(); x.arc(cx, cy, 34, 0, 7); x.fill();
  text(`${D.year},`, 80, 160, 60, 900); text('weighed.', 80, 223, 60, 900);
  text(f(M.total), 80, 945, 230, 900, col('ink'), 'left', 920);
  text(`messages, ${f(perDay)} a day`, 80, 1030, 44, 600);
  const left = 80, right = 590;
  text('Heaviest chats', left, 1150, 38, 600);
  M.people.slice(0, 5).forEach((p, i) => text(`${i + 1}  ${name(p.name)}`, left, 1215 + i * 66, 52, 800, col('ink'), 'left', 460));
  text('Reply time', right, 1150, 38, 600); text(speed ? speed.text : '–', right, 1215, 52, 800, col('ink'), 'left', 420);
  text('Longest streak', right, 1305, 38, 600); text(maxStreak ? many(maxStreak.streak, 'day') : '–', right, 1370, 52, 800, col('ink'), 'left', 420);
  text('Reels traded', right, 1460, 38, 600); text(f(M.reels.sent + M.reels.recv), right, 1525, 52, 800, col('ink'), 'left', 420);
  x.fillStyle = col('ink'); x.fillRect(0, 1610, 1080, 310);
  text('You are', 80, 1700, 40, 600, col('sun')); text(persona.join(' '), 80, 1800, 92, 900, col('sun'), 'left', 920);
}
document.getElementById('save').onclick = () => document.getElementById('card').toBlob((b) => {
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(b), download: `instagram-weighed-${D.year}.png` });
  link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 1000);
});
document.getElementById('hide-names').onclick = (e) => {
  const on = document.body.classList.toggle('private');
  e.currentTarget.setAttribute('aria-pressed', on); e.currentTarget.textContent = on ? 'Show names' : 'Hide names';
  drawCard();
};

fitAll(); drawCard(); activate(0);
document.fonts?.ready.then(() => { fitAll(); drawCard(); });
document.fonts?.addEventListener('loadingdone', () => { fitAll(); drawCard(); });
let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(fitAll, 80); });
