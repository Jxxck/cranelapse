import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const BINARY = /\.(png|jpe?g|gif|webp|avif|ico|icns|pdf|zip|gz|tgz|woff2?|ttf|otf|mp[34]|mov|webm|wasm|jar|exe|dll|so|dylib|bin|db|sqlite)$/i;

/**
 * The rest of the repo: files git tracks that the session never touched.
 * They stand in the city as grey, nameless blocks. Only their position and
 * line count reach the film.
 */
export function readBackdrop(root: string | undefined, touched: Set<string>, limit: number): { path: string; lines: number }[] {
  if (!root || limit <= 0 || !existsSync(root)) return [];
  let listed: string[];
  try {
    listed = execFileSync('git', ['-C', root, 'ls-files', '-z'], { encoding: 'utf8', maxBuffer: 64e6, stdio: ['ignore', 'pipe', 'ignore'] }).split('\0');
  } catch { return []; }
  const files = listed.filter((p) => p && !p.startsWith('"') && !touched.has(p) && !BINARY.test(p));
  // Large repos: the neighbours of the work come first, the far suburbs stay out.
  const near = neighbours(files, touched);
  const out: { path: string; lines: number }[] = [];
  for (const path of near) {
    if (out.length >= limit) break;
    try {
      const full = join(root, path);
      const stat = lstatSync(full);
      if (!stat.isFile() || stat.size > 2e6) continue;
      let lines = 0;
      for (const byte of readFileSync(full)) if (byte === 10) lines++;
      out.push({ path, lines });
    } catch { /* deleted since */ }
  }
  return out;
}

/** Sorts files by how many folders away they are from the nearest folder the session touched. */
export function neighbours(files: string[], touched: Iterable<string>): string[] {
  const home = new Map<string, number>();
  for (const path of touched) {
    const parts = path.split('/').slice(0, -1);
    for (let up = 0; up <= parts.length; up++) {
      const folder = parts.slice(0, parts.length - up).join('/');
      home.set(folder, Math.min(up, home.get(folder) ?? Infinity));
    }
  }
  const distance = (path: string) => {
    const parts = path.split('/').slice(0, -1);
    for (let up = 0; up <= parts.length; up++) {
      const known = home.get(parts.slice(0, parts.length - up).join('/'));
      if (known !== undefined) return up + known;
    }
    return Infinity;
  };
  return files.map((path, i) => ({ path, i, d: distance(path) })).sort((a, b) => a.d - b.d || a.i - b.i).map((f) => f.path);
}
