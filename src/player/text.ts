import type { Film, FilmEvent, Lang, Worker } from '../film/types.ts';

const en = {
  play: 'Play', pause: 'Pause', watch: 'Watch the team', again: 'Watch again', speed: 'Speed', timeline: 'Timeline',
  previous: 'Previous chapter', next: 'Next chapter', fullscreen: 'Full screen', mute: 'Turn sound off', unmute: 'Turn sound on',
  noWebgl: 'This film needs WebGL. Turn on hardware acceleration or try another browser.',
  read: 'Reading', edit: 'Building on', create: 'New floor:', search: 'Searching the code', test: 'Running the tests',
  pass: 'Tests passed', fail: 'Tests failed', build: 'Running a build', commit: 'Committing the work', command: 'Running a command',
  web: 'Looking something up online', delegate: 'Handing out a task', report: 'Handing in the result', failed: 'That did not work',
  main: 'Main chat', agent: 'Subagent', task: 'Background task', onMyWay: 'On it', real: 'Session time',
};
const de: typeof en = {
  play: 'Abspielen', pause: 'Pause', watch: 'Team zusehen', again: 'Noch mal ansehen', speed: 'Tempo', timeline: 'Zeitleiste',
  previous: 'Voriges Kapitel', next: 'Nächstes Kapitel', fullscreen: 'Vollbild', mute: 'Ton ausschalten', unmute: 'Ton einschalten',
  noWebgl: 'Dieser Film braucht WebGL. Schalte die Hardwarebeschleunigung ein oder nimm einen anderen Browser.',
  read: 'Liest', edit: 'Baut an', create: 'Neue Etage:', search: 'Durchsucht den Code', test: 'Tests laufen',
  pass: 'Tests bestanden', fail: 'Tests fehlgeschlagen', build: 'Baut das Projekt', commit: 'Sichert die Arbeit im Commit', command: 'Führt einen Befehl aus',
  web: 'Schlägt etwas online nach', delegate: 'Verteilt eine Aufgabe', report: 'Gibt das Ergebnis ab', failed: 'Das hat nicht geklappt',
  main: 'Hauptchat', agent: 'Subagent', task: 'Hintergrundaufgabe', onMyWay: 'Bin dran', real: 'Session-Zeit',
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

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** What a helper did, in the few words that fit over its head. */
export function results(events: FilmEvent[], worker: Worker, lang: Lang): string {
  const files = (a: string[]) => new Set(events.filter((e) => a.includes(e.a) && !e.x && e.f !== undefined).map((e) => e.f)).size;
  const read = files(['read']);
  const changed = files(['edit', 'create']);
  const test = events.findLast((e) => e.v === 'pass' || e.v === 'fail')?.v as 'pass' | 'fail' | undefined;
  const parts = [
    read && !changed ? (lang === 'de' ? `${count(read, 'Datei', 'Dateien')} gelesen` : `${count(read, 'file', 'files')} read`) : '',
    changed ? (lang === 'de' ? `${count(changed, 'Datei', 'Dateien')} geändert` : `${count(changed, 'file', 'files')} changed`) : '',
    test ? words[lang][test] : '',
  ].filter(Boolean);
  return parts.join(', ') || (worker.kind === 'task' ? (lang === 'de' ? 'Fertig' : 'Finished') : lang === 'de' ? 'Aufgabe erledigt' : 'Task done');
}

export const waiting = (n: number, lang: Lang) => (lang === 'de' ? `Wartet auf ${count(n, 'Antwort', 'Antworten')}` : `Waiting for ${count(n, 'answer', 'answers')}`);

/** Second line of the poster: who worked. Empty if the main chat was alone. */
export function team(film: Film, lang: Lang): string {
  const agents = film.workers.filter((w) => w.kind === 'agent').length;
  const tasks = film.workers.length - agents;
  const parts = [
    agents ? (lang === 'de' ? count(agents, 'Subagent', 'Subagenten') : count(agents, 'subagent', 'subagents')) : '',
    tasks ? (lang === 'de' ? count(tasks, 'Hintergrundaufgabe', 'Hintergrundaufgaben') : count(tasks, 'background task', 'background tasks')) : '',
  ].filter(Boolean);
  if (!parts.length) return '';
  return lang === 'de' ? `Mit dabei: ${parts.join(' und ')}.` : `With the help of ${parts.join(' and ')}.`;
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
