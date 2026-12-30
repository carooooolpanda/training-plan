'use strict';
// Equipment and muscles for common exercises, matched by name. A plan can override both.
// Photos: github.com/yuhonas/free-exercise-db (public domain).
const LIBRARY = [
  [/\brow(er|ing machine)\b/i, 'rower', 'Rowing machine', ['quads', 'upper back'], ['hamstrings', 'glutes', 'biceps']],
  [/treadmill/i, 'treadmill', 'Treadmill', ['quads', 'calves'], ['glutes', 'hamstrings']],
  [/chest press|bench press/i, 'chest-press', 'Chest press machine', ['chest'], ['shoulders', 'triceps']],
  [/chest fl(y|ies)|pec deck/i, 'chest-fly', 'Chest fly machine', ['chest'], ['shoulders']],
  [/shoulder press/i, 'shoulder-press', 'Shoulder press machine', ['shoulders'], ['triceps']],
  [/seated rows?/i, 'seated-row', 'Seated row machine', ['upper back', 'lats'], ['biceps', 'shoulders']],
  [/pull ?downs?/i, 'lat-pulldown', 'Lat pulldown machine', ['lats'], ['biceps', 'upper back']],
  [/leg extensions?/i, 'leg-extension', 'Leg extension machine', ['quads'], []],
  [/leg curls?/i, 'leg-curl', 'Leg curl machine', ['hamstrings'], ['calves']],
  [/leg press/i, 'leg-press', 'Leg press machine', ['quads'], ['glutes', 'hamstrings']],
  [/kick ?backs?/i, 'kickback', 'Cable or glute kickback machine', ['glutes'], ['hamstrings']],
  [/sit[ -]?ups?/i, 'sit-up', 'Exercise mat', ['abs'], []],
  [/leg (lower|raise)/i, 'leg-lower', 'Bench or exercise mat', ['abs'], []],
  [/push[ -]?ups?.*knee|knee.*push[ -]?ups?/i, 'push-up', 'No equipment', ['chest'], ['shoulders', 'triceps'], 'Photo shows a full push-up. Keep your knees on the floor.'],
  [/push[ -]?ups?/i, 'push-up', 'No equipment', ['chest'], ['shoulders', 'triceps']],
  [/bodyweight squats?/i, 'squat', 'No equipment', ['quads'], ['glutes', 'hamstrings']],
  [/wall sits?/i, '', 'A wall', ['quads'], ['glutes']],
  [/planks?/i, 'plank', 'Exercise mat', ['abs'], ['shoulders', 'lower back']],
];
const MUSCLES = ['chest', 'shoulders', 'triceps', 'biceps', 'upper back', 'lats', 'lower back', 'abs', 'glutes', 'quads', 'hamstrings', 'calves'];
function about(e) {
  const hit = LIBRARY.find(x => x[0].test(e.name)) || (/^(warm|cool)/i.test(e.name) && LIBRARY.find(x => x[0].test(e.note)));
  const own = (e.muscles || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
  return { photo: hit?.[1] || '', equipment: e.equipment || hit?.[2] || '', main: own.length ? own : hit?.[3] || [], also: own.length ? [] : hit?.[4] || [], tip: hit?.[5] || '' };
}

const pair = (x, y, rx, ry, mid) => [[x, y, rx, ry], [2 * mid - x, y, rx, ry]];
const FRONT = { shoulders: pair(18.5, 31, 5, 5, 30), chest: pair(25, 36, 5.5, 4.5, 30), biceps: pair(15, 43, 3.2, 6.5, 30), abs: [[30, 52, 5.5, 10]], quads: pair(24.5, 83, 5, 13, 30) };
const BACK = { shoulders: pair(78.5, 31, 5, 5, 90), 'upper back': [[90, 35, 8, 6]], triceps: pair(75, 43, 3.2, 6.5, 90), lats: pair(84, 47, 4, 8, 90), 'lower back': [[90, 58, 5, 5]], glutes: pair(85, 69, 5, 5, 90), hamstrings: pair(84.5, 87, 4.6, 11, 90), calves: pair(84.5, 110, 3.8, 9, 90) };
function bodyMap(a) {
  const figure = m => `<circle cx="${m}" cy="14" r="7.5"/><path d="M${m - 3} 20h6v7h-6zM${m - 13} 27q13-4 26 0l-3 24 2 20q-12 6-24 0l2-20z"/><path class="limb" d="M${m - 14.5} 31l-1.5 16-2 17M${m + 14.5} 31l1.5 16 2 17"/><path class="leg" d="M${m - 5.5} 73l0 26-.5 23M${m + 5.5} 73l0 26 .5 23"/>`;
  const marks = side => Object.entries(side).map(([k, spots]) => { const c = a.main.includes(k) ? 'main-m' : a.also.includes(k) ? 'also-m' : ''; return c ? spots.map(([x, y, rx, ry]) => `<ellipse class="${c}" cx="${x}" cy="${y}" rx="${rx}" ry="${ry}"/>`).join('') : ''; }).join('');
  if (![...a.main, ...a.also].some(k => MUSCLES.includes(k))) return '';
  return `<svg class="body" viewBox="6 4 108 126" aria-hidden="true"><g>${figure(30)}${figure(90)}</g>${marks(FRONT)}${marks(BACK)}</svg>`;
}
