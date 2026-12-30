'use strict';
// Sign-in, on-device copy, and syncing. The publishable key is meant to be public:
// the database only returns a row to the person who owns it.
const API = 'https://mfbewxvxasjucuctulfs.supabase.co';
const API_KEY = 'sb_publishable_lcDsvFi4MgSli-80IXY_ug_WBmWEm_f';
const SESSION = 'training-session', CACHED = 'training-data';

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
  if (readJson(CACHED)?.user !== s.user.id) localStorage.removeItem(CACHED);
  keepSession(s);
}
const locked = fn => navigator.locks ? navigator.locks.request('training-session', fn) : fn();
const token = () => locked(async () => {
  const s = session(); if (!s) throw new SignedOut();
  if (s.expires - Date.now() > 60000) return s.access;
  const r = await auth('token?grant_type=refresh_token', { refresh_token: s.refresh });
  if (r.status === 400 || r.status === 401 || r.status === 403) { localStorage.removeItem(SESSION); throw new SignedOut(); }
  if (!r.ok) throw Error('refresh ' + r.status);
  const n = await r.json(); keepSession(n); return n.access_token;
});
async function rows(query, options = {}) {
  const r = await fetch(`${API}/rest/v1/training_state?${query}`, { ...options, cache: 'no-store',
    headers: { apikey: API_KEY, Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json', Prefer: 'return=representation' } });
  if (!r.ok) throw Error('data ' + r.status);
  return r.json();
}
