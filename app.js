'use strict';
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const TYPES = ['Gym', 'Home', 'Pilates', 'Rest'];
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

const valid = s => isObj(s) && s.version === 2 && isObj(s.program) && isObj(s.plans) && isObj(s.days) && Array.isArray(s.todos) && Array.isArray(s.assessments)
  && Object.values(s.plans).every(p => isObj(p) && [p.schedule, p.gym, p.home, p.notes].every(Array.isArray))
  && Object.entries(s.days).every(([k, d]) => /^\d{4}-\d\d-\d\d$/.test(k) && isObj(d) && isObj(d.work));

let state = null, base = null, rev = 0;
let tab = 'today', date = null, week = 1, editing = null;
let syncing = null, again = false, timer = 0, stale = false;

function say(text) { const m = document.getElementById('message'); m.textContent = text; m.hidden = !text; }
const status = text => { document.getElementById('sync').textContent = text; };
function keep() {
  try { localStorage.setItem(CACHED, JSON.stringify({ user: session()?.user, state, base, rev })); return true; }
  catch (e) { say('This device couldn’t store the change. Stay online until it says “Synced”.'); return false; }
}
function save() { keep(); status('Saving…'); clearTimeout(timer); timer = setTimeout(sync, 700); }
function useState(s) {
  const first = !state; state = s;
  if (first) { date = clampDate(today()); week = weekOf(date); }
  const a = document.activeElement;
  // Don't pull a field out from under someone who is typing or editing a plan.
  if (!first && (editing || a?.matches('main input:not([type=checkbox]), main textarea, main select'))) stale = true;
  else render();
}
function sync() {
  if (syncing) { again = true; return syncing; }
  clearTimeout(timer);
  syncing = (async () => {
    try {
      for (let i = 0; i < 6; i++) {
        again = false;
        const [row] = await rows('select=rev,data');
        if (!row || !valid(row.data)) throw Error('no data');
        if (row.rev !== rev || !state) {
          const merged = state ? merge(base, state, row.data) : row.data;
          base = clone(row.data); rev = row.rev; useState(clone(merged)); keep();
        }
        if (same(state, base)) { if (again) continue; status('Synced'); return true; }
        const sent = clone(state);
        const done = await rows(`rev=eq.${rev}`, { method: 'PATCH', body: JSON.stringify({ rev: rev + 1, data: sent, updated_at: new Date().toISOString() }) });
        if (done.length) { base = sent; rev++; keep(); }
      }
      timer = setTimeout(sync, 2000);
    } catch (e) {
      if (e instanceof SignedOut) { status(''); render(); if (state) say('Please sign in again. Anything not yet synced is still on this device.'); }
      else {
        status(state ? (same(state, base) ? 'Offline' : 'Saved on this device, not synced yet') : '');
        if (!state) document.getElementById('app').innerHTML = '<section class="login"><h2>Couldn’t load your plan</h2><p>Check your connection and try again.</p><button class="main" data-act="retry">Try again</button></section>';
        clearTimeout(timer); timer = setTimeout(sync, 30000);
      }
      return false;
    }
  })().finally(() => { syncing = null; });
  return syncing;
}
const loginPage = () => `<section class="login"><h2>Sign in</h2><form id="login"><label>Email<input type="email" name="email" autocomplete="username" required></label>
  <label>Password<input type="password" name="password" autocomplete="current-password" required></label><button class="main">Sign in</button></form></section>`;

const blankDay = () => ({ type: '', work: {}, steps: '', water: false, protein: false, sessionDone: false, knee: '', after: '', next: '' });
const getDay = s => state.days[s] || blankDay();
const editDay = s => state.days[s] ||= blankDay();
const typeFor = s => getDay(s).type || state.plans[weekOf(s)]?.schedule[weekday(s)] || '';
const listFor = (s, type) => (type === 'Gym' ? state.plans[weekOf(s)]?.gym : type === 'Home' ? state.plans[weekOf(s)]?.home : null) || [];
const setsDone = w => (w?.sets || []).filter(Boolean).length;
const target = e => [e.weight && `${e.weight} kg`, /^\d/.test(e.reps) ? `${e.reps} reps` : e.reps, `${e.sets} ${e.sets == 1 ? 'set' : 'sets'}`].filter(Boolean).join(' · ');
function workoutDone(s) {
  const type = typeFor(s), list = listFor(s, type).filter(e => e.id !== 'free-choice'), d = getDay(s);
  return list.length ? list.every(e => setsDone(d.work[e.id]) >= e.sets) : d.sessionDone;
}

function weekStrip() {
  const first = addDays(state.program.start, (weekOf(date) - 1) * 7);
  return `<div class="weekbar">
    <button data-act="move" data-n="-7" aria-label="Previous week" ${weekOf(date) === 1 ? 'disabled' : ''}>←</button>
    <strong>Week ${weekOf(date)} of ${state.program.weeks}</strong>
    <button data-act="move" data-n="7" aria-label="Next week" ${weekOf(date) === state.program.weeks ? 'disabled' : ''}>→</button></div>
  <div class="strip">${DAYS.map((n, i) => {
    const s = addDays(first, i), done = workoutDone(s);
    return `<button data-act="day" data-date="${s}" aria-pressed="${s === date}" class="${s === today() ? 'is-today' : ''}">
      <span>${n}</span><b>${parse(s).getDate()}</b><small>${done ? '✓ ' : ''}${esc(typeFor(s) || '–')}</small></button>`;
  }).join('')}</div>`;
}

function exerciseRow(e, d) {
  const w = d.work[e.id] || {};
  return `<li class="exercise"><div><h3>${esc(e.name)}</h3><p class="muted">${esc(target(e))}</p>
    ${e.note ? `<p class="muted">${esc(e.note)}</p>` : ''}${e.flag ? `<p class="flag">${esc(e.flag)}</p>` : ''}</div>
    <div class="sets" role="group" aria-label="${esc(e.name)} sets">${Array.from({ length: e.sets }, (_, i) =>
      `<button data-act="set" data-id="${esc(e.id)}" data-i="${i}" aria-pressed="${!!w.sets?.[i]}" aria-label="${esc(e.name)} set ${i + 1}">${w.sets?.[i] ? '✓' : i + 1}</button>`).join('')}</div>
    <div class="actual"><label>Weight used (kg)<input data-work="weight" data-id="${esc(e.id)}" value="${esc(w.weight)}" placeholder="${esc(e.weight || '–')}"></label>
    <label>Reps done<input data-work="reps" data-id="${esc(e.id)}" value="${esc(w.reps)}" placeholder="${esc(/^\d/.test(e.reps) ? e.reps : 'e.g. 12, 10, 8')}"></label></div></li>`;
}

function todoSection() {
  const list = [...state.todos].sort((a, b) => a.done - b.done || (a.due || '9').localeCompare(b.due || '9'));
  return `<section><h2>To-dos</h2><ul class="plain">${list.map(t => `<li class="todo ${t.done ? 'done' : ''}">
    <label><input type="checkbox" data-act="todo" data-id="${esc(t.id)}" ${t.done ? 'checked' : ''}><span>${esc(t.text)}${t.due ? ` <small class="${!t.done && t.due < today() ? 'late' : 'muted'}">${!t.done && t.due < today() ? 'Overdue, ' : 'Due '}${short(t.due)}</small>` : ''}</span></label>
    <button class="quiet" data-act="todo-delete" data-id="${esc(t.id)}" aria-label="Delete ${esc(t.text)}">Delete</button></li>`).join('') || '<li class="muted">Nothing to do. Add something below.</li>'}</ul>
    <form id="todo-form"><label class="grow">New to-do<input name="text" required maxlength="200"></label><label>Due (optional)<input type="date" name="due"></label><button class="main">Add</button></form></section>`;
}

function dayPage() {
  const d = getDay(date), type = typeFor(date), plan = state.plans[weekOf(date)], list = listFor(date, type);
  let work;
  if (!plan) work = `<p>There’s no plan for week ${weekOf(date)} yet.</p><button class="main" data-act="go-plan">Add the week ${weekOf(date)} plan</button>`;
  else if (list.length) work = `${type === 'Gym' && plan.warmup ? `<p><strong>Warm up:</strong> ${esc(plan.warmup)}</p>` : ''}
    <p class="muted">Tap a number when you finish a set. Fill in weight or reps only if they differ from the plan.</p>
    <ol class="plain">${list.map(e => exerciseRow(e, d)).join('')}</ol>${type === 'Gym' && plan.cooldown ? `<p><strong>Cool down:</strong> ${esc(plan.cooldown)}</p>` : ''}`;
  else work = `<label class="check"><input type="checkbox" data-day="sessionDone" ${d.sessionDone ? 'checked' : ''}> ${type === 'Rest' ? 'Rested today' : `${esc(type)} done`}</label>`;
  return `${weekStrip()}<div class="dayhead"><h2>${pretty(date)}</h2>${date !== today() && today() === clampDate(today()) ? '<button data-act="day" data-date="' + today() + '">Go to today</button>' : ''}</div>
  <div class="columns"><section><div class="dayhead"><h2>${esc(type || 'Workout')}</h2>${plan ? `<label>Change workout<select data-day="type">${TYPES.map(t => `<option ${t === type ? 'selected' : ''}>${t}</option>`).join('')}</select></label>` : ''}</div>${work}</section>
  <div><section><h2>Daily habits</h2>
    <label>Steps (goal ${state.program.stepGoal.toLocaleString()})<input type="number" min="0" inputmode="numeric" data-day="steps" value="${esc(d.steps)}"></label>
    <p id="step-note" class="muted">${stepNote(d.steps)}</p>
    <label class="check"><input type="checkbox" data-day="water" ${d.water ? 'checked' : ''}> Stayed hydrated</label>
    <label class="check"><input type="checkbox" data-day="protein" ${d.protein ? 'checked' : ''}> Ate enough protein</label></section>
  <section><h2>Training diary</h2>
    <label>Knee pain (0 none, 10 worst)<input type="number" min="0" max="10" data-day="knee" value="${esc(d.knee)}"></label>
    <label>How I felt after<textarea data-day="after" rows="3">${esc(d.after)}</textarea></label>
    <label>How I felt the day after<textarea data-day="next" rows="3">${esc(d.next)}</textarea></label></section>
  ${todoSection()}</div></div>`;
}
const stepNote = n => !n ? '' : +n >= state.program.stepGoal ? '✓ Goal reached' : `${(state.program.stepGoal - n).toLocaleString()} to go`;

const planTable = list => `<div class="scroll"><table><thead><tr><th>Exercise<th>Weight<th>Reps<th>Sets<th>Notes</tr></thead><tbody>${list.map(e =>
  `<tr><td>${esc(e.name)}<td>${e.weight ? esc(e.weight) + ' kg' : '–'}<td>${esc(e.reps || '–')}<td>${esc(e.sets)}<td>${esc(e.note)}${e.flag ? `<p class="flag">${esc(e.flag)}</p>` : ''}</tr>`).join('')}</tbody></table></div>`;
const editTable = kind => `<div class="editlist">${editing[kind].map((e, i) => `<fieldset><legend>${esc(e.name || 'New exercise')}</legend>
  ${[['name', 'Exercise'], ['weight', 'Weight (kg)'], ['reps', 'Reps'], ['sets', 'Sets'], ['note', 'Notes']].map(([k, l]) =>
    `<label>${l}<input data-edit="${kind}" data-i="${i}" data-k="${k}" ${k === 'sets' ? 'type="number" min="1" max="10"' : ''} value="${esc(e[k])}"></label>`).join('')}
  <button class="quiet" data-act="ex-delete" data-kind="${kind}" data-i="${i}">Remove</button></fieldset>`).join('')}</div>
  <button data-act="ex-add" data-kind="${kind}">Add exercise</button>`;

function planPage() {
  const plan = state.plans[week], first = addDays(state.program.start, (week - 1) * 7);
  const picker = `<div class="dayhead"><label>Week<select id="week">${Array.from({ length: state.program.weeks }, (_, i) => i + 1).map(n =>
    `<option value="${n}" ${n === week ? 'selected' : ''}>Week ${n}${state.plans[n] ? '' : ' (no plan yet)'}</option>`).join('')}</select></label>
    ${plan && !editing ? '<button data-act="edit">Edit this week</button>' : ''}</div>
    <p class="muted">${short(first)} to ${short(addDays(first, 6))}</p>`;
  if (editing) return `${picker}<section><h2>Schedule</h2><div class="schedule">${DAYS.map((n, i) => `<label>${n}<select data-edit="schedule" data-i="${i}">${TYPES.map(t =>
      `<option ${editing.schedule[i] === t ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`).join('')}</div>
    <label>Warm up<input data-edit="warmup" value="${esc(editing.warmup)}"></label><label>Cool down<input data-edit="cooldown" value="${esc(editing.cooldown)}"></label></section>
    <section><h2>Gym workout</h2>${editTable('gym')}</section><section><h2>Home workout</h2>${editTable('home')}</section>
    <section><h2>Notes</h2><label>One note per line<textarea data-edit="notes" rows="6">${esc(editing.notes.join('\n'))}</textarea></label></section>
    <div class="actions"><button class="main" data-act="edit-save">Save week ${week}</button><button data-act="edit-cancel">Cancel</button></div>`;
  if (!plan) {
    const from = Object.keys(state.plans).map(Number).filter(n => n < week).sort((a, b) => b - a)[0];
    return `${picker}<section><h2>No plan for week ${week} yet</h2><p>When your trainer sends it, start from an earlier week and change what’s different.</p>
      <div class="actions">${from ? `<button class="main" data-act="copy" data-from="${from}">Start from week ${from}</button>` : ''}<button data-act="blank">Start empty</button></div></section>`;
  }
  return `${picker}<section><h2>Schedule</h2><ol class="schedule plain">${DAYS.map((n, i) => `<li><span class="muted">${n}</span><b>${esc(plan.schedule[i])}</b></li>`).join('')}</ol></section>
    <section><h2>Gym workout</h2>${plan.warmup ? `<p><strong>Warm up:</strong> ${esc(plan.warmup)}</p>` : ''}${planTable(plan.gym)}${plan.cooldown ? `<p><strong>Cool down:</strong> ${esc(plan.cooldown)}</p>` : ''}</section>
    <section><h2>Home workout</h2>${planTable(plan.home)}</section>
    <section><h2>Trainer’s notes</h2><ul>${plan.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul></section>`;
}

const hasEntry = d => d.steps || d.water || d.protein || d.sessionDone || d.knee !== '' || d.after || d.next
  || Object.values(d.work).some(w => setsDone(w) || w.weight || w.reps);
function logPage() {
  const dates = Object.keys(state.days).filter(s => hasEntry(state.days[s])).sort().reverse();
  const entries = dates.map(s => {
    const d = state.days[s], work = Object.values(d.work).filter(w => setsDone(w) || w.weight || w.reps);
    const facts = [d.steps && `${(+d.steps).toLocaleString()} steps`, d.water && 'Hydrated', d.protein && 'Enough protein', d.knee !== '' && `Knee pain ${d.knee}/10`].filter(Boolean);
    return `<article><div class="dayhead"><h3>${pretty(s)}</h3><button data-act="open" data-date="${s}">Open day</button></div>
      <p><strong>${esc(typeFor(s) || 'No plan')}</strong>${workoutDone(s) ? ' ✓ Complete' : ''}</p>
      ${work.length ? `<ul>${work.map(w => { const kg = w.weight || w.planWeight, reps = w.reps || w.planReps;
        return `<li>${esc(w.name)}: ${setsDone(w)} ${setsDone(w) === 1 ? 'set' : 'sets'}${kg ? `, ${esc(kg)} kg` : ''}${reps ? `, ${esc(/^[\d, ]+$/.test(reps) ? reps + ' reps' : reps.toLowerCase())}` : ''}</li>`; }).join('')}</ul>` : ''}
      ${facts.length ? `<p class="muted">${esc(facts.join(' · '))}</p>` : ''}
      ${d.after ? `<p class="diary"><strong>After:</strong> ${esc(d.after)}</p>` : ''}${d.next ? `<p class="diary"><strong>Day after:</strong> ${esc(d.next)}</p>` : ''}</article>`;
  }).join('');
  return `<section><h2>Training log</h2>${entries || '<p>No entries yet. Tick off a set or write in your diary on the Day page and it will show up here.</p>'}</section>
    <section><h2>Fitness assessments</h2>${state.assessments.map(a => `<h3>${esc(a.title)}</h3><div class="scroll"><table><thead><tr><th>Exercise<th>Weight<th>Reps<th>Notes</tr></thead><tbody>${a.rows.map(r =>
      `<tr>${r.map(c => `<td>${esc(c || '–')}`).join('')}</tr>`).join('')}</tbody></table></div>`).join('')}</section>
    <section><h2>Backup</h2><p>Your entries sync to your private account. A backup gives you your own copy too.</p>
      <div class="actions"><button data-act="export">Download backup</button><label class="file">Restore backup<input type="file" id="import" accept=".json,application/json"></label></div></section>
    <section><h2>Account</h2><p>Signing out removes your plan and log from this device. They stay in your account.</p><button data-act="sign-out">Sign out</button></section>`;
}

function render() {
  stale = false;
  const ready = !!(session() && state);
  document.querySelector('nav').hidden = !ready;
  if (!ready) { document.getElementById('app').innerHTML = session() ? '<p class="muted">Loading your plan…</p>' : loginPage(); return; }
  document.querySelectorAll('nav button').forEach(b => b.setAttribute('aria-current', b.dataset.tab === tab ? 'page' : 'false'));
  document.getElementById('app').innerHTML = { today: dayPage, plan: planPage, log: logPage }[tab]();
}
const leaveEdit = () => { if (editing && !confirm('Leave without saving your changes to this plan?')) return false; editing = null; return true; };
function workEntry(id) {
  const e = listFor(date, typeFor(date)).find(x => x.id === id);
  // Keep the planned values with the entry, so later plan edits don't rewrite history.
  return editDay(date).work[id] ||= { name: e.name, planWeight: e.weight, planReps: e.reps, sets: [], weight: '', reps: '' };
}

const actions = {
  tab: b => { if (!leaveEdit()) return; tab = b.dataset.tab; if (tab === 'plan') week = weekOf(date); },
  day: b => { date = b.dataset.date; },
  move: b => { date = clampDate(addDays(date, +b.dataset.n)); },
  open: b => { date = b.dataset.date; tab = 'today'; },
  'go-plan': () => { week = weekOf(date); tab = 'plan'; },
  set: b => { const w = workEntry(b.dataset.id); w.sets[b.dataset.i] = !w.sets[b.dataset.i]; save(); },
  todo: b => { const t = state.todos.find(x => x.id === b.dataset.id); t.done = !t.done; save(); },
  'todo-delete': b => { const t = state.todos.find(x => x.id === b.dataset.id); if (!confirm(`Delete “${t.text}”?`)) return; state.todos = state.todos.filter(x => x !== t); save(); },
  edit: () => { editing = clone(state.plans[week]); },
  copy: b => { editing = clone(state.plans[b.dataset.from]); },
  blank: () => { editing = { schedule: Array(7).fill('Rest'), warmup: '', cooldown: '', gym: [], home: [], notes: [] }; },
  'edit-cancel': () => { leaveEdit(); },
  'edit-save': () => {
    for (const k of ['gym', 'home']) editing[k] = editing[k].filter(e => e.name.trim());
    editing.notes = editing.notes.filter(n => n.trim());
    state.plans[week] = editing; editing = null; save(); say(`Week ${week} saved.`);
  },
  'ex-add': b => { editing[b.dataset.kind].push({ id: newId(), name: '', weight: '', reps: '', sets: 3, note: '' }); },
  'ex-delete': b => { editing[b.dataset.kind].splice(+b.dataset.i, 1); },
  retry: () => { sync(); },
  'sign-out': () => { signOut(); },
  export: () => {
    const a = document.createElement('a'), url = URL.createObjectURL(new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' }));
    a.href = url; a.download = `training-backup-${today()}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
};

document.addEventListener('click', ev => {
  const b = ev.target.closest('[data-act]'); if (!b) return;
  say('');
  const { act, id, i, date: dt, tab: tb } = b.dataset;
  actions[act](b); render();
  // Rendering replaces the buttons, so put keyboard focus back where it was.
  const again = [...document.querySelectorAll(`[data-act="${act}"]`)].find(x => x.dataset.id === id && x.dataset.i === i && x.dataset.date === dt && x.dataset.tab === tb);
  again?.focus({ preventScroll: true });
  if (['tab', 'open', 'go-plan', 'edit', 'edit-save', 'copy', 'blank'].includes(act)) scrollTo(0, 0);
});

document.addEventListener('input', ev => {
  const el = ev.target, { work, day, edit, id, i, k } = el.dataset;
  if (work) { workEntry(id)[work] = el.value.trim(); save(); }
  else if (day) {
    const n = el.type === 'number' && el.value !== '' ? String(Math.min(day === 'knee' ? 10 : 200000, Math.max(0, Math.round(+el.value)))) : el.value;
    editDay(date)[day] = el.type === 'checkbox' ? el.checked : n; save();
    if (day === 'steps') document.getElementById('step-note').textContent = stepNote(n);
    if (day === 'type' || day === 'sessionDone') render();
  } else if (edit === 'notes') editing.notes = el.value.split('\n');
  else if (edit === 'schedule') editing.schedule[i] = el.value;
  else if (edit === 'gym' || edit === 'home') {
    const e = editing[edit][i];
    e[k] = k === 'sets' ? Math.min(10, Math.max(1, parseInt(el.value) || 1)) : el.value;
    if (k === 'weight' || k === 'name') delete e.flag; // the warning was about the old weight
  } else if (edit) editing[edit] = el.value;
});

document.addEventListener('change', async ev => {
  if (ev.target.id === 'week') { if (leaveEdit()) week = +ev.target.value; render(); }
  if (ev.target.id === 'import' && ev.target.files[0]) {
    let s; try { s = JSON.parse(await ev.target.files[0].text()); } catch (e) { /* reported below */ }
    if (isObj(s) && s.version === 1) s = { ...s, version: 2, program: state.program, assessments: state.assessments }; // from the first, computer-only app
    if (!valid(s)) say('That file isn’t a training backup, so nothing was changed.');
    else if (confirm('Replace everything in the app with this backup?')) { state = s; date = clampDate(date); say('Backup restored.'); save(); }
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
  state.todos.push({ id: newId(), text, due: f.get('due'), done: false }); save(); render();
  document.querySelector('#todo-form input').focus({ preventScroll: true });
});
addEventListener('beforeunload', ev => { if (editing) ev.preventDefault(); });
document.addEventListener('focusout', () => setTimeout(() => { if (stale && !editing && !document.activeElement?.matches('main input, main textarea, main select')) render(); }));
async function signOut() {
  if (!same(state, base) && !await sync() && !confirm('Some changes haven’t synced and will be lost. Sign out anyway?')) return;
  const s = session();
  clearTimeout(timer); localStorage.removeItem(SESSION); localStorage.removeItem(CACHED);
  state = base = null; rev = 0; tab = 'today'; status(''); render();
  if (s) auth('logout?scope=local', {}, s.access).catch(() => {});
}
function start() {
  const c = readJson(CACHED), s = session();
  state = base = null; rev = 0;
  if (s && c && c.user === s.user && valid(c.state)) { base = c.base; rev = c.rev; useState(c.state); } else render();
  if (s) sync();
}
addEventListener('online', () => { if (session()) sync(); });
document.addEventListener('visibilitychange', () => { if (session() && (document.visibilityState === 'visible' || (state && !same(state, base)))) sync(); });
// A second tab on this device: take in its changes before they are overwritten here.
addEventListener('storage', ev => {
  if (ev.key === SESSION && !ev.newValue) { state = base = null; rev = 0; clearTimeout(timer); render(); }
  else if (ev.key === SESSION && !state) start();
  else if (ev.key === CACHED && state) sync();
});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
start();
