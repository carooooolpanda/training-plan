'use strict';
// The circle: each person chooses who can see their training, and which parts. The database does the filtering
// (shared_with_me), so anything switched off never reaches the other person's device.
const SCOPES = [['workouts', 'Workouts', 'Plan, weights, reps, times', 'M4 12h2M18 12h2M7 7v10M17 7v10M7 12h10'], ['habits', 'Daily habits', 'Steps, water, protein', 'M12 3s6 7 6 11a6 6 0 01-12 0c0-4 6-11 6-11z'],
  ['diary', 'How I felt', 'Your mood and notes after training', 'M5 4h14v16H5zM8 9h8M8 13h6'], ['assessments', 'Assessments', 'Results from your trainer', 'M4 19h16M7 16v-5M12 16V6M17 16v-8']];
const LEVELS = [['workouts', 'Workouts', 'Plan, weights, reps, times', ['workouts']], ['habits', 'Workouts + habits', 'Also steps, water, protein', ['workouts', 'habits']],
  ['all', 'Everything', 'Also mood, notes, assessments', SCOPES.map(s => s[0])]];
const INVITE = 'training-invite', FACES = ['hue1', 'hue2', 'hue3', 'hue4', 'hue5'];
let myShares = [], sharedWithMe = [], viewing = null, sharesAt = 0;
let circleView = null, joining = null, connected = null, drafts = {}, customFor = '', watching = 0;

const sharer = () => sharedWithMe.find(s => s.owner === viewing);
// Redraw now, or once typing is finished.
function refresh() { if (document.activeElement?.matches('main input, main textarea, main select')) stale = true; else render(); }
async function loadShares(force) {
  if (!session() || !state || waiting || (!force && Date.now() - sharesAt < 15000)) return;
  sharesAt = Date.now(); const user = session().user;
  try {
    const [mine, theirs] = await Promise.all([api('shares?select=viewer_email,name,role,scopes,person&order=created_at'), rpc('shared_with_me')]);
    if (session()?.user !== user || waiting) return;
    const ok = theirs.filter(s => validPerson(s.person) && isObj(s.program)), changed = !same(mine, myShares) || !same(ok, sharedWithMe);
    myShares = mine; sharedWithMe = ok; if (viewing && !sharer()) viewing = null;
    if (changed && (tab === 'history' || tab === 'circle') && !editing) refresh();
  } catch (e) { sharesAt = 0; /* offline: keep what we have */ }
}
const rpc = (name, args = {}) => api('rpc/' + name, { method: 'POST', body: JSON.stringify(args) });
function closeCircle() { circleView = connected = null; drafts = {}; customFor = ''; clearInterval(watching); }
function forgetShares() { myShares = []; sharedWithMe = []; viewing = joining = null; sharesAt = 0; closeCircle(); }

// Draw from someone else's data. Nothing is saved while it is swapped in.
function as(s, draw) {
  const mine = [state, who];
  try { state = { ...state, program: s.program, people: { them: s.person } }; who = 'them'; return draw(); }
  catch (e) { return ''; }
  finally { [state, who] = mine; }
}
const switcher = () => sharedWithMe.length ? `<div class="chips" role="group" aria-label="Whose history">${[['', 'You'], ...sharedWithMe.map(s => [s.owner, s.person.name])].map(([id, n]) =>
  `<button data-act="view" data-id="${esc(id)}" aria-pressed="${(viewing || '') === id}">${esc(n)}</button>`).join('')}</div>` : '';
const sharedPage = s => as(s, () => historyPage(s)) || page(esc(s.person.name), switcher(), '<section><p>This history couldn’t be shown. Try again later.</p></section>');
const scopeNames = list => SCOPES.filter(s => list.includes(s[0])).map(s => s[1].toLowerCase()).join(', ');

// Everyone I share with or who shares with me, once each.
function circle() {
  const all = new Map(myShares.map(m => [m.viewer_email, { email: m.viewer_email, name: m.name, out: m }]));
  for (const s of sharedWithMe) all.set(s.email, { ...all.get(s.email), email: s.email, name: s.person.name, inc: s });
  return [...all.values()].map((p, i) => ({ ...p, hue: FACES[i % FACES.length], role: p.out?.role === 'trainer' ? 'Trainer' : p.inc?.role === 'trainer' ? 'You train them' : 'Training partner' }));
}
const buddy = (n, hue, size) => `<span class="buddy ${hue} ${size || ''}">${face(n)}</span>`;
const has = (p, k) => !!p.inc?.scopes.includes(k);
// How much of today is done, from 0 to 1, for whoever is swapped in.
function todayDone() {
  const s = today(), type = typeFor(s), d = getDay(s), list = listFor(s, type).filter(e => e.id !== 'free-choice');
  const sets = list.reduce((n, e) => n + +e.sets, 0), done = list.reduce((n, e) => n + Math.min(setsDone(d.work[e.id]), +e.sets), 0);
  return { type, part: type === 'Rest' || workoutDone(s) ? 1 : sets ? done / sets : 0 };
}
function weekDone() {
  const n = weekOf(clampDate(today())), days = DAYS.map((_, i) => addDays(state.program.start, (n - 1) * 7 + i)).filter(s => typeFor(s) && typeFor(s) !== 'Rest');
  return { all: days.length, done: days.filter(workoutDone).length };
}
const dayName = type => type === 'Gym' || type === 'Home' ? type.toLowerCase() + ' day' : type === 'Pilates' ? type : (type || 'a workout').toLowerCase();
const ago = s => s === today() ? 'Today' : s === addDays(today(), -1) ? 'Yesterday' : pretty(s, { weekday: 'long', day: 'numeric', month: 'short' });
function news(p) {
  return as(p.inc, () => dayEntries().filter(s => s <= today() && s >= addDays(today(), -14)).flatMap(s => {
    const d = me().days[s], type = typeFor(s), n = Object.entries(d.work).filter(([k, w]) => !isSimple(k) && setsDone(w)).length, out = [], count = n ? `${n} ${n === 1 ? 'exercise' : 'exercises'} · ` : '';
    if (type !== 'Rest' && has(p, 'workouts') && (workoutDone(s) || n)) out.push({ s, p, text: `${workoutDone(s) ? 'finished' : 'started'} ${dayName(type).replace(/^(gym|home) day$/, 'a $1 workout')}`, note: count + ago(s) });
    if (has(p, 'habits') && +d.steps >= state.program.stepGoal) out.push({ s, p, text: `walked ${(+d.steps).toLocaleString()} steps`, note: ago(s) });
    return out;
  })) || [];
}

const backBar = (to, act = 'circle-home') => `<div class="topbar"><button data-act="${act}" aria-label="Back">${arrow('M15 6l-6 6 6 6')}</button><span>${to}</span></div>`;
function circlePage() {
  if (joining) return joinPage();
  if (connected) return page(connected.title, '', `<p>${esc(connected.text)}</p><button class="main wide-btn" data-act="circle-home">See my circle</button>`).replace('<div class="hero">', `<div class="hero party">${partyFaces(connected.hue)}`);
  if (circleView?.invite) return invitePage();
  const everyone = circle(), one = circleView?.person && everyone.find(p => p.email === circleView.person);
  if (one) return personPage(one);
  const pal = (id, n, hue, part, name, note) => `<li><button data-act="${id ? 'circle-person' : 'tab'}" ${id ? `data-id="${esc(id)}"` : 'data-tab="training"'}><span class="halo"><svg viewBox="0 0 84 84" aria-hidden="true"><circle cx="42" cy="42" r="38"/>${part ? `<circle class="v" cx="42" cy="42" r="38" pathLength="100" stroke-dasharray="${part * 100} 100" transform="rotate(-90 42 42)"/>` : ''}</svg>${buddy(n, hue)}</span><b>${esc(name)}</b><small>${esc(note)}</small></button></li>`;
  const label = t => t.type ? (t.type === 'Rest' ? 'Rest day' : t.part === 1 ? 'Done!' : cap(dayName(t.type))) : 'No plan yet', mine = todayDone();
  const pals = everyone.map(p => { const t = has(p, 'workouts') ? as(p.inc, todayDone) : null; return pal(p.email, t?.part === 1 ? 5 : 4, p.hue, t?.part || 0, p.name, t ? label(t) : p.role === 'Trainer' ? 'Trainer' : p.inc ? 'Sharing' : 'Can see you'); });
  const team = [weekDone(), ...everyone.filter(p => has(p, 'workouts') && p.inc.role === 'partner').map(p => as(p.inc, weekDone)).filter(Boolean)];
  const all = team.reduce((n, t) => n + t.all, 0), done = team.reduce((n, t) => n + t.done, 0), left = all - done;
  const goal = all ? `<div class="goal"><div class="dayhead"><h2>This week${team.length > 1 ? ', together' : ''}</h2><b>${done} of ${all}</b></div><div class="blocks" aria-hidden="true">${team.map((t, i) => `<i class="who${i % 4}"></i>`.repeat(t.done)).join('')}${'<i></i>'.repeat(left)}</div><p>${left ? `${left} ${left === 1 ? 'workout' : 'workouts'} to go. You’ve got this!` : 'Every workout done. Amazing week!'}</p></div>` : '';
  const feed = everyone.filter(p => p.inc).flatMap(news).sort((a, b) => b.s.localeCompare(a.s)).slice(0, 12);
  return page('My circle', `<ul class="pals plain">${pal('', mine.part === 1 ? 5 : 4, 'hue0', mine.part, 'You', label(mine))}${pals.join('')}<li><button data-act="invite"><span class="halo add">${arrow('M12 5v14M5 12h14')}</span><b>Add</b><small>&nbsp;</small></button></li></ul>`,
    `${goal}${!everyone.length ? '<section class="lilac"><h2>Better together</h2><p>Add a training partner to share a weekly goal and see each other’s workouts, or add your trainer so they can follow along.</p><button class="main" data-act="invite">Add someone</button></section>' : ''}
    ${everyone.filter(p => p.inc && !p.out && p.inc.role === 'partner').map(p => `<section class="lilac"><h2>${esc(p.name)} shares with you</h2><p>Let ${esc(p.name)} see yours too?</p><button class="main" data-act="circle-person" data-id="${esc(p.email)}">Share back</button></section>`).join('')}
    ${feed.map(f => `<button class="post" data-act="open-shared" data-id="${esc(f.p.inc.owner)}">${buddy(5, f.p.hue, 'mid')}<span><b>${esc(f.p.name)} ${esc(f.text)}</b><small>${esc(f.note)}</small></span>${arrow('M9 6l6 6-6 6')}</button>`).join('') || (everyone.some(p => p.inc) ? '<p class="muted note">When someone in your circle finishes a workout, it shows up here.</p>' : '')}`);
}

// One set of choices everywhere: three levels, or pick each part.
// Shares made before knee pain was removed may still list it, so only count parts that exist.
const scopesOf = key => (drafts[key] || myShares.find(m => m.viewer_email === key)?.scopes || []).filter(k => SCOPES.some(s => s[0] === k));
const levelOf = now => LEVELS.find(l => l[3].length === now.length && l[3].every(k => now.includes(k)));
function picker(key) {
  const now = scopesOf(key), level = customFor === key ? 'custom' : levelOf(now)?.[0] || 'custom';
  return `<div role="radiogroup" aria-label="What they can see">${[...LEVELS, ['custom', 'Let me choose', 'Pick each part yourself']].map(([k, l, note]) =>
    `<button class="level" role="radio" data-act="level" data-id="${esc(key)}" data-i="${k}" aria-checked="${level === k}"><i class="dot"></i><span><b>${l}</b><small>${note}</small></span></button>`).join('')}</div>
  ${level === 'custom' ? `<div class="group">${SCOPES.map(([k, l, note, icon]) => `<button class="row" role="switch" data-act="scope" data-id="${esc(key)}" data-i="${k}" aria-checked="${now.includes(k)}"><span class="ico2">${arrow(icon)}</span><span><b>${l}</b><small>${note}</small></span><i class="switch"></i></button>`).join('')}</div>` : ''}
  <p class="muted note">They can look but not change anything. Your <span class="nb">to-dos</span> always stay private.</p>`;
}
function setScopes(key, scopes) {
  if (drafts[key]) { drafts[key] = scopes; return; }
  myShares.find(m => m.viewer_email === key).scopes = scopes;
  changeShare(() => api(shareAt(key), { method: 'PATCH', body: JSON.stringify({ scopes }) }), 'That change wasn’t saved. Please try again.');
}
function personPage(p) {
  const n = esc(p.name); if (!p.out) drafts[p.email] ||= ['workouts', 'habits'];
  return `<div class="hero">${backBar('My circle')}<div class="profile">${buddy(5, p.hue, 'big-b')}<div><h1>${n}</h1><p>${p.role}</p></div></div></div><div class="sheet">
    ${p.inc ? `<button class="main wide-btn" data-act="open-shared" data-id="${esc(p.inc.owner)}">${arrow('M4 19h16M6 16l4-5 4 3 5-8')}See ${n}’s history</button>` : p.role === 'Trainer' ? '' : `<p class="muted note">${n} isn’t sharing with you yet.</p>`}
    ${!p.out && p.inc.role === 'trainer' ? `<p class="muted note">You’re their trainer, so there’s nothing to share back.</p></div>` : `<h2 class="gap">What can ${n} see?</h2>${picker(p.email)}
    ${p.out ? `<button class="wide-btn stop" data-act="share-stop" data-id="${esc(p.email)}">Stop sharing with ${n}</button>` : `<button class="main wide-btn" data-act="share-back" data-id="${esc(p.email)}">Share with ${n}</button>`}</div>`}`;
}

// Adding someone: scan their code, show mine, or send a link. My code appears straight away with the usual choices;
// changing a choice makes a new one, because the server ties each code to what it shares.
const inviteLink = code => new URL('./', location.href).href + '#join=' + code;
function qrPicture(text) {
  const q = qrcode(0, 'M'); q.addData(text); q.make(); const n = q.getModuleCount(); let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
  return `<svg class="qr" viewBox="-2 -2 ${n + 4} ${n + 4}" role="img" aria-label="Invite code to scan" shape-rendering="crispEdges"><rect x="-2" y="-2" width="${n + 4}" height="${n + 4}"/><path d="${d}"/></svg>`;
}
const LINK = 'M9 15l6-6M10 6l2-2a4 4 0 016 6l-2 2M14 18l-2 2a4 4 0 01-6-6l2-2';
function invitePage() {
  const v = circleView;
  if (!v.setup) return `<div class="hero">${backBar('My circle')}<h1>Add someone</h1></div><div class="sheet"><section><h2>Together now?</h2><p>One of you shows a code and the other scans it.</p><button class="main wide-btn" data-act="scan-code">${arrow('M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5M8 12h8')}Scan a code</button><button class="wide-btn" data-act="invite-setup" data-id="code">Show my code</button></section>
    <section><h2>Not together?</h2><p>Send a link they can open on their phone.</p><button class="wide-btn" data-act="invite-setup" data-id="link">${arrow(LINK)}Send a link</button></section><p class="muted note">New to the app? Their email needs approving before they can sign in.</p></div>`;
  const now = scopesOf('new'), sees = levelOf(now)?.[1] || (now.length ? cap(scopeNames(now)) : 'Nothing yet'), link = v.setup === 'link';
  return `<div class="hero">${backBar('Add someone', 'invite')}<h1>${link ? 'Send a link' : 'My code'}</h1>${link ? '<p>It works once, within 24 hours.</p>' : `<div class="ticket">${buddy(5, 'hue0', 'mid')}<h2>${esc(me().name)}</h2><div id="my-code" role="status">${codeBox(v)}</div></div>`}</div>
    <div class="sheet"><div class="roles" role="radiogroup" aria-label="Who are they">${[['partner', 'Training partner', 'Share with each other'], ['trainer', 'Trainer', 'Follows your progress']].map(([k, l, note]) =>
    `<button role="radio" data-act="invite-role" data-id="${k}" aria-checked="${v.role === k}"><b>${l}</b><small>${note}</small></button>`).join('')}</div>
    <div class="group sees"><button class="row" data-act="invite-open" aria-expanded="${!!v.open}"><span><small>They’ll see</small><b>${esc(sees)}</b></span><span class="change">${v.open ? 'Done' : 'Change'}</span></button></div>
    ${v.open ? picker('new') : ''}${link ? `<button class="main wide-btn" data-act="send-link" ${v.busy || !now.length ? 'disabled' : ''}>${arrow(LINK)}Send the link</button>` : ''}</div>`;
}
function codeBox(v) {
  if (v.code) return `${qrPicture(inviteLink(v.code))}<p>Ask them to tap Scan a code, or use their phone camera</p>`;
  if (v.failed) return `<div class="qr blank"><p>${v.failed}</p><button class="main" data-act="code-retry">Try again</button></div>`;
  return `<div class="qr blank"><p>${scopesOf('new').length ? 'Making your code…' : 'Choose at least one thing to share'}</p></div>`;
}
// Shown codes last 30 minutes and are replaced after 25, so the one on screen always works.
const CODE_MIN = 30, RENEW = 25 * 6e4;
async function makeCode() {
  const v = circleView, scopes = [...scopesOf('new')], key = [v.role, ...[...scopes].sort()].join(), kept = (v.made ||= {})[key], turn = v.turn = (v.turn || 0) + 1;
  v.failed = ''; v.code = kept && Date.now() - kept.at < RENEW ? kept.code : null;
  if (v.code) { watchInvite(); return; }
  if (!scopes.length) return;
  if (turn > 1) await new Promise(r => setTimeout(r, 500)); // several quick changes need only one new code
  const latest = () => circleView === v && v.turn === turn;
  if (!latest()) return;
  try {
    const code = await rpc('create_invite', { person: who, role: v.role, scopes, minutes: CODE_MIN });
    v.made[key] = { code, at: Date.now() }; if (!latest()) return;
    v.code = code; watchInvite();
  } catch (e) { if (!latest()) return; v.failed = e instanceof TypeError ? 'You’re offline. Connect to the internet to get a code.' : 'Your code couldn’t be made.'; }
  const box = document.getElementById('my-code'); if (box) box.innerHTML = codeBox(v);
}
// A changed choice makes the old code or link out of date.
function choicesChanged() { const v = circleView; if (v?.setup === 'code') makeCode(); else if (v?.setup === 'link') v.code = null; }
function watchInvite() {
  const v = circleView, before = clone(myShares), code = v.code; clearInterval(watching);
  watching = setInterval(async () => {
    if (circleView !== v || v.code !== code) { clearInterval(watching); return; }
    if (tab !== 'circle' || document.visibilityState !== 'visible') return;
    await loadShares(true); const joined = myShares.find(m => !before.some(b => same(b, m)));
    if (circleView !== v || v.code !== code) return;
    if (joined) { closeCircle(); celebrate(joined.name, joined.role === 'trainer' ? 'theirs' : 'partner'); render(); scrollTo(0, 0); }
    else if (v.setup === 'code' && !Object.values(v.made).some(m => m.code === code && Date.now() - m.at < RENEW)) { clearInterval(watching); makeCode(); render(); }
  }, 3000);
}
function celebrate(name, kind) {
  connected = { hue: circle().find(p => p.name === name)?.hue || 'hue1', title: kind === 'partner' ? 'You’re training partners!' : kind === 'theirs' ? `${esc(name)} is in your circle!` : `You’re training ${esc(name)}!`,
    text: kind === 'partner' ? `You and ${name} can now follow each other’s training.` : kind === 'theirs' ? `${name} can now see what you chose to share.` : `You can now follow ${name}’s training.` };
}
const partyFaces = hue => `<div class="party-faces"><svg viewBox="0 0 350 180" aria-hidden="true"><g>${[[20, 30, 20, 'lime'], [318, 24, -25, 'peach'], [168, 6, 40, 'lilac'], [8, 120, 60, 'sky'], [330, 128, 15, 'lime'], [96, 152, -30, 'coral'], [236, 154, 30, 'mint']].map(([x, y, r, c]) => `<rect class="c-${c}" x="${x}" y="${y}" width="13" height="24" rx="6.5" transform="rotate(${r} ${x + 6} ${y + 12})"/>`).join('')}</g></svg>${buddy(5, 'hue0', 'huge-b')}${buddy(5, hue, 'huge-b')}</div>`;

// Accepting: the code waits on this device until the person has signed in.
function keepInvite() {
  const code = /^#join=([0-9a-f]{32})$/.exec(location.hash)?.[1]; if (!code) return;
  localStorage.setItem(INVITE, JSON.stringify(code)); history.replaceState(null, '', location.pathname);
}
async function checkInvite() {
  const code = readJson(INVITE); if (!code || !session() || !state || editing) return;
  try {
    const [i] = await rpc('preview_invite', { invite: code });
    if (!i || i.mine) { localStorage.removeItem(INVITE); say(i ? 'That’s your own code. Ask your partner to scan it with their phone.' : 'That invite has expired or was already used. Ask for a new one.'); return; }
    closeCircle(); drafts.join = ['workouts', 'habits']; joining = { ...i, code }; tab = 'circle'; viewing = null; render(); scrollTo(0, 0);
  } catch (e) { say('You have an invite waiting. Connect to the internet and open the app again.'); }
}
function joinPage() {
  const n = esc(joining.name), trainer = joining.role === 'trainer';
  return `<div class="hero party">${partyFaces('hue1')}<h1>${trainer ? `Train ${n}?` : `Train with ${n}?`}</h1><p>${trainer ? `${n} wants to share their training with you.` : 'You’ll see each other’s training and share a weekly goal.'}</p></div>
    <div class="sheet">${trainer ? '' : `<h2 class="gap">What can ${n} see?</h2>${picker('join')}`}<button class="main wide-btn" data-act="join" ${joining.busy || (!trainer && !drafts.join.length) ? 'disabled' : ''}>Let’s go</button><button class="wide-btn ghost" data-act="join-no">Not now</button></div>`;
}

// Changes are sent one at a time, in the order they were tapped; the list is re-read after the last one.
let lastChange = Promise.resolve(), waiting = 0;
function changeShare(run, fail) { waiting++; return lastChange = lastChange.then(() => sendChange(run, fail)); }
async function sendChange(run, fail) {
  try { await run(); } catch (e) { say(e instanceof TypeError ? 'You’re offline, so nothing was changed. Try again when you’re connected.' : fail); }
  if (--waiting) return;
  await loadShares(true); refresh();
}
const shareAt = email => 'shares?viewer_email=eq.' + encodeURIComponent(email);
const shareActions = {
  view: b => { viewing = b.dataset.id || null; },
  'open-shared': b => { viewing = b.dataset.id; tab = 'history'; closeCircle(); },
  'circle-home': () => { closeCircle(); loadShares(); },
  'circle-person': b => { closeCircle(); circleView = { person: b.dataset.id }; },
  level: b => { const k = b.dataset.i, key = b.dataset.id; if (k === 'custom') { customFor = key; return; } customFor = ''; setScopes(key, [...LEVELS.find(l => l[0] === k)[3]]); if (key === 'new') choicesChanged(); },
  scope: b => { const key = b.dataset.id, k = b.dataset.i, now = scopesOf(key); customFor = key; setScopes(key, now.includes(k) ? now.filter(x => x !== k) : [...now, k]); if (key === 'new') choicesChanged(); },
  'share-stop': b => {
    const m = myShares.find(x => x.viewer_email === b.dataset.id);
    if (confirm(`Stop sharing with ${m.name}? They won’t see your training any more.`)) { closeCircle(); changeShare(() => api(shareAt(m.viewer_email), { method: 'DELETE' }), 'Sharing wasn’t stopped. Please try again.'); }
  },
  'share-back': b => {
    const p = circle().find(x => x.email === b.dataset.id), scopes = drafts[p.email]; closeCircle();
    changeShare(async () => { await api('shares', { method: 'POST', body: JSON.stringify({ viewer_email: p.email, name: p.name.slice(0, 40), role: 'partner', person: who, scopes }) }); say(`${p.name} can now see what you chose.`); }, 'That didn’t work. Please try again.');
  },
  invite: () => { closeCircle(); circleView = { invite: true, role: 'partner' }; drafts.new = ['workouts', 'habits']; },
  'invite-setup': b => { circleView.setup = b.dataset.id; if (b.dataset.id === 'code') makeCode(); },
  'invite-open': () => { circleView.open = !circleView.open; },
  'code-retry': () => { makeCode(); },
  'invite-role': b => { circleView.role = b.dataset.id; customFor = ''; drafts.new = b.dataset.id === 'trainer' ? SCOPES.map(s => s[0]) : ['workouts', 'habits']; choicesChanged(); },
  'send-link': async () => {
    const v = circleView;
    if (!v.code) {
      v.busy = true;
      try { v.code = await rpc('create_invite', { person: who, role: v.role, scopes: scopesOf('new'), minutes: 1440 }); }
      catch (e) { if (circleView === v) say(e instanceof TypeError ? 'You’re offline. Connect to the internet to make a link.' : 'Couldn’t make a link. Please try again.'); }
      v.busy = false; if (circleView !== v) return;
      render(); if (!v.code) { scrollTo(0, 0); return; }
      watchInvite();
    }
    const url = inviteLink(v.code), text = 'Join my training circle. The link works once, within 24 hours.';
    try { if (navigator.share) await navigator.share({ title: 'Training plan', text, url }); else { await navigator.clipboard.writeText(url); say('Link copied. Paste it into a message.'); scrollTo(0, 0); } }
    catch (e) {
      if (e.name === 'AbortError') return;
      // Some phones only open the share sheet straight after a tap; the link is ready for the next one.
      say(e.name === 'NotAllowedError' && navigator.share ? 'Your link is ready. Tap Send the link again.' : `Copy this link: ${url}`); scrollTo(0, 0);
    }
  },
  join: async () => {
    const j = joining; j.busy = true;
    try {
      const [r] = await rpc('accept_invite', { invite: j.code, person: who, my_scopes: j.role === 'trainer' ? [] : drafts.join });
      localStorage.removeItem(INVITE); joining = null; closeCircle(); await loadShares(true); celebrate(r.name, j.role === 'trainer' ? 'mine' : 'partner');
    } catch (e) {
      if (e instanceof TypeError) say('You’re offline. Connect to the internet and tap Let’s go again.');
      else { localStorage.removeItem(INVITE); joining = null; say('That invite has expired or was already used. Ask for a new one.'); }
      j.busy = false;
    }
    render(); scrollTo(0, 0);
  },
  'join-no': () => { localStorage.removeItem(INVITE); joining = null; closeCircle(); },
};
addEventListener('hashchange', () => { keepInvite(); checkInvite(); });
