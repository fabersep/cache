#!/usr/bin/env node
// Draws docs/assets/usage-steps.svg: the everyday steps in the desktop app and the terminal.
// Usage: node bench/figures/usage-steps.mjs
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const W = 860, H = 370, bw = 240, bh = 110, gap = 30, x0 = 40;
const rows = [
  { title: 'Claude desktop app (Code tab)', y: 70, steps: [
    ['1 · Morning, once', '/faber-cache-base 18:00', 'loads your project into a base', 'and keeps it warm until 18:00'],
    ['2 · Every task', 'Fork the base', 'the app’s Fork action: the new', 'session already knows the project'],
    ['3 · Any time', 'faber-cache stats --today', 'compare desktop starts', 'with modeled fresh sessions'],
  ] },
  { title: 'Terminal', y: 240, steps: [
    ['1 · Every task', 'faber-cache open', 'the first one builds the base,', 'every later one forks it'],
    ['2 · Breaks', 'One-hour cache', 'keep-warm pings the base', 'after 50 quiet minutes'],
    ['3 · Any time', 'faber-cache stats --today', 'counts opens and setup costs', 'open savings are unmeasured'],
  ] },
];
const out = [];
out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,Helvetica,Arial,sans-serif">`);
out.push(`<rect width="${W}" height="${H}" rx="14" fill="#ffffff"/>`);
out.push(`<defs><marker id="a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="#8c959f"/></marker></defs>`);
for (const r of rows) {
  out.push(`<text x="${x0}" y="${r.y - 14}" font-size="17" font-weight="600" fill="#1f2328">${r.title}</text>`);
  r.steps.forEach(([head, cmd, l1, l2], i) => {
    const x = x0 + i * (bw + gap);
    const code = !cmd.startsWith('Fork') && cmd !== 'One-hour cache';
    out.push(`<rect x="${x}" y="${r.y}" width="${bw}" height="${bh}" rx="10" fill="#f6f8fa" stroke="#d0d7de"/>`);
    out.push(`<text x="${x + 16}" y="${r.y + 26}" font-size="13" fill="#59636e">${head}</text>`);
    out.push(`<text x="${x + 16}" y="${r.y + 52}" font-size="${code ? 13.5 : 16}" font-weight="600" fill="#1f2328"${code ? ' font-family="SFMono-Regular,Menlo,Consolas,monospace"' : ''}>${cmd}</text>`);
    out.push(`<text x="${x + 16}" y="${r.y + 78}" font-size="13" fill="#59636e">${l1}</text>`);
    out.push(`<text x="${x + 16}" y="${r.y + 96}" font-size="13" fill="#59636e">${l2}</text>`);
    if (i < r.steps.length - 1) out.push(`<line x1="${x + bw + 4}" y1="${r.y + bh / 2}" x2="${x + bw + gap - 4}" y2="${r.y + bh / 2}" stroke="#8c959f" stroke-width="2" marker-end="url(#a)"/>`);
  });
}
out.push('</svg>');
const here = dirname(fileURLToPath(import.meta.url));
writeFileSync(join(here, '..', '..', 'docs', 'assets', 'usage-steps.svg'), out.join('\n') + '\n');
