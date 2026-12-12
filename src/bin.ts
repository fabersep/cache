/**
 * How to start an engine binary. A `.js`/`.mjs`/`.cjs` path (as `FABER_CACHE_*_BIN` may name) runs
 * through this Node, so the same setting works on Windows, which cannot run a script by its shebang
 * (feature 09 FR-07).
 */
export function binCommand(bin: string, args: string[]): [string, string[]] {
  return /\.(c|m)?js$/i.test(bin) ? [process.execPath, [bin, ...args]] : [bin, args];
}
