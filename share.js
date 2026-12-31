'use strict';
// The circle: each person chooses who can see their training, and which parts. The database does the filtering
// (shared_with_me), so anything switched off never reaches the other person's device.
const SCOPES = [['workouts', 'Workouts', 'Plan, weights, reps, times', 'M4 12h2M18 12h2M7 7v10M17 7v10M7 12h10'], ['habits', 'Daily habits', 'Steps, water, protein', 'M12 3s6 7 6 11a6 6 0 01-12 0c0-4 6-11 6-11z'],
  ['diary', 'How I felt', 'Your mood and notes after training', 'M5 4h14v16H5zM8 9h8M8 13h6'], ['assessments', 'Assessments', 'Results from your trainer', 'M4 19h16M7 16v-5M12 16V6M17 16v-8']];
const LEVELS = [['workouts', 'Workouts', 'Plan, weights, reps, times', ['workouts']], ['habits', 'Workouts + habits', 'Also steps, water, protein', ['workouts', 'habits']],
  ['all', 'Everything', 'Also mood, notes, assessments', SCOPES.map(s => s[0])]];
const INVITE = 'training-invite', MYCODE = 'training-my-code', KNOWN = 'training-known', FACES = ['hue1', 'hue2', 'hue3', 'hue4', 'hue5'];
let sharesLoaded = 0; // 1 once the list has arrived, -1 if it couldn’t
let myShares = [], sharedWithMe = [], viewing = null, sharesAt = 0, confirmed = [], edits = 0, unsent = [];
let circleView = null, joining = null, connected = null, drafts = {}, customFor = '', watching = 0;

const sharer = () => sharedWithMe.find(s => s.owner === viewing);
// Redraw now, or once typing is finished.
function refresh() { if (document.activeElement?.matches('main input, main textarea, main select')) stale = true; else render(); }
async function loadShares(force) {
  if (!session() || !state || waiting || (!force && Date.now() - sharesAt < 15000)) return;
  sharesAt = Date.now(); const user = session().user, at = edits;
  try {
    const [own, others] = await Promise.allSettled([api('shares?select=viewer_email,name,role,scopes,person,can_plan&order=created_at'), rpc('shared_with_me')]);
    if (own.status !== 'fulfilled') throw own.reason;
    const mine = own.value;
    if (session()?.user !== user || waiting || edits !== at) return;
    const ok = others.status === 'fulfilled' ? others.value.flatMap(usable) : sharedWithMe, changed = !same(mine, myShares) || !same(ok, sharedWithMe);
    confirmed = clone(mine); myShares = mine; sharedWithMe = ok; if (readJson(KNOWN)?.user !== user) setKnown(mine.map(m => m.viewer_email)); showNew(); if (viewing && !sharer()) viewing = null;
    sharesLoaded = 1; if (others.status === 'fulfilled') openOnClients(user);
    loadDrafts().then(() => { if (tab === 'circle' && !ed && !pop) refresh(); }, () => {});
    if (changed && (tab === 'history' || tab === 'circle') && !ed && !pop) refresh();
    return true;
  } catch (e) { sharesAt = 0; if (!sharesLoaded) { sharesLoaded = -1; if (tab === 'circle' && circleTab === 'clients') refresh(); } /* offline: keep what we have */ }
}
// Someone else’s name and numbers are cut to what this app could have made, so they can’t break the page.
// A record that still can’t be read leaves out that one person only.
function usable(s) { try { return validPerson(s.person) && validProgram(s.program) ? [tidy(s)] : []; } catch (e) { return []; } }
function tidy(s) {
  s.person.name = String(s.person.name).slice(0, 40);
  for (const plan of Object.values(s.person.plans).flatMap(p => [p, ...(Array.isArray(p.old) ? p.old.map(o => o?.plan).filter(isObj) : [])])) for (const list of [plan.gym, plan.home]) for (const e of list.filter(isObj)) e.sets = Math.min(10, Math.max(1, parseInt(e.sets) || 1));
  for (const day of Object.values(s.person.days)) for (const w of Object.values(day.work).filter(isObj)) { if (w.extra) w.extra = Math.min(9, +w.extra || 0); if (w.sets) w.sets = Array.isArray(w.sets) ? w.sets.slice(0, 10) : []; }
  return s;
}
// People who joined but whose sharing hasn't been chosen yet. A new person sees workouts only until then.
// This device remembers who has been dealt with, so the question waits here if they join while the app is closed.
const known = () => readJson(KNOWN)?.emails || [];
const setKnown = emails => localStorage.setItem(KNOWN, JSON.stringify({ user: session()?.user, emails }));
const justStarted = m => m.role === 'partner' && m.scopes.join() === 'workouts';
const newPeople = () => myShares.filter(m => justStarted(m) && !known().includes(m.viewer_email));
function showNew() {
  const b = document.querySelector('nav [data-tab=circle]'), n = session() ? newPeople().length : 0;
  b.classList.toggle('new', !!n); if (n) b.setAttribute('aria-label', 'Circle, someone new joined'); else b.removeAttribute('aria-label');
}
const rpc = (name, args = {}) => api('rpc/' + name, { method: 'POST', body: JSON.stringify(args) });
function closeCircle() { circleView = connected = null; drafts = {}; customFor = ''; clearInterval(watching); }
function forgetShares() { myShares = []; sharedWithMe = []; viewing = joining = null; sharesAt = sharesLoaded = 0; circleTab = ''; closeCircle(); showNew(); }

// Draw from someone else's data. Nothing is saved while it is swapped in.
function swap(s, run) {
  const mine = [state, who];
  try { state = { ...state, program: s.program, people: { them: s.person } }; who = 'them'; return run(); }
  finally { [state, who] = mine; }
}
function as(s, draw) { try { return swap(s, draw); } catch (e) { return ''; } }
const switcher = () => sharedWithMe.length ? `<div class="chips" role="group" aria-label="Whose history">${[['', 'You'], ...sharedWithMe.map(s => [s.owner, s.person.name])].map(([id, n]) =>
  `<button data-act="view" data-id="${esc(id)}" aria-pressed="${(viewing || '') === id}">${esc(n)}</button>`).join('')}</div>` : '';
const sharedPage = s => as(s, () => historyPage(s)) || page(esc(s.person.name), switcher(), '<section><p>This history couldn’t be shown. Try again later.</p></section>');
const scopeNames = list => SCOPES.filter(s => list.includes(s[0])).map(s => s[1].toLowerCase()).join(', ');

// Everyone I share with or who shares with me, once each.
function circle() {
  const all = new Map(myShares.map(m => [m.viewer_email, { email: m.viewer_email, name: m.name, out: m }]));
  for (const s of sharedWithMe) all.set(s.email, { ...all.get(s.email), email: s.email, name: s.person.name, inc: s });
  return [...all.values()].map((p, i) => ({ ...p, hue: FACES[i % FACES.length], role: p.out?.role === 'trainer' ? 'Trainer' : p.inc?.role === 'trainer' ? 'You train them' : 'Training buddy' }));
}
const buddy = (n, hue, size) => `<span class="buddy ${hue} ${size || ''}">${face(n)}</span>`;
const has = (p, k) => !!p.inc?.scopes.includes(k);
// How much of today is done, from 0 to 1, for whoever is swapped in.
function todayDone() {
  const s = today(), type = typeFor(s), d = getDay(s), list = listFor(s).filter(e => e.id !== 'free-choice');
  const sets = list.reduce((n, e) => n + +e.sets, 0), done = list.reduce((n, e) => n + Math.min(doneSets(e, d), +e.sets), 0);
  return { type, part: type === 'Rest' || workoutDone(s) ? 1 : sets ? done / sets : 0 };
}
function weekDone() {
  const n = weekOf(clampDate(today())), days = DAYS.map((_, i) => addDays(state.program.start, (n - 1) * 7 + i)).filter(s => typeFor(s) && typeFor(s) !== 'Rest');
  return { all: days.length, done: days.filter(workoutDone).length };
}
const dayName = type => type === 'Gym' || type === 'Home' || type === 'Activity' ? type.toLowerCase() + ' day' : type === 'Pilates' ? type : (type || 'a workout').toLowerCase();
const ago = s => s === today() ? 'Today' : s === addDays(today(), -1) ? 'Yesterday' : pretty(s, { weekday: 'long', day: 'numeric', month: 'short' });
function news(p) {
  return as(p.inc, () => dayEntries().filter(s => s <= today() && s >= addDays(today(), -14)).flatMap(s => {
    const d = me().days[s], type = typeFor(s), n = Object.entries(d.work).filter(([k, w]) => !isSimple(k) && !k.startsWith('act-') && setsDone(w)).length, out = [], count = n ? `${n} ${n === 1 ? 'exercise' : 'exercises'} · ` : '';
    if (type !== 'Rest' && has(p, 'workouts') && (workoutDone(s) || n)) out.push({ s, p, text: `${workoutDone(s) ? 'finished' : 'started'} ${dayName(type).replace(/^(gym|home) day$/, 'a $1 workout').replace(/^assessment$/, 'an assessment').replace(/^activity day$/, 'an activity')}`, note: count + ago(s) });
    if (has(p, 'habits') && +d.steps >= state.program.stepGoal) out.push({ s, p, text: `walked ${(+d.steps).toLocaleString()} steps`, note: ago(s) });
    return out;
  })) || [];
}

const backBar = (to, act = 'circle-home') => `<div class="topbar"><button data-act="${act}" aria-label="Back">${arrow('M15 6l-6 6 6 6')}</button><span>${to}</span></div>`;
function circlePage() {
  if (joining) return joinPage();
  if (connected) return page(connected.title, '', `<p>${esc(connected.text)}</p><button class="main wide-btn" data-act="circle-home">See my circle</button>`).replace('<div class="hero">', `<div class="hero party">${partyFaces(connected.hue)}`);
  if (circleView?.invite) return invitePage();
  if (circleView?.choose) return choosePage();
  const all0 = circle(), one = circleView?.person && all0.find(p => p.email === circleView.person);
  if (one) return personPage(one);
  // People you train have their own tab, away from buddies.
  const clients = all0.filter(p => p.inc?.role === 'trainer'), everyone = all0.filter(p => p.inc?.role !== 'trainer' || p.out), unread = !clients.length && circleTab === 'clients' && sharesLoaded < 1, training = unread || clients.length && (circleTab || (everyone.length ? 'buddies' : 'clients')) === 'clients';
  const due = clients.filter(p => as(p.inc, () => me().canPlan && needs(p.inc.owner).length)).length;
  const pal = (id, n, hue, part, name, note) => `<li><button data-act="${id ? 'circle-person' : 'tab'}" ${id ? `data-id="${esc(id)}"` : 'data-tab="training"'}><span class="halo"><svg viewBox="0 0 84 84" aria-hidden="true"><circle cx="42" cy="42" r="38"/>${part ? `<circle class="v" cx="42" cy="42" r="38" pathLength="100" stroke-dasharray="${part * 100} 100" transform="rotate(-90 42 42)"/>` : ''}</svg>${buddy(n, hue)}</span><b>${esc(name)}</b><small>${esc(note)}</small></button></li>`;
  const label = t => t.type ? (t.type === 'Rest' ? 'Rest day' : t.part === 1 ? 'Done!' : cap(dayName(t.type))) : 'No plan yet', mine = todayDone();
  const pals = everyone.map(p => { const t = has(p, 'workouts') ? as(p.inc, todayDone) : null; return pal(p.email, t?.part === 1 ? 5 : 4, p.hue, t?.part || 0, p.name, t ? label(t) : p.role === 'Trainer' ? 'Trainer' : p.inc ? 'Sharing' : p.out.scopes.length ? 'Can see you' : 'Nothing shared'); });
  const team = [weekDone(), ...everyone.filter(p => has(p, 'workouts') && p.inc.role === 'partner').map(p => as(p.inc, weekDone)).filter(Boolean)];
  const all = team.reduce((n, t) => n + t.all, 0), done = team.reduce((n, t) => n + t.done, 0), left = all - done;
  const goal = all ? `<div class="goal"><div class="dayhead"><h2>This week${team.length > 1 ? ', together' : ''}</h2><b>${done} of ${all}</b></div><div class="blocks" aria-hidden="true">${team.map((t, i) => `<i class="who${i % 4}"></i>`.repeat(t.done)).join('')}${'<i></i>'.repeat(left)}</div><p>${left ? `${left} ${left === 1 ? 'workout' : 'workouts'} to go. You’ve got this!` : 'Every workout done. Amazing week!'}</p></div>` : '';
  const feed = everyone.filter(p => p.inc && p.inc.role !== 'trainer').flatMap(news).sort((a, b) => b.s.localeCompare(a.s)).slice(0, 12);
  const waitingFor = newPeople().map(m => `<section class="lilac"><h2>${esc(m.name)} joined!</h2><p>They can see your workouts. Want to share more?</p><button class="main" data-act="choose" data-id="${esc(m.viewer_email)}">Choose what ${esc(m.name)} sees</button></section>`).join('');
  return page('My circle', `<ul class="pals plain">${pal('', mine.part === 1 ? 5 : 4, 'hue0', mine.part, 'You', label(mine))}${pals.join('')}<li><button data-act="invite"><span class="halo add">${arrow('M12 5v14M5 12h14')}</span><b>Add</b><small>&nbsp;</small></button></li></ul>`,
    `${clients.length || unread ? `<div class="subtabs" role="group" aria-label="Show">${[['buddies', 'Buddies', !training, ''], ['clients', 'People I train', !!training, due]].map(([k, l, on, n]) => `<button data-act="circle-tab" data-id="${k}" aria-pressed="${on}">${l}${n ? ` <small class="need">${n}</small>` : ''}</button>`).join('')}</div>` : ''}${waitingFor}${unread ? `<p class="muted note">${sharesLoaded ? 'Connect to the internet to see the people you train.' : 'Loading…'}</p>` : training ? clientsList(clients) : `${goal}${!everyone.length ? '<section class="lilac"><h2>Better together</h2><p>Add a training buddy to share a weekly goal and see each other’s workouts, or add your trainer so they can follow along.</p><button class="main" data-act="invite">Add someone</button></section>' : ''}
    ${everyone.filter(p => p.inc && !p.out && p.inc.role === 'partner' && !known().includes(p.email)).map(p => `<section class="lilac"><h2>${esc(p.name)} shares with you</h2><p>Let ${esc(p.name)} see yours too?</p><button class="main" data-act="circle-person" data-id="${esc(p.email)}">Share back</button></section>`).join('')}
    ${feed.map(f => `<button class="post" data-act="open-shared" data-id="${esc(f.p.inc.owner)}">${buddy(5, f.p.hue, 'mid')}<span><b>${esc(f.p.name)} ${esc(f.text)}</b><small>${esc(f.note)}</small></span>${arrow('M9 6l6 6-6 6')}</button>`).join('') || (everyone.some(p => p.inc) ? '<p class="muted note">When someone in your circle finishes a workout, it shows up here.</p>' : '')}`}`);
}

// One set of choices everywhere: three levels, or pick each part.
// Shares made before knee pain was removed may still list it, so only count parts that exist.
const scopesOf = key => (drafts[key] || myShares.find(m => m.viewer_email === key)?.scopes || []).filter(k => SCOPES.some(s => s[0] === k));
function picker(key) {
  const now = scopesOf(key), level = customFor === key ? 'custom' : LEVELS.find(l => l[3].length === now.length && l[3].every(k => now.includes(k)))?.[0] || 'custom';
  return `<div role="radiogroup" aria-label="What they can see">${[...LEVELS, ['custom', 'Let me choose', 'Pick each part yourself']].map(([k, l, note]) =>
    `<button class="level" role="radio" data-act="level" data-id="${esc(key)}" data-i="${k}" aria-checked="${level === k}"><i class="dot"></i><span><b>${l}</b><small>${note}</small></span></button>`).join('')}</div>
  ${level === 'custom' ? `<div class="group">${SCOPES.map(([k, l, note, icon]) => `<button class="row" role="switch" data-act="scope" data-id="${esc(key)}" data-i="${k}" aria-checked="${now.includes(k)}"><span class="ico2">${arrow(icon)}</span><span><b>${l}</b><small>${note}</small></span><i class="switch"></i></button>`).join('')}</div>` : ''}
  <p class="muted note">${canWrite(key) ? 'They can write your plan, but not change what you’ve logged.' : 'They can look but not change anything.'} Your <span class="nb">to-dos</span> always stay private.</p>`;
}
// Your trainer can also write your plan, if you let them. It needs workouts to be shared.
const shareOf = key => myShares.find(m => m.viewer_email === key);
const canWrite = key => circleView?.choose === key ? circleView.role === 'trainer' && circleView.write !== false : !drafts[key] && shareOf(key)?.role === 'trainer' && !!shareOf(key).can_plan;
const writeBox = (key, n) => `<h2 class="gap">What can ${n} change?</h2><div class="group"><button class="row" role="switch" data-act="write" data-id="${esc(key)}" aria-checked="${canWrite(key) && scopesOf(key).includes('workouts')}"><span class="ico2">${arrow('M4 20l1-4L16 5l3 3L8 19z')}</span><span><b>Write my plan</b><small>They can’t change what you’ve logged</small></span><i class="switch"></i></button></div>`;
function setScopes(key, scopes) {
  if (drafts[key]) { drafts[key] = scopes; return; }
  changeShare(() => api(shareAt(key), { method: 'PATCH', body: JSON.stringify({ scopes }) }), 'That change wasn’t saved. Please try again.', edited(key, { scopes }));
}
function personPage(p) {
  const n = esc(p.name); if (!p.out) drafts[p.email] ||= ['workouts', 'habits'];
  return `<div class="hero">${backBar('My circle')}<div class="profile">${buddy(5, p.hue, 'big-b')}<div><h1>${n}</h1><p>${p.role}</p></div></div></div><div class="sheet">
    ${p.inc ? `<button class="main wide-btn" data-act="open-shared" data-id="${esc(p.inc.owner)}">${arrow('M4 19h16M6 16l4-5 4 3 5-8')}See ${n}’s history</button>` : p.role === 'Trainer' ? '' : `<p class="muted note">${n} isn’t sharing with you yet.</p>`}
    ${!p.out && p.inc.role === 'trainer' ? `<p class="muted note">You’re their trainer, so there’s nothing to share back.</p>` : `${p.out ? `<h2 class="gap" id="role-label">${n} is…</h2><div class="roles" role="radiogroup" aria-labelledby="role-label">${[['partner', 'My buddy'], ['trainer', 'My trainer']].map(([k, l]) =>
      `<button role="radio" data-act="person-role" data-id="${esc(p.email)}" data-i="${k}" aria-checked="${p.out.role === k}"><b>${l}</b></button>`).join('')}</div>${p.out.role === 'trainer' ? writeBox(p.email, n) : ''}` : ''}<h2 class="gap">What can ${n} see?</h2>${picker(p.email)}
    ${p.out ? '' : `<button class="main wide-btn" data-act="share-back" data-id="${esc(p.email)}">Share with ${n}</button>`}`}
    <button class="wide-btn stop" data-act="remove-person" data-id="${esc(p.email)}">Remove ${n} from my circle</button></div>`;
}

// Adding someone: my code is on the page straight away, next to scanning theirs and sending a link.
// What they can see is chosen after they join, once we know who it is.
const inviteLink = code => new URL('./', location.href).href + '#join=' + code;
function qrPicture(text) {
  const q = qrcode(0, 'M'); q.addData(text); q.make(); const n = q.getModuleCount(); let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
  return `<svg class="qr" viewBox="-2 -2 ${n + 4} ${n + 4}" role="img" aria-label="Invite code to scan" shape-rendering="crispEdges"><rect x="-2" y="-2" width="${n + 4}" height="${n + 4}"/><path d="${d}"/></svg>`;
}
const LINK = 'M9 15l6-6M10 6l2-2a4 4 0 016 6l-2 2M14 18l-2 2a4 4 0 01-6-6l2-2';
function invitePage() {
  const v = circleView;
  return `<div class="hero">${backBar('My circle')}<h1>Add someone</h1><div class="ticket">${buddy(5, 'hue0', 'mid')}<h2>${esc(me().name)}</h2><div id="my-code" role="status">${codeBox(v)}</div></div></div>
    <div class="sheet"><button class="main wide-btn" data-act="scan-code">${arrow('M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5M8 12h8')}Scan their code</button><button class="wide-btn second" data-act="send-link" ${v.code ? '' : 'disabled'}>${arrow(LINK)}Send a link</button>
    <p class="muted note">They’ll see your workouts to start with. You choose the rest once they join.</p><p class="muted note">New to the app? Their email needs approving before they can sign in.</p></div>`;
}
function codeBox(v) {
  if (v.code) return `${qrPicture(inviteLink(v.code))}<p>Let them scan this to join you</p>`;
  if (v.failed) return `<div class="qr blank"><p>${v.failed}</p><button class="main" data-act="code-retry">Try again</button></div>`;
  return '<div class="qr blank"><p>Getting your code…</p></div>';
}
// A code works once, for 24 hours. The same one is kept until it is used, sent or nearly out of date.
const CODE_AGE = 20 * 36e5;
async function getCode() {
  const v = circleView, user = session()?.user; v.failed = ''; v.code = null;
  try {
    const old = readJson(MYCODE);
    if (old && old.user === user && old.who === who && Date.now() - old.at < CODE_AGE && (await rpc('preview_invite', { invite: old.code }))[0]?.mine) v.code = old.code;
    else {
      const code = await rpc('create_invite', { person: who, role: 'partner', scopes: ['workouts'], minutes: 1440 });
      localStorage.setItem(MYCODE, JSON.stringify({ user, who, code, at: Date.now() })); v.code = code;
    }
  } catch (e) { v.failed = e instanceof TypeError ? 'You’re offline. Connect to the internet to get a code.' : 'Your code couldn’t be made.'; }
  if (circleView !== v) return;
  const box = document.getElementById('my-code'), send = document.querySelector('[data-act="send-link"]');
  if (box) box.innerHTML = codeBox(v); if (send) send.disabled = !v.code;
}
function watchInvite() {
  const v = circleView, before = clone(myShares); clearInterval(watching);
  watching = setInterval(async () => {
    if (circleView !== v) { clearInterval(watching); return; }
    if (tab !== 'circle' || document.visibilityState !== 'visible') return;
    await loadShares(true); if (circleView !== v) return;
    const joined = myShares.find(m => justStarted(m) && !before.some(b => same(b, m)));
    if (joined && !document.querySelector('.scanner')) { chooseFor(joined.viewer_email); render(); scrollTo(0, 0); }
  }, 3000);
}

// After connecting: who they are and what they can see. Nothing beyond workouts is shared until Done.
const usual = role => role === 'trainer' ? SCOPES.map(s => s[0]) : ['workouts', 'habits'];
function chooseFor(email) {
  closeCircle(); if (!myShares.some(m => m.viewer_email === email)) return;
  const m = myShares.find(x => x.viewer_email === email), role = m.role;
  setKnown(known().filter(e => e !== email)); circleView = { choose: email, role, ...(role === 'trainer' && { write: m.can_plan }) }; drafts[email] = justStarted(m) ? usual(role) : [...m.scopes]; showNew();
}
function choosePage() {
  const { choose: email, role } = circleView, p = circle().find(x => x.email === email); if (!p) { closeCircle(); return circlePage(); }
  const n = esc(p.name);
  return `<div class="hero party">${partyFaces(p.hue)}<h1>You and ${n} are connected!</h1></div><div class="sheet"><h2 class="gap" id="role-label">${n} is…</h2><div class="roles three" role="radiogroup" aria-labelledby="role-label">${[['partner', 'My buddy'], ['trainer', 'My trainer'], ['client', 'Someone I train']].map(([k, l]) =>
    `<button role="radio" data-act="choose-role" data-id="${k}" aria-checked="${role === k}"><b>${l}</b></button>`).join('')}</div>
    ${role === 'client' ? `<p class="muted note gap">${n} won’t see your training. You’ll still see what ${n} shares with you.</p>` : `${role === 'trainer' ? writeBox(email, n) : ''}<h2 class="gap">What can ${n} see?</h2>${picker(email)}`}
    <button class="main wide-btn" data-act="choose-done" ${role !== 'client' && !scopesOf(email).length ? 'disabled' : ''}>Done</button></div>`;
}
function celebrate(name) {
  connected = { hue: circle().find(p => p.name === name)?.hue || 'hue1', title: `You’re training ${esc(name)}!`, text: `You can now follow ${name}’s training.` };
}
const partyFaces = hue => `<div class="party-faces"><svg viewBox="0 0 350 180" aria-hidden="true"><g>${[[20, 30, 20, 'lime'], [318, 24, -25, 'peach'], [168, 6, 40, 'lilac'], [8, 120, 60, 'sky'], [330, 128, 15, 'lime'], [96, 152, -30, 'coral'], [236, 154, 30, 'mint']].map(([x, y, r, c]) => `<rect class="c-${c}" x="${x}" y="${y}" width="13" height="24" rx="6.5" transform="rotate(${r} ${x + 6} ${y + 12})"/>`).join('')}</g></svg>${buddy(5, 'hue0', 'huge-b')}${buddy(5, hue, 'huge-b')}</div>`;

// Accepting: the code waits on this device until the person has signed in.
function keepInvite() {
  const code = /^#join=([0-9a-f]{32})$/.exec(location.hash)?.[1]; if (!code) return;
  localStorage.setItem(INVITE, JSON.stringify(code)); history.replaceState(null, '', location.pathname);
}
async function checkInvite() {
  const code = readJson(INVITE); if (!code || !session() || !state || ed) return;
  try {
    const [i] = await rpc('preview_invite', { invite: code });
    if (!i || i.mine) { localStorage.removeItem(INVITE); say(i ? 'That’s your own code. Ask your buddy to scan it with their phone.' : 'That invite has expired or was already used. Ask for a new one.'); return; }
    closeCircle(); joining = { ...i, code }; tab = 'circle'; viewing = null; render(); scrollTo(0, 0);
  } catch (e) { say('You have an invite waiting. Connect to the internet and open the app again.'); }
}
function joinPage() {
  const n = esc(joining.name), trainer = joining.role === 'trainer';
  return `<div class="hero party">${partyFaces('hue1')}<h1>${trainer ? `Train ${n}?` : `Train with ${n}?`}</h1><p>${trainer ? `${n} wants to share their training with you.` : `You’ll share a weekly goal, and ${n} will see your workouts. You can choose more next.`}</p></div>
    <div class="sheet"><button class="main wide-btn" data-act="join" ${joining.busy ? 'disabled' : ''}>Let’s go</button><button class="wide-btn ghost" data-act="join-no">Not now</button></div>`;
}

// Changes are sent one at a time, in the order they were tapped; the list is re-read after the last one.
let lastChange = Promise.resolve(), waiting = 0;
function changeShare(run, fail, apply = list => list) {
  waiting++; edits++; unsent.push(apply); myShares = apply(myShares);
  return lastChange = lastChange.then(() => sendChange(run, fail, apply));
}
async function sendChange(run, fail, apply) {
  let sent = false;
  try { await run(); sent = true; } catch (e) { say(e instanceof TypeError ? 'You’re offline, so nothing was changed. Try again when you’re connected.' : fail); }
  if (sent) confirmed = apply(confirmed);
  unsent.splice(unsent.indexOf(apply), 1);
  myShares = unsent.reduce((list, change) => change(list), confirmed);
  if (--waiting) return refresh();
  refresh(); await loadShares(true); refresh();
}
const edited = (email, values) => list => list.map(m => m.viewer_email === email ? { ...m, ...values } : m);
const without = email => list => list.filter(m => m.viewer_email !== email);
const shareAt = email => 'shares?viewer_email=eq.' + encodeURIComponent(email);
const shareActions = {
  view: b => { viewing = b.dataset.id || null; },
  'open-shared': b => { viewing = b.dataset.id; tab = 'history'; closeCircle(); },
  'circle-home': () => { closeCircle(); loadShares(); },
  'circle-person': b => { closeCircle(); circleView = { person: b.dataset.id }; },
  level: b => { const k = b.dataset.i, key = b.dataset.id; if (k === 'custom') { customFor = key; return; } customFor = ''; setScopes(key, [...LEVELS.find(l => l[0] === k)[3]]); },
  scope: b => { const key = b.dataset.id, k = b.dataset.i, now = scopesOf(key); customFor = key; setScopes(key, now.includes(k) ? now.filter(x => x !== k) : [...now, k]); },
  // Only the role changes here; what they can see stays as it is.
  'person-role': b => {
    const email = b.dataset.id, role = b.dataset.i, m = myShares.find(x => x.viewer_email === email); if (m.role === role) return;
    changeShare(() => api(shareAt(email), { method: 'PATCH', body: JSON.stringify({ role, can_plan: role === 'trainer' }) }), 'That change wasn’t saved. Please try again.', edited(email, { role, can_plan: role === 'trainer' }));
  },
  write: b => {
    const key = b.dataset.id, on = !(canWrite(key) && scopesOf(key).includes('workouts')), scopes = on && !scopesOf(key).includes('workouts') ? ['workouts', ...scopesOf(key)] : scopesOf(key);
    if (circleView?.choose === key) { circleView.write = on; drafts[key] = scopes; return; }
    changeShare(() => api(shareAt(key), { method: 'PATCH', body: JSON.stringify({ can_plan: on, scopes }) }), 'That change wasn’t saved. Please try again.', edited(key, { can_plan: on, scopes }));
  },
  // Ends sharing both ways, so they leave my circle and I leave theirs.
  'remove-person': b => {
    const p = circle().find(x => x.email === b.dataset.id);
    if (!confirm(`Remove ${p.name} from your circle? You’ll both stop seeing each other’s training.`)) return;
    closeCircle(); closeTrainer(); setKnown(known().filter(e => e !== p.email));
    changeShare(async () => { await rpc('leave_circle', { other_email: p.email }); say(`${p.name} is no longer in your circle.`); }, `${p.name} wasn’t removed. Please try again.`, without(p.email));
  },
  'share-back': b => {
    const p = circle().find(x => x.email === b.dataset.id), scopes = drafts[p.email]; closeCircle(); setKnown([...known(), p.email]);
    changeShare(async () => { await rpc('share_back', { their_email: p.email, person: who, scopes }); say(`${p.name} can now see what you chose.`); }, 'That didn’t work. Please try again.');
  },
  invite: () => { closeCircle(); circleView = { invite: true }; getCode(); watchInvite(); },
  'code-retry': () => { getCode(); },
  choose: b => { chooseFor(b.dataset.id); },
  'choose-role': b => { const v = circleView; v.role = b.dataset.id; customFor = ''; drafts[v.choose] = usual(v.role); },
  'choose-done': () => {
    const { choose: email, role } = circleView, scopes = scopesOf(email), can_plan = canWrite(email) && scopes.includes('workouts'), m = myShares.find(x => x.viewer_email === email);
    closeCircle(); setKnown([...known(), email]);
    changeShare(async () => {
      try { await api(shareAt(email), role === 'client' ? { method: 'DELETE' } : { method: 'PATCH', body: JSON.stringify({ role, scopes, can_plan }) }); }
      catch (e) { setKnown(known().filter(x => x !== email)); throw e; }
    }, `Your choice for ${m.name} wasn’t saved. Please try again.`, role === 'client' ? without(email) : edited(email, { role, scopes, can_plan }));
    showNew();
  },
  // The link is ready before the tap, because phones only open their share menu straight after one.
  'send-link': async () => {
    const v = circleView, url = inviteLink(v.code), text = 'Join my training circle. The link works once, within 24 hours.';
    let sent = '';
    try { if (navigator.share) { await navigator.share({ title: 'Training plan', text, url }); sent = 'They’ll show up in My circle once they join.'; } else { await navigator.clipboard.writeText(url); sent = 'Link copied. Paste it into a message.'; } }
    catch (e) { if (e.name === 'AbortError') return; say(`Copy this link: ${url}`); scrollTo(0, 0); return; }
    // That code now belongs to whoever gets the link, so show a new one for the next person.
    localStorage.removeItem(MYCODE); say(sent); scrollTo(0, 0);
    if (circleView === v) { getCode(); render(); }
  },
  join: async () => {
    const j = joining; j.busy = true;
    try {
      const [r] = await rpc('accept_invite', { invite: j.code, person: who, my_scopes: j.role === 'trainer' ? [] : ['workouts'] });
      localStorage.removeItem(INVITE); joining = null; closeCircle(); await loadShares(true);
      if (j.role === 'trainer') celebrate(r.name); else chooseFor(r.email);
    } catch (e) {
      if (e instanceof TypeError) say('You’re offline. Connect to the internet and tap Let’s go again.');
      else if (e.message === 'data 400') { localStorage.removeItem(INVITE); joining = null; say('That invite has expired or was already used. Ask for a new one.'); }
      else say('That didn’t work just now. Tap Let’s go again.');
      j.busy = false;
    }
    render(); scrollTo(0, 0);
  },
  'join-no': () => { localStorage.removeItem(INVITE); joining = null; closeCircle(); },
};
addEventListener('hashchange', () => { keepInvite(); checkInvite(); });
