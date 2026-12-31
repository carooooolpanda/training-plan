'use strict';
const el = (tag, text, cls) => { const n = document.createElement(tag); if (text) n.textContent = text; if (cls) n.className = cls; return n; };
(async () => {
  const [tokens, data] = await Promise.all([fetch('../tokens.css').then(r => r.text()), fetch('components.json').then(r => r.json())]);
  for (const [, name, value] of tokens.matchAll(/--([\w-]+):\s*(#[0-9a-f]+);/gi)) {
    const box = el('div'), chip = el('i'); chip.style.background = `var(--${name})`; box.append(chip, el('span', `--${name} ${value}`));
    document.getElementById('swatches').append(box);
  }
  for (const c of data.components.filter(c => c.status !== 'retired')) {
    const item = el('article'), stage = el('div', '', 'stage' + (c.on === 'dark' ? ' dark' : ''));
    stage.innerHTML = c.example; // our own registry file
    item.append(el('h2', c.status === 'live' ? c.name : `${c.name} (${c.status})`), el('p', c.purpose + (c.helper ? ` Code: ${c.helper}.` : '')), stage);
    document.getElementById('list').append(item);
  }
  document.addEventListener('click', e => { if (e.target.closest('.stage a, .stage button')) e.preventDefault(); });
})();
