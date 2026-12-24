// Films a replay to video by stepping its clock, so every frame is exact however slow the machine is.
// Usage: node scripts/film.mjs <replay.html> <out.gif|out.mp4> [--size 960x540] [--fps 15] [--speed 1] [--cut 3-9,14-18]
// A whole film at normal speed gets its soundtrack when the output is an MP4.
// --width scales a GIF down after filming.
// Needs ffmpeg and Playwright (npm i -g playwright), which are deliberately not dependencies.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';

const { values, positionals: [file, out] } = parseArgs({ allowPositionals: true, options: {
  size: { type: 'string', default: '960x540' }, fps: { type: 'string', default: '15' },
  speed: { type: 'string', default: '1' }, cut: { type: 'string' }, width: { type: 'string', default: '720' },
} });
if (!file || !out) { console.error('Usage: node scripts/film.mjs <replay.html> <out.gif|out.mp4>'); process.exit(2); }
const [width, height] = values.size.split('x').map(Number);
const fps = Number(values.fps);

const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
const open = async () => {
  const page = await browser.newPage({ viewport: { width, height } });
  await page.goto(pathToFileURL(resolve(file)).href);
  await page.waitForFunction('window.cranelapse');
  return page;
};
const pages = await Promise.all([open(), open(), open()]);
const length = await pages[0].evaluate('window.cranelapse.film.length');
const cuts = values.cut ? values.cut.split(',').map((c) => c.split('-').map(Number)) : [[0, length]];
const times = cuts.flatMap(([from, to]) => Array.from({ length: Math.round(((to - from) * fps) / Number(values.speed)) }, (_, i) => from + (i / fps) * Number(values.speed)));

const palette = `scale=${Number(values.width)}:-2:flags=lanczos,split[a][b];[a]palettegen=max_colors=256:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle`;

let track;
if (out.endsWith('.mp4') && !values.cut && Number(values.speed) === 1) {
  const raw = await pages[0].evaluate(async () => {
    const { channels: [left, right] } = await window.cranelapse.soundtrack(44100);
    const both = new Int16Array(left.length * 2);
    for (let i = 0; i < left.length; i++) { both[i * 2] = Math.max(-1, Math.min(1, left[i])) * 32767; both[i * 2 + 1] = Math.max(-1, Math.min(1, right[i])) * 32767; }
    const bytes = new Uint8Array(both.buffer); let text = '';
    for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return btoa(text);
  });
  track = join(tmpdir(), `cranelapse-${process.pid}.pcm`);
  writeFileSync(track, Buffer.from(raw, 'base64'));
}
const args = out.endsWith('.gif') ? ['-vf', palette, '-loop', '0'] : ['-c:v', 'libx264', '-crf', '20', '-pix_fmt', 'yuv420p', '-movflags', '+faststart'];
const ffmpeg = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(fps), '-i', '-', ...(track ? ['-f', 's16le', '-ar', '44100', '-ac', '2', '-i', track, '-c:a', 'aac', '-b:a', '160k', '-shortest'] : []), ...args, out], { stdio: ['pipe', 'inherit', 'inherit'] });

for (let i = 0; i < times.length; i += pages.length) {
  const frames = await Promise.all(pages.map(async (page, k) => {
    if (i + k >= times.length) return undefined;
    await page.evaluate((t) => window.cranelapse.render(t), times[i + k]);
    return page.screenshot({ type: 'jpeg', quality: 95 });
  }));
  for (const frame of frames) if (frame && !ffmpeg.stdin.write(frame)) await once(ffmpeg.stdin, 'drain');
}
ffmpeg.stdin.end();
const [code] = await once(ffmpeg, 'close');
await browser.close();
if (track) rmSync(track);
console.log(`${times.length} frames, ${out}`);
process.exit(code ?? 1);
