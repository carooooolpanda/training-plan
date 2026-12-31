'use strict';
// What a week's plan is made of, and how two plans differ. Shared by your own plan and the trainer's side.
// A plan: schedule (one type a day), gym, home and notes, plus optional extras older versions of the app ignore:
//   warm / cool  { type, minutes, level, speed, incline, note }, with warmup / cooldown as the same thing in words
//   acts         [{ id, day, name, minutes, note }]   activities, by day of the week (0 is Monday)
//   also         [{ id, day, type }]                  a second workout on the same day
//   old          [{ dates, plan }]                    how the plan was on days already finished when it changed
//   exercise.per [{ weight, reps }]                   when the sets aren't all the same; exercise.rest is in seconds
const KINDS = { Gym: ['G', 'lilac', 'gym'], Home: ['H', 'lime', 'home'], Activity: ['A', 'peach', 'activity'], Rest: ['R', 'sky', 'rest'], Assessment: ['T', 'lemon', 'assessment'] };
const CARDIO = { Rower: ['minutes', 'level'], Treadmill: ['minutes', 'speed', 'incline'], Bike: ['minutes', 'level'], Stretch: ['minutes'], Other: ['minutes'] };
const num = v => { const n = parseFloat(String(v ?? '').replace(',', '.')); return isNaN(n) ? null : n; };
const slug = s => { const id = s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40); return id in {} ? '' : id; };
const blankPlan = () => ({ schedule: Array(7).fill('Rest'), warmup: '', cooldown: '', gym: [], home: [], notes: [], acts: [], also: [] });

// Everything on one day, in order. The old “Pilates” day counts as an activity.
function partsOf(plan, i) {
  const main = plan?.schedule[i]; if (!main) return [];
  const acts = (plan.acts || []).filter(a => a.day === i).map(a => ({ ...a, type: 'Activity' }));
  const also = (plan.also || []).filter(a => a.day === i).map(a => ({ id: a.id, type: a.type }));
  if (main === 'Pilates') return [{ type: 'Activity', name: 'Pilates', old: true }, ...also, ...acts];
  if (main === 'Activity') return acts.length ? [...acts, ...also] : [{ type: 'Activity', name: '' }, ...also];
  return [{ type: main }, ...also, ...acts];
}
function setParts(plan, i, parts) {
  plan.acts = (plan.acts || []).filter(a => a.day !== i); plan.also = (plan.also || []).filter(a => a.day !== i);
  plan.schedule[i] = parts[0]?.type || 'Rest';
  parts.forEach((p, n) => {
    if (p.type === 'Activity') plan.acts.push({ id: p.id || newId(), day: i, name: p.name || '', minutes: p.minutes ?? '', note: p.note || '' });
    else if (n) plan.also.push({ id: p.id || newId(), day: i, type: p.type });
  });
}
const daysWith = (plan, type) => DAYS.map((_, i) => i).filter(i => partsOf(plan, i).some(p => p.type === type));

// Finished days keep the plan they were done with.
const planAt = s => { const p = me().plans[weekOf(s)]; return p?.old?.find(o => o.dates.includes(s))?.plan || p; };
// What a day holds. Your own choice for the day wins over the plan; choosing the planned type again brings the plan back.
function dayParts(s) {
  const own = getDay(s).type, p = planAt(s); if (!own) return partsOf(p, weekday(s));
  if (own === p?.schedule[weekday(s)]) return partsOf(p, weekday(s));
  const planned = partsOf(p, weekday(s)).filter(x => x.type === own);
  return own === 'Pilates' ? [{ type: 'Activity', name: 'Pilates', old: true }] : planned.length ? planned : [{ type: own, ...(own === 'Activity' && { name: '' }) }];
}
// Everything that gets its own card for one part of a day. Warm up, cool down and activities are tracked like one-set exercises.
function partList(s, part) {
  const p = planAt(s); if (!p) return [];
  if (part.type === 'Home') return p.home;
  if (part.type === 'Activity') { const id = part.id ? 'act-' + part.id : 'act-day'; return [{ id, name: part.name || getDay(s).work[id]?.name || '', act: true, free: !part.name, note: part.note || '', weight: '', reps: String(part.minutes || ''), sets: 1, unit: 'min' }]; }
  if (part.type !== 'Gym') return [];
  const extra = (id, name) => { const note = cardioText(cardioOf(p, id)); return note ? [{ id, name, note, weight: '', reps: '', sets: 1 }] : []; };
  // Something added from the “try” card starts on the day it was added, so earlier workouts stay as they were.
  return [...extra('warmup', 'Warm up'), ...p.gym.filter(e => !e.from || s >= e.from).map(e => isTry(e) ? tryNow(e, getDay(s).work[e.id]) : e), ...extra('cooldown', 'Cool down')];
}
// Older versions of the app mark a whole session done instead of the activity itself.
const doneSets = (e, d) => setsDone(d.work[e.id]) || (e.act && d.sessionDone ? 1 : 0);
// y done, h partly, n not done, f not yet, r rest.
function partState(s, part) {
  if (part.type === 'Rest') return 'r'; const d = getDay(s), miss = s < today() ? 'n' : 'f';
  if (part.type === 'Assessment') return resultsOn(s) ? 'y' : miss;
  const list = partList(s, part).filter(e => !isTry(e)), full = list.filter(e => doneSets(e, d) >= e.sets).length;
  if (!list.length) return d.sessionDone ? 'y' : miss;
  return full === list.length ? 'y' : list.some(e => doneSets(e, d)) ? 'h' : miss;
}
// This week's plan plus the versions kept for finished days from a date on.
const versions = (plan, from = '') => [plan, ...(plan.old || []).filter(o => o.dates.some(d => d >= from)).map(o => o.plan)];
const bare = plan => { const { old, ...p } = plan; return p; };
// Days in this week that a change must leave alone: anything before today, and anything already logged.
const lockedDays = week => DAYS.map((_, i) => addDays(state.program.start, (week - 1) * 7 + i)).filter(s => {
  const d = me().days[s]; return s < today() || !!resultsOn(s) || (d && (d.sessionDone || Object.values(d.work || {}).some(w => setsDone(w) || touched(w))));
});
function putPlan(week, plan) {
  const was = me().plans[week], next = bare(clone(plan));
  if (was) {
    const old = was.old || [], kept = old.flatMap(o => o.dates), dates = lockedDays(week).filter(s => !kept.includes(s));
    if (old.length || dates.length) next.old = dates.length ? [...old, { dates, plan: bare(clone(was)) }] : old;
  }
  me().plans[week] = next;
}

// A new plan can arrive while you train. If it drops something you are logging, that day keeps the plan you were following.
const keepPlan = (p, s, plan) => { const now = p.plans[weekOf(s)]; if (!now || !plan || same(now.old?.find(o => o.dates.includes(s))?.plan || bare(now), bare(plan))) return false; now.old = [{ dates: [s], plan: bare(clone(plan)) }, ...(now.old || [])]; return true; };
function lookIn(data, id, look) { const was = [state, who]; state = data; who = id; try { return look(); } finally { [state, who] = was; } }
function keepStarted(merged, mine, before) {
  for (const id of Object.keys(mine.people)) if (merged.people[id]) for (const [s, d] of Object.entries(mine.people[id].days)) {
    if (same(d.work, before?.people?.[id]?.days?.[s]?.work)) continue; // the other side already knew about these
    const [list, plan] = lookIn(mine, id, () => [listFor(s), planAt(s)]), now = lookIn(merged, id, () => listFor(s)).map(e => e.id);
    const work = merged.people[id].days[s]?.work || {}; // what is still logged once both sides are together
    if (list.some(e => work[e.id] && touched(work[e.id]) && !now.includes(e.id))) keepPlan(merged.people[id], s, plan);
  }
}

// Rest used to be written in the note (“Rest 1 min”). Read it from there until the exercise is next saved.
const REST = /\b(no rest|rest (\d+(?:\.\d+)?) ?(min(?:ute)?s?|sec(?:ond)?s?))\b[.,]? ?/i;
function restOf(e) {
  if (e.rest != null) return e.rest;
  const m = REST.exec(e.note || ''); return !m ? null : m[2] ? Math.round(m[2] * (/^m/i.test(m[3]) ? 60 : 1)) : 0;
}
const noteOf = e => e.rest != null ? e.note || '' : cap((e.note || '').replace(REST, '').trim());
const restText = n => n == null ? '' : n === 0 ? 'No rest' : n % 60 ? `Rest ${n} sec` : `Rest ${n / 60} min`;
const adviceOf = e => [restText(restOf(e)), noteOf(e)].filter(Boolean).join('. ');

// Warm up and cool down in words, and back again. Words that don't fit the fields are kept whole, as `words`.
function cardioText(c) {
  if (!c) return '';
  if (c.words) return c.words;
  const spec = [c.type === 'Other' ? c.name || 'Your choice' : c.type, num(c.minutes) && `${c.minutes} min`, c.level && `level ${c.level}`, c.speed && `speed ${c.speed}`, c.incline && `incline ${c.incline}`].filter(Boolean).join(', ');
  return c.note ? `${spec}. ${c.note}` : spec;
}
function readCardio(text) {
  if (!text?.trim()) return null;
  const [, first, rest] = /^([^]*?)(?:\. ([^]*))?$/.exec(text.trim()), get = re => { const m = re.exec(first); return m ? m[1] : ''; };
  const type = /\brow/i.test(first) ? 'Rower' : /treadmill/i.test(first) ? 'Treadmill' : /bike|cycl/i.test(first) ? 'Bike' : /stretch/i.test(first) ? 'Stretch' : 'Other';
  const c = { type, minutes: get(/(\d+(?:\.\d+)?)\s*min/i), incline: get(/incline\D{0,10}(\d+(?:\.\d+)?)/i), speed: get(/speed\D{0,6}(\d+(?:\.\d+)?)/i), note: (rest || '').replace(/\.$/, '') };
  c.level = c.incline ? '' : get(/level\D{0,4}(\d+)/i);
  if (type === 'Other') c.name = cap(first.replace(/[,(]?\s*\d+(\.\d+)?\s*min.*/i, '').replace(/\s+for$/i, '').trim()).slice(0, 40);
  const plain = s => s.toLowerCase().replace(/[\s.,;]+/g, ' ').trim();
  if (plain(cardioText(c)) !== plain(text)) c.words = text.trim();
  return c;
}
// Written warm ups keep their words when only a number changes: the number is changed inside the words, but only if it is
// clear which one. “5-10 min”, “2 x 5 min” or two times in one text are left alone.
const NUM = '(\\d+(?:\\.\\d+)?)(?![\\d.,]*\\d|\\s*(?:[-–—→x×/&]|(?:up )?to|or|and)\\s*\\d|\\s*,\\s*\\d+(?:\\.\\d+)?(?![\\d.]|\\s*(?:min|sec|rep|km|%)))', IN_WORDS = { minutes: '(^|[^\\d.,])' + NUM + '(?=\\s*min)', incline: '(incline\\D{0,10})' + NUM, speed: '(speed\\D{0,6})' + NUM, level: '(level\\D{0,4})' + NUM };
function newWords(was, c) {
  if (!was.words || c.type !== was.type || (c.name || '') !== (was.name || '')) return '';
  let text = was.words;
  for (const k of Object.keys(IN_WORDS)) if ((c[k] || '') !== (was[k] || '')) {
    const all = [...text.matchAll(new RegExp(IN_WORDS[k], 'gi'))], [hit] = all;
    if (!num(c[k]) || all.length !== 1 || hit[2] !== was[k] || /\d\s*(?:[-–—→x×/&]|(?:up )?to|or|and)\s*$/i.test(text.slice(0, hit.index) + hit[1])) return '';
    text = text.slice(0, hit.index) + hit[1] + c[k] + text.slice(hit.index + hit[0].length);
  }
  return text;
}
const cardioOf = (plan, k) => (k === 'warmup' ? plan.warm : plan.cool) || readCardio(plan[k]);
function setCardio(plan, k, c) { plan[k === 'warmup' ? 'warm' : 'cool'] = c; plan[k] = cardioText(c); }
const cardioLine = c => !c ? ['None yet', ''] : [c.type === 'Other' ? c.name || 'Your choice' : c.type, num(c.minutes) ? `${c.minutes} min` : ''];

// One entry per set, whether or not they are all the same.
const setsOf = e => Array.from({ length: +e.sets || 1 }, (_, i) => e.per?.[i] || { weight: e.weight || '', reps: e.reps || '' });
const isMax = r => !!r && !isCount(r);
const uniq = list => list.every(x => x === list[0]) ? [list[0]] : list;
const kgWords = (e, w) => { const [l, r] = String(w).split('/'); return isSided(e.name) && r && l.trim() !== r.trim() ? `L ${l.trim()}, R ${r.trim()}` : l.trim(); };
const kgText = e => { const w = setsOf(e).map(s => s.weight).some(Boolean) ? uniq(setsOf(e).map(s => kgWords(e, s.weight) || '–')) : []; return w.length ? `${w.join(isSided(e.name) && w.length > 1 ? ' · ' : ', ')} kg` : ''; };
const repsText = e => { const r = uniq(setsOf(e).map(s => s.reps)); return isMax(r[0]) ? isTimed(e.name) ? 'Max time' : 'Max reps' : r.filter(Boolean).length ? `${r.map(x => x || '–').join(', ')} ${unitOf(e)}` : ''; };
const setsText = e => `${e.sets} ${e.sets == 1 ? 'set' : 'sets'}`;
// Two short lines for a plan row: the weight with sets × reps under it, or the reps with the sets under it.
function planLines(e) {
  if (isTry(e)) return ['Your choice', ''];
  const kg = kgText(e), r = repsText(e), reps = uniq(setsOf(e).map(s => s.reps));
  return kg ? [kg, isMax(reps[0]) ? `${e.sets} × max` : reps.filter(Boolean).length ? `${e.sets} × ${reps.join(', ')}` : setsText(e)] : [r || setsText(e), r ? setsText(e) : ''];
}
// Store sets back in the smallest form: per-set values only when they really differ.
function packSets(e, list) {
  e.sets = list.length; e.weight = list[0].weight; e.reps = list[0].reps;
  if (list.every(s => s.weight === e.weight && s.reps === e.reps)) delete e.per; else e.per = list;
  delete e.flag;
}

// What changed between two plans, in words a person would use.
const mean = list => { const n = list.map(num).filter(x => x != null); return n.length ? n.reduce((a, b) => a + b) / n.length : null; };
const meanKg = e => mean(setsOf(e).flatMap(s => String(s.weight).split('/')));
const meanReps = e => mean(setsOf(e).map(s => isMax(s.reps) ? null : s.reps));
function exerciseDiff(a, b) {
  const out = [], add = (from, to, tag, up) => out.push({ from, to, tag, up });
  if (a.name !== b.name) add(a.name, b.name, 'Renamed');
  if (kgText(a) !== kgText(b)) { const x = meanKg(a), y = meanKg(b); add(kgText(a) || 'No weight', kgText(b) || 'no weight', x == null || y > x ? 'Heavier' : y == null || y < x ? 'Lighter' : 'Changed', x == null || y > x); }
  if (repsText(a) !== repsText(b)) { const x = meanReps(a), y = meanReps(b), u = { reps: ['More reps', 'Fewer reps'] }[unitOf(b)] || ['Longer', 'Shorter']; add(repsText(a) || 'No reps', repsText(b) || 'no reps', x == null || y == null ? 'Changed' : u[y > x ? 0 : 1], y > x); }
  if (+a.sets !== +b.sets) add(setsText(a), setsText(b), +b.sets > +a.sets ? 'More sets' : 'Fewer sets', +b.sets > +a.sets);
  if ((restOf(a) ?? '') !== (restOf(b) ?? '')) add(restText(restOf(a)) || 'No rest time', (restText(restOf(b)) || 'no rest time').toLowerCase(), (restOf(b) || 0) > (restOf(a) || 0) ? 'More rest' : 'Less rest');
  if (noteOf(a) !== noteOf(b)) add('', noteOf(b) || 'Note removed', 'Note');
  for (const k of ['equipment', 'muscles']) if ((a[k] || '') !== (b[k] || '')) add('', b[k] ? `${cap(k)}: ${b[k]}` : `${cap(k)} removed`, 'Details');
  return out;
}
const dayText = (plan, i) => partsOf(plan, i).map(p => p.type === 'Activity' ? p.name || 'Activity' : p.type).join(' + ') || 'Rest';
const titleOf = e => isTry(e) ? 'Try something new' : e.name;
function planDiff(a, b) {
  const out = []; if (!a || !b) return out;
  for (const k of ['gym', 'home']) {
    const was = new Map(a[k].map(e => [e.id, e])), now = new Set(b[k].map(e => e.id));
    for (const e of b[k]) {
      if (!was.has(e.id)) { out.push({ id: e.id, k, name: titleOf(e), from: '', to: planLines(e).filter(Boolean).join(', '), tag: 'New', up: true }); continue; }
      const d = exerciseDiff(was.get(e.id), e).filter(x => !isTry(e) || x.tag === 'Note'); if (d.length) out.push({ id: e.id, k, name: titleOf(e), from: d[0].from, to: d[0].to, more: d.slice(1), tag: d[0].tag, up: d[0].up });
    }
    for (const e of a[k]) if (!now.has(e.id)) out.push({ id: e.id, k, name: titleOf(e), from: planLines(e)[0], to: 'removed', tag: 'Removed' });
    const order = (p, other) => p[k].map(e => e.id).filter(id => other[k].some(e => e.id === id));
    if (!same(order(a, b), order(b, a))) out.push({ id: k + '-order', k, name: `${cap(k)} order`, from: '', to: 'New order', tag: 'Moved' });
  }
  for (const [k, name] of [['warmup', 'Warm up'], ['cooldown', 'Cool down']]) {
    const x = cardioText(cardioOf(a, k)), y = cardioText(cardioOf(b, k)); if (x !== y) out.push({ id: k, k, name, from: x || 'None', to: y || 'none', tag: 'Changed' });
  }
  const moved = DAYS.map((_, i) => i).filter(i => dayText(a, i) !== dayText(b, i));
  for (const i of moved) out.push({ id: 'day' + i, k: 'days', name: pretty(addDays(state.program.start, i), { weekday: 'long' }), from: dayText(a, i), to: dayText(b, i), tag: 'Day' });
  for (const x of b.acts || []) { const o = (a.acts || []).find(y => y.day === x.day && y.name === x.name); if (o && (String(o.minutes) !== String(x.minutes) || o.note !== x.note)) out.push({ id: x.id, k: 'acts', name: x.name, from: o.minutes ? `${o.minutes} min` : '', to: String(o.minutes) !== String(x.minutes) ? `${x.minutes || '–'} min` : x.note || 'Note removed', tag: 'Changed' }); }
  if (a.notes.join('\n') !== b.notes.join('\n')) out.push({ id: 'notes', k: 'notes', name: 'Note for the week', from: '', to: b.notes.join(' ') || 'Removed', tag: 'Note' });
  return out;
}
// Two versions of the same week, both changed since `base`: keep the changes from each. An exercise, the days, the warm up,
// the cool down or the note changed on both sides is a clash, where `mine` is used unless the person chooses otherwise.
function mixPlans(base, mine, theirs) {
  const plan = clone(theirs), clash = [], pick = (b, m, t, key) => same(m, b) || same(m, t) ? t : same(t, b) ? m : (clash.push(key), m);
  for (const keys of [['schedule', 'acts', 'also'], ['warmup', 'warm'], ['cooldown', 'cool'], ['notes']]) {
    const [b, m, t] = [base, mine, theirs].map(p => keys.map(k => p[k])), v = pick(b, m, t, keys[0]);
    keys.forEach((k, i) => { if (v[i] === undefined) delete plan[k]; else plan[k] = clone(v[i]); });
  }
  for (const k of ['gym', 'home']) {
    const [b, m, t] = [base, mine, theirs].map(p => new Map(p[k].map(e => [e.id, e]))), ids = p => p[k].map(e => e.id);
    const order = same(ids(theirs), ids(base)) ? [mine, theirs] : [theirs, mine];
    plan[k] = [...new Set(order.flatMap(ids))].map(id => pick(b.get(id), m.get(id), t.get(id), id)).filter(Boolean).map(clone);
  }
  return { plan, clash };
}
const inClash = (clash, x) => clash.includes(x.k === 'days' || x.k === 'acts' ? 'schedule' : x.id);
// The jumps worth asking about before a plan is sent.
function oddJumps(a, b) {
  const out = []; if (!a) return out;
  for (const k of ['gym', 'home']) for (const e of b[k]) {
    const o = a[k].find(x => x.id === e.id); if (!o) continue;
    const x = meanKg(o), y = meanKg(e), r = meanReps(o), t = meanReps(e);
    if (x && y && ((y >= x * 1.6 && y - x >= 4) || y <= x * .5)) out.push({ id: e.id, k, name: e.name, from: kgText(o), to: kgText(e) });
    else if (r && t && (t >= r * 2.5 || t <= r * .3)) out.push({ id: e.id, k, name: e.name, from: repsText(o), to: repsText(e) });
  }
  return out;
}

// How one exercise went, week by week.
function planIn(id, week) { const p = me().plans[week]; return p && [...p.gym, ...p.home].find(e => e.id === id); }
function goalOf(w, e, i) { const per = w?.planPer || (w ? null : e?.per); return per?.[i] || { weight: w?.planWeight ?? e?.weight ?? '', reps: w?.planReps ?? e?.reps ?? '' }; }
function setResult(name, w, e, i) {
  const goal = goalOf(w, e, i), sides = sidesOf(name).map(([k, r], n) => {
    const kg = num(typed(w, k, i)), reps = num(typed(w, r, i)), all = String(goal.weight || '').split('/'), want = num(all[n] ?? all[0]);
    const enough = isMax(goal.reps) || !num(goal.reps) ? true : reps != null && reps >= num(goal.reps);
    return { kg, reps, full: enough && !!w?.sets?.[i], ok: enough && (want == null || (kg != null && kg >= want)) };
  });
  return { done: !!w?.sets?.[i], sides, ok: !!w?.sets?.[i] && sides.every(s => s.ok) };
}
function exerciseWeeks(id, name) {
  const out = [], now = weekOf(clampDate(today()));
  for (let n = 1; n <= now; n++) {
    const days = [];
    for (let i = 0; i < 7; i++) {
      const s = addDays(state.program.start, (n - 1) * 7 + i); if (s > today() || typeFor(s) === 'Assessment') continue;
      const e = listFor(s, typeFor(s)).find(x => x.id === id), w = me().days[s]?.work[id];
      if (!e && !(w && touched(w))) continue;
      if (s === today() && !(w && touched(w))) continue; // today isn't missed yet
      const sets = Math.max(+(e?.sets || 0), w?.sets?.length || 0);
      days.push({ s, i, e, w, sets: Array.from({ length: sets }, (_, k) => setResult(name, w, e, k)) });
    }
    if (!days.length) continue;
    const all = days.flatMap(d => d.sets), kg = all.some(x => x.sides.some(y => y.kg)), best = sidesOf(name).map((_, k) => {
      const v = all.filter(x => x.done && (kg ? x.sides[k].full : true)).map(x => kg ? x.sides[k].kg : x.sides[k].reps).filter(x => x != null && x > 0); return v.length ? Math.max(...v) : null;
    });
    out.push({ n, days, kg, best, planned: all.length, good: all.filter(x => x.ok).length, spec: planIn(id, n) || days[0].e });
  }
  return out;
}
