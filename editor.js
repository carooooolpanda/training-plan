'use strict';
// Writing a week's plan: used for your own plan, and by a trainer for the people they train.
// ed is the plan being written; pop is the pop-up on top of it. Both live outside the page, so a redraw never loses them.
const DRAFTS = 'training-drafts';
let ed = null, pop = null, undone = null, toTop = false, picking = null;

const G = { left: 'M15 6l-6 6 6 6', right: 'M9 6l6 6-6 6', plus: 'M12 5v14M5 12h14', x: 'M6 6l12 12M18 6L6 18', down: 'M6 9l6 6 6-6', note: 'M5 5h14v10h-7l-4 4v-4H5z', cal: 'M5 5h14v15H5zM5 10h14M9 3v4M15 3v4', find: 'M10.5 17a6.5 6.5 0 100-13 6.5 6.5 0 000 13zM15.5 15.5L20 20', drag: 'M5 9h14M5 15h14', pen: 'M4 20l1-4L16 5l3 3L8 19z' };
const weekDate = (week, i) => addDays(state.program.start, (week - 1) * 7 + i);
const monthOf = s => pretty(s, { month: 'long' });
const weekDates = week => { const a = weekDate(week, 0), b = weekDate(week, 6); return `${parse(a).getDate()}${monthOf(a) === monthOf(b) ? '' : ' ' + monthOf(a)} to ${parse(b).getDate()} ${monthOf(b)}`; };
const plural = (n, one, many) => `${n} ${n === 1 ? one : many || one + 's'}`;
const slimTop = (title, small, back, extra = '') => `<header class="slim"><button class="bk" data-act="${back}" aria-label="Back">${arrow(G.left)}</button>${extra}<div><b role="heading" aria-level="1">${title}</b>${small ? `<small>${small}</small>` : ''}</div></header><div class="hero mini"></div>`;
const drawer = (key, tag, small, open, body, act = 'drawer') => `<li class="sheetcard ${open ? 'open' : ''}"><button class="cardhead" data-act="${act}" data-id="${key}" aria-expanded="${!!open}"><span><b>${tag}</b><small>${small}</small></span></button>${open ? `<div class="cardbody w vb">${body}</div>` : ''}</li>`;

// The week as seven squares. Two things on one day split the square.
function daySquares(plan, week, done = []) {
  return `<span class="d-g">${DAYS.map((n, i) => {
    const parts = plan ? partsOf(plan, i).slice(0, 2) : [], [a, b] = parts.map(p => KINDS[p.type] || KINDS.Rest);
    const sq = done.includes(i) ? `<i class="d-sq s-dn">${tick}</i>` : !a ? '<i class="d-sq zq"></i>' : b ? `<i class="d-sq sq2"><em class="${a[1]}">${a[0]}</em><em class="${b[1]}">${b[0]}</em></i>` : `<i class="d-sq ${a[1]}">${a[0]}</i>`;
    return `<span><em class="sr">${esc(n)}: ${esc(plan ? dayText(plan, i) : 'nothing yet')}${done.includes(i) ? ', finished' : ''}. </em><small aria-hidden="true">${n[0]}</small>${sq.replace('<i ', '<i aria-hidden="true" ')}</span>`;
  }).join('')}</span>`;
}
function dayCounts(plan) {
  const n = {}; DAYS.forEach((_, i) => partsOf(plan, i).forEach(p => { n[p.type] = (n[p.type] || 0) + 1; }));
  return `<span class="d-k d-k2">${Object.entries(KINDS).filter(([k]) => n[k]).map(([k, [, c, word]]) => `<span><i class="${c}"></i>${k === 'Activity' ? plural(n[k], 'activity', 'activities') : k === 'Assessment' ? plural(n[k], word) : `${n[k]} ${word}`}</span>`).join('')}</span>`;
}
const changeList = list => `<ul class="plain">${list.map(c => `<li><span class="g"><b>${esc(c.name)}</b>${[c, ...(c.more || [])].map(x => `<small>${x.from ? `${esc(x.from)} → ` : ''}<strong>${esc(x.to)}</strong></small>`).join('')}</span><i class="tagx ${c.up === false ? 'peach' : c.up ? 'sky' : 'plaintag'}">${esc(c.tag)}</i></li>`).join('')}</ul>`;

// ---- Drafts: kept on this device as you go, and for a trainer also in their account, so they can carry on elsewhere.
const allDrafts = () => { const d = readJson(DRAFTS); return d && d.user === session()?.user ? d.list : {}; };
const draftKey = (owner, week) => `${owner || 'me-' + who}|${week}`;
function setDraft(key, v) {
  const list = allDrafts(); if (v) list[key] = v; else delete list[key];
  try { localStorage.setItem(DRAFTS, JSON.stringify({ user: session()?.user, list })); } catch (e) { say('This device couldn’t store the draft. Finish and send it before closing the app.'); }
}
const draftFor = (owner, week) => allDrafts()[draftKey(owner, week)];
let draftTimer = 0;
const draftAt = (owner, week) => `plan_drafts?owner=eq.${owner}&week=eq.${week}`;
async function pushDraft(owner, week, d) {
  try {
    const body = { data: d, updated_at: new Date().toISOString() };
    if (!(await api(draftAt(owner, week), { method: 'PATCH', body: JSON.stringify(body) })).length) await api('plan_drafts', { method: 'POST', body: JSON.stringify({ owner, week, ...body }) });
  } catch (e) { /* still on this device; it is sent again with the next change */ }
}
function keepDraft() {
  const { owner, week, plan, base, doc, asks, unread, okay, from } = ed, d = { plan, base, doc, asks, unread, okay, from, at: Date.now() };
  ed.saved = true; setDraft(draftKey(owner, week), d);
  if (owner) { clearTimeout(draftTimer); draftTimer = setTimeout(() => pushDraft(owner, week, d), 1200); }
}
function dropDraft(owner, week) {
  clearTimeout(draftTimer); setDraft(draftKey(owner, week), null);
  if (owner) api(draftAt(owner, week), { method: 'DELETE' }).catch(() => {});
}
async function loadDrafts() {
  if (!sharedWithMe.some(s => s.person.canPlan)) return;
  const got = await api('plan_drafts?select=owner,week,data');
  for (const r of got) { const mine = draftFor(r.owner, r.week); if (isObj(r.data) && validDraft(r.data) && (!mine || mine.fresh || mine.at < r.data.at)) setDraft(draftKey(r.owner, r.week), r.data); }
}
// A draft made for someone because sending failed. It never replaces one already written on another device.
async function newDraft(o) {
  try { await api('plan_drafts', { method: 'POST', body: JSON.stringify({ owner: o.owner, week: o.week, data: o.draft, updated_at: new Date().toISOString() }) }); }
  catch (e) { if (e.message !== 'data 409') return; setDraft(draftKey(o.owner, o.week), null); o.why = 'You already have a draft for that week.'; await loadDrafts().catch(() => {}); }
}
const validDraft = d => isObj(d.plan) && [d.plan.schedule, d.plan.gym, d.plan.home, d.plan.notes].every(Array.isArray);

// ---- Starting
// Run something with the right person's data in place: a trainer's editor reads the person they train.
function inEd(fn) { const s = ed?.owner && sharedWithMe.find(x => x.owner === ed.owner); return s ? swap(s, fn) : fn(); }
const edName = () => ed.owner ? sharedWithMe.find(x => x.owner === ed.owner)?.person.name || 'them' : me().name;
const plansBefore = week => Object.keys(me().plans).map(Number).filter(n => n < week).sort((a, b) => b - a);
function beginEdit(owner, week, how, extra = {}) {
  ed = { owner, week, plan: null, base: null, asks: {}, doc: null, unread: [], okay: [], from: null, open: {}, step: 'plan', ...extra };
  inEd(() => {
    const now = me().plans[week]; ed.base = now ? bare(clone(now)) : null;
    const d = how === 'draft' && draftFor(owner, week);
    if (d) Object.assign(ed, clone({ plan: d.plan, base: d.base, doc: d.doc || null, asks: d.asks || {}, unread: d.unread || [], okay: d.okay || [], from: d.from || null, saved: true }));
    else if (how === 'edit') ed.plan = bare(clone(now));
    else if (how === 'copy') { ed.from = plansBefore(week)[0]; ed.plan = bare(clone(me().plans[ed.from])); ed.plan.acts?.forEach(a => { a.id = newId(); }); ed.plan.also?.forEach(a => { a.id = newId(); }); ed.plan.schedule = ed.plan.schedule.map(t => t === 'Assessment' ? 'Rest' : t); }
    else if (!extra.plan) { ed.plan = { ...blankPlan(), schedule: Array(7).fill('') }; }
    else ed.plan = extra.plan;
    ed.plan.acts ||= []; ed.plan.also ||= [];
  });
  if (how === 'copy' || how === 'blank' || how === 'doc') keepDraft();
  if (how === 'doc') ed.open = { Gym: true };
  pop = null; undone = null; toTop = true;
}
function closeEdit() { if (ed?.owner && ed.saved) { const d = draftFor(ed.owner, ed.week); if (d) { clearTimeout(draftTimer); pushDraft(ed.owner, ed.week, d); } } ed = pop = undone = null; toTop = true; }
// What this plan is compared with: the version already sent, or the latest earlier week.
const against = () => ed.base || me().plans[plansBefore(ed.week)[0]] || null;
const againstName = () => ed.base ? '' : plansBefore(ed.week)[0] ? `Week ${plansBefore(ed.week)[0]}` : '';
// Days that can't be changed any more, as 0–6.
const doneDays = () => ed.base ? lockedDays(ed.week).map(s => weekday(s)) : [];

// ---- The plan page
// What was really done last time, for the grey line under each name.
function lastDone(e) {
  const s = Object.keys(me().days).filter(s => s < weekDate(ed.week, 0) || s <= today()).sort().reverse().find(s => typeFor(s) !== 'Assessment' && setsDone(me().days[s].work[e.id]));
  if (!s) return '';
  const w = me().days[s].work[e.id], on = w.sets.map((x, i) => x ? i : -1).filter(i => i >= 0), sided = isSided(e.name);
  const range = k => { const v = on.map(i => num(typed(w, k, i))).filter(x => x != null && x > 0); if (!v.length) return ''; const a = Math.min(...v), b = Math.max(...v); return a === b ? `${a}` : `${a}–${b}`; };
  if (sided && range('kg') && range('kgR')) return `L ${range('kg')}, R ${range('kgR')} kg`;
  return range('kg') ? `${range('kg')} kg` : range('rp') ? `${range('rp')} ${unitOf({ name: e.name, unit: w.unit || e.unit })}` : '';
}
const planRow = (act, id, kind, name, small, [big, under], cls = '', askText = '') => `<button class="w-r" data-act="${act}" data-id="${esc(id)}" data-i="${kind}"><span class="v-n"><b>${esc(name)}</b>${small ? `<small>${esc(small)}</small>` : ''}</span><span class="w-4 ${askText ? 'ask' : cls}"><b>${esc(big)}</b>${askText || under ? `<small>${esc(askText || under)}</small>` : ''}</span></button>`;
const nameOf = titleOf;
// Changes are only marked against a plan this one started from.
const marked = () => ed.base || ed.from ? against() : null;
function workoutBody(kind) {
  const key = kind.toLowerCase(), cmp = marked(), list = ed.plan[key], doc = ed.doc;
  const changed = e => { const o = cmp?.[key].find(x => x.id === e.id); return cmp && !doc && !isTry(e) && (!o || exerciseDiff(o, e).length) ? 'chg' : ''; };
  const cardio = k => { const c = cardioOf(ed.plan, k), o = cmp && cardioText(cardioOf(cmp, k)); return planRow('ed-cardio', k, '', k === 'warmup' ? 'Warm up' : 'Cool down', doc?.[k] || '', cardioLine(c), cmp && !doc && o !== cardioText(c) ? 'chg' : '', ed.asks[k]); };
  const past = !doc && list.some(e => lastDone(e));
  const head = doc || past || ed.base || cmp ? `<div class="w-r v-h"><span>${doc ? 'In document' : past ? `Last ${key} day` : ''}</span><span>Week ${ed.week} plan</span></div>` : '';
  return `${head}${kind === 'Gym' ? cardio('warmup') : ''}${list.map(e => planRow('ed-ex', e.id, key, nameOf(e), doc ? doc[e.id] : lastDone(e), planLines(e), changed(e), ed.asks[e.id])).join('')}${kind === 'Gym' ? cardio('cooldown') : ''}
    <div class="q-two o-two"><button class="second q-add" data-act="ed-add" data-id="${key}">${arrow(G.plus)}Add exercise</button><button class="second q-add" data-act="ed-order" data-id="${key}" ${list.length < 2 ? 'disabled' : ''}>Change order</button></div>`;
}
const actsOf = plan => DAYS.flatMap((_, i) => partsOf(plan, i).map((p, n) => ({ ...p, i, n }))).filter(p => p.type === 'Activity');
const actRow = a => planRow('ed-act', `${a.i}-${a.n}`, '', a.name || 'Choose an activity', pretty(weekDate(ed.week, a.i), { weekday: 'short', day: 'numeric' }), [a.minutes ? `${a.minutes} min` : 'Set minutes', ''], '', ed.asks[a.id] || (a.name ? '' : 'Choose one'));
function editorBody() {
  const p = ed.plan, cmp = marked(), acts = actsOf(p), diff = cmp && !ed.doc ? planDiff(cmp, p) : [], locked = doneDays();
  const count = (k, n) => { const c = diff.filter(x => x.k === k || (k === 'gym' && /warmup|cooldown/.test(x.k))).length; return `${n ? plural(n, 'exercise') : 'No exercises yet'}${c ? `, ${c} changed` : ''}`; };
  const vague = acts.find(a => ed.asks[a.id]);
  const days = `<button class="d-row" data-act="ed-days"><span class="d-in"><b>Days</b>${daySquares(p, ed.week, locked)}${locked.length ? '' : dayCounts(p)}</span>${arrow(G.right)}</button>`;
  return `${lockNote(locked)}${days}
    <ol class="stack plain cds wkc pl3">${['Gym', 'Home'].map(k => { const key = k.toLowerCase(); return drawer(k, k, count(key, p[key].filter(e => !isTry(e)).length), ed.open[k], ed.open[k] ? workoutBody(k) : '', 'ed-drawer'); }).join('')}
    ${drawer('Activities', 'Activities', vague ? `<span class="askt">${esc(ed.asks[vague.id])}</span>` : acts.length ? plural(acts.length, 'activity', 'activities') : 'None yet', ed.open.Activities, ed.open.Activities ? `${acts.map(actRow).join('')}<button class="second q-add" data-act="ed-days">${arrow(G.plus)}Add activity</button>` : '', 'ed-drawer')}</ol>
    <button class="d-row" data-act="ed-note"><span class="d-in"><b>Note for the week</b><small class="d-s">${esc(p.notes.join(' ')) || 'None yet'}</small></span>${arrow(G.right)}</button>
    ${ed.unread.length ? `<section class="lemon chk"><h2>Not read from your document</h2><p>Add these yourself if they matter:</p><ul>${ed.unread.map(x => `<li>${esc(x)}</li>`).join('')}</ul></section>` : ''}`;
}
function lockNote(locked) {
  if (!locked.length) return '';
  const next = DAYS.map((_, i) => i).find(i => !locked.includes(i)), names = locked.map(i => DAYS[i]);
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)} are` : `${names[0]} is`;
  return `<div class="s-lk"><b>${next == null ? 'This week is finished' : `Changes start on ${pretty(weekDate(ed.week, next), { weekday: 'long' })}`}</b><small>${list} done, so ${names.length > 1 ? 'they stay as they were' : 'it stays as it was'}.</small></div>`;
}
const askCount = () => Object.keys(ed.asks).length;
function editorPage() {
  if (ed.step === 'check') return checkPage();
  const n = askCount(), name = esc(edName()), changed = !!ed.base;
  const small = ed.doc ? `From your document${n ? `. ${plural(n, 'thing')} to check` : '. All checked'}` : ed.owner ? changed ? `${name} has the plan already` : `Draft saved. ${name} can’t see it yet` : changed ? planFrom(ed.week) : 'Draft saved on this phone';
  const go = ed.owner ? changed && !ed.also ? 'Send changes' : 'Check plan' : changed ? 'Save changes' : 'Save plan';
  return `${slimTop(`${changed ? 'Edit ' : ''}Week ${ed.week}${changed ? '' : ' plan'}`, small, 'ed-close')}<div class="sheet">${inEd(editorBody)}</div>
    <div class="sendbar"><button class="main" data-act="ed-go" ${ed.busy ? 'disabled' : ''}>${ed.busy ? 'Sending…' : go}</button></div>${undone ? `<div class="x-u" role="status"><span>${esc(undone.name)} removed</span><button class="undo" data-act="ed-undo">Undo</button></div>` : ''}${popup()}`;
}
const planFrom = week => { const by = me().sent?.[week]?.by; return by ? `From ${esc(by)}` : 'Your plan'; };

// ---- The same new week for someone else you train. Only if they let you write their plan and have nothing for that week yet.
// They keep their own weights. Of the plan only names, numbers and days are copied: anything typed freely was written for
// one person and can say something private.
const onlyNumber = v => { const n = num(v); return n == null ? '' : String(n); };
// “8-12”, “30 sec”: the number at the start, and the unit only if it comes straight after it. If more numbers belong to it,
// as in “3 x 10”, “3 sets of 10” or “1:30”, it is left blank for the trainer to fill in: no number is better than a wrong one.
function readReps(v, name) {
  const text = String(v ?? '').trim(); if (/^(?:max|as many|amrap|(?:to|until|till) failure)/i.test(text)) return { reps: isTimed(name) ? 'Max time' : 'Max reps' };
  const m = /^(\d+(?:\.\d+)?)(?:\s*(?:[-–—]|to)\s*(\d+(?:\.\d+)?))?(?:\s*(s|min)(?:ecs?|econds?|s|utes?)?\b)?/i.exec(text), rest = m ? text.slice(m[0].length) : '';
  if (!m || /^\s*(?:[x×*:/+→]|sets?\b|rounds?\b|times\b|m\b|(?:[-–—&]|to|or|and)?\s*\d|,\s*\d+(?:\.\d+)?(?![\d.]|\s*(?:min|s(?:ec)?s?\b|sec|set)))/i.test(rest)) return { reps: '' };
  return { reps: m[2] ? `${m[1]}-${m[2]}` : m[1], unit: m[3] && (/^s/i.test(m[3]) ? 'sec' : 'min') };
}
function planForMe(plan) {
  const past = Object.keys(me().plans).map(Number).sort((a, b) => b - a).map(n => me().plans[n]), own = past.flatMap(p => [...p.gym, ...p.home]).filter(e => !isTry(e)), out = blankPlan();
  for (const kind of ['gym', 'home']) {
    const used = new Set();
    out[kind] = plan[kind].map(e => {
      if (isTry(e)) return { id: e.id, name: e.name, weight: '', reps: '', sets: 1, note: '' };
      const mine = own.find(x => !used.has(x.id) && x.name.trim().toLowerCase() === e.name.trim().toLowerCase()), was = mine ? setsOf(mine) : [];
      const id = mine ? mine.id : newId(), rest = restOf(e); used.add(id);
      const x = { id, name: mine ? mine.name : e.name, weight: '', reps: '', sets: 1, note: mine ? noteOf(mine) : '' };
      if (rest != null) x.rest = rest; const written = readReps(e.reps, e.name).unit, unit = ['reps', 'sec', 'min'].includes(e.unit) ? e.unit : written;
      if (unit) x.unit = unit; for (const k of ['equipment', 'muscles']) if (mine?.[k]) x[k] = mine[k];
      packSets(x, setsOf(e).map((s, i) => ({ weight: String((was[i] || was.at(-1))?.weight ?? ''), reps: readReps(s.reps, e.name).reps })));
      return x;
    });
  }
  for (const k of ['warmup', 'cooldown']) {
    // “Other” is typed freely, so then they keep the one they had.
    const c = cardioOf(plan, k), use = c?.type === 'Other' ? past[0] && cardioOf(past[0], k) : c && { type: c.type, minutes: onlyNumber(c.minutes), level: onlyNumber(c.level), speed: onlyNumber(c.speed), incline: onlyNumber(c.incline), note: '' };
    if (use) setCardio(out, k, clone(use));
  }
  out.schedule = [...plan.schedule]; out.acts = (plan.acts || []).map(a => ({ id: newId(), day: a.day, name: a.name, minutes: onlyNumber(a.minutes), note: '' })); out.also = (plan.also || []).map(a => ({ id: newId(), day: a.day, type: a.type }));
  return evenPlan(out);
}
function others() {
  // Someone already chosen stays chosen if the first person’s week changed meanwhile.
  if (!ed.owner || (ed.base && !ed.also)) return [];
  const start = inEd(() => weekDate(ed.week, 0)), plan = readyPlan();
  return sharedWithMe.filter(s => s.role === 'trainer' && s.person.canPlan && s.owner !== ed.owner).map(s => as(s, () => {
    const week = Array.from({ length: state.program.weeks }, (_, i) => i + 1).find(n => weekDate(n, 0) === start);
    if (!week || me().plans[week] || draftFor(s.owner, week)) return null;
    const theirs = planForMe(plan), both = ['gym', 'home'].flatMap(k => theirs[k].map((e, i) => [e, plan[k][i]])), lack = k => ([e, was]) => setsOf(e).some((s, i) => !s[k] && setsOf(was)[i][k]), kg = lack('weight'), reps = lack('reps');
    const blank = both.filter(x => kg(x) || reps(x)).length, what = [both.some(kg) && 'a weight', both.some(reps) && 'reps'].filter(Boolean).join(' or ');
    return { owner: s.owner, name: s.person.name, week, plan: theirs, blank, what };
  })).filter(Boolean);
}
const alsoTo = () => others().filter(o => ed.also?.includes(o.owner));
// Chosen, but it turned out not to be possible any more.
function whyNot(owner, start) {
  const s = sharedWithMe.find(x => x.owner === owner && x.role === 'trainer');
  if (!s?.person.canPlan) return 'They no longer let you write their plan.';
  return as(s, () => Object.keys(me().plans).some(n => weekDate(+n, 0) === start)) ? 'They already have a plan for that week.' : 'You already have a draft for that week.';
}
const alsoBox = list => list.length ? `<div class="group">${list.map(o => `<button class="row" role="switch" data-act="ed-also" data-id="${esc(o.owner)}" aria-checked="${!!ed.also?.includes(o.owner)}" ${ed.busy ? 'disabled' : ''}><span><b>Also send to ${esc(o.name)}</b><small>${o.week === ed.week ? '' : `Their Week ${o.week}. `}Their own weights, without your notes${o.blank ? `. ${plural(o.blank, 'exercise')} still ${o.blank === 1 ? 'needs' : 'need'} ${o.what}` : ''}</small></span><i class="switch"></i></button>`).join('')}</div>` : '';
const allNames = list => list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : list.join('');
const namesOf = list => list.length > 2 || allNames(list).length > 40 ? list.length > 1 ? `${list.length} people` : list[0] : allNames(list);

// ---- Check before sending
function checkPage() {
  const odd = ed.owner ? inEd(() => oddJumps(against(), ed.plan)).filter(o => !ed.okay.includes(o.id + o.to)) : [];
  const body = inEd(() => {
    const cmp = against(), list = planDiff(cmp, ed.plan), name = againstName(), done = list.map(c => c.id);
    const same = cmp ? [...ed.plan.gym, ...ed.plan.home].filter(e => !done.includes(e.id) && !isTry(e)) : [], cardio = cmp ? [['warmup', 'warm up'], ['cooldown', 'cool down']].filter(([k]) => !done.includes(k) && cardioOf(ed.plan, k)).map(x => x[1]) : [];
    return `${odd.map(o => `<section class="lemon chk askx"><h2>Is this right?</h2><p><b>${esc(o.name)}</b> goes from ${esc(o.from)} to <b>${esc(o.to)}</b>.</p><div class="two2"><button class="main" data-act="ed-ex" data-id="${esc(o.id)}" data-i="${o.k}">Change it</button><button class="ol" data-act="ed-okay" data-id="${esc(o.id + o.to)}">It’s right</button></div></section>`).join('')}
      ${cmp ? `<section class="chk"><h2>${list.length ? `${plural(list.length, 'change')}${name ? ` from ${name}` : ''}` : 'No changes yet'}</h2>${changeList(list)}</section>` : `<section class="chk"><h2>First plan</h2><ul class="plain">${[...ed.plan.gym, ...ed.plan.home].filter(e => !isTry(e)).map(e => `<li><span class="g"><b>${esc(e.name)}</b><small>${esc(planLines(e).filter(Boolean).join(', '))}</small></span></li>`).join('')}</ul></section>`}
      ${same.length || cardio.length ? `<button class="d-row" data-act="ed-same" aria-expanded="${!!ed.same}"><span class="d-in"><b>Same as ${name || 'before'}</b><small class="d-s">${ed.same ? [...same.map(e => esc(e.name)), ...cardio.map(cap)].join('<br>') : esc([same.length && plural(same.length, 'exercise'), ...cardio].filter(Boolean).join(', '))}</small></span>${arrow(ed.same ? G.down : G.right)}</button>` : ''}
      <button class="d-row" data-act="ed-days"><span class="d-in"><b>Days</b>${daySquares(ed.plan, ed.week, doneDays())}${dayCounts(ed.plan)}</span>${arrow(G.right)}</button>
      <button class="d-row" data-act="ed-note"><span class="d-in"><b>Note for the week</b><small class="d-s">${esc(ed.plan.notes.join(' ')) || 'None yet'}</small></span>${arrow(G.right)}</button>`;
  });
  return `${slimTop(`Check Week ${ed.week}`, `Starts ${inEd(() => pretty(weekDate(ed.week, 0)))}`, 'ed-back')}<div class="sheet">${body}${alsoBox(others())}</div><div class="sendbar"><button class="main" data-act="ed-send" ${odd.length || ed.busy ? 'disabled' : ''}>${ed.busy ? 'Sending…' : `Send to ${esc(namesOf([edName(), ...alsoTo().map(o => o.name)]))}`}</button></div>${popup()}`;
}

// ---- Pop-ups
const step = (key, label, v, on = '') => `<div class="q-st"><span id="st-${key}">${label}</span><button class="st-b" data-act="st" data-id="${key}" data-i="-1" aria-label="Less ${label}">−</button><input data-st="${key}" inputmode="decimal" value="${esc(v ?? '')}" placeholder="–" aria-labelledby="st-${key}" ${on}><button class="st-b" data-act="st" data-id="${key}" data-i="1" aria-label="More ${label}">+</button></div>`;
const popHead = (title, small = '', pic = '') => `<i class="hnd"></i><div class="split">${pic}<span class="g"><b class="pt2" id="pop-title" role="heading" aria-level="2">${title}</b>${small ? `<small>${small}</small>` : ''}</span><button class="xx" data-act="pop-close" aria-label="Close">${arrow(G.x)}</button></div>`;
const noteBox = (label = 'Note', rows = 2) => `<section class="q pf-t"><label class="zl" for="pop-note">${label} <i>(optional)</i></label><textarea id="pop-note" class="p-note" data-pop="note" rows="${rows}" maxlength="500" placeholder="Tap to type">${esc(pop.note)}</textarea></section>`;
const endBar = remove => `<div class="q-end"><button class="q-rm" data-act="pop-remove" ${remove ? '' : 'hidden'}>Remove</button><button class="main" data-act="pop-save">Save</button></div>`;
const shell = (body, cls = '') => `<div class="dim" data-act="pop-close"></div><div class="popup p2x ${cls}" role="dialog" aria-modal="true" aria-labelledby="pop-title" tabindex="-1">${body}</div>`;
function popup() {
  if (!pop) return '';
  const draw = { ex: exercisePop, cardio: cardioPop, days: daysPop, activity: activityPop, act: actPop, note: weekNotePop, add: addPop, order: orderPop, discard: discardPop, offline: offlinePop, clash: clashPop, why: whyPop, story: storyPop, day: dayPop, about: aboutPop }[pop.k];
  return ed ? inEd(draw) : draw();
}
const goalWords = (x, sets) => x ? isMax(x.reps) ? `Plan max ${isTimed(x.name) ? 'time' : 'reps'}, ${plural(sets, 'set')}` : `Plan ${kgText(x) ? `${kgText(x)} × ${uniq(setsOf(x).map(s => s.reps)).join(', ')}` : repsText(x)}, ${plural(sets, 'set')}` : '';

function openExercise(kind, id) {
  const e = clone(ed.plan[kind].find(x => x.id === id)); if (!e) return;
  pop = { k: 'ex', kind, id, e, tab: 'plan', sets: setsOf(e).map(s => ({ ...s })), split: !!e.per, at: e.per ? e.sets - 1 : -1, rest: restOf(e), note: noteOf(e), name: e.name, equipment: e.equipment || '', muscles: e.muscles || '', hw: null };
  pop.was = clone({ sets: pop.sets, rest: pop.rest, note: pop.note });
}
// Name, equipment and muscles: your own plan only, and out of the way until you ask for them.
const detail = (k, label, hint, max) => `<label class="q-nm">${label}<input data-pop="${k}" maxlength="${max}" value="${esc(pop[k])}" placeholder="${esc(hint)}"></label>`;
const detailsBox = a => ed.owner ? '' : pop.more ? `<section class="q">${detail('name', 'Name', pop.e.name, 60)}${detail('equipment', 'Equipment', a.equipment, 100)}${detail('muscles', 'Muscles', a.main.join(', '), 200)}</section>` : `<button class="second q-add zo" data-act="ex-more-about">Change name or details</button>`;
function exercisePop() {
  const { e, sets, split, at, tab } = pop, a = about(e), sided = isSided(e.name), unit = unitOf(e), word = { reps: 'Reps', sec: 'Seconds', min: 'Minutes' }[unit];
  const pic = `<span class="thumb">${picture(a, e.name)}</span>`, kg = usesWeight(e, a), max = isMax(sets[0].reps);
  const fields = i => { const s = sets[i], [l, r] = String(s.weight).split('/');
    return `${!kg ? '' : sided ? step(`l${i}`, 'Left kg', l) + step(`r${i}`, 'Right kg', r ?? l) : step(`w${i}`, 'kg', s.weight)}${max ? '' : step(`n${i}`, word, s.reps)}`; };
  const line = s => `${kg && s.weight ? `${kgWords(e, s.weight)}${sided ? '' : ' kg'} × ` : ''}${isMax(s.reps) ? 'max' : s.reps || '–'}${kg && s.weight ? '' : ' ' + unit}`;
  const choose = !sets.some(s => s.weight) || max ? `<div class="q-pick" role="group" aria-label="${word}"><button class="${max ? '' : 'on'}" data-act="ex-max" data-i="0" aria-pressed="${!max}">Set ${unit === 'reps' ? 'reps' : 'time'}</button><button class="${max ? 'on' : ''}" data-act="ex-max" data-i="1" aria-pressed="${max}">Max ${unit === 'reps' ? 'reps' : 'time'}</button></div>` : '';
  const plan = isTry(e) ? `<div class="zsc"><section class="q"><p>${esc(edNameMaybe())} can pick anything they like and add it to their own list.</p></section>${noteBox()}</div>` : `<div class="zsc"><section class="q">${split ? `${sets.map((s, i) => i === at ? `<div class="q-op"><div class="q-oh"><b>Set ${i + 1}</b>${sets.length > 1 ? `<button class="q-rm" data-act="ex-unset" data-i="${i}">Remove set</button>` : ''}</div>${fields(i)}</div>` : `<button class="q-cl" data-act="ex-at" data-i="${i}"><b>Set ${i + 1}</b><span>${esc(line(s))}</span>${arrow(G.down)}</button>`).join('')}<div class="q-two"><button class="second q-add" data-act="ex-more" ${sets.length > 9 ? 'disabled' : ''}>${arrow(G.plus)}Add set</button><button class="second q-add" data-act="ex-same">Make all the same</button></div>`
    : `${choose}${fields(0)}${step('sets', 'Sets', sets.length)}${max && !kg ? '' : '<button class="second q-add" data-act="ex-split">Make sets different</button>'}`}</section><section class="q">${step('rest', 'Rest (sec)', pop.rest)}</section>${noteBox()}${detailsBox(a)}</div>`;
  const story = exerciseWeeks(e.id, e.name);
  return shell(`${popHead(esc(nameOf(e)), '', pic)}${isTry(e) || !story.length ? '' : `<div class="q-seg" role="group"><button class="${tab === 'plan' ? 'on' : ''}" data-act="ex-tab" data-id="plan" aria-pressed="${tab === 'plan'}">Week ${ed.week} plan</button><button class="${tab === 'plan' ? '' : 'on'}" data-act="ex-tab" data-id="history" aria-pressed="${tab !== 'plan'}">History</button></div>`}
    ${tab === 'plan' ? plan : `<div class="zsc">${chart(e, story)}${weekTable(e, story)}</div>`}${endBar(true)}`, 'fx');
}
const edNameMaybe = () => ed?.owner ? edName() : 'You';
// The heaviest set done with full reps, week by week. An orange dot is a week where fewer than half the sets went as planned.
function chart(e, story) {
  const kg = story.some(w => w.kg), sided = isSided(e.name), unit = kg ? 'kg' : unitOf(e), lines = sidesOf(e.name).map((_, k) => story.map(w => w.best[k])), all = lines.flat().filter(v => v != null);
  const title = kg ? 'Heaviest set with full reps <i>(kg)</i>' : unit === 'reps' ? 'Most reps in a set each week' : `Longest set each week <i>(${unit})</i>`;
  if (!all.length) return `<section class="q hg"><b class="zl">${title}</b><p>${story.length ? 'No full set yet.' : 'Nothing logged yet.'}</p></section>`;
  const lo = Math.min(...all), hi = Math.max(...all), X = n => story.length === 1 ? 161 : 6 + n * 310 / (story.length - 1), Y = v => hi === lo ? 50 : 26 + (hi - v) / (hi - lo) * 44;
  const bad = w => w.planned && w.good * 2 < w.planned;
  let two = sided && lines.every(l => l.some(v => v != null)) && !same(lines[0], lines[1]);
  const draw = (two ? lines : [lines[0].map((v, i) => v ?? lines[1]?.[i])]).map((l, k) => {
    const pts = l.map((v, i) => v == null ? null : [X(i), Y(v), v, i]).filter(Boolean); let seen = null;
    const top = !two || mean(l) >= mean(lines[1 - k]);
    return `${pts.length > 1 ? `<polyline points="${pts.map(p => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ')}"/>` : ''}${pts.map(p => `<circle ${bad(story[p[3]]) ? 'class="o" r="6"' : 'r="4.5"'} cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}"/>`).join('')}${pts.map((p, n) => {
      if (p[2] === seen) return ''; const up = seen == null || p[2] > seen; seen = p[2];
      const anchor = story.length === 1 ? 'middle' : p[0] < 20 ? 'start' : p[0] > 300 ? 'end' : 'middle', side = two && !n ? (k ? 'Right ' : 'Left ') : '';
      return `<text class="v" text-anchor="${anchor}" x="${anchor === 'start' ? 0 : anchor === 'end' ? 322 : p[0].toFixed(1)}" y="${(two ? top : up) ? (p[1] - 12).toFixed(1) : (p[1] + 21).toFixed(1)}">${side}${p[2]}</text>`; }).join('')}`; }).join('');
  const ends = story.length === 1 ? `<text text-anchor="middle" x="161" y="112">Week ${story[0].n}</text>` : `<text text-anchor="start" x="0" y="112">Week ${story[0].n}</text><text text-anchor="end" x="322" y="112">Week ${story.at(-1).n}</text>`;
  return `<section class="q hg"><b class="zl">${title}</b><svg viewBox="0 0 322 116" role="img" aria-label="${esc(e.name)}: ${esc(story.map(w => `week ${w.n}, ${w.best.filter(v => v != null).join(' and ') || 'no full set'}`).join('; '))}">${draw}${ends}</svg>${story.some(bad) ? '<p class="hg-k"><i></i>Most sets were less than planned</p>' : ''}</section>`;
}
const fewer = '<em aria-hidden="true">↓</em><em class="sr">less than planned</em>';
const setWords = (e, x) => !x.done ? '–' : x.sides.map((s, k) => `${x.sides.length > 1 ? `<i>${k ? 'R' : 'L'}</i>` : ''}${s.kg ? `${s.kg} × ` : ''}${s.reps ?? '✓'}${x.sides.length > 1 && !s.ok ? fewer : ''}`);
// One week, set by set. More than six sets go into two blocks of five.
function setsGrid(e, w) {
  const most = Math.max(...w.days.map(d => d.sets.length)), wide = most > 6 ? 5 : most, sided = isSided(e.name);
  const cell = x => { if (!x) return '<div class="q-c"><span></span></div>'; const t = setWords(e, x); return Array.isArray(t) && t.length > 1 ? `<div class="q-lr">${t.map((v, k) => `<span class="${x.sides[k].ok ? '' : 'lo'}">${v}</span>`).join('')}</div>` : `<div class="q-c"><span class="${x.ok ? '' : 'lo'}">${t}${x.done && !x.ok ? fewer : ''}</span></div>`; };
  const block = from => { const cols = Array.from({ length: wide }, (_, i) => from + i); return `<div class="q-h n${wide} ${sided ? 'q-h2' : ''}"><i></i>${cols.map(i => `<small>${i < most ? `Set ${i + 1}` : ''}</small>`).join('')}${w.days.map(d => `<b>${DAYS[d.i]}</b>${cols.map(i => cell(d.sets[i])).join('')}`).join('')}</div>`; };
  return Array.from({ length: Math.ceil(most / wide) }, (_, i) => block(i * wide)).join('');
}
function weekTable(e, story, n = pop.hw ?? story.length - 1) {
  const w = story[n], max = isMax(goalOf(w.days[0].w, w.days[0].e, 0).reps);
  return `<section class="q"><div class="q-wk"><button data-act="hw" data-i="${n - 1}" aria-label="Earlier week" ${n ? '' : 'class="off" disabled'}>${arrow(G.left)}</button><span><b>Week ${w.n}</b><small>${esc(goalWords(w.spec, +w.spec?.sets || w.days[0].sets.length))}</small></span><button data-act="hw" data-i="${n + 1}" aria-label="Later week" ${n < story.length - 1 ? '' : 'class="off" disabled'}>${arrow(G.right)}</button></div>
    ${setsGrid(e, w)}${w.good < w.planned ? '<p class="q-key"><i aria-hidden="true">↓</i>Less than planned</p>' : max ? `<p class="q-key2">${unitOf(e) === 'reps' ? 'Reps' : 'Seconds'} in each set</p>` : ''}</section>`;
}

function cardioPop() {
  const c = pop.c, on = CARDIO[c.type], label = { minutes: 'Minutes', level: 'Level', speed: 'Speed', incline: 'Incline' };
  return shell(`${popHead(pop.id === 'warmup' ? 'Warm up' : 'Cool down')}<div class="zsc"><section class="q zw"><b>Type</b><div class="p-ch">${Object.keys(CARDIO).map(t => `<button class="${t === c.type ? 'on' : ''}" data-act="cardio-type" data-id="${t}" aria-pressed="${t === c.type}">${t}</button>`).join('')}</div></section>
    <section class="q">${c.type === 'Other' ? `<label class="q-nm">Name<input data-pop="name" maxlength="40" value="${esc(c.name)}" placeholder="What is it?"></label>` : ''}${on.map(k => step(k, label[k], c[k])).join('')}</section>${noteBox()}</div>${endBar(!!cardioOf(ed.plan, pop.id))}`, 'fx');
}

// Days: tap a day, then pick what it is. + adds a second thing to the same day.
const TYPE4 = ['Gym', 'Home', 'Activity', 'Rest'];
function daysPop() {
  const { days, sel } = pop, locked = doneDays();
  const chip = (p, i, n) => { const k = KINDS[p.type]; return `<button class="p-chip ${p.type === 'Activity' ? 'a2' : ''} ${sel && sel[0] === i && sel[1] === n ? 'sel' : ''} ${k ? k[1] : 'none'}" data-act="day-sel" data-id="${i}" data-i="${n}" aria-pressed="${!!sel && sel[0] === i && sel[1] === n}" aria-label="${DAYS[i]}: ${esc(p.type || 'choose')}${p.type === 'Activity' ? `, ${esc(p.name || 'which one?')}` : ''}" ${locked.includes(i) ? 'disabled' : ''}>${p.type === 'Activity' ? `Activity<small>${esc(p.name || 'Which one?')}</small>` : esc(p.type || 'Choose')}</button>`; };
  const s = sel && weekDate(ed.week, sel[0]), now = sel && days[sel[0]][sel[1]], second = sel?.[1] > 0, other = sel && days[sel[0]][1 - sel[1]]?.type;
  const opts = second ? ['Gym', 'Home', 'Activity', 'Remove'] : TYPE4;
  return shell(`${popHead('Days', `Week ${ed.week}: ${weekDates(ed.week)}`)}<div class="zsc"><section class="q">${days.map((parts, i) => `<div class="p-day"><b>${pretty(weekDate(ed.week, i), { weekday: 'short' })} ${parse(weekDate(ed.week, i)).getDate()}</b>${parts.length > 1 ? `<span class="z2">${parts.map((p, n) => chip(p, i, n)).join('')}</span>` : chip(parts[0] || { type: '' }, i, 0)}<button class="p-pl" data-act="day-add" data-id="${i}" aria-label="Add to ${DAYS[i]}" ${parts.length > 1 || locked.includes(i) || !parts[0]?.type || /Rest|Assessment/.test(parts[0].type) ? 'disabled' : ''}>${locked.includes(i) ? tick : arrow(G.plus)}</button></div>`).join('')}</section>
    <section class="q zpal"><b>${sel ? `${second ? 'Also on ' : ''}${pretty(s, { weekday: 'long' })} ${parse(s).getDate()}` : 'Tap a day to change it'}</b><div class="p-ch k4 ${sel ? '' : 'off'}">${opts.map(t => `<button class="${now?.type === t ? 'on' : ''}" data-act="day-type" data-id="${t}" aria-pressed="${now?.type === t}" ${sel && !(other === t && t !== 'Activity') ? '' : 'disabled'}>${t}</button>`).join('')}</div></section></div><button class="main wide-btn p-sv" data-act="pop-save">Save</button>`, 'fx zdays');
}
const CLASSES = [['Classes', ['Mat pilates', 'Reformer pilates', 'Yoga', 'Hot yoga', 'Barre']], ['Sports and outdoors', ['Tennis', 'Badminton', 'Swimming', 'Running', 'Cycling', 'Hiking']]];
function activityPop() {
  const q = (pop.q || '').toLowerCase(), used = [...new Set([ed.plan, ...Object.values(me().plans)].flatMap(p => actsOf(p).map(a => a.name)).filter(n => n && !/^pilates$/i.test(n)))].slice(0, 6);
  const group = ([t, names]) => { const v = names.filter(n => n.toLowerCase().includes(q)); return v.length ? `<section class="q zg"><b>${t}</b><div class="p-ch">${v.map(n => `<button class="${n === pop.now ? 'on' : ''}" data-act="activity-pick" data-id="${esc(n)}" aria-pressed="${n === pop.now}">${esc(n)}</button>`).join('')}</div></section>` : ''; };
  return shell(`${popHead('Which activity?', pretty(weekDate(ed.week, pop.i)))}<div class="find">${arrow(G.find)}<input data-pop="q" value="${esc(pop.q)}" placeholder="Search" aria-label="Search activities"></div><div class="zsc" id="act-list">${group(['Used before', used])}${CLASSES.map(group).join('')}
    ${pop.other || q ? `<section class="q zoth"><b>Other</b><div><input class="zin" data-pop="other" maxlength="40" value="${esc(pop.other === true ? '' : pop.other || cap(pop.q))}" aria-label="Activity name"><button class="main" data-act="activity-other">Add</button></div></section>` : `<button class="second q-add zo" data-act="activity-more">${arrow(G.plus)}Other</button>`}</div>`, 'fx');
}
function actPop() {
  return shell(`${popHead(esc(pop.name), pretty(weekDate(ed.week, pop.i)))}<section class="q">${step('min', 'Minutes', pop.minutes)}</section><button class="second q-add zo" data-act="act-rename">Choose a different activity</button>${noteBox('Note', 3)}${endBar(true)}`);
}
const weekNotePop = () => shell(`${popHead('Note for the week')}<section class="q"><textarea class="p-note" data-pop="note" rows="6" maxlength="3000" aria-label="Note for the week" placeholder="Tap to type">${esc(pop.note)}</textarea></section><button class="main wide-btn p-sv" data-act="pop-save">Save</button>`);
// The app's own drawings first, then anything used in an earlier plan.
const CHOICES = [['Leg press', 'Legs'], ['Leg extension', 'Legs'], ['Leg curls', 'Legs'], ['Single leg kickbacks', 'Legs'], ['Bodyweight squats', 'Legs'], ['Wall sits', 'Legs'], ['Chest press', 'Chest'], ['Chest fly', 'Chest'], ['Shoulder press', 'Chest Back'], ['Push-ups on knees', 'Chest'], ['Seated row', 'Back'], ['Lat pulldown', 'Back'], ['Sit ups', 'Core'], ['Straight leg lowers', 'Core'], ['Low plank', 'Core']];
function addList() {
  const have = ed.plan[pop.kind], q = (pop.q || '').trim().toLowerCase(), past = [...new Map(Object.values(me().plans).flatMap(p => [...p.gym, ...p.home]).filter(e => !isTry(e)).map(e => [e.id, e])).values()];
  const all = [...past.map(e => ({ name: e.name, id: e.id, g: CHOICES.find(c => about({ name: c[0] }).photo === about({ name: e.name }).photo)?.[1] || '' })), ...CHOICES.filter(c => !past.some(e => about({ name: e.name }).photo === about({ name: c[0] }).photo)).map(c => ({ name: c[0], id: '', g: c[1] }))];
  if (pop.kind === 'gym' && !have.some(isTry)) all.push({ name: 'Try something new', id: 'free-choice', g: '' });
  const show = all.filter(x => !(x.id && have.some(e => e.id === x.id)) && !have.some(e => e.name.toLowerCase() === x.name.toLowerCase()) && (!pop.g || x.g.includes(pop.g)) && (!q || x.name.toLowerCase().includes(q)));
  return `<div class="pickg">${show.map(x => { const pic = picture(about({ id: x.id, name: x.id === 'free-choice' ? 'any equipment' : x.name }), x.name); return `<button data-act="add-pick" data-id="${esc(x.id)}" data-i="${esc(x.name)}">${pic || '<span class="nopic"></span>'}<b>${esc(x.name)}</b></button>`; }).join('')}</div>${pop.other || (q && !show.length) ? `<section class="q zoth"><b>Other</b><div><input class="zin" data-pop="other" maxlength="60" value="${esc(pop.other === true ? '' : pop.other || cap(pop.q))}" aria-label="Exercise name"><button class="main" data-act="add-other">Add</button></div></section>` : `<button class="second q-add zo" data-act="add-more">${arrow(G.plus)}Other</button>`}`;
}
const addPop = () => shell(`${popHead('Add exercise', `To the ${pop.kind} workout`)}<div class="find">${arrow(G.find)}<input data-pop="q" value="${esc(pop.q)}" placeholder="Search" aria-label="Search exercises"></div><div class="chips lt z5" role="group" aria-label="Show">${['', 'Legs', 'Chest', 'Back', 'Core'].map(g => `<button data-act="add-group" data-id="${g}" aria-pressed="${(pop.g || '') === g}">${g || 'All'}</button>`).join('')}</div><div class="zsc" id="add-list">${addList()}</div>`, 'fx');
const orderPop = () => shell(`${popHead('Change order', `${cap(pop.kind)}, drag to move`)}<div class="zsc"><section class="q x-o">${pop.list.map((e, i) => `<div class="x-or" data-row="${i}"><b>${esc(nameOf(e))}</b><button data-drag="${i}" aria-label="Move ${esc(nameOf(e))}. Use the up and down arrow keys.">${arrow(G.drag)}</button></div>`).join('')}</section></div><button class="main wide-btn p-sv" data-act="pop-save">Save</button>`, 'fx');
const discardPop = () => shell(`${popHead('Discard draft?', `Week ${pop.week}`)}<section class="q x-t"><p>What you’ve filled in will be gone. You can’t get it back.</p></section><button class="main wide-btn" data-act="pop-close">Keep draft</button><button class="x-rm x-l" data-act="draft-drop" data-id="${pop.week}">Discard draft</button>`);
const offlinePop = () => shell(`${popHead('Not sent yet', pop.why)}<section class="q x-t"><p>Your plan is saved on this phone. Nothing is lost.</p></section><button class="main wide-btn" data-act="ed-send">Try again</button><button class="second q-add x-l" data-act="pop-close">Later</button>`);
const clashPop = () => !ed.owner ? shell(`${popHead('Not saved yet', `${esc(me().sent?.[ed.week]?.by || 'Another device')} changed this week while you were editing`)}<section class="chk">${changeList(pop.list)}</section><section class="q x-t"><p>If you save yours, it replaces these changes.</p></section><button class="main wide-btn" data-act="clash-mine">Save mine</button><button class="second q-add x-l" data-act="clash-theirs">Start again from theirs</button>`) : shell(`${popHead('Not sent yet', `${esc(edName())} changed this week while you were writing`)}<section class="chk">${changeList(pop.list)}</section><section class="q x-t"><p>Keep your version, or go back to theirs. If you send yours, it replaces these changes.</p></section><button class="main wide-btn" data-act="clash-mine">Send mine</button><button class="second q-add x-l" data-act="clash-theirs">Start again from theirs</button>`);
const whyPop = () => shell(`${popHead('Save your changes?', `${esc(pop.by)} will see them too`)}<section class="chk">${changeList(pop.list)}</section>${noteBox(`Tell ${esc(pop.by)} why`, 3)}<button class="main wide-btn p-sv" data-act="why-save">Save</button>`);

// ---- What the buttons do
const freshExercise = (name, id) => {
  const last = id && Object.keys(me().plans).map(Number).sort((a, b) => b - a).map(n => planIn(id, n)).find(Boolean); if (last) { const e = clone(last); delete e.from; delete e.flag; return e; }
  const base = slug(name), used = [...ed.plan.gym, ...ed.plan.home, ...Object.values(me().plans).flatMap(p => [...p.gym, ...p.home])].some(e => e.id === base);
  return { id: !base || used ? newId() : base, name, weight: '', reps: isTimed(name) ? '30' : '10', sets: 3, note: '', rest: 60 };
};
function addExercise(name, id) {
  const { kind } = pop, list = ed.plan[kind], e = id === 'free-choice' ? { id, name: 'Any equipment you want to try', weight: '', reps: '', sets: 1, note: '' } : freshExercise(name, id), at = list.findIndex(isTry);
  list.splice(at < 0 ? list.length : at, 0, e); keepDraft(); if (isTry(e)) pop = null; else openExercise(kind, e.id);
}
function pickActivity(name) {
  const p = pop, days = p.back?.days;
  if (days) { const part = days[p.i][p.n]; Object.assign(part, { type: 'Activity', name, id: part.id || newId(), minutes: part.minutes ?? '' }); delete part.old; pop = p.back; return; }
  const parts = partsOf(ed.plan, p.i), part = parts[p.n]; delete ed.asks[part.id]; Object.assign(part, { name, id: part.id || newId() }); delete part.old; setParts(ed.plan, p.i, parts); keepDraft();
  openAct(p.i, p.n);
}
function openAct(i, n) { const a = partsOf(ed.plan, i)[n]; pop = a.name && !ed.asks[a.id] ? { k: 'act', i, n, name: a.name, minutes: a.minutes || '', note: a.note || '' } : { k: 'activity', i, n, now: a.name }; }
const num0 = v => num(v) ?? 0, tidyNum = v => String(Math.round(v * 100) / 100);
function setStep(key, v) {
  const p = pop, m = /^([lrwn])(\d+)$/.exec(key), clean = tidyNum(Math.max(0, num0(v))), text = v === '' ? '' : clean;
  if (p.k === 'cardio') { p.c[key] = text; return; }
  if (key === 'min') { p.minutes = text; return; }
  if (key === 'rest') { p.rest = v === '' ? null : Math.min(3600, num0(v)); return; }
  if (key === 'sets') { const n = Math.min(10, Math.max(1, Math.round(num0(v)) || 1)); while (p.sets.length < n) p.sets.push({ ...p.sets.at(-1) }); p.sets.length = n; return; }
  const each = p.split ? [p.sets[+m[2]]] : p.sets;
  for (const s of each) {
    if (m[1] === 'n') s.reps = text;
    else if (m[1] === 'w') s.weight = text;
    else { const [l, r] = String(s.weight).split('/'), left = m[1] === 'l' ? text : l || '', right = m[1] === 'r' ? text : r ?? l ?? ''; s.weight = left || right ? `${left}/${right}` : ''; }
  }
}
function stepBy(key, by) {
  const el = document.querySelector(`[data-st="${key}"]`), now = num(el.value), k = key[0];
  const size = key === 'rest' ? 15 : key === 'min' ? 5 : key === 'speed' || key === 'incline' ? .5 : /^[lrw]\d/.test(key) ? (now ?? 0) + (by < 0 ? -.01 : 0) < 10 ? .5 : 1 : k === 'n' && unitOf(pop.e) === 'sec' ? 5 : 1;
  setStep(key, now == null ? key === 'rest' ? 60 : key === 'min' ? 45 : by > 0 ? size : 0 : Math.max(0, now + by * size));
}
function savePop() {
  const p = pop;
  if (p.k === 'ex') {
    // Only what was changed here is written. The rest stays exactly as it was stored.
    const e = ed.plan[p.kind].find(x => x.id === p.id);
    if (!isTry(e) && !same(p.sets, p.was.sets)) packSets(e, p.sets);
    if (p.rest !== p.was.rest || p.note !== p.was.note) { e.note = (p.note || '').trim(); if (!isTry(e)) { if (p.rest == null) delete e.rest; else e.rest = p.rest; } }
    if (p.name.trim()) e.name = p.name === e.name ? e.name : p.name.trim();
    for (const k of ['equipment', 'muscles']) if (p[k] !== (e[k] || '')) { if (p[k].trim()) e[k] = p[k].trim(); else delete e[k]; }
    delete ed.asks[p.id];
  } else if (p.k === 'cardio') { delete ed.asks[p.id]; if (same({ c: p.c, note: p.note }, p.was)) { pop = null; keepDraft(); return; } const words = p.was && p.note === p.was.note ? newWords(p.was.c, p.c) : '', c = { ...p.c, note: words ? p.c.note || '' : (p.note || '').trim() }; if (words) c.words = words; else delete c.words; for (const k of ['level', 'speed', 'incline']) if (!CARDIO[c.type].includes(k)) c[k] = ''; setCardio(ed.plan, p.id, c); }
  else if (p.k === 'days') { p.days.forEach((parts, i) => { if (!doneDays().includes(i)) setPartsMaybe(i, parts.filter(x => x.type)); }); for (const id of Object.keys(ed.asks)) if (id === 'days' || (!actsOf(ed.plan).some(a => a.id === id) && !/^(warmup|cooldown)$/.test(id) && !planHas(id))) delete ed.asks[id]; }
  else if (p.k === 'act') { const parts = partsOf(ed.plan, p.i), a = parts[p.n]; if (p.minutes === (a.minutes || '') && p.note === (a.note || '')) { pop = null; keepDraft(); return; } Object.assign(a, { minutes: p.minutes, note: (p.note || '').trim() }); delete parts[p.n].old; setParts(ed.plan, p.i, parts); }
  else if (p.k === 'note' && p.note !== ed.plan.notes.join('\n')) ed.plan.notes = p.note.split('\n').map(x => x.trim()).filter(Boolean);
  else if (p.k === 'order') ed.plan[p.kind] = p.list;
  pop = null; keepDraft();
}
const planHas = id => [...ed.plan.gym, ...ed.plan.home].some(e => e.id === id);
const setPartsMaybe = (i, parts) => { if (!parts.length) { ed.plan.schedule[i] = ''; ed.plan.acts = ed.plan.acts.filter(a => a.day !== i); ed.plan.also = ed.plan.also.filter(a => a.day !== i); } else if (!same(parts, partsOf(ed.plan, i))) setParts(ed.plan, i, parts); };
function removePop() {
  const p = pop;
  if (p.k === 'ex') { const list = ed.plan[p.kind], at = list.findIndex(x => x.id === p.id), [e] = list.splice(at, 1), ask = ed.asks[p.id]; delete ed.asks[p.id]; undone = { name: nameOf(e), back: () => { ed.plan[p.kind].splice(at, 0, e); if (ask) ed.asks[p.id] = ask; } }; }
  else if (p.k === 'cardio') { const k = p.id, fields = k === 'warmup' ? 'warm' : 'cool', was = clone({ words: ed.plan[k], c: ed.plan[fields] ?? null }); delete ed.plan[fields]; ed.plan[k] = ''; delete ed.asks[k]; undone = { name: k === 'warmup' ? 'Warm up' : 'Cool down', back: () => { ed.plan[k] = was.words; if (was.c) ed.plan[fields] = was.c; } }; }
  else if (p.k === 'act') { const { schedule, acts, also } = clone(ed.plan), parts = partsOf(ed.plan, p.i), [a] = parts.splice(p.n, 1); setParts(ed.plan, p.i, parts); undone = { name: a.name, back: () => Object.assign(ed.plan, { schedule, acts, also }) }; }
  pop = null; keepDraft();
}
const evenPlan = plan => { const p = clone(plan); p.acts ||= []; p.also ||= []; p.schedule = p.schedule.map(t => t || 'Rest'); for (const e of [...p.gym, ...p.home]) { e.sets = Math.min(10, Math.max(1, parseInt(e.sets) || 1)); for (const k of ['weight', 'reps', 'note']) e[k] = String(e[k] ?? ''); } return p; };
const readyPlan = () => evenPlan(ed.plan);
// Carry on from a version that has both people's (or both devices') changes in it.
function takeMix(plan) { ed.plan = plan; ed.base = bare(clone(me().plans[ed.week])); ed.mixed = true; }
async function sendPlan() {
  if (ed.busy) return; const job = ed; job.busy = true; pop = null; undone = null; render();
  const plan = readyPlan(), first = !job.base, start = inEd(() => weekDate(job.week, 0));
  let also = alsoTo();
  const missed = () => (job.also || []).filter(id => !also.some(o => o.owner === id)).map(id => ({ name: job.names[id], text: whyNot(id, start) }));
  try {
    // Sending clears a draft for that week, so first look for one written on another device. If that fails, nothing is sent.
    if (also.length) { await loadDrafts(); also = also.filter(o => !draftFor(o.owner, o.week)); }
    await rpc('trainer_send_plan', { owner_id: job.owner, week: job.week, plan, base: job.base, local_day: today() });
    dropDraft(job.owner, job.week); const name = edName(), failed = [];
    // Kept as a draft until it has really gone, so nothing is lost if this stops halfway.
    for (const o of also) setDraft(draftKey(o.owner, o.week), o.draft = { fresh: true, plan: o.plan, base: null, doc: null, asks: {}, unread: [], okay: [], from: null, at: Date.now() });
    for (const o of also) try { await rpc('trainer_send_plan', { owner_id: o.owner, week: o.week, plan: o.plan, base: null, local_day: today() }); setDraft(draftKey(o.owner, o.week), null); } catch (e) {
      // Without permission, or with a plan already there, a draft would be no use.
      o.why = { 'data 403': 'They no longer let you write their plan.', 'data 409': 'They already have a plan for that week.' }[e.message];
      failed.push(o); if (o.why) setDraft(draftKey(o.owner, o.week), null); else await newDraft(o);
    }
    const got = also.filter(o => !failed.includes(o)), sameWeek = got.every(o => o.week === job.week);
    await loadShares(true);
    if (ed === job) { ed = null; tv = { ...tv, owner: job.owner, sub: 'plans', open: String(job.week), all: false, sent: first || also.length ? `${sameWeek ? `Week ${job.week}` : 'Plan'} sent to ${namesOf([name, ...got.map(o => o.name)])}` : `Changes sent to ${name}`, unsent: [...failed.map(o => ({ name: o.name, text: o.why || `Week ${o.week} is kept as a draft in their plans.` })), ...missed()] }; toTop = true; }
  } catch (e) {
    job.busy = false; if (ed !== job) return;
    if (e.message === 'data 409') { await loadShares(true); inEd(() => { const now = me().plans[job.week]; pop = { k: 'clash', list: planDiff(job.base || blankPlan(), now ? bare(now) : blankPlan()) }; }); }
    else pop = { k: 'offline', why: e instanceof TypeError ? 'There’s no internet right now' : e.message === 'data 403' ? `${esc(edName())} no longer lets you write their plan` : e.message === 'data 410' ? 'That week is already over' : 'Something went wrong' };
  }
  render();
}
// Why you changed it goes with the version you changed. An older reason is kept, but no longer shown as the reason.
const whyOf = n => { const w = me().why?.[n]; return typeof w === 'string' ? w : w && w.at === me().sent?.[n]?.at ? String(w.text ?? '') : ''; };
function saveOwn(why = '') {
  const { week, mixed } = ed, plan = readyPlan(), sent = me().sent?.[week], text = why.trim().slice(0, 500), was = me().why?.[week];
  putPlan(week, plan); if (sent && (text || was)) (me().why ||= {})[week] = text ? { text, at: sent.at } : { text: typeof was === 'string' ? was : was.text, at: '' };
  dropDraft(null, week); ed = pop = null; openId = undefined; toTop = true; save(); say(`Week ${week} saved.${mixed ? sent?.by ? ` ${sent.by}’s changes are in it too.` : ' The changes from your other device are in it too.' : ''}`);
}
async function importDocument(file) {
  const { owner, week } = picking; say('');
  try {
    const found = await inOwner(owner, () => readDocument(file, Object.keys(me().plans).map(Number).sort((a, b) => b - a).map(n => me().plans[n])));
    if (found.length > 1) { picking = { owner, week, name: file.name, found, at: Math.max(0, found.findIndex(f => f.week === week) < 0 ? found.length - 1 : found.findIndex(f => f.week === week)) }; toTop = true; }
    else useFound(owner, week, found[0]);
  } catch (e) {
    picking = null;
    say(e.message === 'scan' ? 'That PDF is a picture of a page, so the words can’t be read. Try the Word file, or start from scratch.' : e.message === 'empty' ? 'No workout tables were found in that document. Exercises need to be in a table with headings like Exercise, Weight, Reps and Sets.' : e instanceof TypeError && e.message === 'offline' ? 'Reading a PDF needs the internet the first time. Connect and try again.' : 'That file couldn’t be read. Use a Word (.docx) or PDF file.');
    scrollTo(0, 0);
  }
  render();
}
const inOwner = (owner, fn) => { const s = owner && sharedWithMe.find(x => x.owner === owner); return s ? swap(s, fn) : fn(); };
function useFound(owner, week, f) { picking = null; beginEdit(owner, week, 'doc', { plan: f.plan, asks: f.asks, doc: f.doc, unread: f.unread }); }
const pickPage = () => `${slimTop(`Which part is for Week ${picking.week}?`, esc(picking.name), 'pick-close')}<div class="sheet" role="radiogroup">${picking.found.map((f, i) => `<button class="level" role="radio" data-act="pick" data-i="${i}" aria-checked="${i === picking.at}"><i class="dot"></i><span><b>${f.week ? `Week ${f.week}` : 'Plan'}</b><small>${plural(f.plan.gym.concat(f.plan.home).filter(e => !isTry(e)).length, 'exercise')}</small></span></button>`).join('')}</div><div class="sendbar"><button class="main" data-act="pick-use">Use ${picking.found[picking.at].week ? `Week ${picking.found[picking.at].week}` : 'this plan'}</button></div>`;
// Three ways to start a week, the quickest first.
function startButtons(owner, week, wide) {
  const from = plansBefore(week)[0], o = `data-id="${week}" data-i="${owner || ''}"`;
  const file = `<label class="second q-add file" >Import document<input type="file" data-doc="${week}" data-owner="${owner || ''}" accept=".docx,.pdf,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"></label>`;
  return from ? `<button class="main wide-btn" data-act="start-copy" ${o}>Copy Week ${from}</button><div class="zq-2">${file}<button class="second q-add" data-act="start-blank" ${o}>Start from scratch</button></div>` : `<button class="main wide-btn" data-act="start-blank" ${o}>Start from scratch</button><div class="zq-2">${file}</div>`;
}
const draftButtons = (owner, week) => `<button class="main wide-btn" data-act="start-draft" data-id="${week}" data-i="${owner || ''}">Continue editing</button><button class="x-rm" data-act="draft-ask" data-id="${week}" data-i="${owner || ''}">Discard draft</button>`;

const editorActions = {
  'ed-close': () => { closeEdit(); }, 'ed-back': () => { ed.step = 'plan'; pop = null; toTop = true; },
  'ed-drawer': b => { const k = b.dataset.id; ed.open[k] = !ed.open[k]; undone = null; },
  'ed-ex': b => { undone = null; if (b.dataset.i) openExercise(b.dataset.i, b.dataset.id); },
  'ed-cardio': b => { undone = null; const c = cardioOf(ed.plan, b.dataset.id), start = c || { type: b.dataset.id === 'warmup' ? 'Rower' : 'Treadmill', minutes: '5' }; pop = { k: 'cardio', id: b.dataset.id, c: { ...start }, note: start.words || start.note || '' }; if (c) pop.was = clone({ c: pop.c, note: pop.note }); },
  'ed-act': b => { undone = null; const [i, n] = b.dataset.id.split('-').map(Number); openAct(i, n); },
  'ed-days': () => { undone = null; pop = { k: 'days', days: DAYS.map((_, i) => clone(partsOf(ed.plan, i))), sel: null }; },
  'ed-note': () => { undone = null; pop = { k: 'note', note: ed.plan.notes.join('\n') }; },
  'ed-add': b => { undone = null; pop = { k: 'add', kind: b.dataset.id, q: '', g: '' }; },
  'ed-order': b => { undone = null; pop = { k: 'order', kind: b.dataset.id, list: [...ed.plan[b.dataset.id]] }; },
  'ed-undo': () => { undone.back(); undone = null; keepDraft(); },
  'ed-same': () => { ed.same = !ed.same; },
  'ed-okay': b => { ed.okay.push(b.dataset.id); keepDraft(); },
  'ed-go': () => {
    undone = null; const current = me().plans[ed.week];
    // It changed underneath you: keep both, and ask only about what you both changed.
    if (!ed.owner && !same(ed.base, current ? bare(current) : null)) {
      const all = planDiff(ed.base || blankPlan(), current ? bare(current) : blankPlan()), mix = ed.base && current && mixPlans(evenPlan(ed.base), readyPlan(), evenPlan(bare(current)));
      if (!mix || mix.clash.length) { const both = mix ? all.filter(x => inClash(mix.clash, x)) : []; pop = { k: 'clash', list: both.length ? both : all, mix: mix?.plan }; return; }
      takeMix(mix.plan);
    }
    const n = askCount();
    if (n) { say(`${n === 1 ? 'One yellow box still needs' : `${n} yellow boxes still need`} a check first.`); ed.open.Gym = ed.open.Home = ed.open.Activities = true; setTimeout(() => document.querySelector('.w-4.ask, .askt')?.scrollIntoView({ block: 'center' })); return; }
    const empty = !ed.plan.gym.length && !ed.plan.home.length && !actsOf(ed.plan).length; if (empty) { say('Add an exercise or an activity first.'); scrollTo(0, 0); return; }
    if (!ed.owner) { const sent = me().sent?.[ed.week], list = planDiff(ed.base, readyPlan()); if (ed.base && same(evenPlan(ed.base), readyPlan())) { dropDraft(null, ed.week); closeEdit(); return; } if (sent && ed.base) pop = { k: 'why', by: sent.by || 'Your trainer', list, note: wasChanged(ed.week).length ? whyOf(ed.week) : '' }; else saveOwn(); return; }
    const odd = inEd(() => oddJumps(against(), ed.plan)).some(o => !ed.okay.includes(o.id + o.to));
    if (ed.base && same(evenPlan(ed.base), readyPlan())) { say(`Nothing has changed yet${ed.also?.length ? `, so it hasn’t been sent to ${namesOf(ed.also.map(id => ed.names[id]))} either` : ''}.`); scrollTo(0, 0); return; }
    if (ed.base && !odd && !ed.also) { sendPlan(); return; }
    ed.step = 'check'; toTop = true;
  },
  'ed-send': () => { sendPlan(); },
  'ed-also': b => { const id = b.dataset.id, now = ed.also || []; (ed.names ||= {})[id] = sharedWithMe.find(s => s.owner === id)?.person.name || 'them'; ed.also = now.includes(id) ? now.filter(x => x !== id) : [...now, id]; },
  'why-save': () => { saveOwn(pop.note); },
  'clash-mine': () => { if (pop.mix) takeMix(pop.mix); else inEd(() => { const now = me().plans[ed.week]; ed.base = now ? bare(clone(now)) : null; }); pop = null; if (ed.owner) sendPlan(); else editorActions['ed-go'](); },
  'clash-theirs': () => { const { owner, week, also, names } = ed; dropDraft(owner, week); beginEdit(owner, week, inOwner(owner, () => !!me().plans[week]) ? 'edit' : 'blank', { also, names }); },
  'start-copy': b => { beginEdit(b.dataset.i || null, +b.dataset.id, 'copy'); }, 'start-blank': b => { beginEdit(b.dataset.i || null, +b.dataset.id, 'blank'); ed.open.Gym = true; },
  'start-edit': b => { const o = b.dataset.i || null, w = +b.dataset.id; beginEdit(o, w, draftFor(o, w) ? 'draft' : 'edit'); }, 'start-draft': b => { beginEdit(b.dataset.i || null, +b.dataset.id, 'draft'); },
  'draft-ask': b => { pop = { k: 'discard', week: +b.dataset.id, owner: b.dataset.i || null }; }, 'draft-drop': () => { dropDraft(pop.owner, pop.week); pop = null; },
  pick: b => { picking.at = +b.dataset.i; }, 'pick-close': () => { picking = null; toTop = true; }, 'pick-use': () => { useFound(picking.owner, picking.week, picking.found[picking.at]); },
  'pop-close': () => { pop = pop?.back || null; }, 'pop-save': () => { inEd(savePop); }, 'pop-remove': () => { inEd(removePop); },
  st: b => { stepBy(b.dataset.id, +b.dataset.i); },
  'ex-tab': b => { pop.tab = b.dataset.id; }, 'ex-more-about': () => { pop.more = true; }, hw: b => { pop.hw = +b.dataset.i; },
  'ex-max': b => { const max = b.dataset.i === '1'; pop.sets.forEach(s => { s.reps = max ? isTimed(pop.e.name) ? 'Max time' : 'Max reps' : isMax(s.reps) ? isTimed(pop.e.name) ? '30' : '10' : s.reps; }); if (max) pop.split = false; },
  'ex-split': () => { pop.split = true; pop.at = pop.sets.length - 1; }, 'ex-same': () => { const s = pop.sets[Math.max(0, pop.at)]; pop.sets = pop.sets.map(() => ({ ...s })); pop.split = false; },
  'ex-at': b => { pop.at = +b.dataset.i; }, 'ex-more': () => { pop.sets.push({ ...pop.sets.at(-1) }); pop.at = pop.sets.length - 1; }, 'ex-unset': b => { pop.sets.splice(+b.dataset.i, 1); pop.at = Math.min(pop.at, pop.sets.length - 1); },
  'cardio-type': b => { pop.c.type = b.dataset.id; pop.c.name ||= ''; },
  'day-sel': b => { pop.sel = [+b.dataset.id, +b.dataset.i]; if (!pop.days[pop.sel[0]].length) pop.days[pop.sel[0]] = [{ type: '' }]; },
  'day-add': b => { const i = +b.dataset.id; pop.days[i].push({ type: '' }); pop.sel = [i, pop.days[i].length - 1]; },
  'day-type': b => {
    const [i, n] = pop.sel, t = b.dataset.id, day = pop.days[i];
    if (t === 'Remove') { day.splice(n, 1); pop.sel = [i, 0]; } else if (t === 'Activity') pop = { k: 'activity', i, n, back: pop, now: day[n].name };
    else { day[n] = { type: t }; if (t === 'Rest') day.length = 1; }
  },
  'activity-pick': b => { inEd(() => pickActivity(b.dataset.id)); }, 'activity-more': () => { pop.other = true; },
  'activity-other': () => { const v = document.querySelector('[data-pop=other]').value.trim(); if (v) inEd(() => pickActivity(cap(v))); },
  'act-rename': () => { pop = { k: 'activity', i: pop.i, n: pop.n, now: pop.name }; },
  'add-group': b => { pop.g = b.dataset.id; }, 'add-more': () => { pop.other = true; }, 'add-pick': b => { inEd(() => addExercise(b.dataset.i, b.dataset.id)); },
  'add-other': () => { const v = document.querySelector('[data-pop=other]').value.trim(); if (v) inEd(() => addExercise(cap(v), '')); },
};
// Typing in a pop-up is kept as you go. Search redraws only its list, so the keyboard stays up.
document.addEventListener('input', ev => {
  const { st, pop: k } = ev.target.dataset; if (!pop) return;
  if (st) setStep(st, ev.target.value.trim());
  else if (k === 'name' && pop.k === 'cardio') pop.c.name = ev.target.value;
  else if (k) { pop[k] = ev.target.value; if (k === 'q') { pop.other = ''; const add = document.getElementById('add-list'); if (add) add.innerHTML = inEd(addList); else document.getElementById('act-list').innerHTML = new DOMParser().parseFromString(inEd(activityPop), 'text/html').getElementById('act-list').innerHTML; } }
});
document.addEventListener('change', ev => { const w = ev.target.dataset.doc; if (w && ev.target.files[0]) { picking = { owner: ev.target.dataset.owner || null, week: +w }; importDocument(ev.target.files[0]); } });
document.addEventListener('keydown', ev => {
  if (ev.key === 'Escape' && pop) { pop = pop.back || null; render(); if (!pop) focusBack(); return; }
  const i = ev.target.dataset?.drag, by = { ArrowUp: -1, ArrowDown: 1 }[ev.key]; if (i == null || !by) return;
  ev.preventDefault(); const to = +i + by; if (to < 0 || to >= pop.list.length) return; pop.list.splice(to, 0, ...pop.list.splice(+i, 1)); render(); document.querySelector(`[data-drag="${to}"]`).focus();
});
// Dragging: the row follows the finger, and the others make room as it passes them.
document.addEventListener('pointerdown', ev => {
  const grip = ev.target.closest('[data-drag]'); if (!grip) return;
  ev.preventDefault(); let at = +grip.dataset.drag, y0 = ev.clientY; const row = grip.closest('.x-or'), box = row.parentElement, h = row.offsetHeight; row.classList.add('mv');
  const move = e => { const dy = e.clientY - y0, by = Math.round(dy / h), to = Math.min(pop.list.length - 1, Math.max(0, at + by)); if (to !== at) { pop.list.splice(to, 0, ...pop.list.splice(at, 1)); const rows = [...box.children].filter(x => x !== row); box.insertBefore(row, rows[to] || null); y0 += (to - at) * h; at = to; }
    row.style.transform = `translateY(${e.clientY - y0}px)`; // ds-allow: the row follows the finger, so its position is only known while dragging
  };
  const end = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', end); removeEventListener('pointercancel', end); render(); };
  addEventListener('pointermove', move); addEventListener('pointerup', end); addEventListener('pointercancel', end);
});
