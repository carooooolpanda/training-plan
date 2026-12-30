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

const validPerson = p => isObj(p) && typeof p.name === 'string' && isObj(p.plans) && isObj(p.days) && Array.isArray(p.todos) && Array.isArray(p.assessments)
  && Object.values(p.plans).every(x => isObj(x) && [x.schedule, x.gym, x.home, x.notes].every(Array.isArray))
  && Object.entries(p.days).every(([k, d]) => /^\d{4}-\d\d-\d\d$/.test(k) && isObj(d) && isObj(d.work));
const valid = s => isObj(s) && s.version === 3 && isObj(s.program) && isObj(s.people) && Object.keys(s.people).length > 0 && Object.values(s.people).every(validPerson);

let state = null, base = null, rev = 0;
let who = localStorage.getItem('training-person') || '', sub = 'workout';
const openRows = new Set(); // rows opened on the History page
const opened = new Set(); // finished cards the user has reopened
const me = () => state.people[who];
let tab = 'training', date = null, week = 1, editing = null;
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
  if (!state.people[who]) who = Object.keys(state.people)[0];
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
const getDay = s => me().days[s] || blankDay();
const editDay = s => me().days[s] ||= blankDay();
const typeFor = s => getDay(s).type || me().plans[weekOf(s)]?.schedule[weekday(s)] || '';
// Everything that gets its own card. Warm up and cool down are tracked like one-set exercises.
function listFor(s, type) {
  const p = me().plans[weekOf(s)];
  if (!p || (type !== 'Gym' && type !== 'Home')) return [];
  const extra = (id, name, note) => note ? [{ id, name, note, weight: '', reps: '', sets: 1 }] : [];
  return type === 'Home' ? p.home : [...extra('warmup', 'Warm up', p.warmup), ...p.gym, ...extra('cooldown', 'Cool down', p.cooldown)];
}
const isSimple = id => id === 'warmup' || id === 'cooldown';
// Weight and reps are kept per set, keyed by set number: w.kg[0], w.rp[0]. An empty set follows the one before it, then the plan.
const typed = (w, k, i) => w?.[k]?.[i] ?? '';
function expected(w, k, i, plan) { for (let n = i - 1; n >= 0; n--) if (typed(w, k, n)) return typed(w, k, n); return plan || ''; }
const touched = w => setsDone(w) > 0 || [w.kg, w.rp].some(o => Object.values(o || {}).some(Boolean));
const usesWeight = (e, a) => !!e.weight || !/^(no equipment|a wall|.*\bmat)$/i.test(a.equipment);
const isCount = s => /^\d/.test(s || '');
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

const tick = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const picture = (a, name) => a.photo ? `<img src="art/${a.photo}.svg" alt="Drawing of ${esc(name.toLowerCase())}" loading="lazy" width="864" height="648">` : '';
const cap = s => s && s[0].toUpperCase() + s.slice(1);
const facts = a => a.equipment || a.main.length ? `<div class="facts"><dl>${a.equipment ? `<dt>Equipment</dt><dd>${esc(a.equipment)}</dd>` : ''}${a.main.length ? `<dt>Main muscles</dt><dd>${esc(cap(a.main.join(', ')))}</dd>` : ''}${a.also.length ? `<dt>Also works</dt><dd>${esc(cap(a.also.join(', ')))}</dd>` : ''}</dl>${bodyMap(a)}</div>` : '';
function setLog(e, w, a) {
  const id = esc(e.id), kg = usesWeight(e, a);
  const field = (k, i, label, plan, hint) => `<input data-work="${k}" data-id="${id}" data-i="${i}" value="${esc(typed(w, k, i))}" placeholder="${esc(expected(w, k, i, plan) || hint)}" aria-label="Set ${i + 1} ${label}" ${k === 'rp' ? 'inputmode="numeric"' : ''}>`;
  return `<table class="log ${kg ? '' : 'nokg'}"><thead><tr><th>Set</th>${kg ? '<th>kg</th>' : ''}<th>Reps</th><th>Done</th></tr></thead><tbody>${Array.from({ length: e.sets }, (_, i) =>
    `<tr><td>${i + 1}</td>${kg ? `<td>${field('kg', i, 'weight in kg', e.weight, '–')}</td>` : ''}<td>${field('rp', i, 'reps', isCount(e.reps) ? e.reps : '', 'How many?')}</td>
      <td><button data-act="set" data-id="${id}" data-i="${i}" aria-pressed="${!!w.sets?.[i]}" aria-label="${esc(e.name)} set ${i + 1} done">${tick}</button></td></tr>`).join('')}</tbody></table>`;
}
function exerciseCard(e, d) {
  const w = d.work[e.id] || {}, a = about(e), done = setsDone(w) >= e.sets, shut = done && !opened.has(date + e.id), id = esc(e.id);
  if (shut) return `<li class="card shut"><span class="donemark">${tick}</span><div><h3>${esc(e.name)}</h3><p class="muted">${isSimple(e.id) ? 'Done' : esc(workLine(w))}</p></div>
    <button class="quiet" data-act="reopen" data-id="${id}" aria-label="Open ${esc(e.name)}">Open</button></li>`;
  return `<li class="card">${picture(a, e.name)}<div class="cardbody"><h3>${esc(e.name)}</h3>
    ${isSimple(e.id) ? `<p>${esc(e.note)}</p>` : `<p class="target">${esc(target(e))}</p>${e.note ? `<p class="muted">${esc(e.note)}</p>` : ''}`}
    ${e.flag ? `<p class="flag">${esc(e.flag)}</p>` : ''}${facts(a)}
    ${isSimple(e.id) ? `<div class="sets"><button data-act="set" data-id="${id}" data-i="0" aria-pressed="${done}">${done ? tick : ''}Done</button></div>` : setLog(e, w, a)}</div></li>`;
}

const habitList = d => [+d.steps >= state.program.stepGoal, d.water, d.protein, !!(d.after || '').trim()];
const toggle = (key, title, text, on) => `<li class="card habit"><div><h3>${title}</h3><p class="muted">${text}</p></div><button data-act="habit" data-id="${key}" aria-pressed="${!!on}" aria-label="${title}">${on ? tick : ''}${on ? 'Done' : 'Mark done'}</button></li>`;
function habitCards(d) {
  const list = [...me().todos].sort((a, b) => a.done - b.done || (a.due || '9').localeCompare(b.due || '9'));
  return `<ul class="cards plain">
    <li class="card"><div class="cardbody"><h3>Steps</h3><label>Steps today (goal ${state.program.stepGoal.toLocaleString()})<input type="number" min="0" inputmode="numeric" data-day="steps" value="${esc(d.steps)}"></label><p id="step-note" class="muted">${stepNote(d.steps)}</p></div></li>
    ${toggle('water', 'Water', 'Stay hydrated through the day.', d.water)}
    ${toggle('protein', 'Protein', 'Smaller, more frequent meals are easier to digest.', d.protein)}
    <li class="card"><div class="cardbody"><h3>Knee check</h3><label>Knee pain (0 none, 10 worst)<input type="number" min="0" max="10" inputmode="numeric" data-day="knee" value="${esc(d.knee)}"></label></div></li>
    <li class="card"><div class="cardbody"><h3>Training diary</h3><label>How I felt after<textarea data-day="after" rows="3">${esc(d.after)}</textarea></label></div></li>
    <li class="card"><div class="cardbody"><h3>The day after</h3><label>How I felt the day after this one<textarea data-day="next" rows="3">${esc(d.next)}</textarea></label></div></li></ul>
  <h2 class="gap">To-dos</h2><ul class="cards plain">${list.map(t => { const late = !t.done && t.due && t.due < today(); return `<li class="card habit ${t.done ? 'done' : ''}"><div><h3>${esc(t.text)}</h3>${t.due ? `<p class="${late ? 'late' : 'muted'}">${late ? 'Overdue, ' : 'Due '}${short(t.due)}</p>` : ''}
      <button class="quiet" data-act="todo-delete" data-id="${esc(t.id)}" aria-label="Delete ${esc(t.text)}">Delete</button></div>
      <button data-act="todo" data-id="${esc(t.id)}" aria-pressed="${t.done}" aria-label="${esc(t.text)}">${t.done ? tick : ''}${t.done ? 'Done' : 'Mark done'}</button></li>`; }).join('')}
    <li class="card"><div class="cardbody"><h3>Add a to-do</h3><form id="todo-form"><label class="grow">What needs doing?<input name="text" required maxlength="200"></label><label>Due (optional)<input type="date" name="due"></label><button class="main">Add</button></form></div></li></ul>`;
}

function trainingPage() {
  const d = getDay(date), type = typeFor(date), plan = me().plans[weekOf(date)], list = listFor(date, type);
  const count = list.filter(e => setsDone(d.work[e.id]) >= e.sets).length, habits = habitList(d);
  const tabs = [['workout', plan ? type : 'Workout', list.length ? `${count}/${list.length}` : ''], ['habits', 'Daily habits', `${habits.filter(Boolean).length}/${habits.length}`]];
  let work;
  if (!plan) work = `<section><p>There’s no plan for week ${weekOf(date)} yet.</p><button class="main" data-act="go-plan">Add the week ${weekOf(date)} plan</button></section>`;
  else if (list.length) work = `<ol class="cards plain">${list.map(e => exerciseCard(e, d)).join('')}</ol>`;
  else work = `<ul class="cards plain">${toggle('sessionDone', esc(type), type === 'Rest' ? 'Let your body recover today.' : 'Mark this done after your session.', d.sessionDone)}</ul>`;
  return `${weekStrip()}<div class="dayhead"><h2>${pretty(date)}</h2>${date !== today() && today() === clampDate(today()) ? '<button data-act="day" data-date="' + today() + '">Go to today</button>' : ''}</div>
  <div class="subtabs" role="group" aria-label="Show">${tabs.map(([k, l, n]) => `<button data-act="sub" data-id="${k}" aria-pressed="${sub === k}">${esc(l)}${n ? ` <small>${n}</small>` : ''}</button>`).join('')}</div>
  ${sub === 'habits' ? habitCards(d) : `${work}${plan ? `<label class="swap">Doing something else today?<select data-day="type">${TYPES.map(t => `<option ${t === type ? 'selected' : ''}>${t}</option>`).join('')}</select></label>` : ''}`}`;
}
const stepNote = n => !n ? '' : +n >= state.program.stepGoal ? '✓ Goal reached' : `${(state.program.stepGoal - n).toLocaleString()} to go`;

const planTable = list => `<div class="scroll"><table><thead><tr><th>Exercise<th>Weight<th>Reps<th>Sets<th>Notes</tr></thead><tbody>${list.map(e =>
  `<tr><td>${esc(e.name)}<br><small class="muted">${esc(about(e).equipment)}</small><td>${e.weight ? esc(e.weight) + ' kg' : '–'}<td>${esc(e.reps || '–')}<td>${esc(e.sets)}<td>${esc(e.note)}${e.flag ? `<p class="flag">${esc(e.flag)}</p>` : ''}</tr>`).join('')}</tbody></table></div>`;
const editTable = kind => `<div class="editlist">${editing[kind].map((e, i) => `<fieldset><legend>${esc(e.name || 'New exercise')}</legend>
  ${[['name', 'Exercise'], ['weight', 'Weight (kg)'], ['reps', 'Reps'], ['sets', 'Sets'], ['note', 'Notes'], ['equipment', 'Equipment'], ['muscles', 'Muscles']].map(([k, l]) =>
    `<label>${l}<input data-edit="${kind}" data-i="${i}" data-k="${k}" ${k === 'sets' ? 'type="number" min="1" max="10"' : ''} value="${esc(e[k])}" ${k === 'equipment' ? `placeholder="${esc(about(e).equipment)}"` : k === 'muscles' ? `placeholder="${esc(about(e).main.join(', '))}"` : ''}></label>`).join('')}
  <button class="quiet" data-act="ex-delete" data-kind="${kind}" data-i="${i}">Remove</button></fieldset>`).join('')}</div>
  <button data-act="ex-add" data-kind="${kind}">Add exercise</button>`;

function planPage() {
  const plan = me().plans[week], first = addDays(state.program.start, (week - 1) * 7);
  const picker = `<div class="dayhead"><label>Week<select id="week">${Array.from({ length: state.program.weeks }, (_, i) => i + 1).map(n =>
    `<option value="${n}" ${n === week ? 'selected' : ''}>Week ${n}${me().plans[n] ? '' : ' (no plan yet)'}</option>`).join('')}</select></label>
    ${plan && !editing ? '<button data-act="edit">Edit this week</button>' : ''}</div>
    <p class="muted">${short(first)} to ${short(addDays(first, 6))}</p>`;
  if (editing) return `${picker}<section><h2>Schedule</h2><div class="schedule">${DAYS.map((n, i) => `<label>${n}<select data-edit="schedule" data-i="${i}">${TYPES.map(t =>
      `<option ${editing.schedule[i] === t ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`).join('')}</div>
    <label>Warm up<input data-edit="warmup" value="${esc(editing.warmup)}"></label><label>Cool down<input data-edit="cooldown" value="${esc(editing.cooldown)}"></label></section>
    <section><h2>Gym workout</h2>${editTable('gym')}</section><section><h2>Home workout</h2>${editTable('home')}</section>
    <section><h2>Notes</h2><label>One note per line<textarea data-edit="notes" rows="6">${esc(editing.notes.join('\n'))}</textarea></label></section>
    <div class="actions"><button class="main" data-act="edit-save">Save week ${week}</button><button data-act="edit-cancel">Cancel</button></div>`;
  if (!plan) {
    const from = Object.keys(me().plans).map(Number).filter(n => n < week).sort((a, b) => b - a)[0];
    return `${picker}<section><h2>No plan for week ${week} yet</h2><p>When your trainer sends it, start from an earlier week and change what’s different.</p>
      <div class="actions">${from ? `<button class="main" data-act="copy" data-from="${from}">Start from week ${from}</button>` : ''}<button data-act="blank">Start empty</button></div></section>`;
  }
  return `${picker}<section><h2>Schedule</h2><ol class="schedule plain">${DAYS.map((n, i) => `<li><span class="muted">${n}</span><b>${esc(plan.schedule[i])}</b></li>`).join('')}</ol></section>
    <section><h2>Gym workout</h2>${plan.warmup ? `<p><strong>Warm up:</strong> ${esc(plan.warmup)}</p>` : ''}${planTable(plan.gym)}${plan.cooldown ? `<p><strong>Cool down:</strong> ${esc(plan.cooldown)}</p>` : ''}</section>
    <section><h2>Home workout</h2>${planTable(plan.home)}</section>
    <section><h2>Trainer’s notes</h2><ul>${plan.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul></section>`;
}

const hasEntry = d => d.steps || d.water || d.protein || d.sessionDone || d.knee !== '' || d.after || d.next
  || Object.values(d.work).some(touched);
const dayEntries = () => Object.keys(me().days).filter(s => hasEntry(me().days[s])).sort().reverse();
const setLine = (w, i) => { const kg = typed(w, 'kg', i), rp = typed(w, 'rp', i); return [kg && `${kg} kg`, rp ? `${rp} reps` : (w.planReps && !isCount(w.planReps) ? w.planReps.toLowerCase() : '')].filter(Boolean).join(' × '); };
function workLine(w) {
  const on = (w.sets || []).map((x, i) => x ? i : -1).filter(i => i >= 0), lines = on.map(i => setLine(w, i));
  const count = `${on.length} ${on.length === 1 ? 'set' : 'sets'}`;
  if (!lines.some(Boolean)) return count;
  return `${count}: ${lines.every(x => x === lines[0]) ? lines[0] : lines.map(x => x || 'done').join(', ')}`;
}
function dayLines(s) {
  const d = me().days[s];
  const order = listFor(s, typeFor(s)).map(e => e.id), at = k => order.indexOf(k) < 0 ? 99 : order.indexOf(k);
  return { d, work: Object.entries(d.work).filter(([, w]) => touched(w)).sort((a, b) => at(a[0]) - at(b[0])).map(([k, w]) => isSimple(k) ? `${w.name}: done` : `${w.name}, ${workLine(w)}`),
    facts: [d.steps && `${(+d.steps).toLocaleString()} steps`, d.water && 'Hydrated', d.protein && 'Enough protein', d.knee !== '' && `Knee pain ${d.knee}/10`].filter(Boolean) };
}
function weekFacts(n) {
  const days = dayEntries().filter(s => weekOf(s) === n), get = k => days.map(s => me().days[s][k]).filter(x => x !== '').map(Number);
  const steps = get('steps'), knee = get('knee'), trained = days.filter(s => typeFor(s) !== 'Rest' && workoutDone(s)).length;
  const part = days.filter(s => !workoutDone(s) && Object.values(me().days[s].work).some(setsDone)).length;
  return [`${trained} ${trained === 1 ? 'workout' : 'workouts'} completed`, part && `${part} partly done`, steps.length && `${Math.round(steps.reduce((a, b) => a + b) / steps.length).toLocaleString()} steps a day on average`, knee.length && `Highest knee pain ${Math.max(...knee)}/10`].filter(Boolean);
}
function weekText(n) {
  return [`${me().name}: training week ${n}`, weekFacts(n).join(' · '), ...dayEntries().filter(s => weekOf(s) === n).reverse().map(s => {
    const { d, work, facts } = dayLines(s);
    return [`\n${pretty(s)}: ${typeFor(s) || 'No plan'}${workoutDone(s) ? ' (completed)' : ''}`, ...work.map(x => `- ${x}`), facts.join(' · '), d.after && `After: ${d.after}`, d.next && `Day after: ${d.next}`].filter(Boolean).join('\n');
  })].join('\n');
}
// One row per planned exercise, plus anything logged that is no longer in the plan. Opening a row shows each set.
function checklist(s) {
  const d = me().days[s], list = listFor(s, typeFor(s));
  const gone = Object.entries(d.work).filter(([k, w]) => touched(w) && !list.some(e => e.id === k)).map(([id, w]) => ({ id, name: w.name, note: '', weight: w.planWeight, reps: w.planReps, sets: w.sets.length || 1 }));
  if (!Object.values(d.work).some(touched)) return '';
  return `<div class="rows">${[...list, ...gone].map(e => {
    const w = d.work[e.id] || {}, a = about(e), n = Math.max(e.sets, w.sets?.length || 0), key = `${s} ${e.id}`, kg = usesWeight(e, a);
    const goal = { weight: w.planWeight ?? e.weight, reps: w.planReps ?? e.reps };
    return `<details data-key="${esc(key)}" ${openRows.has(key) ? 'open' : ''}><summary><span class="thumb">${picture(a, e.name)}</span><span class="nm"><b>${esc(e.name)}</b><small>${esc(isSimple(e.id) ? e.note.split('. ')[0] : [goal.weight && `${goal.weight} kg`, isCount(goal.reps) ? `${goal.reps} reps` : goal.reps].filter(Boolean).join(' × '))}</small></span>
      <span class="dots" role="img" aria-label="${setsDone(w)} of ${n} done">${Array.from({ length: n }, (_, i) => `<i class="${w.sets?.[i] ? 'on' : ''}">${w.sets?.[i] ? tick : n > 1 ? i + 1 : ''}</i>`).join('')}</span></summary>
      <div class="more">${facts(a)}${isSimple(e.id) ? `<p>${esc(e.note)}</p>` : `<table class="log read"><thead><tr><th>Set</th>${kg ? '<th>kg</th>' : ''}<th>Reps</th><th>Done</th></tr></thead><tbody>${Array.from({ length: n }, (_, i) =>
        `<tr><td>${i + 1}</td>${kg ? `<td>${esc(typed(w, 'kg', i) || '–')}</td>` : ''}<td>${esc(typed(w, 'rp', i) || (w.sets?.[i] && w.planReps && !isCount(w.planReps) ? w.planReps : '–'))}</td><td>${w.sets?.[i] ? tick + '<span class="sr">Yes</span>' : 'No'}</td></tr>`).join('')}</tbody></table>`}</div></details>`; }).join('')}</div>`;
}
function historyPage() {
  const weeks = [...new Set(dayEntries().map(weekOf))];
  return `<h2>${esc(me().name)}’s history</h2>${weeks.map(n => `<section><div class="dayhead"><h2>Week ${n}</h2><button data-act="share" data-id="${n}">Share with trainer</button></div>
    <p>${esc(weekFacts(n).join(' · '))}</p>${dayEntries().filter(s => weekOf(s) === n).map(s => { const { d, facts } = dayLines(s);
      return `<article><div class="dayhead"><h3>${pretty(s)}</h3><button data-act="open" data-date="${s}">Edit day</button></div>
      <p><strong>${esc(typeFor(s) || 'No plan')}</strong>${workoutDone(s) ? ' ✓ Completed' : ''}</p>${checklist(s)}
      ${facts.length ? `<p class="muted">${esc(facts.join(' · '))}</p>` : ''}${d.after ? `<p class="diary"><strong>After:</strong> ${esc(d.after)}</p>` : ''}${d.next ? `<p class="diary"><strong>Day after:</strong> ${esc(d.next)}</p>` : ''}</article>`; }).join('')}</section>`).join('')
      || '<section><p>Nothing logged yet. Finish a card on the Training page and it will show up here.</p></section>'}
    ${me().assessments.length ? `<section><h2>Fitness assessments</h2>${me().assessments.map(a => `<h3>${esc(a.title)}</h3><div class="scroll"><table><thead><tr><th>Exercise<th>Weight<th>Reps<th>Notes</tr></thead><tbody>${a.rows.map(r =>
      `<tr>${r.map(c => `<td>${esc(c || '–')}`).join('')}</tr>`).join('')}</tbody></table></div>`).join('')}</section>` : ''}`;
}
function accountPage() {
  const people = Object.entries(state.people);
  return `<h2>Who’s training?</h2><ul class="cards plain">${people.map(([k, p]) => `<li class="card habit"><div><h3>${esc(p.name)}</h3><p class="muted">${k === who ? 'Showing now on this device' : 'Own plan, to-dos and history'}</p>
      ${people.length > 1 && k !== who ? `<button class="quiet" data-act="person-delete" data-id="${esc(k)}">Remove</button>` : ''}</div>
      <button data-act="person" data-id="${esc(k)}" aria-pressed="${k === who}" aria-label="Switch to ${esc(p.name)}">${k === who ? tick + 'Selected' : 'Switch'}</button></li>`).join('')}
    <li class="card"><div class="cardbody"><h3>Add someone</h3><p class="muted">They start with ${esc(me().name)}’s exercises, with the weights left blank.</p><form id="person-form"><label class="grow">Name<input name="name" required maxlength="40"></label><button class="main">Add</button></form></div></li></ul>
    <p class="muted">Everyone here shares one sign-in, so each person can see the others’ entries.</p>
    <section><h2>Backup</h2><p>Your entries sync to your private account. A backup gives you your own copy too.</p>
      <div class="actions"><button data-act="export">Download backup</button><label class="file">Restore backup<input type="file" id="import" accept=".json,application/json"></label></div></section>
    <section><h2>Sign out</h2><p>This removes everyone’s plans and history from this device. They stay in your account.</p><button data-act="sign-out">Sign out</button></section>`;
}

function render() {
  stale = false;
  const ready = !!(session() && state);
  document.querySelector('nav').hidden = !ready;
  const chip = document.getElementById('who'); chip.hidden = !ready; if (ready) chip.textContent = me().name;
  if (!ready) { document.getElementById('app').innerHTML = session() ? '<p class="muted">Loading your plan…</p>' : loginPage(); return; }
  document.querySelectorAll('nav button').forEach(b => b.setAttribute('aria-current', b.dataset.tab === tab ? 'page' : 'false'));
  document.getElementById('app').innerHTML = { training: trainingPage, plan: planPage, history: historyPage, account: accountPage }[tab]();
}
const leaveEdit = () => { if (editing && !confirm('Leave without saving your changes to this plan?')) return false; editing = null; return true; };
function workEntry(id) {
  const e = listFor(date, typeFor(date)).find(x => x.id === id);
  // Keep the planned values with the entry, so later plan edits don't rewrite history.
  return editDay(date).work[id] ||= { name: e.name, planWeight: e.weight, planReps: e.reps, sets: [], kg: {}, rp: {} };
}

const actions = {
  tab: b => { if (!leaveEdit()) return; tab = b.dataset.tab; if (tab === 'plan') week = weekOf(date); },
  day: b => { date = b.dataset.date; },
  move: b => { date = clampDate(addDays(date, +b.dataset.n)); },
  open: b => { date = b.dataset.date; tab = 'training'; sub = 'workout'; },
  'go-plan': () => { week = weekOf(date); tab = 'plan'; },
  set: b => { const w = workEntry(b.dataset.id); const i = +b.dataset.i, on = !w.sets[i];
    for (let n = 0; n < i; n++) w.sets[n] ??= false; // no gaps, so it saves cleanly
    w.sets[i] = on;
    // Ticking an untouched set records the numbers it was showing.
    const e = listFor(date, typeFor(date)).find(x => x.id === b.dataset.id);
    if (on && !isSimple(e.id)) { w.kg[i] ||= expected(w, 'kg', i, e.weight); w.rp[i] ||= expected(w, 'rp', i, isCount(e.reps) ? e.reps : ''); }
    opened.delete(date + b.dataset.id); save(); },
  reopen: b => { opened.add(date + b.dataset.id); },
  sub: b => { sub = b.dataset.id; },
  habit: b => { const d = editDay(date); d[b.dataset.id] = !d[b.dataset.id]; save(); },
  person: b => { if (!leaveEdit()) return; who = b.dataset.id; localStorage.setItem('training-person', who); opened.clear(); },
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
  edit: () => { editing = clone(me().plans[week]); },
  copy: b => { editing = clone(me().plans[b.dataset.from]); },
  blank: () => { editing = { schedule: Array(7).fill('Rest'), warmup: '', cooldown: '', gym: [], home: [], notes: [] }; },
  'edit-cancel': () => { leaveEdit(); },
  'edit-save': () => {
    for (const k of ['gym', 'home']) editing[k] = editing[k].filter(e => e.name.trim());
    editing.notes = editing.notes.filter(n => n.trim());
    me().plans[week] = editing; editing = null; save(); say(`Week ${week} saved.`);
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
  if (['tab', 'person', 'open', 'go-plan', 'edit', 'edit-save', 'copy', 'blank'].includes(act)) scrollTo(0, 0);
});

document.addEventListener('input', ev => {
  const el = ev.target, { work, day, edit, id, i, k } = el.dataset;
  if (work) {
    const w = workEntry(id), e = listFor(date, typeFor(date)).find(x => x.id === id);
    w[work][i] = el.value.trim(); save();
    for (const x of document.querySelectorAll(`[data-work="${work}"]`)) if (x.dataset.id === id && +x.dataset.i > +i) {
      x.placeholder = expected(w, work, +x.dataset.i, work === 'kg' ? e.weight : isCount(e.reps) ? e.reps : '') || (work === 'kg' ? '–' : 'How many?');
    }
  }
  else if (day) {
    const n = el.type === 'number' && el.value !== '' ? String(Math.min(day === 'knee' ? 10 : 200000, Math.max(0, Math.round(+el.value)))) : el.value;
    editDay(date)[day] = el.type === 'checkbox' ? el.checked : n; save();
    if (day === 'steps') document.getElementById('step-note').textContent = stepNote(n);
    if (day === 'type') render();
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
  if (ev.target.id === 'person-form') {
    ev.preventDefault();
    const name = new FormData(ev.target).get('name').trim(); if (!name) return;
    const plans = clone(me().plans);
    for (const p of Object.values(plans)) for (const e of [...p.gym, ...p.home]) { e.weight = ''; delete e.flag; }
    const id = newId(); state.people[id] = { name, plans, days: {}, todos: [], assessments: [] }; save(); render(); return;
  }
  if (ev.target.id !== 'todo-form') return;
  ev.preventDefault();
  const f = new FormData(ev.target), text = f.get('text').trim(); if (!text) return;
  me().todos.push({ id: newId(), text, due: f.get('due'), done: false }); save(); render();
  document.querySelector('#todo-form input').focus({ preventScroll: true });
});
document.addEventListener('toggle', ev => { const k = ev.target.dataset?.key; if (k) openRows[ev.target.open ? 'add' : 'delete'](k); }, true);
addEventListener('beforeunload', ev => { if (editing) ev.preventDefault(); });
document.addEventListener('focusout', () => setTimeout(() => { if (stale && !editing && !document.activeElement?.matches('main input, main textarea, main select')) render(); }));
async function signOut() {
  if (!same(state, base) && !await sync() && !confirm('Some changes haven’t synced and will be lost. Sign out anyway?')) return;
  const s = session();
  clearTimeout(timer); localStorage.removeItem(SESSION); localStorage.removeItem(CACHED);
  state = base = null; rev = 0; tab = 'training'; status(''); render();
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
