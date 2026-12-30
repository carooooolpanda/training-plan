'use strict';
// Sharing: each person chooses who can see their training, and which parts. The database does the filtering
// (shared_with_me), so anything switched off never reaches the other person's device.
const SCOPES = [['workouts', 'Plan and workouts', 'Exercises, weights, reps and times'], ['habits', 'Steps, water and protein', 'Daily habits'],
  ['knee', 'Knee pain', 'The daily 0 to 10 rating'], ['diary', 'How I felt', 'Notes from after and the day after'], ['assessments', 'Fitness assessments', 'Results from your trainer']];
const LEVELS = { workouts: ['workouts'], habits: ['workouts', 'habits'], all: SCOPES.map(s => s[0]) };
const ROLES = { partner: 'Training partner', trainer: 'Trainer' };
let myShares = [], sharedWithMe = [], viewing = null, shareDraft = null, sharesAt = 0;

const sharer = () => sharedWithMe.find(s => s.owner === viewing);
// Redraw now, or once typing is finished.
function refresh() { if (document.activeElement?.matches('main input, main textarea, main select')) stale = true; else render(); }
async function loadShares(force) {
  if (!session() || !state || waiting || (!force && Date.now() - sharesAt < 15000)) return;
  sharesAt = Date.now(); const user = session().user;
  try {
    const [mine, theirs] = await Promise.all([api('shares?select=viewer_email,name,role,scopes,person&order=created_at'), api('rpc/shared_with_me', { method: 'POST', body: '{}' })]);
    if (session()?.user !== user) return;
    const ok = theirs.filter(s => validPerson(s.person) && isObj(s.program)), changed = !same(mine, myShares) || !same(ok, sharedWithMe);
    myShares = mine; sharedWithMe = ok; if (viewing && !sharer()) viewing = null;
    if (changed && (tab === 'history' || tab === 'account') && !editing) refresh();
  } catch (e) { sharesAt = 0; /* offline: keep what we have */ }
}
function forgetShares() { myShares = []; sharedWithMe = []; viewing = shareDraft = null; sharesAt = 0; }

// Draw a page from someone else's data. Nothing is saved while it is swapped in.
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

function sharingSections() {
  const back = sharedWithMe.filter(s => !myShares.some(m => m.viewer_email === s.email)), f = shareDraft || {};
  return `<h2 class="gap">Who can see my training</h2>
  ${myShares.map(m => `<section><div class="dayhead"><div><h2>${esc(m.name)}</h2><p class="muted small">${ROLES[m.role]} · ${esc(m.viewer_email)}</p></div></div>
    <ul class="scopes plain">${SCOPES.map(([k, l, note]) => `<li><button role="switch" data-act="scope" data-id="${esc(m.viewer_email)}" data-i="${k}" aria-checked="${m.scopes.includes(k)}"><span><b>${l}</b><small>${note}</small></span><i class="switch"></i></button></li>`).join('')}</ul>
    <button data-act="share-stop" data-id="${esc(m.viewer_email)}">Stop sharing with ${esc(m.name)}</button></section>`).join('') || '<section><p>Nobody yet. Only you can see your training.</p></section>'}
  ${back.map(s => `<section class="lilac"><h2>${esc(s.person.name)} shares with you</h2><p>Want ${esc(s.person.name)} to see yours too?</p><button class="main" data-act="share-back" data-id="${esc(s.owner)}">Share back</button></section>`).join('')}
  <section id="share-add"><h2>Share with someone</h2><p>They can look but not change anything. Your to-dos always stay private.</p>
    <form id="share-form"><label class="grow">Name<input name="name" required maxlength="40" value="${esc(f.name)}"></label>
    <label class="grow">Email they sign in with<input type="email" name="email" required maxlength="254" autocapitalize="none" value="${esc(f.email)}"></label>
    <label class="grow">They are my<select name="role">${Object.entries(ROLES).map(([k, l]) => `<option value="${k}" ${f.role === k ? 'selected' : ''}>${l.toLowerCase()}</option>`).join('')}</select></label>
    <label class="grow">They can see<select name="level"><option value="workouts">My plan and workouts</option><option value="habits" selected>Workouts and daily habits</option><option value="all">Everything, including knee pain and notes</option></select></label>
    <button class="main">Share</button></form><p class="muted small">You can change each part afterwards. New to the app? Their email needs approving before they can sign in.</p></section>`;
}
// Changes are sent one at a time, in the order they were tapped; the list is re-read after the last one.
let lastChange = Promise.resolve(), waiting = 0;
function changeShare(run, fail) { waiting++; return lastChange = lastChange.then(() => sendChange(run, fail)); }
async function sendChange(run, fail) {
  try { await run(); } catch (e) { say(e instanceof TypeError ? 'You’re offline, so sharing wasn’t changed. Try again when you’re connected.' : fail); }
  if (--waiting) return;
  await loadShares(true); refresh();
}
const shareAt = email => 'shares?viewer_email=eq.' + encodeURIComponent(email);
const shareActions = {
  view: b => { viewing = b.dataset.id || null; },
  'open-shared': b => { viewing = b.dataset.id; tab = 'history'; },
  scope: b => {
    const m = myShares.find(x => x.viewer_email === b.dataset.id), k = b.dataset.i;
    m.scopes = m.scopes.includes(k) ? m.scopes.filter(x => x !== k) : [...m.scopes, k];
    changeShare(() => api(shareAt(m.viewer_email), { method: 'PATCH', body: JSON.stringify({ scopes: m.scopes }) }), 'That change wasn’t saved. Please try again.');
  },
  'share-stop': b => {
    const m = myShares.find(x => x.viewer_email === b.dataset.id);
    if (confirm(`Stop sharing with ${m.name}? They won’t see your training any more.`)) changeShare(() => api(shareAt(m.viewer_email), { method: 'DELETE' }), 'Sharing wasn’t stopped. Please try again.');
  },
  'share-back': b => { const s = sharedWithMe.find(x => x.owner === b.dataset.id); shareDraft = { name: s.person.name, email: s.email, role: 'partner' }; setTimeout(() => document.getElementById('share-add')?.scrollIntoView({ block: 'start' })); },
};
async function addShare(form) {
  const f = new FormData(form), name = f.get('name').trim(), email = f.get('email').trim().toLowerCase(); if (!name) return;
  if (myShares.some(m => m.viewer_email === email)) { say('You already share with that email. Use the switches above to change what they see.'); return; }
  form.querySelector('button').disabled = true; say(''); document.activeElement?.blur();
  await changeShare(async () => {
    await api('shares', { method: 'POST', body: JSON.stringify({ viewer_email: email, name, role: f.get('role'), person: who, scopes: LEVELS[f.get('level')] }) });
    shareDraft = null; say(`${name} can now see what you chose.`);
  }, 'That didn’t work. Check the email address and try again.');
}
