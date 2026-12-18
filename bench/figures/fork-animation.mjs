#!/usr/bin/env node
// Draws docs/assets/how-a-fork-starts.svg: an animated SVG (CSS keyframes, 12 s loop)
// showing a base being copied into three forks, each adding only its own task.
// Usage: node bench/figures/fork-animation.mjs
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const W = 860, H = 540, bx = 320, bw = 220, lh = 30;
const layers = [ // top to bottom, as the prefix reads bottom-up
  { y: 360, fill: '#6ea8fe', text: 'Packet · PRD · architecture' },
  { y: 392, fill: '#9ec5fe', text: 'CLAUDE.md · AGENTS.md · memory' },
  { y: 424, fill: '#d0d7de', text: "App's head · system prompt · tools" },
];
const forks = [ // dx, move start %, move end %, task in %
  { dx: -280, a: 4, b: 16, t: 20, label: 'Fork 1' },
  { dx: 0, a: 30, b: 42, t: 46, label: 'Fork 2' },
  { dx: 280, a: 56, b: 68, t: 72, label: 'Fork 3' },
];
const dy = -210;

const stack = (stroke) => layers.map((l) =>
  `<rect x="${bx}" y="${l.y}" width="${bw}" height="${lh}" rx="5" fill="${l.fill}"${stroke ? ` stroke="${stroke}" stroke-width="2"` : ''}/>` +
  `<text x="${bx + bw / 2}" y="${l.y + 20}" font-size="12" fill="#1f2328" text-anchor="middle">${l.text}</text>`).join('\n');

const css = [];
forks.forEach((f, i) => {
  const t = `translate(${f.dx}px,${dy}px)`;
  css.push(`.f${i}{transform:${t};animation:f${i} 12s ease-in-out infinite}`);
  css.push(`@keyframes f${i}{0%,${f.a - 1}%{opacity:0;transform:translate(0,0)}${f.a + 3}%{opacity:1;transform:translate(0,0)}${f.b}%{opacity:1;transform:${t}}93%{opacity:1;transform:${t}}100%{opacity:0;transform:${t}}}`);
  css.push(`.t${i}{animation:t${i} 12s ease-in-out infinite}`);
  css.push(`@keyframes t${i}{0%,${f.t}%{opacity:0}${f.t + 5}%{opacity:1}93%{opacity:1}100%{opacity:0}}`);
});
css.push('@media (prefers-reduced-motion: reduce){g,rect,text{animation:none!important}}');

const out = [];
out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,Helvetica,Arial,sans-serif">`);
out.push(`<style>${css.join('\n')}</style>`);
out.push(`<rect width="${W}" height="${H}" rx="14" fill="#ffffff"/>`);
out.push(`<text x="40" y="42" font-size="21" font-weight="600" fill="#1f2328">How a new session starts with FaberSEP Cache</text>`);
out.push(`<text x="40" y="66" font-size="14" fill="#59636e">The base is written to cache once. Each new session is a copy of it: it reads the base from cache</text>`);
out.push(`<text x="40" y="85" font-size="14" fill="#59636e">at 0.05x the input price and writes only your task. Desktop app: Fork. Terminal: faber-cache open.</text>`);
forks.forEach((f, i) => {
  out.push(`<g class="f${i}">`);
  out.push(stack('#2f9e6b'));
  out.push(`<g class="t${i}">`);
  out.push(`<rect x="${bx}" y="${layers[0].y - 34}" width="${bw}" height="${lh}" rx="5" fill="#ffb86b"/>`);
  out.push(`<text x="${bx + bw / 2}" y="${layers[0].y - 14}" font-size="12" font-weight="600" fill="#1f2328" text-anchor="middle">+ your task · written</text>`);
  out.push(`<text x="${bx + bw / 2}" y="${layers[2].y + lh + 22}" font-size="14" font-weight="600" fill="#1f2328" text-anchor="middle">${f.label}</text>`);
  out.push(`<text x="${bx + bw / 2}" y="${layers[2].y + lh + 40}" font-size="12" fill="#2f9e6b" text-anchor="middle">base read from cache</text>`);
  out.push(`</g></g>`);
});
out.push(stack(null));
out.push(`<text x="${bx + bw / 2}" y="${layers[2].y + lh + 24}" font-size="14" font-weight="600" fill="#1f2328" text-anchor="middle">Base</text>`);
out.push(`<text x="${bx + bw / 2}" y="${layers[2].y + lh + 42}" font-size="12" fill="#59636e" text-anchor="middle">loaded once a day, written to cache once</text>`);
// legend
const lg = [['#d0d7de', "the app's own start"], ['#6ea8fe', 'your project files'], ['#ffb86b', 'your task (new)']];
lg.forEach(([c, t], i) => {
  const x = 40 + i * 190;
  out.push(`<rect x="${x}" y="${H - 22}" width="14" height="14" rx="3" fill="${c}"/><text x="${x + 20}" y="${H - 10}" font-size="12" fill="#59636e">${t}</text>`);
});
out.push(`<rect x="610" y="${H - 22}" width="14" height="14" rx="3" fill="#ffffff" stroke="#2f9e6b" stroke-width="2"/><text x="630" y="${H - 10}" font-size="12" fill="#59636e">read from cache</text>`);
out.push('</svg>');
const here = dirname(fileURLToPath(import.meta.url));
writeFileSync(join(here, '..', '..', 'docs', 'assets', 'how-a-fork-starts.svg'), out.join('\n') + '\n');
