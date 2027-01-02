'use strict';
// The people you train: how their weeks went, how each exercise is going, and their plans. Also your side of it:
// the card when a new plan arrives, what's different in it, and “About you”.
// tv is the person on screen; null when you're not looking at anyone.
let tv = null, circleTab = '', arrived = 0, aboutYou = false, planOpen = {};

const PEN = 'M5 5h14v10h-7l-4 4v-4H5z';
const client = () => tv && sharedWithMe.find(s => s.owner === tv.owner && s.role === 'trainer');
const inTv = fn => swap(client(), fn);
const mark = k => ({ y: `<i class="mk y">${tick}<span class="sr">Done</span></i>`, h: '<i class="mk h" role="img" aria-label="Partly done">½</i>', n: '<i class="mk n" role="img" aria-label="Not done">–</i>', r: '<i class="mk r" role="img" aria-label="Rest"></i>', f: '<i class="mk f" role="img" aria-label="Not yet"></i>' })[k];
const weekDays = n => DAYS.map((_, i) => weekDate(n, i));
const started = () => today() >= state.program.start, thisWeek = () => weekOf(clampDate(today()));

// Everything on a week that counts as a workout, one entry per workout (two on the same day count twice).
const weekParts = n => weekDays(n).flatMap(s => dayParts(s).filter(p => p.type !== 'Rest' && p.type !== 'Assessment').map(p => ({ s, p, now: partState(s, p) })));
const doneOf = list => `${list.filter(x => x.now === 'y').length} of ${list.length}`;
function dayMark(s) {
  const all = dayParts(s).map(p => partState(s, p)); if (!all.length) return 'f';
  return all.every(x => x === all[0]) ? all[0] : all.some(x => x === 'y' || x === 'h') ? 'h' : all.includes('n') ? 'n' : 'f';
}
const wordsOn = s => { const d = getDay(s); return !!((d.after || '').trim() || (d.next || '').trim() || Object.keys(d.memos || {}).length); };

// ---- What needs doing for one person
const wasChanged = n => { const s = me().sent?.[n], p = me().plans[n]; return s && p ? planDiff(s.plan, bare(p)) : []; };
const nextWeek = () => { const n = started() ? thisWeek() + 1 : 1; return n <= state.program.weeks && today() <= lastDate() ? n : 0; };
function needs(owner) {
  const now = thisWeek(), next = nextWeek(), out = [];
  for (let n = now; n <= state.program.weeks; n++) {
    if (draftFor(owner, n)) out.push({ n, why: 'draft', text: `Week ${n} plan not sent yet` });
    else if (wasChanged(n).length) out.push({ n, why: 'changed', text: `Changed Week ${n}` });
    else if (!me().plans[n] && today() <= lastDate() && (n === now || n === next)) out.push({ n, why: 'none', text: n === now && started() ? `No plan for this week` : `Week ${n} starts ${pretty(weekDate(n, 0), { weekday: 'long' })}` });
  }
  return out;
}
function clientRow(p) {
  return as(p.inc, () => {
    const todo = me().canPlan ? needs(p.inc.owner) : [], next = nextWeek(), n = next && me().plans[next] ? next : thisWeek(), parts = has(p, 'workouts') ? weekParts(thisWeek()) : [];
    const small = todo[0]?.text || (me().canPlan && me().sent?.[n] ? `Week ${n} plan sent` : parts.length ? `Week ${thisWeek()}, ${doneOf(parts)} done` : 'Nothing to do');
    return { todo: !!todo.length, html: `<button class="post" data-act="client" data-id="${esc(p.inc.owner)}">${buddy(5, p.hue, 'mid')}<span><b>${esc(p.name)}</b><small class="${todo.length ? 'due' : ''}">${esc(small)}</small></span>${arrow(G.right)}</button>` };
  }) || { html: '' };
}
// Someone with no plan of their own opens the app on the people they train. This device remembers that they train
// someone, so the right page is there from the start. Only when the app opens, and not once they have tapped anything.
const TRAINS = 'training-trains';
let opening = false;
for (const kind of ['click', 'input']) document.addEventListener(kind, () => { opening = false; }, true);
function landOnClients() {
  if (!opening || tab !== 'training' || joining || readJson(INVITE) || Object.keys(me().plans).length) return;
  tab = 'circle'; circleTab = 'clients'; scrollTo(0, 0);
}
function openOnClients(user) {
  const trains = sharedWithMe.some(s => s.role === 'trainer'), was = tab;
  if (trains) localStorage.setItem(TRAINS, JSON.stringify(user)); else localStorage.removeItem(TRAINS);
  if (trains) landOnClients(); else if (opening && tab === 'circle' && circleTab === 'clients') { tab = 'training'; circleTab = ''; }
  opening = false; if (tab !== was) refresh();
}
function clientsList(list) {
  const rows = list.map(clientRow), todo = rows.filter(r => r.todo), rest = rows.filter(r => !r.todo);
  return `${todo.length ? `<h2 class="gap">To do</h2>${todo.map(r => r.html).join('')}` : ''}${rest.length ? `<h2 class="gap">All set</h2>${rest.map(r => r.html).join('')}` : ''}`;
}

// ---- Their pages
const ageOf = b => { if (!/^\d{4}-\d\d-\d\d$/.test(b || '')) return ''; const [y, m, d] = b.split('-').map(Number), n = new Date(); return n.getFullYear() - y - (n.getMonth() + 1 < m || (n.getMonth() + 1 === m && n.getDate() < d) ? 1 : 0); };
const aboutLine = p => [p?.gender, ageOf(p?.birthday), p?.height && `${p.height} cm`, p?.weight && `${p.weight} kg`].filter(Boolean).join(' · ');
function trainerPage() {
  const s = client(), hue = circle().find(p => p.inc === s)?.hue || 'hue1', can = s.scopes.includes('workouts');
  return swap(s, () => {
    if (tv.all) return allWeeks();
    const p = me().profile || {}, tabs = [['cal', 'Calendar'], ['ex', 'Exercises'], ['plans', 'Plans']], dot = me().canPlan && needs(s.owner).length;
    const top = `<header class="slim"><button class="bk" data-act="tv-back" aria-label="Back">${arrow(G.left)}</button>${buddy(5, hue, '')}<button class="who" data-act="tv-about"><b role="heading" aria-level="1">${esc(me().name)}</b><small>${esc(aboutLine(p)) || 'About them'}<svg class="pfc" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="${G.right}"/></svg></small></button></header><div class="hero mini"></div>`;
    const body = !can ? `<section><h2>Workouts aren’t shared</h2><p>${esc(me().name)} hasn’t shared workouts with you. They can turn it on under Circle.</p></section>` : { cal: calendarBody, ex: progressBody, plans: plansBody }[tv.sub]();
    return `${top}<div class="sheet"><div class="subtabs t3" role="group" aria-label="Show">${tabs.map(([k, l]) => `<button data-act="tv-sub" data-id="${k}" aria-pressed="${tv.sub === k}">${l}${k === 'plans' && dot ? '<i class="rdot"></i><span class="sr">, something to do</span>' : ''}</button>`).join('')}</div>${body}</div>${popup()}`;
  });
}
const markKey = note => `<div class="key2">${[['y', 'Done'], ['h', 'Partly'], ['n', 'Not done']].map(([k, l]) => `<span aria-hidden="true">${mark(k).replace(/<span class="sr">.*?<\/span>/, '')}${l}</span>`).join('')}${note ? `<span><i class="nb">${arrow(PEN)}</i>Note</span>` : ''}</div>`;
function calendarBody() {
  const n = tv.week, days = weekDays(n), parts = weekParts(n), steps = days.map(s => +getDay(s).steps).filter(Boolean), avg = steps.length ? Math.round(steps.reduce((a, b) => a + b) / steps.length).toLocaleString() : '–';
  const kinds = [['Gym', 'Gym'], ['Home', 'Home'], ['Activity', 'Activities']].map(([k, l]) => [k, l, parts.filter(x => x.p.type === k)]).filter(x => x[2].length);
  const open = tv.kind ?? kinds[0]?.[0], notes = days.some(wordsOn), next = nextWeek(), last = started() ? thisWeek() : 1;
  const count = list => { const y = list.filter(x => x.now === 'y').length, h = list.filter(x => x.now === 'h').length; return `${y} of ${list.length} done${h ? `, ${h} partly` : ''}`; };
  return `<div class="wnav"><button data-act="tv-week" data-i="${n - 1}" aria-label="Earlier week" ${n > 1 ? '' : 'disabled'}>${arrow(G.left)}</button><div><b>Week ${n}</b><small>${weekDates(n)}</small></div><button data-act="tv-week" data-i="${n + 1}" aria-label="Later week" ${n < last ? '' : 'disabled'}>${arrow(G.right)}</button></div>
    ${parts.length ? `<div class="stats one"><div class="lime"><b>${doneOf(parts)}</b>workouts done</div><div class="lilac"><b>${avg}</b>steps a day</div></div>${markKey(notes)}` : ''}
    <ol class="stack plain cds wkc">${kinds.map(([k, l, list]) => drawer(k, l, count(list), open === k, open === k ? weekGrid(k, list) : '', 'tv-kind')).join('')}</ol>
    ${me().plans[n] ? '' : `<section><p>There was no plan for this week.</p></section>`}
    ${me().canPlan && next && !me().plans[next] && n === last && !draftFor(tv.owner, next) ? `<section class="lilac nx"><h2>Week ${next} has no plan yet</h2><p>Starts ${pretty(weekDate(next, 0))}</p><button class="main wide-btn" data-act="tv-add" data-id="${next}">${arrow(G.plus)}Add Week ${next} plan</button></section>` : ''}
    <button class="wide-btn second" data-act="tv-all">${arrow(G.cal)}See all ${state.program.weeks} weeks</button>`;
}
// One row per exercise, one column per day it was planned.
function weekGrid(kind, list) {
  const rows = new Map(); for (const x of list) for (const e of partList(x.s, x.p)) if (!isTry(e) && !rows.has(e.id)) rows.set(e.id, e.name || 'Activity');
  const cell = (x, id) => { const e = partList(x.s, x.p).find(y => y.id === id); if (!e) return ''; const n = doneSets(e, getDay(x.s)); return mark(n >= e.sets ? 'y' : n ? 'h' : x.s < today() ? 'n' : 'f'); };
  const head = x => { const d = getDay(x.s), m = moodOf(d), note = wordsOn(x.s), name = pretty(x.s, { weekday: 'short' }), pic = m || note ? `<span class="fw">${m ? face(m[2]) : ''}${note ? `<i class="nb">${arrow(PEN)}</i>` : ''}</span>` : ''; return pic ? `<button data-act="tv-day" data-id="${x.s}" aria-label="${pretty(x.s)}${m ? `, felt ${m[0]}` : ''}${note ? ', has a note' : ''}">${pic}${name}</button>` : name; };
  return `<div class="tb tick ${list.length < 3 ? 'two' : ''} ${list.length > 4 ? 'many' : ''}"><table><thead><tr><th></th>${list.map(x => `<th scope="col">${head(x)}</th>`).join('')}</tr></thead><tbody>${[...rows].map(([id, name]) => `<tr><th scope="row">${esc(name)}</th>${list.map(x => `<td>${cell(x, id)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
function dayPop() {
  const s = pop.s, d = getDay(s), m = moodOf(d), list = listFor(s).filter(e => !isTry(e)), n = list.filter(e => doneSets(e, d) >= e.sets).length;
  const said = (label, t) => (t || '').trim() ? `<section class="q pf-t"><small>${label}</small><p>${esc(t)}</p></section>` : '';
  const boxes = `${said('After training', d.after)}${said('The day after', d.next)}${notesOn(s).map(([name, text]) => said(esc(name), text)).join('')}`;
  return shell(`<i class="hnd"></i><div class="split">${m ? `<span class="nf">${face(m[2])}</span>` : ''}<span class="g"><b class="pt2" id="pop-title" role="heading" aria-level="2">${pretty(s)}</b><small>${esc(dayText2(s))} · ${n} of ${list.length} done</small></span><button class="xx" data-act="pop-close" aria-label="Close">${arrow(G.x)}</button></div>${boxes}`);
}
const dayText2 = s => dayParts(s).map(p => p.type === 'Activity' ? p.name || 'Activity' : p.type).join(' + ');
function aboutPop() {
  const p = me().profile || {}, facts = [['Gender', p.gender], ['Age', ageOf(p.birthday)], ['Height', p.height && `${p.height} cm`], ['Weight', p.weight && `${p.weight} kg`]].filter(x => x[1]), s = client(), hue = circle().find(x => x.inc?.owner === tv.owner)?.hue || 'hue1';
  return shell(`<i class="hnd"></i><div class="split">${buddy(5, hue, 'mid')}<span class="g"><b class="pt2" id="pop-title" role="heading" aria-level="2">${esc(me().name)}</b><small>You train them</small></span><button class="xx" data-act="pop-close" aria-label="Close">${arrow(G.x)}</button></div>
    ${facts.length ? `<section class="q">${facts.map(([k, v]) => `<div class="pf-r"><span>${k}</span><b>${esc(v)}</b></div>`).join('')}</section>` : ''}${p.goal ? `<section class="q pf-t"><small>Goal</small><p>${esc(p.goal)}</p></section>` : ''}${p.know ? `<section class="q pf-t"><small>Good to know</small><p>${esc(p.know)}</p></section>` : ''}
    ${facts.length || p.goal || p.know ? '' : `<section class="q x-t"><p>${esc(me().name)} hasn’t filled this in yet.</p></section>`}<button class="x-rm x-l" data-act="remove-person" data-id="${esc(s.email)}">Stop training ${esc(me().name)}</button>`);
}
function allWeeks() {
  const { weeks } = state.program, now = started() ? thisWeek() : 0, past = Array.from({ length: now }, (_, i) => i + 1).flatMap(weekParts).filter(x => x.s < today() || x.now === 'y'), next = nextWeek();
  return `${slimTop(`All ${weeks} weeks`, past.length ? `${doneOf(past)} workouts done so far` : 'Not started yet', 'tv-all')}<div class="sheet">${markKey()}<section class="cs"><div class="cw hd0" aria-hidden="true"><b></b>${DAYS.map(d => `<i>${d[0]}</i>`).join('')}<small></small></div>${Array.from({ length: weeks }, (_, i) => i + 1).map(n => {
    if (n === next && !me().plans[n] && me().canPlan) return `<button class="ndp" data-act="tv-add" data-id="${n}"><b>${n}</b><span>No plan yet</span><em>${arrow(G.plus)}Add plan</em></button>`;
    const parts = n <= now ? weekParts(n) : [], row = `<b>${n}</b>${weekDays(n).map(s => mark(me().plans[n] ? dayMark(s) : 'f')).join('')}<small>${parts.length ? doneOf(parts) : me().plans[n]?.schedule.includes('Assessment') ? 'Retest' : ''}</small>`;
    return n <= now ? `<button class="cw ${n === now ? 'cur' : ''}" data-act="tv-week" data-i="${n}" ${n === now ? 'aria-current="date"' : ''} aria-label="Week ${n}, ${parts.length ? `${doneOf(parts)} done` : 'no plan'}">${row}</button>` : `<div class="cw">${row}</div>`;
  }).join('')}</section></div>`;
}

// ---- Every exercise, first full week against the latest
function progress() {
  const all = new Map(); for (const n of Object.keys(me().plans).map(Number).sort((a, b) => a - b)) for (const k of ['gym', 'home']) for (const e of me().plans[n][k]) if (!isTry(e)) all.set(e.id, { e, k });
  return [...all.values()].map(({ e, k }) => {
    const story = exerciseWeeks(e.id, e.name), unit = story.some(w => w.kg) ? 'kg' : unitOf(e), sides = sidesOf(e.name).map((_, i) => { const v = story.map(w => w.best[i]).filter(x => x != null); return v.length ? [v[0], v.at(-1), v] : null; });
    const i = sides.map((x, i) => [x ? Math.abs(x[1] - x[0]) : -1, i]).sort((a, b) => b[0] - a[0] || a[1] - b[1])[0][1], x = sides[i], by = x ? Math.round((x[1] - x[0]) * 100) / 100 : null;
    const both = sides.length > 1 && sides[0] && sides[1] && !same(sides[0], sides[1]);
    return { e, k, story, unit, x, by, text: !x ? 'No full set yet' : `${both ? (i ? 'R ' : 'L ') : ''}${by ? `${x[0]} → ${x[1]}` : x[1]} ${unit}` };
  }).filter(p => p.story.length);
}
function spark(v) {
  if (!v || v.length < 2) return '<span></span>'; const lo = Math.min(...v), hi = Math.max(...v), X = i => 5 + i * 68 / (v.length - 1), Y = n => hi === lo ? 14 : 23 - (n - lo) / (hi - lo) * 18;
  return `<svg class="z-l" viewBox="0 0 78 28" aria-hidden="true"><polyline points="${v.map((n, i) => `${X(i).toFixed(1)},${Y(n).toFixed(1)}`).join(' ')}"/><circle cx="${X(v.length - 1)}" cy="${Y(v.at(-1)).toFixed(1)}" r="4"/></svg>`;
}
function progressBody() {
  const list = progress(), of = f => list.filter(p => p.x && (f === 'up' ? p.by > 0 : f === 'down' ? p.by < 0 : f === 'same' ? !p.by : true)), f = tv.filter || 'all', show = f === 'all' ? list : of(f);
  if (!list.length) return `<section><h2>Nothing logged yet</h2><p>Check back after ${esc(me().name)}’s first workout.</p></section>`;
  const words = l => [['up', 'up'], ['same', 'same'], ['down', 'down']].map(([k, w]) => [l.filter(p => of(k).includes(p)).length, w]).filter(x => x[0]).map(x => x.join(' ')).join(', ');
  const kinds = [['gym', 'Gym'], ['home', 'Home']].map(([k, l]) => [k, l, show.filter(p => p.k === k)]).filter(x => x[2].length), open = tv.exKind ?? kinds[0]?.[0];
  return `<div class="z-c" role="group" aria-label="Show">${[['all', `All ${list.length}`], ['up', `Up ${of('up').length}`], ['same', `Same ${of('same').length}`], ['down', `Down ${of('down').length}`]].map(([k, l]) => `<button class="${f === k ? 'on' : ''}" data-act="tv-filter" data-id="${k}" aria-pressed="${f === k}">${l}</button>`).join('')}</div>
    <ol class="stack plain zd2">${kinds.map(([k, l, rows]) => drawer(k, l, words(rows), open === k, open === k ? rows.map(p => `<button class="z-r" data-act="tv-story" data-id="${esc(p.e.id)}"><span><b>${esc(p.e.name)}</b><small>${esc(p.text)}</small></span>${spark(p.x?.[2])}${p.by ? `<i class="z-p ${p.by > 0 ? 'u' : 'd'}">${p.by > 0 ? '+' : '−'}${Math.abs(p.by)} ${p.unit}</i>` : '<i></i>'}</button>`).join('') : '', 'tv-exkind')).join('') || '<li><section><p>None right now.</p></section></li>'}</ol>`;
}
function storyPop() {
  const e = pop.e, story = exerciseWeeks(e.id, e.name), kg = story.some(w => w.kg); let best = null;
  for (const w of story) w.best.forEach((v, k) => { if (v != null && (!best || v > best.v)) best = { v, n: w.n, k, reps: kg ? Math.max(...w.days.flatMap(d => d.sets).filter(x => x.done && x.sides[k].full && x.sides[k].kg === v).map(x => x.sides[k].reps || 0)) : 0 }; });
  const row = (w, i) => { const share = w.planned ? w.good / w.planned * 100 : 0, on = pop.hw === i, spec = planLines(w.spec); return `<button class="e-wr" data-act="tv-open-week" data-i="${i}" aria-expanded="${on}"><b>${w.n}</b><span>${esc(!/,/.test(spec[0]) && /^\d+$/.test(w.spec.reps) && kgText(w.spec) ? `${spec[0]} × ${w.spec.reps}` : spec[0])}</span><span class="e-br"><svg viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true"><rect width="${share}" height="10"/></svg></span><b>${w.good} of ${w.planned}</b>${arrow(on ? 'M6 15l6-6 6 6' : G.down)}</button>${on ? `<div class="e-in">${setsGrid(e, w)}</div>` : ''}`; };
  return shell(`<i class="hnd"></i><div class="split"><span class="thumb">${picture(about(e), e.name)}</span><span class="g"><b class="pt2" id="pop-title" role="heading" aria-level="2">${esc(e.name)}</b><small>${best ? `Best ${best.v} ${kg ? 'kg' : unitOf(e)}${best.reps ? ` × ${best.reps}` : ''}, in Week ${best.n}` : 'No full set yet'}</small></span><button class="xx" data-act="pop-close" aria-label="Close">${arrow(G.x)}</button></div>
    <div class="zsc">${chart(e, story)}<section class="q"><div class="e-wh"><span>Week</span><span>Plan</span><span>Sets done as planned</span></div>${story.map(row).reverse().join('')}<p class="q-key"><i aria-hidden="true">↓</i>Less than planned</p></section></div>`, 'fx');
}

// ---- Their plans, newest first
const openedText = at => { const d = new Date(at); return `Opened ${d.toLocaleDateString('en-AU', { weekday: 'short' })} ${d.toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' }).replace(' ', ' ').toLowerCase()}`; };
function planState(owner, n) {
  const sent = me().sent?.[n], seen = me().opened?.[n], changed = wasChanged(n);
  if (draftFor(owner, n)) return { k: 'draft', html: '<small class="y">Draft</small>' };
  if (!me().plans[n]) return { k: 'none', html: '<small class="y">No plan yet</small>' };
  if (changed.length) return { k: 'changed', changed, html: '<small class="y">Changed</small>' };
  if (sent && seen?.sent !== sent.at) return { k: 'sent', html: '<small class="zg">Unopened</small>' };
  if (n === thisWeek() && started()) return { k: 'now', html: '<small class="zs">This week</small>' };
  return sent ? { k: 'sent', html: `<small class="o">${esc(openedText(seen.at))}</small>` } : { k: 'own', html: '' };
}
function plansBody() {
  const owner = tv.owner, now = thisWeek(), next = nextWeek(), weeks = [];
  for (let n = state.program.weeks; n >= now; n--) if (n === next || (n === now && started()) || me().plans[n] || draftFor(owner, n)) weeks.push(n);
  if (!me().canPlan) return `<section><h2>Only ${esc(me().name)} can change the plan</h2><p>To write it for them, ask them to open Circle, tap your name and turn on “Write my plan”.</p></section>`;
  const over = today() > lastDate(), first = needs(owner)[0]?.n ?? weeks[0], open = tv.open ?? String(first ?? '');
  const head = (n, right) => `<span class="zh"><b>Week ${n}</b><small class="zs">${weekDates(n)}</small></span>${right ? `<span class="zr">${right}</span>` : ''}`;
  const li = (key, on, top, body) => `<li class="sheetcard ${on ? 'open' : ''}"><button class="cardhead" data-act="tv-plan" data-id="${key}" aria-expanded="${on}"><span>${top}</span></button>${on ? `<div class="cardbody">${body()}</div>` : ''}</li>`;
  const card = n => {
    const st = planState(owner, n), d = draftFor(owner, n), plan = d?.plan || me().plans[n], done = me().plans[n] ? lockedDays(n).map(weekday) : [], on = open === String(n);
    const edit = `<button class="second q-add" data-act="start-edit" data-id="${n}" data-i="${owner}">Edit plan</button>`;
    return li(n, on, head(n, st.html), () => `${st.k === 'changed' ? `${changeList(st.changed).replace('class="plain"', 'class="plain x-c"')}${whyOf(n) ? `<p class="x-q">“${esc(whyOf(n))}”</p>` : ''}` : ''}${daySquares(plan, n, done)}${st.k === 'none' ? startButtons(owner, n) : st.k === 'draft' ? draftButtons(owner, n) : st.k === 'changed' ? `<button class="main wide-btn" data-act="tv-review" data-id="${n}">Mark as reviewed</button>${edit}` : edit}`);
  };
  const past = over ? state.program.weeks : now - 1;
  return `${tv.sent && !needs(owner).some(x => x.why === 'changed') ? `<div class="s-ok" role="status"><i>${tick}</i><span><b>${esc(tv.sent)}</b></span></div>` : ''}${(tv.unsent || []).map(x => `<section class="lemon chk" role="status"><h2>Not sent to ${esc(x.name)}</h2><p>${esc(x.text)}</p></section>`).join('')}<ol class="stack plain zd2 zp zt">${(over ? [] : weeks).map(card).join('')}${past ? li('past', open === 'past', `<span class="zh"><b>Past weeks</b><small class="zs">${past > 1 ? `Weeks 1 to ${past}` : 'Week 1'}</small></span>`, () => Array.from({ length: past }, (_, i) => past - i).map(n => `<button class="p-ln" data-act="tv-week" data-i="${n}"><b>Week ${n}</b><span>${me().plans[n] ? `${doneOf(weekParts(n))} done` : 'No plan'}</span>${arrow(G.right)}</button>`).join('')) : ''}</ol>`;
}

// ---- Your side: a plan has arrived
const unopened = () => Object.keys(me().sent || {}).map(Number).filter(n => me().plans[n] && addDays(weekDate(n, 0), 6) >= today() && me().opened?.[n]?.sent !== me().sent[n].at).sort((a, b) => a - b);
const sentDiff = n => { const s = me().sent[n]; return planDiff(s.prev || me().plans[Object.keys(me().plans).map(Number).filter(x => x < n).sort((a, b) => b - a)[0]], s.plan); };
const trainerFace = by => buddy(5, circle().find(p => p.name === by)?.hue || 'hue4', 'mid');
function arrivedCards() {
  return unopened().map(n => {
    const s = me().sent[n], list = sentDiff(n), by = s.by || 'Your trainer', again = !!s.prev, c = list[0];
    const small = again && list.length === 1 ? `${c.name}: ${c.from ? `${c.from} → ` : ''}${c.to}` : list.length ? `${plural(list.length, 'change')}. Tap to see` : 'Tap to see';
    return `<button class="post a-new" data-act="arrived" data-id="${n}">${trainerFace(by)}<span><b>${esc(by)} ${again ? `changed your ${n === thisWeek() ? '' : `Week ${n} `}plan` : `sent your Week ${n} plan`}</b><small>${esc(small)}</small></span>${arrow(G.right)}</button>`;
  }).join('');
}
function markOpened(n) { const s = me().sent?.[n]; if (!s || me().opened?.[n]?.sent === s.at) return; (me().opened ||= {})[n] = { sent: s.at, at: new Date().toISOString() }; save(); }
function arrivedPage() {
  const n = arrived, s = me().sent[n], plan = me().plans[n], list = sentDiff(n), by = s.by || 'Your trainer', note = plan.notes.join(' '), from = s.prev ? '' : 'What’s different';
  return `${slimTop(`Week ${n} plan`, `From ${esc(by)}. ${weekDate(n, 0) > today() ? 'Starts' : 'Started'} ${pretty(weekDate(n, 0))}`, 'arrived-close')}<div class="sheet">${note ? `<section class="a-note">${trainerFace(by)}<p>${esc(note)}</p></section>` : ''}${list.length ? `<section class="chk"><h2>${from || 'What changed'}</h2>${changeList(list)}</section>` : ''}${planSheet(plan, n, true)}</div>`;
}
// A plan to look at: the days, then a drawer for each kind of workout.
function planSheet(plan, n, noted) {
  const row = (name, small, [big, under]) => `<div class="w-r"><span class="v-n"><b>${esc(name)}</b>${small ? `<small>${esc(small)}</small>` : ''}</span><span class="w-4"><b>${esc(big)}</b>${under ? `<small>${esc(under)}</small>` : ''}</span></div>`;
  const cardio = k => { const c = cardioOf(plan, k); return c ? row(k === 'warmup' ? 'Warm up' : 'Cool down', cardioText({ ...c, type: '', name: '', minutes: '' }).replace(/^[\s,.]+/, '').replace(/^./, x => x.toUpperCase()), cardioLine(c)) : ''; };
  const list = k => plan[k].map(e => row(nameOf(e), isTry(e) ? e.note : adviceOf(e), planLines(e))).join('') || '<p>Nothing here yet.</p>', count = k => { const c = plan[k].filter(e => !isTry(e)).length; return c ? plural(c, 'exercise') : 'None'; };
  const acts = actsOf(plan), d = draftFor(null, n);
  return `<section class="s-w a-d"><b>Days</b>${daySquares(plan, n, [])}${dayCounts(plan)}</section><ol class="stack plain cds wkc pl3">${drawer('Gym', 'Gym', count('gym'), planOpen.Gym, planOpen.Gym ? cardio('warmup') + list('gym') + cardio('cooldown') : '', 'plan-drawer')}${drawer('Home', 'Home', count('home'), planOpen.Home, planOpen.Home ? list('home') : '', 'plan-drawer')}${acts.length ? drawer('Activities', 'Activities', plural(acts.length, 'activity', 'activities'), planOpen.Activities, planOpen.Activities ? acts.map(a => row(a.name || 'Activity', [pretty(weekDate(n, a.i), { weekday: 'long' }), a.note].filter(Boolean).join('. '), [a.minutes ? `${a.minutes} min` : '–', ''])).join('') : '', 'plan-drawer') : ''}</ol>
    ${plan.notes.length && !noted ? `<section class="s-w"><b class="zl">Note for the week</b>${plan.notes.map(t => `<p>${esc(t)}</p>`).join('')}</section>` : ''}
    ${d ? `<section class="s-w"><b class="zl">You have a draft</b>${draftButtons(null, n)}</section>` : `<button class="second q-add" data-act="start-edit" data-id="${n}">Edit plan</button>`}`;
}

// ---- About you: optional, and only a trainer sees it
function aboutYouPage() {
  const p = aboutYou, f = (k, l, attrs = '', unit = '') => `<label class="pf-f"><span>${l}</span><span class="pf-i"><input data-you="${k}" value="${esc(p[k])}" ${attrs}>${unit ? `<small>${unit}</small>` : ''}</span></label>`;
  const long = (k, l, max) => `<label class="pf-f"><span>${l}</span><span class="pf-i"><textarea data-you="${k}" rows="3" maxlength="${max}">${esc(p[k])}</textarea></span></label>`;
  return `${slimTop('About you', 'Only your trainer sees this', 'you-close')}<div class="sheet"><section class="s-w"><p class="pf-h">Fill in what you like. You can leave any of it empty.</p>${f('gender', 'Gender', 'maxlength="30"')}${f('birthday', 'Birthday', `type="date" max="${today()}"`)}<div class="pf-2">${f('height', 'Height', 'inputmode="decimal" maxlength="5"', 'cm')}${f('weight', 'Weight', 'inputmode="decimal" maxlength="5"', 'kg')}</div>${long('goal', 'Goal', 200)}${long('know', 'Good to know', 300)}</section></div><div class="sendbar"><button class="main" data-act="you-save">Save</button></div>`;
}
document.addEventListener('input', ev => { const k = ev.target.dataset.you; if (k) aboutYou[k] = ev.target.value; });

function openClient(owner) { tv = { owner, sub: 'cal', week: 1 }; tab = 'circle'; closeCircle(); inTv(() => { tv.week = started() ? thisWeek() : 1; }); toTop = true; }
const trainerActions = {
  client: b => { openClient(b.dataset.id); }, 'circle-tab': b => { circleTab = b.dataset.id; },
  'tv-back': () => { tv = pop = null; toTop = true; }, 'tv-about': () => { pop = { k: 'about' }; },
  'tv-sub': b => { tv.sub = b.dataset.id; tv.sent = ''; tv.unsent = []; }, 'tv-week': b => { tv.week = +b.dataset.i; tv.sub = 'cal'; tv.sent = ''; tv.unsent = []; if (tv.all) toTop = true; tv.all = false; },
  'tv-all': () => { tv.all = !tv.all; toTop = true; }, 'tv-kind': b => { const k = b.dataset.id; tv.kind = b.getAttribute('aria-expanded') === 'true' ? '' : k; },
  'tv-exkind': b => { tv.exKind = b.getAttribute('aria-expanded') === 'true' ? '' : b.dataset.id; }, 'tv-filter': b => { tv.filter = b.dataset.id; tv.exKind = undefined; },
  'tv-plan': b => { tv.open = b.getAttribute('aria-expanded') === 'true' ? '' : b.dataset.id; tv.sent = ''; tv.unsent = []; }, 'tv-add': b => { tv.all = false; tv.sub = 'plans'; tv.open = b.dataset.id; toTop = true; },
  'tv-day': b => { pop = { k: 'day', s: b.dataset.id }; }, 'tv-story': b => { inTv(() => { pop = { k: 'story', e: progress().find(p => p.e.id === b.dataset.id).e, hw: -1 }; }); }, 'tv-open-week': b => { pop.hw = pop.hw === +b.dataset.i ? -1 : +b.dataset.i; },
  'tv-review': async b => {
    const n = +b.dataset.id, owner = tv.owner;
    try { await rpc('trainer_review_plan', { owner_id: owner, week: n }); await loadShares(true); } catch (e) { say(e instanceof TypeError ? 'You’re offline. Try again when you’re connected.' : 'That didn’t work. Please try again.'); }
    render();
  },
  arrived: b => { arrived = +b.dataset.id; planOpen = {}; markOpened(arrived); toTop = true; }, 'arrived-close': () => { arrived = 0; toTop = true; },
  'plan-drawer': b => { planOpen[b.dataset.id] = !planOpen[b.dataset.id]; },
  you: () => { aboutYou = { ...(me().profile || {}) }; toTop = true; }, 'you-close': () => { aboutYou = false; toTop = true; },
  'you-save': () => { const p = {}; for (const k of ['gender', 'birthday', 'height', 'weight', 'goal', 'know']) p[k] = String(aboutYou[k] || '').trim(); me().profile = p; aboutYou = false; toTop = true; save(); say('Saved.'); },
};
function closeTrainer() { tv = pop = picking = null; arrived = 0; aboutYou = false; planOpen = {}; }
