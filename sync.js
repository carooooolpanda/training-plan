'use strict';
// Sign-in, on-device copy, and syncing. The publishable key is meant to be public:
// the database only returns a row to the person who owns it.
const API = 'https://mfbewxvxasjucuctulfs.supabase.co';
const API_KEY = 'sb_publishable_lcDsvFi4MgSli-80IXY_ug_WBmWEm_f';
const SESSION = 'training-session', CACHED = 'training-data', GOOGLE = 'training-google';

const isObj = x => !!x && typeof x === 'object' && !Array.isArray(x);
const clone = x => JSON.parse(JSON.stringify(x));
function same(a, b) {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => same(x, b[i]));
  if (!isObj(a) || !isObj(b)) return false;
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every(k => k in b && same(a[k], b[k]));
}
// Three-way merge: keeps edits from both devices; this device wins if both changed the same field.
function merge(base, mine, theirs) {
  if (same(mine, base)) return theirs;
  if (same(theirs, base) || same(mine, theirs)) return mine;
  // New on both devices: an empty value was never chosen, so it mustn’t wipe what the other one filled in.
  if (base === undefined && theirs !== undefined && (mine === '' || mine === false || mine === null)) return theirs;
  // Set ticks and the weekly schedule are merged position by position.
  const flags = a => Array.isArray(a) && a.every(x => x === true || x === false || x === null);
  const week = a => Array.isArray(a) && a.length === 7 && a.every(x => x in KINDS || x === 'Pilates');
  if ((flags(mine) && flags(theirs)) || (week(mine) && week(theirs) && week(base))) {
    const b = Array.isArray(base) ? base : [], blank = flags(mine) ? false : '';
    return Array.from({ length: Math.max(mine.length, theirs.length) }, (_, i) => merge(b[i] ?? blank, mine[i] ?? blank, theirs[i] ?? blank));
  }
  if (isObj(mine) && isObj(theirs)) {
    const out = {}, b = isObj(base) ? base : {};
    for (const k of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
      const v = merge(b[k], mine[k], theirs[k]);
      if (v !== undefined) out[k] = v;
    }
    return out;
  }
  const ids = a => Array.isArray(a) && a.every(x => isObj(x) && x.id);
  if (ids(mine) && ids(theirs)) {
    const by = a => Object.fromEntries((ids(a) ? a : []).map(x => [x.id, x]));
    const b = by(base), m = by(mine), t = by(theirs);
    return [...new Set([...mine, ...theirs].map(x => x.id))].map(i => merge(b[i], m[i], t[i])).filter(Boolean);
  }
  return mine;
}

const readJson = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
const session = () => readJson(SESSION);
class SignedOut extends Error {}

async function auth(path, body, token) {
  return fetch(`${API}/auth/v1/${path}`, { method: 'POST', body: JSON.stringify(body),
    headers: { apikey: API_KEY, 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) } });
}
function keepSession(s) {
  localStorage.setItem(SESSION, JSON.stringify({ access: s.access_token, refresh: s.refresh_token, expires: Date.now() + s.expires_in * 1000, user: s.user.id }));
}
async function signIn(email, password) {
  const r = await auth('token?grant_type=password', { email, password });
  const s = await r.json().catch(() => ({}));
  if (!r.ok) throw Error(r.status === 400 ? 'That email and password don’t match.' : 'Sign-in isn’t working right now. Try again in a few minutes.');
  begin(s);
}
function begin(s) {
  const c = readJson(CACHED), aside = user => `${CACHED}-${user}`;
  if (c && c.user !== s.user.id) {
    localStorage.removeItem(CACHED); // first, so there is room for the copy
    if (c.user && !same(c.state, c.base)) try { localStorage.setItem(aside(c.user), JSON.stringify(c)); } catch (e) { /* no room to set it aside */ }
  }
  const held = localStorage.getItem(aside(s.user.id));
  if (held && !localStorage.getItem(CACHED)) { localStorage.removeItem(aside(s.user.id)); localStorage.setItem(CACHED, held); }
  keepSession(s);
}
// Google sign-in (PKCE): the one-time code that comes back only works with the secret kept on this device.
const base64url = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function googleSignIn() {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(48)));
  const challenge = base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  localStorage.setItem(GOOGLE, JSON.stringify(verifier));
  location.assign(`${API}/auth/v1/authorize?${new URLSearchParams({ provider: 'google', redirect_to: new URL('./', location.href).href, code_challenge: challenge, code_challenge_method: 's256', prompt: 'select_account' })}`);
}
// Runs when Google sends the person back. Does nothing on an ordinary visit.
async function finishGoogle() {
  const q = new URLSearchParams(location.search), h = new URLSearchParams(location.hash.slice(1));
  const code = q.get('code'), error = q.get('error') || h.get('error');
  if (!code && !error) return;
  history.replaceState(null, '', location.pathname);
  const verifier = readJson(GOOGLE); localStorage.removeItem(GOOGLE);
  if (!verifier) { if (session()) return; throw Error('Sign-in didn’t finish. Tap Continue with Google to try again.'); }
  if (error === 'access_denied') throw Error('Google sign-in was cancelled.');
  const why = q.get('error_description') || h.get('error_description') || '';
  if (error) throw Error(/database error/i.test(why) ? 'That Google account isn’t set up for this app yet. Try a different one.' : 'Google sign-in isn’t working right now. Use your password, or try again later.');
  const r = await auth('token?grant_type=pkce', { auth_code: code, code_verifier: verifier });
  if (!r.ok) throw Error('Sign-in didn’t finish. Tap Continue with Google to try again.');
  begin(await r.json());
}
const locked = fn => navigator.locks ? navigator.locks.request('training-session', fn) : fn();
const token = () => locked(async () => {
  const s = session(); if (!s) throw new SignedOut();
  if (s.expires - Date.now() > 60000) return s.access;
  const r = await auth('token?grant_type=refresh_token', { refresh_token: s.refresh });
  if (r.status === 400 || r.status === 401 || r.status === 403) { localStorage.removeItem(SESSION); throw new SignedOut(); }
  if (!r.ok) throw Error('refresh ' + r.status);
  const n = await r.json();
  if (session()?.refresh !== s.refresh) throw new SignedOut();
  keepSession(n); return n.access_token;
});
const rows = (query, options) => api(`training_state?${query}`, options);
async function api(path, options = {}) {
  const r = await fetch(`${API}/rest/v1/${path}`, { ...options, cache: 'no-store',
    headers: { apikey: API_KEY, Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json', Prefer: 'return=representation' } });
  if (!r.ok) throw Error('data ' + r.status);
  return r.json();
}
