#!/usr/bin/env node
// Design system check. No dependencies. Run: node design/check.cjs   (exit 1 = problems, 2 with --hook)
const fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..');
const FAIL = process.argv.includes('--hook') ? 2 : 1;
process.on('uncaughtException', e => { console.error('Design system check crashed: ' + e.message); process.exit(FAIL); });

const read = f => fs.readFileSync(path.join(root, f), 'utf8').replace(/\r\n/g, '\n');
const problems = [], bad = (file, line, text) => problems.push(`${file}${line ? ':' + line : ''}  ${text}`);
const SKIP_DIRS = ['.git', '.claude', '.githooks', 'design', 'node_modules', 'art', 'font'];
const VENDOR = ['qr.js', 'jsqr.js', 'pdf/pdf.min.mjs', 'pdf/pdf.worker.min.mjs'];   // third-party code, by exact path
const LOCAL_VARS = ['under', 'body'];           // set per component inside style.css
const IDS = ['message', 'who', 'sync', 'install', 'app'];   // page landmarks. New styling uses registered classes
const files = (dir = '') => fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap(d =>
  d.isDirectory() ? (SKIP_DIRS.includes(d.name) ? [] : files(dir + d.name + '/')) : [dir + d.name]);
const all = files();
const blank = m => m.replace(/[^\n]/g, ' ');     // erase text but keep line numbers
const lineOf = (text, i) => text.slice(0, i).split('\n').length;

const tokens = new Set([...read('tokens.css').matchAll(/--([\w-]+)\s*:/g)].map(m => m[1]));
let registry = [];
try { registry = JSON.parse(read('design/components.json')).components; }
catch (e) { bad('design/components.json', 0, 'not valid JSON: ' + e.message); }

const known = new Map();                        // class -> statuses that declare it
const STATUS = ['live', 'agreed', 'proposed', 'retired'];
for (const c of registry) {
  if (!c.name || !c.purpose || !STATUS.includes(c.status) || !Array.isArray(c.classes)) bad('design/components.json', 0, `"${c.name || '?'}" needs name, purpose, classes and status (${STATUS.join(', ')})`);
  if (c.status !== 'retired' && !c.example) bad('design/components.json', 0, `"${c.name}" has no example, so it can't be shown in the gallery`);
  for (const k of c.classes || []) known.set(k, [...(known.get(k) || []), c.status]);
}
const usable = k => (known.get(k) || []).some(s => s === 'live' || s === 'agreed');
const classProblem = k => !known.has(k) ? `class ".${k}" is not a registered component. Reuse one from design/components.json, or follow "Adding something new" in design/README.md` : `class ".${k}" is only proposed or retired, so the app may not use it yet`;

// Stylesheets: tokens only, registered classes only.
const NAMED = /(?<![\w-])(aliceblue|antiquewhite|aqua|aquamarine|azure|beige|bisque|black|blanchedalmond|blue|blueviolet|brown|burlywood|cadetblue|chartreuse|chocolate|coral|cornflowerblue|cornsilk|crimson|cyan|darkblue|darkcyan|darkgoldenrod|darkgr[ae]y|darkgreen|darkkhaki|darkmagenta|darkolivegreen|darkorange|darkorchid|darkred|darksalmon|darkseagreen|darkslateblue|darkslategr[ae]y|darkturquoise|darkviolet|deeppink|deepskyblue|dimgr[ae]y|dodgerblue|firebrick|floralwhite|forestgreen|fuchsia|gainsboro|ghostwhite|gold|goldenrod|gr[ae]y|green|greenyellow|honeydew|hotpink|indianred|indigo|ivory|khaki|lavender|lawngreen|lemonchiffon|lightblue|lightcoral|lightcyan|lightgr[ae]y|lightgreen|lightpink|lightsalmon|lightseagreen|lightskyblue|lightsteelblue|lightyellow|lime|limegreen|linen|magenta|maroon|mediumblue|mediumorchid|mediumpurple|mediumseagreen|midnightblue|mintcream|mistyrose|moccasin|navy|oldlace|olive|olivedrab|orange|orangered|orchid|palegreen|peachpuff|peru|pink|plum|powderblue|purple|rebeccapurple|red|rosybrown|royalblue|saddlebrown|salmon|sandybrown|seagreen|seashell|sienna|silver|skyblue|slateblue|slategr[ae]y|snow|springgreen|steelblue|tan|teal|thistle|tomato|turquoise|violet|wheat|white|whitesmoke|yellow|yellowgreen)(?![\w-])/i;
function declarationProblem(prop, value) {
  const v = value.replace(/var\(--[\w-]+\)/g, ' ').replace(/url\([^)]*\)|path\("[^"]*"\)|"[^"]*"|'[^']*'/g, ' ');
  if (/#[0-9a-f]{3,8}(?![\w-])|\b(rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/i.test(v)) return 'raw colour';
  if (/^(color|background|fill|stroke|border|outline|box-shadow|text-shadow|caret-color|accent-color|text-decoration)/.test(prop) && NAMED.test(v)) return 'named colour';
  if (/radius$/.test(prop) && /[1-9][\d.]*(px|r?em|pt|vw|vh)/.test(v)) return 'raw corner radius';
  if (prop === 'font-size' && !/^\s*(var\(|clamp\(|inherit)/.test(value)) return 'raw type size';
  if (prop === 'font-weight' && /\d|bold|lighter/i.test(v)) return 'raw type weight';
  if (prop === 'font' && (/[\d.]+(px|r?em|pt)(?!\S*\))/.test(v.replace(/\/[\d.]+\w*/, '')) || /\b(bold|bolder|lighter|[1-9]00)\b/.test(v))) return 'raw type size or weight';
}
for (const f of all.filter(f => f.endsWith('.css') && f !== 'tokens.css')) {
  const source = read(f);
  const allowed = new Set(source.split('\n').flatMap((l, i) => /\/\*\s*ds-allow:\s*\S/.test(l) ? [i + 1] : []));
  const css = source.replace(/\/\*[\s\S]*?\*\//g, blank).replace(/@font-face\s*\{[^}]*\}/g, blank);
  let start = 0, quote = '';
  for (let i = 0; i < css.length; i++) {
    const c = css[i];
    if (quote) { if (c === quote) quote = ''; continue; }
    if (c === '"' || c === "'") { quote = c; continue; }
    if (c !== '{' && c !== '}' && c !== ';') continue;
    const chunk = css.slice(start, i), at = start + chunk.length - chunk.trimStart().length, line = lineOf(css, at), text = chunk.trim();
    start = i + 1;
    if (!text) continue;
    if (c === '{') {                              // a selector
      const sel = text.replace(/\[[^\]]*\]/g, '');
      for (const k of sel.matchAll(/\.([a-zA-Z][\w-]*)/g)) if (!usable(k[1])) bad(f, line, classProblem(k[1]));
      for (const k of sel.matchAll(/#([a-zA-Z][\w-]*)/g)) if (!IDS.includes(k[1])) bad(f, line, `"#${k[1]}" styles by id. Use a registered class`);
      continue;
    }
    const m = /^([\w-]+)\s*:\s*([\s\S]+)$/.exec(text);
    if (!m || allowed.has(line)) continue;
    const [, prop, value] = m;
    for (const v of value.matchAll(/var\(\s*--([\w-]+)/g)) if (!tokens.has(v[1]) && !LOCAL_VARS.includes(v[1])) bad(f, line, `--${v[1]} is not in tokens.css`);
    if (prop.startsWith('--')) { if (!LOCAL_VARS.includes(prop.slice(2))) bad(f, line, `${prop} is defined here. Tokens belong in tokens.css`); continue; }
    const what = declarationProblem(prop.toLowerCase(), value);
    if (what) bad(f, line, `${what} in "${prop}: ${value.trim().slice(0, 40)}". Use a token from tokens.css`);
  }
}

// App markup: no inline styling, no colours, registered classes only.
const HOLE = /\$\{((?:[^{}]|\{[^{}]*\})*)\}/g;
const results = code => [...code.matchAll(/(?:\?|:|&&|\|\|)\s*(['"])([\w -]*)\1/g)].map(m => m[2]);  // strings an expression can produce
for (const f of all.filter(f => /\.(m?js|html)$/.test(f) && !VENDOR.includes(f))) {
  read(f).split('\n').forEach((line, i) => {
    if (/ds-allow:\s*\S/.test(line)) return;
    if (/\sstyle\s*=\s*["'`$]|<style[\s>]|\.style\.[a-zA-Z]+\s*=|\.style\.setProperty|\.style\s*,|cssText|setAttribute\(\s*['"]style/.test(line)) bad(f, i + 1, 'inline styling. Put it in style.css using tokens');
    if (!/theme-color/.test(line) && (/(?<!href=)(['"`])#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})\1/i.test(line) || /\b(color|background|fill|stroke)\s*[:=]\s*["']?(#[0-9a-f]{3}|rgb|hsl)/i.test(line))) bad(f, i + 1, 'raw colour. Use a class and a token');
    const paint = /\b(fill|stroke|color)=["']([a-z]+)["']/i.exec(line); if (paint && NAMED.test(paint[2])) bad(f, i + 1, 'named colour. Use a class and a token');
    const bare = /<button(?![^>]*\sclass=)(?:[^>$]|\$\{[^}]*\})*>\s*[A-Z+]/.exec(line); if (bare && !/data-act="edit"/.test(bare[0])) bad(f, i + 1, 'text button with no style. Use class="main" (primary) or class="second" (secondary)');
    const names = [];
    for (const m of line.matchAll(/class=(?:"((?:\$\{(?:[^{}]|\{[^{}]*\})*\}|[^"])*)"|'([^'$]*)')/g)) {
      const value = m[1] ?? m[2];
      names.push(...value.replace(HOLE, '\u0001').split(/\s+/));
      for (const h of value.matchAll(HOLE)) names.push(...results(h[1]).flatMap(s => s.split(/\s+/)));
    }
    for (const m of line.matchAll(/classList\.(?:add|toggle|replace)\(([^)]*)\)/g)) names.push(...[...m[1].matchAll(/^\s*['"]([\w -]+)['"]|,\s*['"]([\w -]+)['"]/g)].flatMap(x => (x[1] || x[2]).split(/\s+/)), ...results(m[1]));
    for (const m of line.matchAll(/(?:className\s*=|setAttribute\(\s*['"]class['"]\s*,)\s*([^;)]*)/g)) names.push(...(/^['"]/.test(m[1]) ? [m[1].slice(1, -1)] : results(m[1])).flatMap(s => s.split(/\s+/)));
    for (const k of new Set(names)) if (/^[a-zA-Z][\w-]*\w$|^[a-zA-Z]$/.test(k) && !usable(k)) bad(f, i + 1, classProblem(k));
  });
}

// The offline copy must include the tokens, or the installed app loses its styling.
if (!read('sw.js').includes('"tokens.css"')) bad('sw.js', 0, 'tokens.css is missing from the offline file list');

if (problems.length) { console.error(`Design system: ${problems.length} problem(s)\n` + problems.join('\n')); process.exit(FAIL); }
console.log(`Design system: OK (${registry.length} components, ${tokens.size} tokens)`);
