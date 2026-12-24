import type { Film, FilmEvent } from '../film/types.ts';
import { captions, clamp } from './state.ts';

const COLOR = { read: '#6f93ff', edit: '#f2b632', create: '#ffd777', pass: '#3ecf6f', fail: '#ff5545', other: '#8b93a3', hand: '#e58f72' };

function look(e: FilmEvent): { color: string; height: number } {
  if (e.v === 'fail' || e.x) return { color: COLOR.fail, height: e.v ? 1 : 0.55 };
  if (e.v === 'pass') return { color: COLOR.pass, height: 1 };
  if (e.a === 'create' || e.a === 'edit') return { color: COLOR[e.a], height: clamp(0.3 + Math.sqrt((e.add ?? 0) + (e.del ?? 0)) / 14, 0.3, 0.9) };
  if (e.a === 'delegate' || e.a === 'report') return { color: COLOR.hand, height: 0.5 };
  if (e.a === 'read') return { color: COLOR.read, height: 0.22 };
  return { color: COLOR.other, height: 0.14 };
}

/** The timeline is a skyline of its own: each bar is a beat, its height is how much was built. */
export function drawSkyline(canvas: HTMLCanvasElement, film: Film, t: number) {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  const ratio = Math.min(3, devicePixelRatio || 1);
  if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
    canvas.width = Math.round(w * ratio); canvas.height = Math.round(h * ratio);
  }
  const g = canvas.getContext('2d')!;
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
  g.clearRect(0, 0, w, h);
  const x = (s: number) => (s / film.length) * w;
  const floor = h - 5;
  // Long sessions have more beats than pixels, so show the most important one per slot.
  for (const { t: start, event: e } of captions(film.events, (3.5 / w) * film.length)) {
    const { color, height } = look(e);
    g.globalAlpha = start <= t ? 1 : 0.34;
    g.fillStyle = color;
    g.fillRect(x(start), floor - height * (floor - 3), Math.max(2.5, x(e.d) - 1), height * (floor - 3));
  }
  g.globalAlpha = 1;
  film.chapters.forEach((c, i) => {
    const from = x(c.t) + (i ? 1.5 : 0);
    const to = x(film.chapters[i + 1]?.t ?? film.length) - 1.5;
    g.fillStyle = '#4a5160';
    g.fillRect(from, h - 3, Math.max(1, to - from), 3);
    if (t > c.t) { g.fillStyle = '#f7f8f6'; g.fillRect(from, h - 3, Math.max(0, Math.min(to, x(t)) - from), 3); }
  });
  g.fillStyle = '#f7f8f6';
  g.fillRect(clamp(x(t) - 1, 0, w - 2), 0, 2, h);
}
