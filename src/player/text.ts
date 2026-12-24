import type { FilmEvent, Lang } from '../film/types.ts';

const en = {
  play: 'Play', pause: 'Pause', watch: 'Watch the build', again: 'Watch again', speed: 'Speed', timeline: 'Timeline',
  previous: 'Previous chapter', next: 'Next chapter', fullscreen: 'Full screen',
  noWebgl: 'This film needs WebGL. Turn on hardware acceleration or try another browser.',
  read: 'Reading', edit: 'Building on', create: 'New building:', search: 'Searching the code', test: 'Running the tests',
  pass: 'Tests passed', fail: 'Tests failed', build: 'Running a build', commit: 'Committing the work', command: 'Running a command',
  web: 'Looking something up online', delegate: 'Calling in a subagent', failed: 'That did not work', sub: 'Subagent', real: 'Session time',
};
const de: typeof en = {
  play: 'Abspielen', pause: 'Pause', watch: 'Baustelle ansehen', again: 'Noch mal ansehen', speed: 'Tempo', timeline: 'Zeitleiste',
  previous: 'Voriges Kapitel', next: 'Nächstes Kapitel', fullscreen: 'Vollbild',
  noWebgl: 'Dieser Film braucht WebGL. Schalte die Hardwarebeschleunigung ein oder nimm einen anderen Browser.',
  read: 'Liest', edit: 'Baut an', create: 'Neues Gebäude:', search: 'Durchsucht den Code', test: 'Tests laufen',
  pass: 'Tests bestanden', fail: 'Tests fehlgeschlagen', build: 'Baut das Projekt', commit: 'Sichert die Arbeit im Commit', command: 'Führt einen Befehl aus',
  web: 'Schlägt etwas online nach', delegate: 'Holt einen Subagenten dazu', failed: 'Das hat nicht geklappt', sub: 'Subagent', real: 'Session-Zeit',
};
export const words = { en, de };

export function duration(seconds: number, lang: Lang): string {
  const m = Math.round(seconds / 60);
  if (seconds < 90) return lang === 'de' ? `${Math.round(seconds)} Sekunden` : `${Math.round(seconds)} seconds`;
  if (m < 60) return lang === 'de' ? `${m} Minuten` : `${m} minutes`;
  return `${Math.floor(m / 60)} ${lang === 'de' ? 'Std.' : 'h'} ${m % 60} min`;
}

export function clock(seconds: number): string {
  const s = Math.floor(seconds);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
}

/** One line for the poster: what happened, in plain words. */
export function summary(events: FilmEvent[], lang: Lang): string {
  const ok = events.filter((e) => !e.x);
  const work = ok.filter((e) => e.a === 'edit' || e.a === 'create');
  const files = new Set(work.map((e) => e.f)).size;
  const tests = events.filter((e) => e.v === 'pass' || e.v === 'fail');
  const fails = tests.filter((e) => e.v === 'fail').length;
  const good = tests.at(-1)?.v === 'pass';
  const n = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
  if (lang === 'de') {
    const a = work.length ? `${n(work.length, 'Änderung', 'Änderungen')} in ${n(files, 'Datei', 'Dateien')}.` : 'Nur gelesen, nichts geändert.';
    if (!tests.length) return a;
    if (!fails) return `${a} Alle Tests bestanden.`;
    return `${a} Die Tests schlugen ${fails === 1 ? 'einmal' : `${fails}-mal`} fehl${good ? ', am Ende liefen sie durch.' : '.'}`;
  }
  const a = work.length ? `${n(work.length, 'change', 'changes')} in ${n(files, 'file', 'files')}.` : 'Read only, nothing changed.';
  if (!tests.length) return a;
  if (!fails) return `${a} Every test run passed.`;
  return `${a} Tests failed ${fails === 1 ? 'once' : fails === 2 ? 'twice' : `${fails} times`}${good ? ', then passed.' : '.'}`;
}
