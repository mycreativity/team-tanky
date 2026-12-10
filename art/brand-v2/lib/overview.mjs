import { existsSync } from 'node:fs';
// The first page: the brief, and the three directions side by side (filled as the pages grow).
import { mark, wordmark } from './skin.mjs';

export function overviewPage(doc, dirs) {
  const W = 1600;
  const board = doc.frame({ name: 'Overview', x: 0, y: 0, width: W, height: 1180, props: { fill: '#141516' } });
  const base = dirs[0];
  const t = (role, s, o) => doc.text(base, role, s, { parent: board, ...o });
  t('label', 'Team Tanky · issue #94 · brand exploration v2', { x: 48, y: 40, color: '#97a09b' });
  t('display', 'Three serious directions', { x: 48, y: 62, size: 44, color: '#e9e6dc', tracking: '4%' });
  t('text', 'A realistic tank RTS on one island: tanks, destruction, salvage. Each direction has the same token names, the same components and the same five screens (start, loading, match HUD, settings, end card), drawn over real screenshots of the game. Generated images are separate layers without text; logos and type sit on top.', { x: 48, y: 124, width: 900, size: 16, color: '#b9bdb6' });
  dirs.forEach((d, i) => {
    const x = 48 + i * 512;
    const card = doc.frame({ parent: board, name: d.name, x, y: 230, width: 480, height: 360, props: { fill: d.color.ground, stroke: '#ffffff1f', strokeWeight: 1 } });
    doc.text(d, 'label', `${d.id.toUpperCase()}`, { parent: card, x: 24, y: 20, color: d.color.accent });
    mark(doc, d, card, 24, 50, 64, { onLight: d.id === 'c' });
    wordmark(doc, d, card, 104, 56, { size: 0.6, onLight: d.id === 'c' });
    doc.text(d, 'display', d.name, { parent: card, x: 24, y: 140, size: 28, color: d.color.text });
    doc.text(d, 'text', d.idea, { parent: card, x: 24, y: 186, width: 432, color: d.color['text-dim'] });
    ['accent', 'alert', 'you', 'enemy', 'text'].forEach((k, j) => doc.rect({ parent: card, x: 24 + j * 44, y: 310, width: 36, height: 24, props: { fill: d.color[k].slice(0, 7), cornerRadius: d.radius.chip } }));
    // the start screen and the match HUD as rendered by the last build (art/brand-v2/renders)
    for (const [j, f] of [`${d.id}-start.png`, `${d.id}-match-hud.png`].entries()) {
      const p = doc.asset(`renders/${f}`);
      if (existsSync(p)) doc.image(p, { parent: board, x, y: 620 + j * 240, width: 480, height: 222, name: f });
    }
  });
  doc.text(base, 'label', 'Recommendation', { parent: board, x: 48, y: 1110, color: '#f0b43c' });
  doc.text(base, 'text', 'B · Forged. It matches the brief most directly (tanks, destruction, realism), its solid textured plates read over bright grass and dark smoke alike, and its key art sells the game on its own. A is the clearest HUD but looks like many strategy games; C is the most original and very calm, but light cards cover more of the battlefield.', { parent: board, x: 220, y: 1104, width: 1300, size: 15, color: '#e9e6dc' });
}
