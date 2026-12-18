#!/usr/bin/env node
// Draws docs/assets/savings-one-developer.svg and prints the team table in docs/savings.md.
// Inputs are the desktop figures measured on the working day of 2026-12-17
// (docs/benchmark.md, bench/results/2026-12-17-day.md), at Claude Opus 5.5 list prices.
// Usage: node bench/figures/savings-chart.mjs [--print]
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const M = {
  freshStart: 0.35, // one fresh session's start, same project context
  forkStart: 0.04, // one fork's start (median)
  baseBuild: 0.41, // loading the packet into the base
  ping: 0.04, // one keep-warm ping
  dayMinutes: 480, // keep-warm on for an 8-hour day
  pingAfter: 50, // a ping after 50 minutes with no new fork
  workdays: 21, // working days a month
};

// Sessions spread evenly over the day; each gap longer than 50 minutes gets pings.
export function day(n) {
  const gap = M.dayMinutes / n;
  const pings = n * Math.floor(gap / M.pingAfter);
  const fresh = n * M.freshStart;
  const base = M.baseBuild + pings * M.ping + n * M.forkStart;
  return { n, pings, fresh, base, saved: fresh - base, share: (fresh - base) / fresh };
}

const pct = (x) => `${Math.round(x * 100)}%`;
const usd = (x) => `$${x.toFixed(2)}`;
const money = (x) => (x >= 10000 ? `$${(x / 1000).toFixed(1)}K` : `$${Math.round(x).toLocaleString('en-US')}`);

function chart() {
  const ns = [2, 3, 5, 10, 20, 30];
  const W = 860, H = 470, x0 = 90, x1 = 820, y0 = 330, yTop = 130; // y0: 0%, yTop: 100%
  const yOf = (s) => y0 - (y0 - yTop) * s;
  const limit = 1 - M.forkStart / M.freshStart;
  const step = (x1 - x0) / ns.length;
  const out = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,Helvetica,Arial,sans-serif">`);
  out.push(`<rect width="${W}" height="${H}" rx="14" fill="#ffffff"/>`);
  out.push(`<text x="40" y="42" font-size="21" font-weight="600" fill="#1f2328">One developer, one day: what session starts cost with a base</text>`);
  out.push(`<text x="40" y="66" font-size="14" fill="#59636e">Each start measured on a real working day: $0.35 as a fresh session, $0.04 as a fork of the base (2026-12-17).</text>`);
  out.push(`<text x="40" y="85" font-size="14" fill="#59636e">Includes loading the base ($0.41) and keep-warm pings over an 8-hour day. Claude Opus 5.5 list prices.</text>`);
  for (const s of [0, 0.25, 0.5, 0.75, 1]) {
    const y = yOf(s).toFixed(1);
    out.push(`<line x1="${x0}" x2="${x1}" y1="${y}" y2="${y}" stroke="${s === 0 ? '#8c959f' : '#eaeef2'}" stroke-width="${s === 0 ? 1.5 : 1}"/>`);
    out.push(`<text x="${x0 - 10}" y="${(+y + 5).toFixed(1)}" font-size="13" fill="#59636e" text-anchor="end">${pct(s)}</text>`);
  }
  const yl = yOf(limit).toFixed(1);
  out.push(`<line x1="${x0}" x2="${x1}" y1="${yl}" y2="${yl}" stroke="#8c959f" stroke-dasharray="5 5"/>`);
  out.push(`<text x="${x0 + 8}" y="${(+yl - 6).toFixed(1)}" font-size="12" fill="#59636e">limit ${pct(limit)}: a fork's start is about a ninth of a fresh one</text>`);
  ns.forEach((n, i) => {
    const d = day(n);
    const cx = x0 + step * (i + 0.5);
    const bw = 64;
    if (d.share >= 0) {
      const y = yOf(d.share);
      out.push(`<rect x="${(cx - bw / 2).toFixed(1)}" y="${y.toFixed(1)}" width="${bw}" height="${(y0 - y).toFixed(1)}" rx="4" fill="#2f9e6b"/>`);
      out.push(`<text x="${cx.toFixed(1)}" y="${(y - 9).toFixed(1)}" font-size="16" font-weight="600" fill="#1f2328" text-anchor="middle">${pct(d.share)}</text>`);
    } else {
      const h = Math.min(30, (y0 - yTop) * -d.share);
      out.push(`<rect x="${(cx - bw / 2).toFixed(1)}" y="${y0}" width="${bw}" height="${h.toFixed(1)}" rx="4" fill="#d1453b"/>`);
      out.push(`<text x="${cx.toFixed(1)}" y="${(y0 - 9).toFixed(1)}" font-size="16" font-weight="600" fill="#d1453b" text-anchor="middle">${pct(d.share)}</text>`);
    }
    out.push(`<text x="${cx.toFixed(1)}" y="${y0 + 56}" font-size="15" font-weight="600" fill="#1f2328" text-anchor="middle">${n}</text>`);
    out.push(`<text x="${cx.toFixed(1)}" y="${y0 + 76}" font-size="13" fill="#59636e" text-anchor="middle">${usd(d.fresh)} → ${usd(d.base)}</text>`);
  });
  out.push(`<text x="${(x0 + x1) / 2}" y="${y0 + 108}" font-size="14" fill="#59636e" text-anchor="middle">Sessions a day (fresh sessions → base and forks, per day)</text>`);
  out.push(`</svg>`);
  return out.join('\n') + '\n';
}

function team() {
  const rows = [
    ['1 developer', 1, 10],
    ['1 developer', 1, 20],
    ['10 developers', 10, 20],
    ['20 developers', 20, 30],
  ];
  const lines = ['| Team | Sessions a day each | Saved a month | Saved a year |', '| :--- | ---: | ---: | ---: |'];
  for (const [label, devs, n] of rows) {
    const m = day(n).saved * devs * M.workdays;
    lines.push(`| ${label} | ${n} | ${money(m)} | ${money(m * 12)} |`);
  }
  return lines.join('\n');
}

const here = dirname(fileURLToPath(import.meta.url));
writeFileSync(join(here, '..', '..', 'docs', 'assets', 'savings-one-developer.svg'), chart());
if (process.argv.includes('--print')) {
  for (const n of [1, 2, 3, 5, 10, 15, 20, 30, 50]) {
    const d = day(n);
    console.log(`${n} sessions: ${d.pings} pings, fresh ${usd(d.fresh)}, base ${usd(d.base)}, saved ${usd(d.saved)} (${pct(d.share)})`);
  }
  console.log(team());
}
