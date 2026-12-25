import { readFileSync } from 'node:fs';
import type { Film } from '../film/types.ts';

const escape = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Tells our own exports from other pages, so that --out never replaces someone's index.html. */
export const isFilm = (html: string) => html.includes('Made with Cranelapse.');

/** Puts film and player into one HTML file. Functions as replacers, because `$&` in code is not a pattern. */
export function renderHtml(film: Film, template = readFileSync(new URL('./player.html', import.meta.url), 'utf8')): string {
  const data = JSON.stringify(film).replace(/</g, '\\u003c');
  return template
    .replace('{{LANG}}', () => film.lang)
    .replace('{{TITLE}}', () => escape(film.title))
    .replace('{{FILM}}', () => data);
}
