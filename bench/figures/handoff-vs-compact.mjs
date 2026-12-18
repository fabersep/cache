#!/usr/bin/env node
// Draws docs/assets/handoff-vs-compact.svg: what a long fork looks like after `/compact`
// and after a hand-off to a new fork of the base. Sizes from the measurements of
// 2026-12-17 (hand-off) and 2026-12-18 (`/compact` in a fork), in thousands of tokens.
// Usage: node bench/figures/handoff-vs-compact.mjs
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const W = 860, H = 450, s = 1.55, bh = 34, xL = 40, xR = 500;
const C = { head: '#d0d7de', project: '#6ea8fe', work: '#ffb86b', write: '#f47067', ink: '#1f2328', muted: '#59636e', ok: '#2f9e6b' };
const before = [['head', 20, "App's head"], ['project', 49, 'Project files'], ['work', 111, 'The task so far']];
const rows = [
  { y: 150, title: '/compact in a desktop fork',
    after: [['head', 20, 'head'], ['write', 37, 'Summary']], ghost: 49,
    notes: [['Project files are gone: the model cannot quote them', C.write], ['First request: 20K read, 37K written (measured)', C.muted]] },
  { y: 290, title: '/faber-handoff, Fork the base, /faber-continue',
    after: [['head', 20, ''], ['project', 49, 'Project files'], ['work', 3, '']],
    notes: [['Project files kept, read from cache', C.ok], ['About 3K written; $0.25 a hand-off (measured)', C.muted]] },
];

const out = [];
const t = (x, y, str, size = 13, fill = C.muted, extra = '') => out.push(`<text x="${x}" y="${y}" font-size="${size}" fill="${fill}"${extra}>${str}</text>`);
const bar = (x, y, parts) => {
  for (const [k, v, label] of parts) {
    const w = Math.max(v * s, 6);
    out.push(`<rect x="${x}" y="${y}" width="${w}" height="${bh}" rx="4" fill="${C[k]}" stroke="#ffffff" stroke-width="1.5"/>`);
    if (label && w > 60) t(x + w / 2, y + 22, label, 12, C.ink, ' text-anchor="middle"');
    x += w;
  }
  return x;
};

out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,Helvetica,Arial,sans-serif">`);
out.push(`<rect width="${W}" height="${H}" rx="14" fill="#ffffff"/>`);
out.push(`<defs><marker id="a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="#8c959f"/></marker></defs>`);
t(xL, 42, 'A long task: compact, or hand off to a new fork?', 21, C.ink, ' font-weight="600"');
t(xL, 68, 'One fork at about 180K tokens, and the session that goes on after it.', 14);
t(xL, 104, 'Before: one fork at 180K', 13, C.muted);
t(xR, 104, 'After: the session that goes on', 13, C.muted);

for (const r of rows) {
  t(xL, r.y - 12, r.title, 14, C.ink, ' font-weight="600" font-family="SFMono-Regular,Menlo,Consolas,monospace"');
  const end = bar(xL, r.y, before);
  out.push(`<line x1="${end + 12}" y1="${r.y + bh / 2}" x2="${xR - 14}" y2="${r.y + bh / 2}" stroke="#8c959f" stroke-width="2" marker-end="url(#a)"/>`);
  const e2 = bar(xR, r.y, r.after);
  if (r.ghost) {
    const w = r.ghost * s;
    out.push(`<rect x="${e2 + 4}" y="${r.y}" width="${w}" height="${bh}" rx="4" fill="none" stroke="${C.project}" stroke-width="1.5" stroke-dasharray="5 4"/>`);
    t(e2 + 4 + w / 2, r.y + 22, 'packet lost', 12, C.muted, ' text-anchor="middle"');
  }
  r.notes.forEach(([str, fill], i) => t(xR, r.y + bh + 22 + i * 19, str, 13, fill));
}

const legend = [['head', "App's head (shared by every session)"], ['project', 'Project files (the base)'], ['work', 'Task context'], ['write', 'Written to cache again']];
let lx = xL;
for (const [k, label] of legend) {
  out.push(`<rect x="${lx}" y="${H - 34}" width="14" height="14" rx="3" fill="${C[k]}"/>`);
  t(lx + 20, H - 22, label, 12);
  lx += 22 + label.length * 6.4 + 18;
}
out.push('</svg>');
const here = dirname(fileURLToPath(import.meta.url));
writeFileSync(join(here, '..', '..', 'docs', 'assets', 'handoff-vs-compact.svg'), out.join('\n') + '\n');
