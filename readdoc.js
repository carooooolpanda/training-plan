'use strict';
// Reads a trainer's Word or PDF plan on this device, with plain rules: nothing is uploaded and no AI is used.
// Anything unclear is kept as a question for the person importing it, never dropped without a word.
const readDocument = (() => {
async function unzip(buf, want) {
  const d = new DataView(buf), u = new Uint8Array(buf); let e = buf.byteLength - 22;
  while (e >= 0 && d.getUint32(e, true) !== 0x06054b50) e--; if (e < 0) throw Error('Not a Word file');
  let p = d.getUint32(e + 16, true); const n = d.getUint16(e + 10, true);
  for (let i = 0; i < n; i++) {
    const m = d.getUint16(p + 10, true), cs = d.getUint32(p + 20, true), nl = d.getUint16(p + 28, true), xl = d.getUint16(p + 30, true), cl = d.getUint16(p + 32, true), lo = d.getUint32(p + 42, true);
    if (new TextDecoder().decode(u.subarray(p + 46, p + 46 + nl)) === want) {
      const s = lo + 30 + d.getUint16(lo + 26, true) + d.getUint16(lo + 28, true), raw = u.subarray(s, s + cs);
      return m === 0 ? new TextDecoder().decode(raw) : new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
    }
    p += 46 + nl + xl + cl;
  }
  throw Error('Not a Word file');
}
const ent = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const text = x => ent([...x.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>|<w:(?:br|tab)\/>/g)].map(m => m[1] ?? ' ').join('')).replace(/\s+/g, ' ').trim();
const blocks = xml => [...xml.slice(xml.indexOf('<w:body>')).matchAll(/<w:tbl>[^]*?<\/w:tbl>|<w:p[ >][^]*?<\/w:p>/g)].map(([b]) => b.startsWith('<w:tbl>')
  ? { rows: b.match(/<w:tr[ >][^]*?<\/w:tr>/g).map(r => (r.match(/<w:tc>[^]*?<\/w:tc>/g) || []).flatMap(c => [(c.match(/<w:p[ >][^]*?<\/w:p>/g) || []).map(text).join(' ').trim(), ...Array((+(c.match(/<w:gridSpan w:val="(\d+)"/) || [])[1] || 1) - 1).fill('')])) }
  : { p: text(b) }).filter(b => b.rows || b.p);

const dist = (a, b) => { const r = [...Array(b.length + 1).keys()]; for (let i = 1; i <= a.length; i++) { let q = r[0]; r[0] = i; for (let j = 1; j <= b.length; j++) { const t = r[j]; r[j] = Math.min(r[j] + 1, r[j - 1] + 1, q + (a[i - 1] !== b[j - 1])); q = t; } } return r[b.length]; };
const KNOWN = [['Chest press', /chest press/i], ['Chest fly', /chest fl/i], ['Shoulder press', /shoulder press/i], ['Seated row', /seated row/i], ['Lat pulldown', /pull ?down/i], ['Leg extension', /leg ext/i], ['Leg curls', /leg curl/i], ['Leg press', /leg press/i], ['Single leg kickbacks', /kick ?back/i], ['Sit ups', /sit[ -]?up/i], ['Straight leg lowers', /leg (lower|raise)/i], ['Push-ups on knees', /push[ -]?ups?.*knee|knee.*push/i], ['Bodyweight squats', /bodyweight squat/i], ['Wall sits', /wall sit/i, 1], ['Low plank', /plank/i, 1]];
function exercise(raw) {
  const k = KNOWN.find(x => x[1].test(raw)); if (k) return { name: k[0], timed: !!k[2] };
  const s = raw.toLowerCase().replace(/[^a-z ]/g, ''), near = KNOWN.map(x => [dist(s, x[0].toLowerCase()), x]).sort((a, b) => a[0] - b[0])[0];
  return near[0] <= 3 && s.length > 6 ? { name: near[1][0], timed: !!near[1][2], guess: raw } : { name: raw, unknown: true };
}
const max = s => /\bmax\b|amrap|as many/i.test(s) || s.toLowerCase().split(/[^a-z]+/).some(w => w.length > 4 && dist(w, 'failure') <= 2);
const num = s => parseFloat(String(s).replace(',', '.'));
function weight(s) {
  if (!s || max(s)) return {};
  const many = s.match(/\d+(?:[.,]\d+)?/g) || []; if (many.length > 2 && /\//.test(s)) return { perSet: many.map(num) };
  const lr = s.match(/l(?:eft)?\D{0,3}(\d+(?:[.,]\d+)?).*?r(?:ight)?\D{0,3}(\d+(?:[.,]\d+)?)/i); if (lr) return { left: num(lr[1]), right: num(lr[2]) };
  const sl = s.match(/(\d+(?:[.,]\d+)?)\s*(?:kgs?)?\s*\/\s*(\d+(?:[.,]\d+)?)/i); if (sl) return { left: num(sl[1]), right: num(sl[2]), sideGuess: true };
  const all = s.split(/,\s+|\s+then\s+/).map(num).filter(n => !isNaN(n));
  return all.length > 1 ? { perSet: all } : all.length ? { kg: all[0] } : { odd: s };
}
function rest(s) {
  if (!s) return {}; const none = /\bno rest\b/i.test(s), m = s.match(/(\d+(?:[.,]\d+)?)(?:\s*-\s*(\d+))?\s*(m|s)/i);
  if (none) return { rest: 0, extra: s.replace(/no rest,?\s*/i, '').trim() };
  return m ? { rest: num(m[1]) * (m[3].toLowerCase() === 'm' ? 60 : 1), range: !!m[2] } : { oddRest: s };
}
const COL = { name: /exercise|movement/i, weight: /weight|load|kg/i, reps: /reps?\b/i, sets: /sets?\b/i, rest: /rest/i, note: /notes?|comment/i };
function table(rows, ask) {
  const h = rows[0], at = k => h.findIndex(c => COL[k].test(c)), ix = Object.fromEntries(Object.keys(COL).map(k => [k, at(k)])), out = [];
  for (const r of rows.slice(1)) {
    const from = ask.length, g = k => (ix[k] < 0 ? '' : r[ix[k]] || '').trim(), raw = g('name'); if (!raw) continue;
    if (/any equipment|your choice|try out/i.test(raw)) { out.push({ name: 'Try something new', note: g('note') }); continue; }
    const e = exercise(raw), w = weight(g('weight')), t = rest(g('rest')), x = { name: e.name, ...(w.kg != null && { kg: w.kg }), ...(w.left != null && { left: w.left, right: w.right }), ...(w.perSet && { perSet: w.perSet }) };
    const sr = g('reps').match(/(\d+)\s*[x×]\s*(\d+)/i) || g('sets').match(/(\d+)\s*[x×]\s*(\d+)/i);
    if (max(g('reps')) || max(g('weight'))) x.reps = e.timed ? 'Max time' : 'Max reps'; else if (sr) { x.reps = +sr[2]; x.sets = +sr[1]; } else if (/\d/.test(g('reps'))) { x.reps = num(g('reps')); if (e.timed || /sec/i.test(g('reps'))) x.unit = 'sec'; }
    if (typeof x.reps === 'number' && /\d\s*min/i.test(g('reps'))) x.unit = 'min';
    const words = typeof x.reps === 'number' ? g('reps').replace(/[\d.,x×\s-]+/i, ' ').replace(/\b(reps?|secs?|seconds?|mins?|minutes?)\b/ig, '').trim() : '';
    if (x.sets == null && /\d/.test(g('sets'))) x.sets = parseInt(g('sets'));
    if (t.rest != null) x.rest = t.rest;
    const other = h.map((c, i) => c && r[i] && !Object.values(ix).includes(i) ? `${c}: ${r[i]}` : '').filter(Boolean);
    x.note = [g('note'), ...other, /[a-z]{2}/i.test(words) && words[0].toUpperCase() + words.slice(1), t.extra && t.extra[0].toUpperCase() + t.extra.slice(1)].filter(Boolean).join('. ');
    if (e.guess) ask.push(`"${raw}": is this ${e.name}?`); if (e.unknown) ask.push(`"${raw}" is new. Which picture?`);
    if (w.sideGuess) ask.push(`${e.name}: is ${w.left} kg left and ${w.right} kg right?`);
    if (/\blbs?\b|pound/i.test(g('weight'))) ask.push(`${e.name}: weight is in pounds, "${g('weight')}"`);
    const kept = JSON.stringify([x.kg, x.left, x.right, x.perSet, x.reps, x.sets, x.rest, x.rest / 60, x.note]).match(/\d+(?:\.\d+)?/g) || [];
    const lost = r.filter((c, i) => i !== ix.name && (h[i] || !/^\d+\.?$/.test(c))).join(' ').replace(/(\d),(\d)/g, '$1.$2').match(/\d+(?:\.\d+)?/g)?.filter(n => !kept.includes(String(+n))) || [];
    if (lost.length && !t.range) ask.push(`${e.name}: check this row, Word says "${r.filter((c, i) => c && i !== ix.name && (h[i] || !/^\d+\.?$/.test(c))).join(' | ')}"`);
    if (w.odd) ask.push(`${e.name}: weight says "${w.odd}"`); if (t.oddRest) ask.push(`${e.name}: rest says "${t.oddRest}"`); if (t.range) ask.push(`${e.name}: rest is a range`);
    if (x.reps == null) ask.push(`${e.name}: how many reps?`); if (x.sets == null) ask.push(`${e.name}: how many sets?`);
    const say = ask.slice(from).join(' ');
    if (say) x.ask = /right\?$/.test(say) ? 'Check sides' : /is this/.test(say) ? 'Check name' : /weight/.test(say) ? 'Check weight' : /how many reps/.test(say) ? 'Check reps' : /how many sets/.test(say) ? 'Check sets' : /rest/.test(say) && !/this row/.test(say) ? 'Check rest' : /is new/.test(say) ? '' : 'Check this';
    if (!x.ask) delete x.ask;
    x.doc = r.filter((c, i) => c && i !== ix.name && i !== ix.note && i !== ix.rest && h[i]).join(', ');
    out.push(x);
  }
  return out;
}
function cardio(s) {
  const type = (s.match(/row|treadmill|bike|cycl|stretch/i) || [''])[0].toLowerCase(), n = re => { const m = s.match(re); return m ? num(m[1]) : undefined; };
  const o = { type: { row: 'Rower', treadmill: 'Treadmill', bike: 'Bike', cycl: 'Bike', stretch: 'Stretch' }[type] || 'Other', minutes: n(/(\d+(?:\.\d+)?)\s*min/i), incline: n(/incline\D{0,10}(\d+(?:\.\d+)?)/i), speed: n(/speed\D{0,6}(\d+(?:\.\d+)?)/i) };
  const two = s.match(/\b(?:then|and|\+)\b\s*(.*(?:min|stretch|row|bike|treadmill).*)/i); if (two) o.note = two[1];
  if (o.incline == null) o.level = n(/level\D{0,4}(\d+)/i); return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
}
const LEAD = /^(?:warm|cool)\w*[\s-]*(?:ups?|downs?)?\s*(?:\([^)]*\))?\s*[:\-–—.]?\s*/i;
const isPlan = s => /week\s*\d+/i.test(s) && !/assessment|retest/i.test(s) && /program|plan|training|^week\s*\d+\W*$/i.test(s);
const DAY = [[/^gym/i, 'Gym'], [/^home/i, 'Home'], [/^rest|^off/i, 'Rest']];
const dayOf = (c, day, cur) => c.split(/\s*(?:\+|&|,|\/|\band\b)\s*/i).filter(Boolean).map(a => { const k = DAY.find(d => d[0].test(a)); if (k) return k[1]; if (/pilate/i.test(a) && !/mat|reformer/i.test(a)) cur.ask.push(`${day}: which pilates, Mat or Reformer?`); return 'Activity: ' + a; }).join(' + ');
function plans(bl) {
  if (!bl.some(b => b.p && isPlan(b.p))) { const i = bl.findIndex(b => b.p && /^(warm|workout|gym)/i.test(b.p)); if (i >= 0) bl = [...bl.slice(0, i), { p: 'Week 0 plan' }, ...bl.slice(i)]; }
  const found = []; let cur = null, mode = '';
  for (const b of bl) {
    if (b.p) {
      const s = b.p, wk = s.match(/week\s*(\d+)/i);
      if (/assessment|retest/i.test(s)) { cur = null; continue; }
      if (isPlan(s)) { found.push(cur = { week: +wk[1] || null, title: s, gym: [], home: [], notes: [], days: [], ask: +wk[1] ? [] : ['Which week is this?'], unread: [] }); mode = 'gym'; continue; }
      if (!cur) continue;
      if (/^warm/i.test(s)) { cur.warmup = cardio(s); cur.warmDoc = s.replace(LEAD, ''); } else if (/^cool/i.test(s)) { cur.cooldown = cardio(s); cur.coolDoc = s.replace(LEAD, ''); }
      else if (/^(at )?home/i.test(s)) mode = 'home'; else if (/^notes?\b/i.test(s)) { mode = 'notes'; const r = s.replace(/^notes?\W*/i, ''); if (r) cur.notes.push(r); }
      else if (/schedule/i.test(s)) mode = 'days'; else if (/^(gym|workout)/i.test(s)) { mode = 'gym'; const m = s.match(/\((.*)\)/); if (m) cur.gymNote = m[1]; }
      else if (mode === 'notes') cur.notes.push(s.replace(/^[#•\-*]\s*/, '')); else cur.unread.push(s);
    } else if (cur) {
      const h = b.rows[0];
      if (h.filter(c => /^(mon|tue|wed|thu|fri|sat|sun)/i.test(c)).length >= 5 && b.rows[1]) cur.days = b.rows[1].map((c, i) => dayOf(c, h[i], cur));
      else if (b.rows.filter(r => /^(mon|tue|wed|thu|fri|sat|sun)/i.test(r[0])).length >= 5) cur.days = b.rows.filter(r => /^(mon|tue|wed|thu|fri|sat|sun)/i.test(r[0])).map(r => dayOf(r.slice(1).join(' '), r[0], cur));
      else if (h.some(c => COL.name.test(c))) (mode === 'home' ? cur.home : cur.gym).push(...table(b.rows, cur.ask)); else cur.unread.push('a table');
    }
  }
  return found;
}

const mid = c => c.x + c.w / 2;
async function pdfBlocks(pdfjs, data) {
  const doc = await pdfjs.getDocument({ data, isEvalSupported: false }).promise, out = []; let words = 0, t = null;
  for (let n = 1; n <= doc.numPages; n++) {
    const its = (await (await doc.getPage(n)).getTextContent()).items.filter(i => i.str.trim()).map(i => ({ s: i.str, x: i.transform[4], y: i.transform[5], w: i.width, h: i.height || 11 }));
    words += its.length; its.sort((a, b) => b.y - a.y || a.x - b.x);
    const lines = []; for (const i of its) { const l = lines[lines.length - 1]; if (l && Math.abs(l.y - i.y) < 3) l.i.push(i); else lines.push({ y: i.y, h: i.h, i: [i] }); }
    for (const l of lines) { l.i.sort((a, b) => a.x - b.x); l.c = []; for (const i of l.i) { const c = l.c[l.c.length - 1]; if (c && i.x - (c.x + c.w) < l.h * .6) { c.s += (i.x - (c.x + c.w) > 1 && !c.s.endsWith(' ') ? ' ' : '') + i.s; c.w = i.x + i.w - c.x; } else l.c.push({ ...i }); } }
    for (let k = 0; k < lines.length; k++) {
      const l = lines[k], head = l.c.length >= 3 && (l.c.some(c => /^exercise/i.test(c.s)) || l.c.filter(c => /^(mon|tue|wed|thu|fri|sat|sun)/i.test(c.s)).length >= 5);
      const gap = k ? lines[k - 1].y - l.y : l.h * 1.5; // a new page starts a new row, in the same table
      if (head) { const num = lines[k + 1] && lines[k + 1].c[0].x < l.c[0].x - 8; t = { xs: [...(num ? [lines[k + 1].c[0].x] : []), ...l.c.map(c => c.x)], ms: [...(num ? [mid(lines[k + 1].c[0])] : []), ...l.c.map(mid)], rows: [[...(num ? [''] : []), ...l.c.map(c => c.s.trim())]], lh: l.h, days: !/exercise/i.test(l.c.map(c => c.s).join()) }; out.push({ rows: t.rows }); continue; }
      if (t) {
        const near = (a, v) => a.reduce((j, x, m) => (Math.abs(x - v) < Math.abs(a[j] - v) ? m : j), 0), left = l.c.every(c => t.xs.some(x => Math.abs(x - c.x) < 4)), centre = l.c.every(c => t.ms.some(x => Math.abs(x - mid(c)) < 5)), fits = left || centre, at = c => (left ? near(t.xs, c.x) : near(t.ms, mid(c)));
        if (fits && gap < l.h * 3 && !(l.c.length === 1 && (!k || gap > l.h * 1.9)) && !(t.days && t.rows.length > 1 && gap > l.h * 1.4)) {
          const cont = gap < l.h * 1.27 && t.rows.length > 1, r = cont ? t.rows[t.rows.length - 1] : (t.rows.push(t.xs.map(() => '')), t.rows[t.rows.length - 1]);
          l.c.forEach(c => { const j = at(c); r[j] = (r[j] + ' ' + c.s).trim(); }); continue;
        } t = null;
      }
      const s = l.c.map(c => c.s).join(' ').replace(/\s+/g, ' ').trim(), last = out[out.length - 1];
      if (last?.p && gap > 0 && gap < l.h * 1.35) last.p += ' ' + s; else out.push({ p: s });
    }
  }
  return { blocks: out, scanned: words < 5 };
}

// A number typed in the document, as the app keeps it.
const str = v => v == null ? '' : String(v);
const toCardio = c => c && { type: c.type, minutes: str(c.minutes), level: str(c.level), speed: str(c.speed), incline: str(c.incline), note: c.note || '', ...(c.type === 'Other' && { name: '' }) };
// Words the fields don't hold. If there are any, the whole line is kept as it was written.
const tokens = s => s.toLowerCase().replace(/\b(rowing|row)\b/g, 'rower').replace(/\b(cycling|cycle|biking)\b/g, 'bike').replace(/\bstretch(es|ing)\b/g, 'stretch').replace(/(\d)\s*min(ute)?s?\b/g, '$1 min').match(/\d+(?:\.\d+)?|[a-zà-ÿ]+/g) || [];
const FILLER = ['a', 'at', 'an', 'the', 'on', 'of', 'for', 'and', 'then', 'with', 'machine'];
function leftOver(c, raw) { const has = tokens(cardioText(c)); return tokens(raw).filter(t => { const i = has.indexOf(t); if (i >= 0) has.splice(i, 1); return i < 0 && !FILLER.includes(t); }); }
// Turn what was read into a plan. Exercises already in an earlier plan keep their id and name, so history carries on.
function toPlan(f, before) {
  const known = before.flatMap(p => [...p.gym, ...p.home]), used = new Set();
  const same = x => known.find(e => !used.has(e.id) && e.name.toLowerCase() === x.name.toLowerCase()) || known.find(e => { const a = about({ name: e.name }).photo; return a && a !== 'free-choice' && !used.has(e.id) && a === about({ name: x.name }).photo; });
  const exercise = x => {
    if (x.name === 'Try something new') return { id: 'free-choice', name: 'Any equipment you want to try', weight: '', reps: '', sets: 1, note: x.note || '' };
    const old = same(x), sets = Math.min(10, x.sets || x.perSet?.length || 3), weight = x.left != null ? `${x.left}/${x.right}` : str(x.kg);
    let id = old?.id || slug(x.name) || newId(); if (used.has(id)) id = newId(); used.add(id);
    const e = { id, name: old?.name || x.name.slice(0, 60), weight, reps: str(x.reps), sets, note: (x.note || '').slice(0, 500), rest: x.rest ?? null };
    if (x.unit) e.unit = x.unit;
    if (x.perSet) packSets(e, Array.from({ length: sets }, (_, i) => ({ weight: str(x.perSet[Math.min(i, x.perSet.length - 1)]), reps: e.reps })));
    if (e.rest == null) delete e.rest;
    if (x.ask) asks[id] = x.ask;
    doc[id] = x.doc || '';
    return e;
  };
  const asks = {}, doc = {}, plan = blankPlan();
  plan.gym = f.gym.map(exercise); used.clear(); plan.home = f.home.map(exercise);
  plan.notes = [...(f.gymNote ? [cap(f.gymNote) + '.'] : []), ...f.notes.map(cap)];
  for (const [k, c, raw] of [['warmup', f.warmup, f.warmDoc], ['cooldown', f.cooldown, f.coolDoc]]) if (c) { const fields = toCardio(c), left = leftOver(fields, raw); if (left.length) fields.words = cap(raw).slice(0, 500); setCardio(plan, k, fields); doc[k] = raw; if (c.type === 'Other' || !c.minutes || left.some(t => /\d/.test(t))) asks[k] = 'Check this'; }
  f.days.slice(0, 7).forEach((d, i) => setParts(plan, i, d.split(' + ').slice(0, 2).map(t => {
    if (!t.startsWith('Activity: ')) return { type: t };
    const name = cap(t.slice(10)), vague = /^pilates?$/i.test(name), id = newId(); if (vague) asks[id] = 'Which pilates?';
    return { type: 'Activity', id, name: vague ? 'Pilates' : name, minutes: '' };
  })));
  if (!f.days.length) asks.days = 'Check days';
  return { week: f.week, title: f.title, plan, asks, doc, unread: f.unread };
}
let pdfLib;
async function readFile(file, before) {
  const buf = await file.arrayBuffer(), sig = new TextDecoder('latin1').decode(new Uint8Array(buf, 0, Math.min(5, buf.byteLength)));
  let bl;
  if (sig.startsWith('%PDF')) {
    pdfLib ||= import('./pdf/pdf.min.mjs').then(m => { m.GlobalWorkerOptions.workerSrc = new URL('pdf/pdf.worker.min.mjs', location.href).href; return m; }).catch(e => { pdfLib = null; throw new TypeError('offline'); });
    const r = await pdfBlocks(await pdfLib, new Uint8Array(buf)); if (r.scanned) throw Error('scan'); bl = r.blocks;
  } else if (sig.startsWith('PK')) bl = blocks(await unzip(buf, 'word/document.xml'));
  else throw Error('type');
  const found = plans(bl).filter(f => f.gym.length || f.home.length);
  if (!found.length) throw Error('empty');
  return found.map(f => toPlan(f, before));
}
return Object.assign(readFile, { plans, blocks, unzip, toPlan });
})();
