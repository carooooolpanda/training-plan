'use strict';
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const TYPES = ['Gym', 'Home', 'Activity', 'Rest'];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const newId = () => 'x' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

// Dates are local YYYY-MM-DD strings, so they never shift with the time zone.
const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
const today = () => iso(new Date());
const pretty = (s, o = { weekday: 'long', day: 'numeric', month: 'long' }) => parse(s).toLocaleDateString('en-AU', o);
const short = s => pretty(s, { day: 'numeric', month: 'short' });
const dayIndex = s => Math.round((parse(s) - parse(state.program.start)) / 864e5);
const weekOf = s => Math.floor(dayIndex(s) / 7) + 1;
const weekday = s => (parse(s).getDay() + 6) % 7;
const lastDate = () => addDays(state.program.start, state.program.weeks * 7 - 1);
const clampDate = s => s < state.program.start ? state.program.start : s > lastDate() ? lastDate() : s;

const validPerson = p => isObj(p) && typeof p.name === 'string' && isObj(p.plans) && isObj(p.days) && Array.isArray(p.todos) && p.todos.every(isObj) && Array.isArray(p.assessments)
  && Object.values(p.plans).every(x => isObj(x) && [x.schedule, x.gym, x.home, x.notes].every(Array.isArray))
  && Object.entries(p.days).every(([k, d]) => /^\d{4}-\d\d-\d\d$/.test(k) && isObj(d) && isObj(d.work));
const MAX_WEEKS = 104, validProgram = p => isObj(p) && /^\d{4}-\d\d-\d\d$/.test(p.start) && Number.isInteger(+p.weeks) && p.weeks > 0 && p.weeks <= MAX_WEEKS;
const valid = s => isObj(s) && s.version === 3 && validProgram(s.program) && isObj(s.people) && Object.keys(s.people).length > 0 && Object.values(s.people).every(validPerson);

let state = null, base = null, rev = 0, pending = null;
let who = localStorage.getItem('training-person') || '', sub = 'workout';
const openRows = new Set(); // rows opened on the History page
const me = () => state.people[who];
let tab = 'training', date = null, week = 1;
let syncing = null, again = false, timer = 0, stale = false, stored = true;
// Each save leaves a mark under this device's name, to tell later that it arrived even if the reply didn't.
const DEVICE = 'training-device', device = localStorage.getItem(DEVICE) || newId();
try { localStorage.setItem(DEVICE, device); } catch (e) { /* storage full: a new name next time */ }

function say(text) { const m = document.getElementById('message'); m.textContent = text; m.hidden = !text; }
const status = text => { document.getElementById('sync').textContent = text; };
function keep() {
  const put = pending => localStorage.setItem(CACHED, JSON.stringify({ user: session()?.user, state, base, rev, pending }));
  // The copy waiting for a reply is the first thing to go if space is short.
  try { try { put(pending); } catch (e) { put(null); } return stored = true; }
  catch (e) { say('This device couldn’t store the change. Stay online until it says “Synced”.'); return stored = false; }
}
function save() { keep(); status('Saving…'); clearTimeout(timer); timer = setTimeout(sync, 700); }
// Two weeks before the program ends it gets another 12, so there is always a next week to plan. True if it grew.
function extend() {
  const p = state.program; let n = +p.weeks;
  while (n < MAX_WEEKS && today() >= addDays(p.start, (n - 2) * 7)) n = Math.min(MAX_WEEKS, n + 12);
  if (n === +p.weeks) return false;
  p.weeks = n; return true;
}
function useState(s) {
  const first = !state; state = s; extend();
  if (!state.people[who]) who = Object.keys(state.people)[0];
  if (first) { date = clampDate(today()); week = weekOf(date); if (readJson(TRAINS) === session()?.user) landOnClients(); }
  const a = document.activeElement;
  // Don't pull a field out from under someone who is typing or editing a plan.
  if (!first && (ed || pop || aboutYou || a?.matches('main input:not([type=checkbox]), main textarea, main select'))) stale = true;
  else render();
}
function sync() {
  if (syncing) { again = true; return syncing; }
  clearTimeout(timer);
  const user = session()?.user, gone = () => session()?.user !== user;
  syncing = (async () => {
    try {
      for (let i = 0; i < 6; i++) {
        again = false;
        const [row] = await rows('select=rev,data');
        if (gone()) return false; // signed out while this was on its way
        if (!row || !valid(row.data)) throw Error('no data');
        // It arrived if the server holds it, or holds its mark because someone else has saved on top since.
        if (pending && (same(row.data, pending) || (pending.saves?.[device] && row.data.saves?.[device] === pending.saves[device]))) base = pending;
        pending = null;
        if (row.rev !== rev || !state) {
          const merged = clone(state ? merge(base, state, row.data) : row.data);
          if (state) keepStarted(merged, state, base);
          base = clone(row.data); rev = row.rev; useState(merged); keep();
        }
        if (same(state, base)) { if (again) continue; status('Synced'); return true; }
        (state.saves ||= {})[device] = newId();
        const sent = clone(state);
        pending = sent; keep();
        const done = await rows(`rev=eq.${rev}`, { method: 'PATCH', body: JSON.stringify({ rev: rev + 1, data: sent, updated_at: new Date().toISOString() }) });
        if (gone()) return false;
        if (done.length) { base = sent; pending = null; rev++; keep(); }
      }
      timer = setTimeout(sync, 2000);
    } catch (e) {
      if (gone() && !(e instanceof SignedOut)) return false;
      if (e instanceof SignedOut) { status(''); render(); if (state) say('Please sign in again. Anything not yet synced is still on this device.'); }
      else {
        status(state ? (same(state, base) ? 'Offline' : stored ? 'Saved on this device, not synced yet' : 'Not saved yet') : '');
        if (!state) document.getElementById('app').innerHTML = page('No connection', '', '<section><p>Your plan couldn’t load. Check your internet and try again.</p><button class="main" data-act="retry">Try again</button></section>');
        clearTimeout(timer); timer = setTimeout(sync, 30000);
      }
      return false;
    }
  })().finally(() => { syncing = null; if (session() && gone()) sync(); }); // someone else signed in meanwhile
  return syncing;
}
// Every page is a dark top with a light, rounded sheet below it.
const page = (title, top, body) => `<div class="hero"><h1>${title}</h1>${top}</div><div class="sheet">${body}</div>`;
// Installing: Android and desktop Chrome hand us a prompt to show. Elsewhere, explain the steps for that phone.
let installPrompt = null;
const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
function installBox() {
  if (installed()) return '';
  if (installPrompt) return '<section><h2>Install the app</h2><p>Puts it on your home screen, full screen and with its own icon.</p><button class="main" data-act="install">Install app</button></section>';
  if (/Android/i.test(navigator.userAgent)) {
    const chrome = `intent://${location.host}${location.pathname}#Intent;scheme=https;package=com.android.chrome;end`;
    return `<section><h2>Install the app</h2><p>Opened this from a chat app like Discord? It can only be installed from Chrome.</p><a class="button" href="${esc(chrome)}">Open in Chrome</a><p class="muted">Already in Chrome? Tap ⋮ at the top right, then Add to Home screen or Install app. If it’s already installed, open it from your home screen.</p></section>`;
  }
  if (/iPhone|iPad/i.test(navigator.userAgent)) return '<section><h2>Install the app</h2><p>In Safari, tap the Share button, then Add to Home Screen.</p></section>';
  return '';
}
const showInstall = () => { const box = document.getElementById('install'); if (box) box.innerHTML = installBox(); };
addEventListener('beforeinstallprompt', ev => { ev.preventDefault(); installPrompt = ev; showInstall(); });
addEventListener('appinstalled', () => { installPrompt = null; const box = document.getElementById('install'); if (box) box.innerHTML = ''; say('Installed. Open it from your home screen.'); });
const loginPage = () => page('Ready to train?', peeking(), `${readJson(INVITE) ? '<section class="lilac"><h2>You’ve been invited!</h2><p>Sign in to join their training circle.</p></section>' : ''}<section><h2>Sign in</h2><button class="google" data-act="google"><svg viewBox="0 0 48 48" aria-hidden="true"><path d="M24 9.5c3.5 0 6.7 1.2 9.2 3.6l6.9-6.9C35.9 2.4 30.5 0 24 0 14.6 0 6.5 5.4 2.6 13.2l8 6.2C12.4 13.7 17.7 9.5 24 9.5z"/><path d="M47 24.6c0-1.6-.2-3.1-.4-4.6H24v9h12.9c-.6 3-2.3 5.5-4.8 7.2l7.7 6C44.4 38 47 31.9 47 24.6z"/><path d="M10.5 28.6a14.5 14.5 0 010-9.2l-8-6.2a24 24 0 000 21.6l8-6.2z"/><path d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.7-6c-2.2 1.5-4.9 2.3-8.2 2.3-6.3 0-11.6-4.2-13.5-9.9l-8 6.2C6.5 42.6 14.6 48 24 48z"/></svg>Continue with Google</button><p class="muted or">or use your password</p><form id="login"><label class="grow">Email<input type="email" name="email" autocomplete="username" required></label>
  <label class="grow">Password<input type="password" name="password" autocomplete="current-password" required></label><button class="main">Sign in</button></form></section><div id="install">${installBox()}</div>`);

// Faces: 5 is happiest, 1 is hurting. Classes: b body, k ink line, d dot, w white with an outline.
const FACE = {
  5: '<g class="b"><circle cx="60" cy="63" r="32"/><circle cx="60.0" cy="34.0" r="24.5"/><circle cx="87.6" cy="54.0" r="24.5"/><circle cx="77.0" cy="86.5" r="24.5"/><circle cx="43.0" cy="86.5" r="24.5"/><circle cx="32.4" cy="54.0" r="24.5"/></g><path class="k" d="M42.5 47a6.5 6.5 0 0 1 13 0M64.5 47a6.5 6.5 0 0 1 13 0"/><path class="w" d="M39.5 54h41q5.5 0 5.5 6a26 25 0 0 1-52 0q0-6 5.5-6z"/>',
  4: '<circle class="b" cx="60" cy="60" r="50"/><circle class="d" cx="48" cy="47" r="3.8"/><path class="k" d="M63 46a7 7 0 0 1 14 0M34 54c12 18 42 16 53-3"/>',
  3: '<rect class="b" x="12" y="12" width="96" height="96" rx="30"/><circle class="d" cx="49" cy="53" r="3.8"/><circle class="d" cx="71" cy="53" r="3.8"/><path class="k" d="M43 66q17 1 34-3"/>',
  2: '<path class="b" d="M12 62a48 48 0 0 1 96 0v28a20 20 0 0 1-20 20H32a20 20 0 0 1-20-20z"/><path class="k" d="M41 53a7 7 0 0 0 14 0M65 53a7 7 0 0 0 14 0M35 45q8-1 12-7M85 45q-8-1-12-7M53 73a9 9 0 0 1 14 0"/>',
  1: '<path class="b fat" d="M60 30l37 63H23z"/><circle class="w" cx="45" cy="55" r="12"/><circle class="d" cx="49" cy="58" r="4"/><circle class="w" cx="67" cy="56" r="9"/><circle class="d" cx="64" cy="58" r="3.5"/><path class="k" d="M33 91c3-9 9-9 12-3s9 4 11-4 8-9 12-4 9 1 10-6 4-8 8-8"/>',
};
const face = n => `<svg class="face f${n}" viewBox="0 0 120 120" aria-hidden="true">${FACE[n]}</svg>`;
// All five peek over the sign-in card. Each is [face, centre x, centre y, size, turn], back to front; sizes differ slightly so the shapes look equal.
const peeking = () => `<svg class="faces" viewBox="0 0 350 94" aria-hidden="true">${[[5, 42, 58, 90, 0], [3, 175, 54, 98, -5], [1, 308, 58, 92, 5], [4, 109, 62, 96, 5], [2, 242, 62, 98, 4]].map(([n, x, y, size, turn]) =>
  `<g transform="rotate(${turn} ${x} ${y})">${face(n).replace('<svg', `<svg x="${x - size / 2}" y="${y - size / 2}" width="${size}" height="${size}"`)}</g>`).join('')}</svg>`;
const MOODS = [['great', 'Great', 5], ['good', 'Good', 4], ['okay', 'Okay', 3], ['low', 'Low', 2], ['rough', 'Rough', 1]];
const moodOf = d => MOODS.find(m => m[0] === d.mood);
const moodPicker = d => `<li class="tile wide plainwhite"><b id="mood-label">How do you feel?</b><div class="moods${moodOf(d) ? ' picked' : ''}" role="group" aria-labelledby="mood-label">${MOODS.map(([id, name, n]) =>
  `<button data-act="mood" data-id="${id}" aria-pressed="${d.mood === id}">${face(n)}${name}</button>`).join('')}</div></li>`;
const ring = (n, of) => `<svg class="ring" viewBox="0 0 48 48" role="img" aria-label="${n} of ${of} done"><circle cx="24" cy="24" r="20"/><circle class="fill" cx="24" cy="24" r="20" pathLength="100" stroke-dasharray="${of ? n / of * 100 : 0} 100" transform="rotate(-90 24 24)"/><text x="24" y="25">${n}/${of}</text></svg>`;
const bar = p => `<svg class="bar" viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true"><rect width="100" height="6"/><rect class="fill" width="${Math.min(100, p * 100)}" height="6"/></svg>`;

const blankDay = () => ({ type: '', mood: '', work: {}, steps: '', water: false, protein: false, sessionDone: false, after: '', next: '' });
const getDay = s => me().days[s] || blankDay();
const editDay = s => me().days[s] ||= blankDay();
const typeFor = s => getDay(s).type || planAt(s)?.schedule[weekday(s)] || '';
// The “try” card takes its sets and unit from what has been entered that day.
const tryNow = (e, w) => ({ ...e, sets: 1 + (w?.extra || 0), unit: w?.unit || (isTimed(w?.tried) ? 'sec' : 'reps') });
// Everything on a day that gets its own card.
const listFor = s => [...new Map(dayParts(s).flatMap(p => partList(s, p)).reverse().map(e => [e.id, e])).values()].reverse();
const isSimple = id => id === 'warmup' || id === 'cooldown';
// Weight and reps are kept per set, keyed by set number: w.kg[0], w.rp[0]. An empty set follows the one before it, then the plan.
const typed = (w, k, i) => w?.[k]?.[i] ?? '';
function expected(w, k, i, plan) { for (let n = i - 1; n >= 0; n--) if (typed(w, k, n)) return typed(w, k, n); return plan || ''; }
const touched = w => setsDone(w) > 0 || [w.kg, w.rp, w.ang, w.kgR, w.rpR].some(o => Object.values(o || {}).some(Boolean));
const usesWeight = (e, a) => !!e.weight || !/^(no equipment|a wall|.*\bmat)$/i.test(a.equipment);
const isCount = s => /^\d/.test(s || '');
// Holds are logged in seconds (kept in w.rp) instead of reps. Wall sits also log the knee angle (w.ang).
const isHold = name => /wall sit/i.test(name || '');
const isTimed = name => isHold(name) || /\bplanks?\b(?!.*(tap|jack))/i.test(name || '');
// What is counted: reps, sec or min. It can be chosen on your own exercises; otherwise the name decides.
const unitOf = x => ['reps', 'sec', 'min'].includes(x.unit) ? x.unit : (isTimed(x.name) ? 'sec' : 'reps');
const HEADS = { reps: 'Reps', sec: 'Seconds', min: 'Minutes' };
const amount = (x, n) => isCount(n) ? `${n} ${unitOf(x)}` : n;
// The angle to suggest: the last one logged before this day.
function lastAngle(id) {
  for (const s of Object.keys(me().days).filter(s => s < date).sort().reverse()) { const v = Object.values(me().days[s].work[id]?.ang || {}).filter(Boolean).pop(); if (v) return v; }
  return '';
}
// One leg at a time: the left is kept in w.kg and w.rp, the right in w.kgR and w.rpR. A plan weight of "19/23" is left, then right.
const isSided = name => /kick ?backs?/i.test(name || '');
const sidesOf = name => isSided(name) ? [['kg', 'rp', 'left '], ['kgR', 'rpR', 'right ']] : [['kg', 'rp', '']];
const sideWeight = (e, n) => { const all = String(e.weight || '').split('/'); return isSided(e.name) ? (all[n] ?? all[0]).trim() : e.weight; };
const planned = (e, k, i) => i != null && e.per?.[i] ? planned({ ...e, ...e.per[i], per: null }, k) : k === 'kg' ? sideWeight(e, 0) : k === 'kgR' ? sideWeight(e, 1) : k === 'ang' ? lastAngle(e.id) : isCount(e.reps) ? e.reps : '';
// The weights logged the last time this exercise had any before this day, by set. One-leg logs from before each leg had its own box count for both.
function lastKgs(id, k) {
  for (const s of Object.keys(me().days).filter(s => s < date).sort().reverse()) {
    const v = me().days[s].work[id]?.[k];
    if (Object.values(v || {}).some(Boolean)) return v;
  }
  return k === 'kgR' ? lastKgs(id, 'kg') : null;
}
// What an empty box suggests: this set's own plan when the sets differ, otherwise whatever the set before it had.
// A weight the plan says nothing about comes from last time, set by set.
function suggest(e, w, k, i) {
  if ((k === 'kg' || k === 'kgR') && !isTry(e) && !planned(e, k) && !planned(e, k, i)) {
    const last = lastKgs(e.id, k);
    if (last) return last[i] || expected(w, k, i, Object.values(last).filter(Boolean).pop());
  }
  return e.per && uniq(e.per.map((_, n) => planned(e, k, n))).length > 1 ? planned(e, k, i) || expected(w, k, i, '') : expected(w, k, i, planned(e, k));
}
const hintFor = (e, k) => k === 'kg' || k === 'kgR' ? '–' : k === 'ang' ? 'e.g. 45' : unitOf(e) === 'reps' ? 'How many?' : 'How long?';
const setsDone = w => (w?.sets || []).filter(Boolean).length;
const target = e => e.act ? [e.reps && `${e.reps} min`, e.note].filter(Boolean).join(' · ') : [kgText(e), repsText(e), e.per ? '' : setsText(e)].filter(Boolean).join(' · ');
// An assessment day shows the trainer's results for that date instead of sets to tick.
const resultsOn = s => typeFor(s) === 'Assessment' ? me().assessments.find(a => a.title === pretty(s, { day: 'numeric', month: 'long', year: 'numeric' })) : null;
const resultText = ([, kg, reps]) => [kg && kg !== '?' ? kg : '', reps && (isCount(reps) ? `${reps} reps` : reps)].filter(Boolean).join(' × ') || 'Not recorded';
// Results are limits: the most the person could manage. A second lift kept in the note ("9 kg × 5 reps") counts too, heaviest first.
function limitOf(r) {
  const second = /^([\d.]+) kg × (\d+)( reps)?$/.exec(r[3] || '');
  if (!second) return { best: resultText(r), note: r[3] || '' };
  const both = [[parseFloat(r[1]) || 0, resultText(r)], [+second[1], `${second[1]} kg × ${second[2]} reps`]].sort((x, y) => y[0] - x[0]);
  return { best: both[0][1], note: both[1][1] };
}
const limitBox = r => { const { best, note } = limitOf(r); return `<span class="limit"><b>${esc(best)}</b>${note ? `<small>${esc(note)}</small>` : ''}</span>`; };
const resultList = a => `<ul class="results plain">${a.rows.map(r => `<li><span class="thumb">${picture(about({ name: r[0] }), r[0])}</span><b>${esc(r[0])}</b>${limitBox(r)}</li>`).join('')}</ul>`;
// The same cards as a workout, with the limit where the sets would be. Closed cards show the weight and reps under the name; the open card shows them in the panel instead.
const resultCards = s => (resultsOn(s)?.rows || []).map((r, i) => ({ id: `result${i}`, name: r[0], row: r, sets: 1 }));
function limitPanel(r) {
  const { best, note } = limitOf(r), [first, ...rest] = best.split(' × '), sides = /^left (\d+), right (\d+)$/i.exec(rest[0] || '');
  const tiles = best === 'Not recorded' ? [] : [...(rest.length ? [['Weight', first]] : []), ...(sides ? [['Left', `${sides[1]} reps`], ['Right', `${sides[2]} reps`]] : [['Reps', (rest[0] || first).replace(/ reps$/, '')]])];
  const lighter = note !== (r[3] || '') || /^[\d.]+ kg × \d+( reps)?$/.test(note);
  return `<div class="mylimit"><h3>Your limit</h3>${tiles.length ? `<dl>${tiles.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>` : '<p>Not recorded</p>'}${note ? `<p class="note"><small>${lighter ? 'Also lifted' : 'Trainer’s note'}</small>${esc(note)}</p>` : ''}</div>`;
}
function resultCard(e, open) {
  const a = about(e);
  return `<li class="sheetcard ${open ? 'open' : ''}" data-card="${e.id}"><button class="cardhead" data-act="card" data-id="${e.id}" aria-expanded="${open}"><span><b>${esc(e.name)}</b>${open ? '' : `<small>${esc(limitOf(e.row).best)}</small>`}</span></button>
    ${open ? `<div class="cardbody">${picture(a, e.name)}${facts(a)}${limitPanel(e.row)}</div>` : ''}</li>`;
}
function workoutDone(s) {
  if (resultsOn(s)) return true;
  const type = typeFor(s), list = listFor(s, type).filter(e => e.id !== 'free-choice'), d = getDay(s);
  return list.length ? list.every(e => doneSets(e, d) >= e.sets) : d.sessionDone;
}

function weekStrip() {
  const first = addDays(state.program.start, (weekOf(date) - 1) * 7);
  return `<div class="weekbar"><h1>${parse(date).toLocaleDateString('en-AU', { month: 'long' })}</h1><div class="twin">
    <button data-act="move" data-n="-7" aria-label="Previous week" ${weekOf(date) === 1 ? 'disabled' : ''}>${arrow('M15 6l-6 6 6 6')}</button><button data-act="move" data-n="7" aria-label="Next week" ${weekOf(date) === state.program.weeks ? 'disabled' : ''}>${arrow('M9 6l6 6-6 6')}</button></div></div>
  <p class="weekno">Week ${weekOf(date)} of ${state.program.weeks}</p>
  <div class="strip">${DAYS.map((n, i) => {
    const s = addDays(first, i), done = workoutDone(s);
    return `<button data-act="day" data-date="${s}" aria-pressed="${s === date}" class="${s === today() ? 'is-today' : ''} ${done ? 'is-done' : ''}" aria-label="${pretty(s)}, ${esc(dayText2(s) || 'no plan')}${done ? ', done' : ''}">
      <span>${n}</span><small>${esc(typeFor(s) === 'Assessment' ? 'Assess' : (typeFor(s) || '–') + (dayParts(s).length > 1 ? ' +' : ''))}</small><b>${parse(s).getDate()}</b></button>`;
  }).join('')}</div>`;
}
const arrow = p => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${p}"/></svg>`;

const tick = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
// A photo you added yourself wins over the app's drawing. They are kept once per person, in pics.
const picture = (a, name) => {
  const mine = me().pics?.[a.id], alt = esc(name.toLowerCase());
  return mine?.startsWith('data:image/jpeg;base64,') ? `<img class="mine" src="${esc(mine)}" alt="Photo of ${alt}" width="864" height="648">` : a.photo ? `<img src="art/${a.photo}.svg" alt="Drawing of ${alt}" loading="lazy" width="864" height="648">` : '';
};
const cap = s => s && s[0].toUpperCase() + s.slice(1);
const facts = a => a.equipment || a.main.length ? `<div class="facts"><dl>${a.equipment ? `<dt>Equipment</dt><dd>${esc(a.equipment)}</dd>` : ''}${a.main.length ? `<dt>Main muscles</dt><dd>${esc(cap(a.main.join(', ')))}</dd>` : ''}${a.also.length ? `<dt>Also works</dt><dd>${esc(cap(a.also.join(', ')))}</dd>` : ''}</dl>${bodyMap(a)}</div>` : '';
// The kg column is put away when there is no weight to show: something you added without one, or a finished
// exercise where none was typed. “+ kg” brings it back.
const showKg = new Set();
const hasKg = w => [w?.kg, w?.kgR].some(o => Object.values(o || {}).some(Boolean));
const kgAway = (e, w) => isTry(e) ? !showKg.has(e.id) && !hasKg(w) : !e.weight && !showKg.has(e.id) && (!!e.from || setsDone(w) >= e.sets) && !Object.values(me().days).some(d => hasKg(d.work[e.id]));
function setLog(e, w, a) {
  const id = esc(e.id), hold = isHold(e.name), kg = !hold && usesWeight(e, a) && !kgAway(e, w);
  // On your own exercises the unit sits inside the box, and the first row changes it for all of them.
  const own = (isTry(e) || e.from) && !isSided(e.name), unit = unitOf(e);
  const field = (k, i, label) => `<input data-work="${k}" data-id="${id}" data-i="${i}" value="${esc(typed(w, k, i))}" placeholder="${esc(suggest(e, w, k, i) || hintFor(e, k))}" aria-label="Set ${i + 1} ${label}" ${k.startsWith('kg') ? 'inputmode="decimal"' : `inputmode="${k === 'rp' && unitOf(e) === 'min' ? 'decimal' : 'numeric'}"`}>`;
  const done = i => `<button data-act="set" data-id="${id}" data-i="${i}" aria-pressed="${!!w.sets?.[i]}" aria-label="${esc(e.name)} set ${i + 1} done">${tick}</button>`;
  if (isSided(e.name)) return `<table class="log sides"><thead><tr><th>Set</th><th></th>${kg ? '<th>kg</th>' : ''}<th>Reps</th><th>Done</th></tr></thead>${Array.from({ length: e.sets }, (_, i) => `<tbody>${sidesOf(e.name).map(([k, r, side], n) =>
    `<tr>${n ? '' : `<td class="no" rowspan="2">${i + 1}</td>`}<th scope="row" title="${side.trim()}">${side[0].toUpperCase()}</th>${kg ? `<td>${field(k, i, `${side}weight in kg`)}</td>` : ''}<td>${field(r, i, `${side}reps`)}</td>${n ? '' : `<td class="tickcell" rowspan="2">${done(i)}</td>`}</tr>`).join('')}</tbody>`).join('')}</table>`;
  return `<table class="log ${kg || hold ? '' : 'nokg'}"><thead><tr><th>Set</th>${kg ? '<th>kg</th>' : hold ? '<th>Angle °</th>' : ''}<th>${own && isTry(e) ? `<label class="unithead">${HEADS[unit]}<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 6l3-3 3 3M5 10l3 3 3-3"/></svg><select data-unit="${id}" aria-label="Count in">${Object.entries(HEADS).map(([u, name]) => `<option value="${u}" ${u === unit ? 'selected' : ''}>${name}</option>`).join('')}</select></label>` : HEADS[unit]}</th><th>Done</th></tr></thead><tbody>${Array.from({ length: e.sets }, (_, i) =>
    `<tr><td>${i + 1}</td>${kg ? `<td>${field('kg', i, 'weight in kg')}</td>` : hold ? `<td>${field('ang', i, 'knee angle in degrees')}</td>` : ''}<td>${field('rp', i, unit)}</td>
      <td><button data-act="set" data-id="${id}" data-i="${i}" aria-pressed="${!!w.sets?.[i]}" aria-label="${esc(e.name)} set ${i + 1} done">${tick}</button></td></tr>`).join('')}</tbody></table>${hold ? '<p class="muted">90° is thighs level with the floor. A smaller number means sitting higher up the wall.</p>' : ''}`;
}
// The workout is a stack of cards with one open: the one you picked, or else the first unfinished one.
let openId;
const current = (list, d) => openId !== undefined ? openId : list.find(e => doneSets(e, d) < e.sets)?.id;
// A short note of your own on an exercise. It belongs to that day; older ones are read in History.
let memoOpen = '';
let draft = {}; // the to-do being typed, kept across redraws
function memo(id) {
  const text = getDay(date).memos?.[id] || '', at = `data-id="${esc(id)}"`;
  if (memoOpen === id) return `<textarea class="memo" data-memo="${esc(id)}" rows="3" maxlength="500" aria-label="Note">${esc(text)}</textarea>`;
  return text ? `<button class="memo" data-act="memo" ${at}>${esc(text)}</button>` : `<button class="memo empty" data-act="memo" ${at}>+ Note</button>`;
}
// “Try something new” is logged like any exercise, and its sets, kg and unit are set up there. Once it has a name and a
// ticked set, and you move off the card, it is kept as its own exercise on that day and later gym days.
const isTry = e => e.id === 'free-choice';
let kept = ''; // the exercise just kept, which can still be undone
// Tapping the picture adds or changes your own photo; the label sits on top of it.
function photoBox(key, a, alt) {
  const say = me().pics?.[key] ? 'Change photo' : 'Add a photo';
  return `<label class="slot">${picture(a, alt)}<span class="photo-tag">${say}</span><input type="file" accept="image/*" data-pic="${esc(key)}" aria-label="${say}"></label>`;
}
// The same id wherever it is saved from, so two devices can’t add it twice.
function keepTried(day) {
  const d = me().days[day], w = d?.work['free-choice'], e = listFor(day, typeFor(day)).find(isTry), name = w?.tried?.trim();
  if (!e || !name || !setsDone(w)) return false;
  const first = k => Object.values(w[k] || {}).find(Boolean) || '', stem = `own-${day}-${encodeURIComponent(name.toLowerCase())}`;
  let id = stem;
  for (let n = 2; d.work[id]; n++) id = `${stem}-${n}`; // the same name tried again keeps the earlier log
  const added = { id, name, sets: e.sets, unit: e.unit, reps: first('rp'), weight: first('kg'), note: '', from: day };
  for (const [n, now] of Object.entries(me().plans)) if (+n >= weekOf(day)) for (const plan of versions(now, day)) if (!plan.gym.some(x => x.id === id)) {
    const at = plan.gym.findIndex(isTry);
    plan.gym.splice(at < 0 ? plan.gym.length : at, 0, clone(added));
  }
  const { tried, extra, ...log } = w;
  d.work[id] = { ...log, name, unit: e.unit, planWeight: added.weight, planReps: added.reps };
  delete d.work['free-choice'];
  showKg.delete('free-choice');
  for (const [all, from] of [[me().pics, `try-${day}`], [d.memos, 'free-choice']]) if (all?.[from]) { all[id] = all[from]; delete all[from]; }
  kept = id;
  return true;
}
// Taking it off the plan again. What was logged stays in History.
function unkeep(id) {
  for (const plan of Object.values(me().plans).flatMap(p => versions(p))) plan.gym = plan.gym.filter(e => e.id !== id);
  kept = ''; openId = undefined;
}
// Name first, since that is what gets it saved. The optional things are in the row under the sets.
function tryBody(e, w, a) {
  const key = `try-${date}`;
  return `<input class="tryname" data-try value="${esc(w.tried)}" maxlength="60" placeholder="What are you trying?" aria-label="Exercise name" autocomplete="off">
    ${me().pics?.[key] ? photoBox(key, { id: key }, w.tried || 'your exercise') : addPhotoChip(key)}${setLog(e, w, a)}
    ${setsDone(w) && !w.tried?.trim() ? '<p role="status">Give it a name to keep it.</p>' : ''}`;
}
const keptNote = id => kept === id ? `<p class="kept" role="status">${tick}<b>Saved for next gym day</b><button class="quiet" data-act="unkeep" data-id="${esc(id)}">Undo</button></p>` : '';
// Photos are shrunk before saving, because they sync along with the rest of your data.
async function addPhoto(id, file) {
  const person = who;
  try {
    const img = await createImageBitmap(file), k = Math.min(1, 640 / Math.max(img.width, img.height)), c = document.createElement('canvas');
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    (state.people[person].pics ||= {})[id] = c.toDataURL('image/jpeg', .75);
    save(); render();
  } catch (e) { say('That photo couldn’t be used. Try another one.'); }
}
function changeSets(id, by) {
  const w = workEntry(id), n = Math.min(10, Math.max(1, 1 + (w.extra || 0) + by));
  w.extra = n - 1;
  // Taking a set off also drops anything typed in it.
  if (by < 0) { w.sets.length = Math.min(w.sets.length, n); for (const k of ['kg', 'rp']) delete w[k]?.[n]; }
  openId = id; save();
}
// A photo says what the exercise is, so it is added up top with the name. The row under the sets is for doing it.
const addPhotoChip = key => `<div class="extras top"><label class="chip">+ Photo<input type="file" accept="image/*" data-pic="${esc(key)}"></label></div>`;
// The optional things sit together under the sets.
function extras(e, w, a) {
  const id = esc(e.id), away = !isHold(e.name) && usesWeight(e, a) && kgAway(e, w);
  // A kept exercise was set up on the try card, so from then on it only has its note. The Plan tab changes the rest.
  const sets = isTry(e) ? `${e.sets < 10 ? `<button class="chip" data-act="set-add" data-id="${id}">+ Set</button>` : ''}${e.sets > 1 ? `<button class="chip" data-act="set-remove" data-id="${id}">− Set</button>` : ''}` : '';
  return `<div class="extras">${sets}${away && !e.from ? `<button class="chip" data-act="kg" data-id="${id}">+ kg</button>` : ''}${memo(e.id)}</div>`;
}
// An activity is one line: how long it was, and a tick.
function activityCard(e, d, open) {
  const w = d.work[e.id] || {}, done = !!doneSets(e, d), id = esc(e.id), min = typed(w, 'rp', 0);
  return `<li class="sheetcard act ${open ? 'open' : ''}" data-card="${id}"><button class="cardhead" data-act="card" data-id="${id}" aria-expanded="${open}"><span><b>${esc(e.name || 'Activity')}</b>${open ? '' : `<small>${esc(done ? (min ? `${min} min` : 'Done') : target(e) || 'Tap to log it')}</small>`}</span>${ring(done ? 1 : 0, 1)}</button>
    ${open ? `<div class="cardbody">${e.free ? `<input class="tryname" data-actname="${id}" value="${esc(w.name || '')}" maxlength="40" placeholder="What did you do?" aria-label="Activity name" autocomplete="off">` : ''}${e.note ? `<p>${esc(e.note)}</p>` : ''}<table class="log zlog"><thead><tr><th>Minutes</th><th>Done</th></tr></thead><tbody><tr><td><input data-work="rp" data-id="${id}" data-i="0" inputmode="numeric" value="${esc(min)}" placeholder="${esc(e.reps || 'How long?')}" aria-label="Minutes"></td><td><button data-act="set" data-id="${id}" data-i="0" aria-pressed="${done}" aria-label="${esc(e.name || 'Activity')} done">${tick}</button></td></tr></tbody></table><div class="extras">${memo(e.id)}</div></div>` : ''}</li>`;
}
// Marks what a trainer changed after sending the plan, until it is done.
const changedNow = e => { const s = me().sent?.[weekOf(date)]; return !!s?.prev && !getDay(date).sessionDone && planDiff(s.prev, s.plan).some(c => c.id === e.id); };
function exerciseCard(e, d, open) {
  if (e.act) return activityCard(e, d, open);
  const w = d.work[e.id] || {}, a = about(e), n = Math.min(setsDone(w), e.sets), done = n >= e.sets, id = esc(e.id);
  const spec = isSimple(e.id) ? e.note.split('. ')[0] : done ? workLine(w) : target(e);
  return `<li class="sheetcard ${open ? 'open' : ''}" data-card="${id}"><button class="cardhead" data-act="card" data-id="${id}" aria-expanded="${open}"><span><b>${esc(isTry(e) ? (!open && w.tried) || 'Try something new' : e.name)}</b>${!open ? `<small>${esc(isTry(e) ? 'Optional' : spec)}</small>` : e.reps && !isCount(e.reps) ? `<small>${esc(e.reps)}</small>` : ''}</span>${!done && !open && changedNow(e) ? '<i class="tagx a-tag">Changed</i>' : ''}${isTry(e) ? '' : ring(n, e.sets)}</button>
    ${open ? isTry(e) ? `<div class="cardbody">${tryBody(e, w, a)}${extras(e, w, a)}</div>` : `<div class="cardbody">${keptNote(e.id)}${!e.from ? picture(a, e.name) : a.photo || me().pics?.[e.id] ? photoBox(e.id, a, e.name) : addPhotoChip(e.id)}${isSimple(e.id) ? `<p>${esc(e.note)}</p>` : adviceOf(e) ? `<p>${esc(adviceOf(e))}</p>` : ''}
    ${facts(a)}
    ${isSimple(e.id) ? `<button class="big" data-act="set" data-id="${id}" data-i="0" aria-pressed="${done}">${tick}${done ? 'Done' : 'Mark done'}</button>` : setLog(e, w, a) + extras(e, w, a)}</div>` : ''}</li>`;
}

const habitList = d => [+d.steps >= state.program.stepGoal, d.water, d.protein, !!(d.after || '').trim()];
const tile = (key, cls, title, text, on, icon) => `<li class="tile ${cls} ${on ? 'on' : ''}"><button data-act="habit" data-id="${key}" aria-pressed="${!!on}"><span class="ico">${on ? tick : arrow(icon)}</span><b>${title}</b><small>${on ? 'Done' : text}</small></button></li>`;
function habitCards(d) {
  const list = [...me().todos].sort((a, b) => a.done - b.done || (a.due || '9').localeCompare(b.due || '9'));
  return `<ul class="bento plain">
    <li class="tile wide peach"><label>Steps today<input class="huge" type="number" min="0" inputmode="numeric" placeholder="0" data-day="steps" value="${esc(d.steps)}"></label><div id="step-bar">${bar(d.steps / state.program.stepGoal || 0)}</div><p id="step-note">${stepNote(d.steps)}</p></li>
    ${tile('water', 'sky', 'Water', 'Stay hydrated', d.water, 'M12 3s6 7 6 11a6 6 0 01-12 0c0-4 6-11 6-11z')}
    ${tile('protein', 'lemon', 'Protein', 'Small, frequent meals', d.protein, 'M12 3c4 0 7 7 7 11a7 7 0 01-14 0c0-4 3-11 7-11z')}
    ${moodPicker(d)}
    <li class="tile wide lilac"><label><b>How I felt after</b><textarea data-day="after" rows="3" placeholder="Strong? Tired? Anything sore?">${esc(d.after)}</textarea></label></li>
    <li class="tile wide plainwhite"><label><b>How I felt the day after</b><textarea data-day="next" rows="2">${esc(d.next)}</textarea></label></li></ul>
  <h2 class="gap">To-dos</h2><ul class="todos plain">${list.map(t => { const late = !t.done && t.due && t.due < today(); return `<li class="${t.done ? 'done' : ''}"><button class="check" data-act="todo" data-id="${esc(t.id)}" aria-pressed="${t.done}" aria-label="${esc(t.text)}">${tick}</button><div><b>${esc(t.text)}</b>${t.due ? `<small class="${late ? 'late' : ''}">${late ? 'Overdue, ' : 'Due '}${short(t.due)}</small>` : ''}</div>
      <button class="quiet" data-act="todo-delete" data-id="${esc(t.id)}" aria-label="Delete ${esc(t.text)}">${arrow('M7 7l10 10M17 7L7 17')}</button></li>`; }).join('')}</ul>
    <section><h2>Add a to-do</h2><form id="todo-form"><label class="grow">What needs doing?<input name="text" required maxlength="200" value="${esc(draft.text)}"></label><label>Due (optional)<input type="date" name="due" value="${esc(draft.due)}"></label><button class="main">Add</button></form></section>`;
}

function dayCard(d, type, plan, list, count) {
  const next = list.find(e => doneSets(e, d) < e.sets), all = plan && workoutDone(date), parts = dayParts(date), kinds = [...new Set(parts.map(p => p.old ? 'Pilates' : p.type))], only = list.length === 1 && list[0].act && list[0];
  const title = !plan ? 'No plan yet' : `${kinds.map((k, i) => i ? k.toLowerCase() : k).join(' and ')} day`;
  const text = resultsOn(date) ? 'All done. Great work!' : !plan ? 'Add this week’s plan to get started.' : all ? (type === 'Rest' ? 'Rested and ready.' : 'All done. Great work!') : only ? [only.name || 'Log what you did', only.reps && `${only.reps} min`].filter(Boolean).join(', ') : list.length ? (count ? `${count} of ${list.length} done. Next: ${next.name.toLowerCase()}` : `${list.length} cards. Start with ${next.name.toLowerCase()}`) : type === 'Rest' ? `No workout today, just your ${state.program.stepGoal.toLocaleString()} steps` : 'Mark it done after your session.';
  return `<div class="drop c${weekday(date)}"></div><div class="daycard"><div><h2>${esc(title)}</h2><p>${esc(text)}</p></div>${face(all ? 5 : count ? 4 : 3)}</div>`;
}
function trainingPage() {
  const d = getDay(date), type = typeFor(date), plan = me().plans[weekOf(date)], list = listFor(date), kinds = dayParts(date).map(p => p.type);
  // “Try something new” is optional, so it isn’t counted and doesn’t open by itself.
  const must = list.filter(e => !isTry(e));
  const count = must.filter(e => doneSets(e, d) >= e.sets).length, habits = habitList(d), open = current(must, d);
  const tabs = [['workout', plan && kinds.length < 2 ? kinds[0] || type : 'Workout', must.length ? `${count}/${must.length}` : ''], ['habits', 'Daily habits', `${habits.filter(Boolean).length}/${habits.length}`]];
  let work;
  if (!plan) work = `<section><p>There’s no plan for week ${weekOf(date)} yet.</p><button class="main" data-act="go-plan">Add the week ${weekOf(date)} plan</button></section>`;
  else if (resultsOn(date)) { const cards = resultCards(date), up = current(cards, d); work = `<ol class="stack plain">${cards.map(e => resultCard(e, e.id === up)).join('')}</ol>`; }
  else if (list.length) work = `<ol class="stack plain">${list.map(e => exerciseCard(e, d, e.id === open)).join('')}</ol>`;
  else work = `<button class="big solo" data-act="habit" data-id="sessionDone" aria-pressed="${!!d.sessionDone}">${tick}${d.sessionDone ? 'Done' : type === 'Rest' ? 'Mark rest day done' : `Mark ${esc(type.toLowerCase())} done`}</button>`;
  return `<div class="hero day">${weekStrip()}${dayCard(d, type, plan, must, count)}</div>
  <div class="sheet">${arrivedCards()}<div class="subtabs" role="group" aria-label="Show">${tabs.map(([k, l, n]) => `<button data-act="sub" data-id="${k}" aria-pressed="${sub === k}">${esc(l)}${n ? ` <small>${n}</small>` : ''}</button>`).join('')}</div>
  ${sub === 'habits' ? habitCards(d) : `${work}${plan && !resultsOn(date) ? `<label class="swap">Doing something else today?<select data-day="type">${[...new Set([planAt(date).schedule[weekday(date)], ...TYPES, type])].map(t => `<option ${t === type ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>` : ''}`}
  ${date !== today() && today() === clampDate(today()) ? `<button class="main back" data-act="day" data-date="${today()}">Go to today</button>` : ''}</div>`;
}
const stepNote = n => !n ? '' : +n >= state.program.stepGoal ? '✓ Goal reached' : `${(state.program.stepGoal - n).toLocaleString()} to go`;

const planRows = list => `<ul class="planrows plain">${list.map(e => `<li><span class="thumb">${picture(about(e), e.name)}</span><div><b>${esc(e.name)}</b><small>${esc(isTry(e) ? 'Your choice' : target(e))}</small>${adviceOf(e) ? `<small>${esc(adviceOf(e))}</small>` : ''}</div></li>`).join('')}</ul>`;
function planPage() {
  const plan = me().plans[week], draft = draftFor(null, week), by = me().sent?.[week]?.by;
  const choose = `<div class="dayhead"><label>Week<select id="week">${Array.from({ length: state.program.weeks }, (_, i) => i + 1).map(n =>
    `<option value="${n}" ${n === week ? 'selected' : ''}>Week ${n}${me().plans[n] ? '' : draftFor(null, n) ? ' (draft)' : ' (no plan yet)'}</option>`).join('')}</select></label></div><p class="muted">${weekDates(week)}${by && plan ? `. From ${esc(by)}` : ''}</p>`;
  const start = draft ? `<section class="s-w"><h2>Week ${week} draft</h2>${daySquares(draft.plan, week)}${draftButtons(null, week)}</section>` : `<section class="s-w"><h2>No plan for week ${week} yet</h2>${startButtons(null, week)}</section>`;
  return page('Your plan', choose, plan ? planSheet(plan, week) : start) + popup();
}
const planView = plan => `<ol class="sched plain">${DAYS.map((n, i) => `<li class="t-${esc(plan.schedule[i].toLowerCase())}"><small>${n}</small><b>${esc(partsOf(plan, i).map(p => p.old ? 'Pilates' : p.type).join(' + '))}</b></li>`).join('')}</ol>
    <section><h2>Gym workout</h2>${plan.warmup ? `<p><b>Warm up:</b> ${esc(plan.warmup)}</p>` : ''}${planRows(plan.gym)}${plan.cooldown ? `<p><b>Cool down:</b> ${esc(plan.cooldown)}</p>` : ''}</section>
    <section><h2>Home workout</h2>${planRows(plan.home)}</section>
    ${plan.notes.length ? `<section class="lilac"><h2>Trainer’s notes</h2><ul>${plan.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul></section>` : ''}`;

const hasEntry = d => moodOf(d) || d.steps || d.water || d.protein || d.sessionDone || d.after || d.next || Object.keys(d.memos || {}).length
  || Object.values(d.work).some(touched);
const dayEntries = () => Object.keys(me().days).filter(s => hasEntry(me().days[s])).sort().reverse();
const hasRight = w => [w.kgR, w.rpR].some(o => Object.values(o || {}).some(Boolean));
const setLine = (w, i, side) => { if (!side && hasRight(w)) return `L ${setLine(w, i, 'left') || '–'} / R ${setLine(w, i, 'right') || '–'}`; const kg = typed(w, side === 'right' ? 'kgR' : 'kg', i), rp = typed(w, side === 'right' ? 'rpR' : 'rp', i), ang = typed(w, 'ang', i); return [kg && `${kg} kg`, ang && `${ang}°`, rp ? `${rp} ${unitOf(w)}` : (w.planReps && !isCount(w.planReps) ? w.planReps.toLowerCase() : '')].filter(Boolean).join(' × '); };
function workLine(w) {
  const on = (w.sets || []).map((x, i) => x ? i : -1).filter(i => i >= 0), lines = on.map(i => setLine(w, i));
  const count = `${on.length} ${on.length === 1 ? 'set' : 'sets'}`;
  if (!lines.some(Boolean)) return count;
  return `${count}: ${lines.every(x => x === lines[0]) ? lines[0] : lines.map(x => x || 'done').join(', ')}`;
}
// The notes written on exercises that day, with the exercise each belongs to.
function notesOn(s) {
  const d = getDay(s), known = [...listFor(s), ...Object.values(me().plans).flatMap(p => versions(p)).flatMap(p => [...p.gym, ...p.home]), { id: 'warmup', name: 'Warm up' }, { id: 'cooldown', name: 'Cool down' }];
  return Object.entries(d.memos || {}).map(([id, text]) => [known.find(e => e.id === id)?.name || d.work[id]?.name || 'Exercise', text]);
}
function dayLines(s) {
  const d = me().days[s], results = resultsOn(s);
  const order = listFor(s, typeFor(s)).map(e => e.id), at = k => order.indexOf(k) < 0 ? 99 : order.indexOf(k);
  return { d, work: results ? results.rows.map(r => { const { best, note } = limitOf(r); return `${r[0]}, limit: ${best}${note ? ` (${note})` : ''}`; }) : Object.entries(d.work).filter(([, w]) => touched(w)).sort((a, b) => at(a[0]) - at(b[0])).map(([k, w]) => isSimple(k) ? `${w.name}: done` : k.startsWith('act-') ? `${w.name || 'Activity'}, ${typed(w, 'rp', 0) ? `${typed(w, 'rp', 0)} min` : 'done'}` : `${w.name}, ${workLine(w)}`),
    facts: [d.steps && `${(+d.steps).toLocaleString()} steps`, d.water && 'Hydrated', d.protein && 'Enough protein'].filter(Boolean) };
}
function weekFacts(n) {
  const days = dayEntries().filter(s => weekOf(s) === n), get = k => days.map(s => me().days[s][k]).filter(x => x !== '').map(Number);
  const steps = get('steps'), trained = days.filter(s => typeFor(s) !== 'Rest' && workoutDone(s)).length;
  const part = days.filter(s => !workoutDone(s) && Object.values(me().days[s].work).some(setsDone)).length;
  return [`${trained} ${trained === 1 ? 'workout' : 'workouts'} completed`, part && `${part} partly done`, steps.length && `${Math.round(steps.reduce((a, b) => a + b) / steps.length).toLocaleString()} steps a day on average`].filter(Boolean);
}
function weekText(n) {
  return [`${me().name}: training week ${n}`, weekFacts(n).join(' · '), ...dayEntries().filter(s => weekOf(s) === n).reverse().map(s => {
    const { d, work, facts } = dayLines(s);
    return [`\n${pretty(s)}: ${dayText2(s) || 'No plan'}${workoutDone(s) ? ' (completed)' : ''}`, ...work.map(x => `- ${x}`), ...notesOn(s).map(([name, text]) => `Note on ${name}: ${text}`), moodOf(d) && `Felt ${d.mood}`, facts.join(' · '), d.after && `After: ${d.after}`, d.next && `Day after: ${d.next}`].filter(Boolean).join('\n');
  })].join('\n');
}
// One row per planned exercise, plus anything logged that is no longer in the plan. Opening a row shows each set.
function checklist(s) {
  if (resultsOn(s)) return resultList(resultsOn(s));
  const d = me().days[s], list = listFor(s, typeFor(s));
  const gone = Object.entries(d.work).filter(([k, w]) => touched(w) && !list.some(e => e.id === k)).map(([id, w]) => ({ id, name: w.name, note: '', weight: w.planWeight, reps: w.planReps, sets: w.sets.length || 1, ...(id.startsWith('act-') && { act: true, name: w.name || 'Activity', unit: 'min' }) }));
  if (!Object.values(d.work).some(touched)) return '';
  return `<div class="rows">${[...list, ...gone].map(e => {
    const w = d.work[e.id] || {}, a = about(e), n = Math.max(e.sets, w.sets?.length || 0), key = `${s} ${e.id}`, hold = isHold(e.name), kg = !hold && !e.act && usesWeight(e, a);
    const goal = { name: e.name, unit: w.unit || e.unit, sets: e.sets, weight: w.planWeight ?? e.weight, reps: w.planReps ?? e.reps, per: w.planPer };
    return `<details data-key="${esc(key)}" ${openRows.has(key) ? 'open' : ''}><summary>${e.act ? '' : `<span class="thumb">${picture(a, e.name || '')}</span>`}<span class="nm"><b>${esc(w.tried || w.name || e.name || 'Activity')}</b><small>${esc(isSimple(e.id) ? e.note.split('. ')[0] : e.act ? goal.reps && `${goal.reps} min` : [kgText(goal), repsText(goal)].filter(Boolean).join(' × '))}</small></span>
      <span class="dots" role="img" aria-label="${setsDone(w)} of ${n} done">${Array.from({ length: n }, (_, i) => `<i class="${w.sets?.[i] ? 'on' : ''}">${w.sets?.[i] ? tick : n > 1 ? i + 1 : ''}</i>`).join('')}</span></summary>
      <div class="more">${facts(a)}${isSimple(e.id) ? `<p>${esc(e.note)}</p>` : `<table class="log read"><thead><tr><th>Set</th>${kg ? '<th>kg</th>' : hold ? '<th>Angle °</th>' : ''}<th>${HEADS[unitOf({ name: e.name, unit: w.unit || e.unit })]}</th><th>Done</th></tr></thead><tbody>${Array.from({ length: n }, (_, i) => (hasRight(w) ? sidesOf(e.name) : [['kg', 'rp', '']]).map(([k, r, side]) =>
        `<tr><td>${i + 1}${side && ` ${side[0].toUpperCase()}`}</td>${kg || hold ? `<td>${esc(typed(w, hold ? 'ang' : k, i) || '–')}</td>` : ''}<td>${esc(typed(w, r, i) || (w.sets?.[i] && w.planReps && !isCount(w.planReps) ? w.planReps : '–'))}</td><td>${w.sets?.[i] ? tick + '<span class="sr">Yes</span>' : 'No'}</td></tr>`).join('')).join('')}</tbody></table>`}</div></details>`; }).join('')}</div>`;
}
// The 12 weeks you are in at a glance: a column per week, a square per day.
function programMap() {
  const { start, weeks: all } = state.program, now = today(), from = all > 12 ? Math.floor((weekOf(clampDate(now)) - 1) / 12) * 12 : 0, weeks = Math.min(all - from, 12);
  const cells = Array.from({ length: weeks * 7 }, (_, i) => {
    const s = addDays(start, from * 7 + i), d = me().days[s], c = workoutDone(s) ? 'full' : d && Object.values(d.work).some(touched) ? 'part' : '';
    return `<rect class="${c} ${s === now ? 'now' : ''}" x="${Math.floor(i / 7) * 10 + 1}" y="${i % 7 * 10 + 1}" width="8" height="8" rx="2.6"/>`;
  }).join('');
  return `<svg class="map" viewBox="0 0 ${weeks * 10} 70" role="img" aria-label="${all > 12 ? `Weeks ${from + 1} to ${from + weeks}` : `${weeks}-week program`}, one column per week">${cells}</svg><p class="key">${all > 12 ? `<span>Weeks ${from + 1} to ${from + weeks}</span> ` : ''}<i class="full"></i>Done <i class="part"></i>Partly done <i class="now"></i>Today</p>`;
}
function historyPage(shared) {
  const weeks = [...new Set(dayEntries().map(weekOf))], days = dayEntries(), avg = days.map(s => +me().days[s].steps).filter(Boolean);
  const done = days.filter(s => typeFor(s) !== 'Rest' && workoutDone(s)).length;
  const can = k => !shared || shared.scopes.includes(k);
  const stats = `<div class="stats"><div class="lime"><b>${can('workouts') ? done : '–'}</b><small>${done === 1 ? 'workout' : 'workouts'} done</small></div><div class="lilac"><b>${avg.length ? Math.round(avg.reduce((x, y) => x + y) / avg.length).toLocaleString() : '–'}</b><small>steps a day</small></div></div>`;
  const now = weekOf(clampDate(today()));
  return page(`${esc(me().name)}’s history`, switcher() + stats + (can('workouts') ? programMap() : ''), `${shared ? `<p class="muted note">${esc(me().name)} shares: ${esc(scopeNames(shared.scopes))}. You can look but not change anything.</p>` : ''}${weeks.map(n => `<section><div class="dayhead"><h2>Week ${n}</h2>${shared ? '' : `<button class="main" data-act="share" data-id="${n}">Send summary</button>`}</div>
    <p>${esc(weekFacts(n).slice(can('workouts') ? 0 : 1).join(' · '))}</p>${days.filter(s => weekOf(s) === n).map(s => { const { d, facts } = dayLines(s);
      return `<article><div class="dayhead"><h3>${pretty(s)}</h3>${shared ? '' : `<button class="second" data-act="open" data-date="${s}">Edit day</button>`}</div>
      ${can('workouts') ? `<p><b>${esc(dayText2(s) || 'No plan')}</b>${workoutDone(s) ? ' ✓ Completed' : ''}</p>` : ''}${checklist(s)}${notesOn(s).map(([name, text]) => `<p class="diary"><b>${esc(name)}:</b> ${esc(text)}</p>`).join('')}
      ${moodOf(d) ? `<p class="felt">${face(moodOf(d)[2])} Felt ${d.mood}</p>` : ''}${facts.length ? `<p class="muted">${esc(facts.join(' · '))}</p>` : ''}${d.after ? `<p class="diary"><b>After:</b> ${esc(d.after)}</p>` : ''}${d.next ? `<p class="diary"><b>Day after:</b> ${esc(d.next)}</p>` : ''}</article>`; }).join('')}</section>`).join('')
      || '<section><h2>Nothing logged yet</h2><p>' + (shared ? 'Check back after their next workout.' : 'Finish a card on the Training page and it will show up here.') + '</p></section>'}
    ${shared && me().plans[now] ? `<h2 class="gap">Plan for week ${now}</h2>${planView(me().plans[now])}` : ''}
    ${me().assessments.map(a => `<section><h2>Assessment</h2><p class="muted">${esc(a.title)}</p>${resultList(a)}</section>`).join('')}`);
}
function accountPage() {
  const people = Object.entries(state.people), row = (icon, name, note) => `<span class="ico2">${arrow(icon)}</span><span><b>${name}</b>${note ? `<small>${note}</small>` : ''}</span>${arrow('M9 6l6 6-6 6')}`;
  return `<div class="hero"><div class="profile">${buddy(5, 'hue0', 'big-b')}<div><h1>${esc(me().name)}</h1><p>Your account</p></div></div></div><div class="sheet">
    ${people.length > 1 ? `<h2 class="gap">On this phone</h2><ul class="people plain">${people.map(([k, p]) => `<li><button data-act="person" data-id="${esc(k)}" aria-pressed="${k === who}"><span class="avatar">${esc(p.name[0])}</span><span><b>${esc(p.name)}</b><small>${k === who ? 'Showing now' : 'Tap to switch'}</small></span>${k === who ? tick : arrow('M9 6l6 6-6 6')}</button></li>`).join('')}</ul>
    <div class="actions">${people.filter(([k]) => k !== who).map(([k, p]) => `<button class="second" data-act="person-delete" data-id="${esc(k)}">Remove ${esc(p.name)}</button>`).join('')}</div>` : ''}
    <div class="group"><button class="row" data-act="you">${row('M12 12a4 4 0 100-8 4 4 0 000 8zM5 20c0-4 3-6 7-6s7 2 7 6', 'About you', 'Only your trainer sees this')}</button><button class="row" data-act="tab" data-tab="circle">${row('M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM3 20c0-3.5 3-5 6-5s6 1.5 6 5M16 4.5a3.2 3.2 0 010 6.2M18 15.2c2 .7 3 2.2 3 4.8', 'My circle', 'Who can see your training')}</button>
      <details class="install"><summary class="row">${row('M8 3h8v18H8zM11 18h2', 'Install on this phone', '')}</summary><div id="install">${installBox()}</div></details>
      <details><summary class="row">${row('M12 4v11M7 11l5 5 5-5M5 20h14', 'Backup', 'Download or restore your data')}</summary><div class="actions"><button class="second" data-act="export">Download backup</button><label class="file">Restore backup<input type="file" id="import" accept=".json,application/json"></label></div></details>
      <button class="row" data-act="sign-out">${row('M14 4H6v16h8M11 12h9M17 8l4 4-4 4', 'Sign out', 'Your data stays safe in your account')}</button></div></div>`;
}

function render() {
  stale = false;
  const ready = !!(session() && state);
  document.querySelector('nav').hidden = !ready;
  const chip = document.getElementById('who'); chip.hidden = !ready; if (ready) chip.innerHTML = `${buddy(5, 'hue0', 'chip-b')}${esc(me().name)}`;
  if (!ready) { document.getElementById('app').innerHTML = session() ? page('Loading your plan…', '', '') : loginPage(); return; }
  // Anything tried and no longer open becomes its own exercise, also after the app was closed on it.
  for (const day of Object.keys(me().days)) if (!(day === date && openId === 'free-choice') && keepTried(day)) save();
  drawn = { date, who, plan: planAt(date) && clone(planAt(date)), list: clone(listFor(date)) };
  if (tv && !client()) closeTrainer();
  const own = tab === 'training' || tab === 'plan', scroller = document.querySelector('.zsc'), at = scroller?.scrollTop, kind = document.body.dataset.pop;
  const full = picking?.found ? pickPage : ed ? editorPage : tab === 'circle' && tv ? trainerPage : tab === 'account' && aboutYou ? aboutYouPage : own && arrived && me().sent?.[arrived] && me().plans[arrived] ? arrivedPage : null;
  document.body.classList.toggle('tr', !!full || tab === 'plan'); document.body.classList.toggle('slimmed', !!full); document.body.classList.toggle('sending', !!(picking?.found || ed || (tab === 'account' && aboutYou)));
  document.querySelectorAll('nav button').forEach(b => b.setAttribute('aria-current', b.dataset.tab === tab ? 'page' : 'false'));
  document.getElementById('app').innerHTML = full ? full() : { training: trainingPage, plan: planPage, history: () => sharer() ? sharedPage(sharer()) : historyPage(), circle: circlePage, account: accountPage }[tab]();
  // A pop-up keeps its place while you change things in it.
  const box = document.querySelector('.popup'), now = box ? `${pop.k} ${pop.tab || ''}` : ''; document.body.classList.toggle('popped', !!box); document.body.dataset.pop = now;
  // While it is open, nothing behind it can be reached.
  document.querySelectorAll('body > header, body > nav').forEach(x => { x.inert = !!box; }); if (box) for (const x of box.parentElement.children) x.inert = x !== box && !x.matches('.dim');
  if (box && now === kind) { const z = box.querySelector('.zsc'); if (z && at) z.scrollTop = at; } else if (box) box.focus({ preventScroll: true });
}
// The exercise behind a card on screen. A new plan may have dropped it since the page was drawn; then today keeps the plan it was drawn with.
let drawn = { list: [] };
function cardFor(id) {
  const find = () => listFor(date).find(x => x.id === id); let e = find();
  if (!e && drawn.date === date && drawn.who === who && drawn.list.some(x => x.id === id) && keepPlan(me(), date, drawn.plan)) e = find();
  return e || drawn.list.find(x => x.id === id);
}
function workEntry(id) {
  const e = cardFor(id);
  // Keep the planned values with the entry, so later plan edits don't rewrite history.
  return editDay(date).work[id] ||= { name: e.name, planWeight: e.weight, planReps: e.reps, ...(e.per && { planPer: clone(e.per) }), sets: [], kg: {}, rp: {}, ...(e.act && { unit: 'min' }), ...(e.from && e.unit && { unit: e.unit }) };
}

// A set ticks itself once its reps or time is typed, and unticks if that is cleared. Weighted sets also need a weight,
// and wall sits an angle; a suggested one counts and is saved with the set.
let autoTicked = { key: '', at: 0 };
function autoTick(el) {
  const { id, work } = el.dataset, i = +el.dataset.i, e = cardFor(id);
  if (!e) return;
  const also = e.act ? '' : isHold(e.name) ? 'ang' : usesWeight(e, about(e)) && !kgAway(e, getDay(date).work[id]) ? 'kg' : '';
  // A one-leg-at-a-time set needs both legs before it ticks.
  const w = workEntry(id), sides = sidesOf(e.name).map(([k, r]) => ({ key: also === 'kg' ? k : also, reps: r }));
  const values = sides.map(x => x.key && (typed(w, x.key, i) || suggest(e, w, x.key, i)));
  const on = sides.every((x, n) => (values[n] || !x.key) && typed(w, x.reps, i));
  if (on === !!w.sets[i] || (!on && !work.startsWith('rp'))) return;
  for (let n = 0; n < i; n++) w.sets[n] ??= false;
  w.sets[i] = on;
  if (on) { sides.forEach((x, n) => { if (x.key) (w[x.key] ||= {})[i] = values[n]; }); autoTicked = { key: `${date} ${id} ${i}`, at: Date.now() }; }
  if (setsDone(w) < e.sets) openId = id; else openId = undefined;
  if (isTry(e)) openId = id;
  save();
  // Update in place so the next field keeps its focus; the page redraws once typing is finished.
  const card = el.closest('[data-card]');
  if (on && also) sides.forEach((x, n) => { card.querySelector(`[data-work="${x.key}"][data-i="${i}"]`).value = values[n]; });
  card.querySelector(`[data-act="set"][data-i="${i}"]`).setAttribute('aria-pressed', on);
  if (!isTry(e)) card.querySelector('.ring').outerHTML = ring(Math.min(setsDone(w), e.sets), e.sets);
  stale = true;
}

const actions = {
  ...shareActions, ...editorActions, ...trainerActions,
  tab: b => { if (openId === 'free-choice') openId = undefined; tab = b.dataset.tab; viewing = null; closeCircle(); closeTrainer(); if (ed) closeEdit(); if (tab === 'history' || tab === 'circle') loadShares(); if (tab === 'plan') { week = weekOf(date); markOpened(week); } },
  day: b => { date = b.dataset.date; openId = undefined; },
  move: b => { openId = undefined; date = clampDate(addDays(date, +b.dataset.n)); },
  open: b => { openId = undefined; date = b.dataset.date; tab = 'training'; sub = 'workout'; },
  'go-plan': () => { week = weekOf(date); tab = 'plan'; markOpened(week); },
  set: b => { if (autoTicked.key === `${date} ${b.dataset.id} ${b.dataset.i}` && Date.now() - autoTicked.at < 1000) return; // the same tap that finished typing
    const act = getDay(date); if (act.sessionDone && b.dataset.id.startsWith('act-') && !setsDone(act.work[b.dataset.id])) { act.sessionDone = false; openId = b.dataset.id; save(); return; } // ticked by an older version
    const w = workEntry(b.dataset.id); const i = +b.dataset.i, on = !w.sets[i], before = setsDone(w);
    for (let n = 0; n < i; n++) w.sets[n] ??= false; // no gaps, so it saves cleanly
    w.sets[i] = on;
    // Ticking an untouched set records the numbers it was showing.
    const e = cardFor(b.dataset.id);
    if (on && !isSimple(e.id)) { for (const [k, r] of sidesOf(e.name)) { if (!e.act) (w[k] ||= {})[i] ||= suggest(e, w, k, i); (w[r] ||= {})[i] ||= e.per ? suggest(e, w, r, i) : expected(w, r, i, planned(e, 'rp')); } if (isHold(e.name)) (w.ang ||= {})[i] ||= expected(w, 'ang', i, planned(e, 'ang')); }
    // Finishing the last set moves on to the next card; anything else keeps this one open.
    openId = setsDone(w) >= e.sets && before < e.sets ? undefined : e.id; if (isTry(e)) openId = e.id; save(); },
  card: b => { openId = b.closest('.sheetcard').classList.contains('open') ? '' : b.dataset.id; },
  'set-add': b => changeSets(b.dataset.id, 1),
  'set-remove': b => changeSets(b.dataset.id, -1),
  kg: b => { showKg.add(b.dataset.id); openId = b.dataset.id; },
  unkeep: b => { unkeep(b.dataset.id); save(); },
  memo: b => { memoOpen = b.dataset.id; },
  mood: b => { const d = editDay(date); d.mood = d.mood === b.dataset.id ? '' : b.dataset.id; save(); }, // tap again to clear
  sub: b => { sub = b.dataset.id; },
  habit: b => { const d = editDay(date); d[b.dataset.id] = !d[b.dataset.id]; save(); },
  person: b => { who = b.dataset.id; localStorage.setItem('training-person', who); openId = undefined; draft = {}; },
  'person-delete': b => { const p = state.people[b.dataset.id]; if (!confirm(`Remove ${p.name}, including their whole history? This can’t be undone.`)) return; delete state.people[b.dataset.id]; save(); },
  share: async b => {
    const text = weekText(+b.dataset.id);
    try {
      if (navigator.share) await navigator.share({ title: `${me().name}: training week ${b.dataset.id}`, text });
      else { await navigator.clipboard.writeText(text); say('Week summary copied. Paste it into a message to your trainer.'); }
    } catch (e) { if (e.name !== 'AbortError') say('Sharing didn’t work on this device.'); }
  },
  todo: b => { const t = me().todos.find(x => x.id === b.dataset.id); t.done = !t.done; save(); },
  'todo-delete': b => { const t = me().todos.find(x => x.id === b.dataset.id); if (!confirm(`Delete “${t.text}”?`)) return; me().todos = me().todos.filter(x => x !== t); save(); },
  retry: () => { sync(); },
  install: async () => { const p = installPrompt; installPrompt = null; if (p) { p.prompt(); await p.userChoice; } showInstall(); },
  google: () => { say(''); googleSignIn().catch(() => say('Couldn’t open Google. Check your internet and try again.')); },
  'sign-out': () => { signOut(); },
  export: () => {
    const a = document.createElement('a'), url = URL.createObjectURL(new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' }));
    a.href = url; a.download = `training-backup-${today()}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
};

// Pages are redrawn from scratch, so motion is added only to what just changed.
function animate(act, b, was, face0) {
  const app = document.getElementById('app');
  if (['tab', 'person', 'sub', 'day', 'move', 'open'].includes(act)) app.querySelector(act === 'sub' ? '.stack, .bento, .solo' : '.sheet')?.classList.add('rise');
  if (['day', 'move', 'tab', 'open'].includes(act)) app.querySelector('.daycard')?.classList.add('swing');
  if (['set', 'habit', 'todo', 'mood'].includes(act)) [...app.querySelectorAll(`[data-act="${act}"][aria-pressed=true]`)].find(x => x.dataset.id === b.dataset.id && x.dataset.i === b.dataset.i)?.classList.add('pop');
  const f = app.querySelector('.daycard .face'); if (f && face0 && act === 'set' && f.getAttribute('class') !== face0) f.classList.add('pop');
  const card = app.querySelector('.sheetcard.open');
  if (card && card.dataset.card !== was && (act === 'card' || act === 'set')) {
    card.classList.add('unfold');
    card.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }
}
// Focus goes to the same button after a redraw, and back to whatever opened a pop-up once it closes.
let opener = null;
const focusOn = k => [...document.querySelectorAll(`[data-act="${k.act}"]`)].find(x => x.dataset.id === k.id && x.dataset.i === k.i && x.dataset.date === k.date && x.dataset.tab === k.tab && !x.closest('[hidden], [inert]'))?.focus({ preventScroll: true });
const focusBack = () => { if (opener) focusOn({ ...opener }); opener = null; };
document.addEventListener('click', ev => {
  const b = ev.target.closest('[data-act]'); if (!b) return;
  say('');
  const { act, id, i, date: dt, tab: tb } = b.dataset;
  const was = document.querySelector('.sheetcard.open')?.dataset.card, face0 = document.querySelector('.daycard .face')?.getAttribute('class');
  const closed = !pop; actions[act](b); render(); animate(act, b, was, face0); if (closed && pop) opener = b.dataset;
  if (act === 'memo') { const t = document.querySelector('textarea.memo'); t.focus(); t.setSelectionRange(t.value.length, t.value.length); }
  // Rendering replaces the buttons, so put keyboard focus back where it was.
  if (!closed && !pop) focusBack(); else focusOn(b.dataset);
  const box = document.querySelector('.popup'); if (box && !box.contains(document.activeElement)) box.focus({ preventScroll: true });
  if (['tab', 'person', 'open', 'go-plan', 'view', 'open-shared', 'circle-home', 'circle-person', 'invite', 'choose', 'choose-done', 'join-no', 'share-back', 'remove-person'].includes(act) || toTop) { toTop = false; scrollTo(0, 0); }
});

document.addEventListener('input', ev => {
  const el = ev.target, { work, day, id, i, memo, actname } = el.dataset;
  if (el.closest('#todo-form')) draft[el.name] = el.value;
  else if (el.dataset.pic) return;
  else if ('try' in el.dataset) { const w = workEntry('free-choice'); w.tried = el.value; w.name = el.value.trim() || w.name; save(); }
  else if (actname) { const w = workEntry(actname); w.name = el.value.trim(); save(); }
  else if (memo) {
    const all = editDay(date).memos ||= {};
    if (el.value.trim()) all[memo] = el.value.trim(); else delete all[memo];
    save();
  }
  else if (work) {
    const w = workEntry(id), e = cardFor(id);
    (w[work] ||= {})[i] = el.value.trim(); save();
    for (const x of document.querySelectorAll(`[data-work="${work}"]`)) if (x.dataset.id === id && +x.dataset.i > +i) {
      x.placeholder = suggest(e, w, work, +x.dataset.i) || hintFor(e, work);
    }
  }
  else if (day) {
    const n = el.type === 'number' && el.value !== '' ? String(Math.min(200000, Math.max(0, Math.round(+el.value)))) : el.value;
    editDay(date)[day] = el.type === 'checkbox' ? el.checked : n; save();
    if (day === 'steps') { document.getElementById('step-note').textContent = stepNote(n); document.getElementById('step-bar').innerHTML = bar(n / state.program.stepGoal); }
    if (day === 'type') { openId = undefined; render(); }
  }
});

document.addEventListener('change', async ev => {
  if (ev.target.dataset.work) autoTick(ev.target);
  const counted = ev.target.dataset.unit;
  if (counted) {
    const w = workEntry(counted); w.unit = ev.target.value;
    // A planned number in the old unit would mislead, so it goes.
    for (const plan of Object.values(me().plans).flatMap(p => versions(p))) for (const e of plan.gym) if (e.id === counted && e.from) { e.unit = w.unit; e.reps = w.planReps = ''; }
    openId = counted; save(); render();
  }
  const forId = ev.target.dataset.pic;
  if (forId && ev.target.files[0]) addPhoto(forId, ev.target.files[0]);
  if (ev.target.id === 'week') { week = +ev.target.value; markOpened(week); render(); }
  if (ev.target.id === 'import' && ev.target.files[0]) {
    let s; try { s = JSON.parse(await ev.target.files[0].text()); } catch (e) { /* reported below */ }
    if (isObj(s) && (s.version === 1 || s.version === 2)) { // an older, one-person backup: restore it for whoever is showing
      const old = s; s = clone(state); s.people[who] = { ...s.people[who], plans: old.plans, days: old.days, todos: old.todos };
    }
    if (!valid(s)) say('That file isn’t a training backup, so nothing was changed.');
    else if (confirm('Replace everything in the app with this backup?')) { state = s; if (!me()) who = Object.keys(s.people)[0]; date = clampDate(date); say('Backup restored.'); save(); }
    render();
  }
});
document.addEventListener('submit', async ev => {
  if (ev.target.id === 'login') {
    ev.preventDefault();
    const f = new FormData(ev.target), b = ev.target.querySelector('button'); b.disabled = true; say('');
    try { await signIn(f.get('email').trim(), f.get('password')); start(); }
    catch (e) { say(e instanceof TypeError ? 'Couldn’t connect. Check your internet and try again.' : e.message); b.disabled = false; }
    return;
  }
  if (ev.target.id !== 'todo-form') return;
  ev.preventDefault();
  const f = new FormData(ev.target), text = f.get('text').trim(); if (!text) return;
  me().todos.push({ id: newId(), text, due: f.get('due'), done: false }); draft = {}; save(); render();
  document.querySelector('#todo-form input').focus({ preventScroll: true });
});
// Closing the note swaps just that box, so a tap on something else still lands.
document.addEventListener('focusout', ev => { const id = ev.target.dataset?.memo; if (id && ev.target.isConnected) { memoOpen = ''; ev.target.outerHTML = memo(id); } });
document.addEventListener('toggle', ev => { const k = ev.target.dataset?.key; if (k) openRows[ev.target.open ? 'add' : 'delete'](k); }, true);
document.addEventListener('focusout', () => setTimeout(() => { if (stale && !ed && !pop && !aboutYou && !document.activeElement?.matches('main input, main textarea, main select')) render(); }));
async function signOut() {
  if (!same(state, base) && !await sync() && !confirm('Some changes haven’t synced and will be lost. Sign out anyway?')) return;
  if (Object.keys(allDrafts()).some(k => k.startsWith('me-')) && !confirm('You have a plan draft that isn’t saved yet. Sign out and lose it?')) return;
  const s = session();
  clearTimeout(timer); localStorage.removeItem(SESSION); localStorage.removeItem(CACHED); localStorage.removeItem(DRAFTS); ed = null; closeTrainer();
  state = base = pending = null; rev = 0; tab = 'training'; draft = {}; forgetShares(); status(''); render();
  if (s) auth('logout?scope=local', {}, s.access).catch(() => {});
}
function start() {
  const c = readJson(CACHED), s = session();
  state = base = pending = null; rev = 0; forgetShares(); opening = true;
  if (s && c && c.user === s.user && valid(c.state)) { base = c.base; rev = c.rev; pending = c.pending || null; useState(c.state); } else render();
  if (s) sync().then(() => { loadShares(); checkInvite(); });
}
async function openApp() {
  let problem = ''; keepInvite();
  try { await finishGoogle(); } catch (e) { problem = e instanceof TypeError ? 'Couldn’t connect. Check your internet and try again.' : e.message; }
  start(); if (problem) say(problem);
}
addEventListener('online', () => { if (session()) sync(); });
// Left open overnight: if the day being shown was today, move on to the new one.
let seenDay = today();
function newDay() {
  const now = today();
  if (now === seenDay || !state || ed || pop) return;
  if (date === clampDate(seenDay)) { date = clampDate(now); week = weekOf(date); openId = undefined; }
  seenDay = now; if (extend()) save(); render();
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') newDay(); });
document.addEventListener('visibilitychange', () => { if (session() && (document.visibilityState === 'visible' || (state && !same(state, base)))) sync(); if (document.visibilityState === 'visible') loadShares(); });
// A second tab on this device: take in its changes before they are overwritten here.
addEventListener('storage', ev => {
  if (ev.key === SESSION && !ev.newValue) { state = base = null; rev = 0; forgetShares(); clearTimeout(timer); render(); }
  else if (ev.key === SESSION && !state) start();
  else if (ev.key === CACHED && state) {
    const c = readJson(CACHED);
    if (c && c.user === session()?.user && valid(c.state)) {
      base = c.base; rev = c.rev; pending = c.pending || null;
      if (!same(c.state, state)) useState(c.state);
    }
    sync();
  }
});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
openApp();
