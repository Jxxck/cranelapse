import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

function findChrome(): string | undefined {
  if (process.env.CRANELAPSE_CHROME) return process.env.CRANELAPSE_CHROME;
  const fixed = process.platform === 'darwin'
    ? ['Google Chrome', 'Chromium', 'Microsoft Edge', 'Brave Browser'].map((n) => `/Applications/${n}.app/Contents/MacOS/${n}`)
    : process.platform === 'win32'
      ? [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean)
        .flatMap((d) => [join(d!, 'Google/Chrome/Application/chrome.exe'), join(d!, 'Microsoft/Edge/Application/msedge.exe')])
      : [];
  const hit = fixed.find((p) => existsSync(p));
  if (hit || process.platform === 'win32') return hit;
  for (const name of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge']) {
    const r = spawnSync('which', [name], { encoding: 'utf8' });
    if (r.status === 0) return r.stdout.trim();
  }
  return undefined;
}

/** Photographs the finished city with a Chrome that is already installed. */
export async function takeStill(html: string, png: string): Promise<void> {
  const chrome = findChrome();
  if (!chrome) throw new Error('A still needs Chrome, Chromium or Edge. Install one, or set CRANELAPSE_CHROME to its path.');
  const profile = mkdtempSync(join(tmpdir(), 'cranelapse-'));
  try {
    // The dead proxy keeps Chrome's own update checks offline. The film itself is a local file.
    const args = ['--headless=new', '--hide-scrollbars', '--mute-audio', '--no-first-run', '--proxy-server=127.0.0.1:9', '--enable-unsafe-swiftshader',
      `--user-data-dir=${profile}`, '--window-size=1600,900', '--virtual-time-budget=4000', `--screenshot=${resolve(png)}`];
    if (process.getuid?.() === 0) args.push('--no-sandbox'); // Chrome refuses to start as root otherwise
    const child = spawn(chrome, [...args, pathToFileURL(resolve(html)).href + '?still=1'], { stdio: 'ignore' });
    const timer = setTimeout(() => child.kill(), 60_000);
    await new Promise<void>((done, fail) => { child.on('error', fail); child.on('exit', () => done()); });
    clearTimeout(timer);
    if (!existsSync(png)) throw new Error('Chrome did not produce a still.');
  } finally {
    rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  }
}
