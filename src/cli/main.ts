import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { createAnonymizer } from '../film/anonymize.ts';
import { direct } from '../film/direct.ts';
import type { Lang } from '../film/types.ts';
import { readSession } from '../log/read.ts';
import { findSession, listSessions, projectsDir, type SessionInfo } from '../log/sessions.ts';
import { readBackdrop } from './backdrop.ts';
import { isFilm, renderHtml } from './html.ts';
import { takeStill } from './still.ts';

const HELP = `cranelapse: a Claude Code session as a small 3D company at work

  cranelapse                   pick one of your recent sessions
  cranelapse --latest          take the newest one
  cranelapse <id | file.jsonl> take this one
  cranelapse --list            show recent sessions and their ids

Output
  -o, --out <file>      HTML file to write (default: cranelapse.html)
      --still <file>    also write a PNG of the finished city (needs Chrome)
      --no-open         don't open the browser

Film
      --title <text>    title of the film
      --tasks           show the short task titles of subagents
      --chapters <a|b>  chapter names, separated by |
      --seconds <n>     longest film, 15 to 600 (default: 75)
      --lang <en|de>    language of the player (default: en)

Privacy
      --anonymize       replace file and folder names with random words
      --no-backdrop     leave out files the session never touched

The film holds file names, actions, times and line counts. It never holds
prompts, code, commands or output. Task titles of subagents stay out too,
unless you ask for them with --tasks. Nothing leaves your machine.`;

/** Set by scripts/build.mjs. */
declare const VERSION: string;

class UsageError extends Error {}

async function main(): Promise<void> {
  let parsed;
  try {
    parsed = parseArgs({
      allowPositionals: true,
      options: {
        out: { type: 'string', short: 'o', default: 'cranelapse.html' },
        still: { type: 'string' },
        'no-open': { type: 'boolean', default: false },
        latest: { type: 'boolean', default: false },
        list: { type: 'boolean', default: false },
        title: { type: 'string' },
        tasks: { type: 'boolean', default: false },
        chapters: { type: 'string' },
        seconds: { type: 'string', default: '75' },
        lang: { type: 'string', default: 'en' },
        anonymize: { type: 'boolean', default: false },
        'no-backdrop': { type: 'boolean', default: false },
        help: { type: 'boolean', short: 'h', default: false },
        version: { type: 'boolean', short: 'v', default: false },
      },
    });
  } catch (error) { throw new UsageError((error as Error).message); }
  const { values, positionals } = parsed;
  if (values.help) return console.log(HELP);
  if (values.version) return console.log(VERSION);
  if (positionals.length > 1) throw new UsageError('One session at a time, please.');
  const seconds = Number(values.seconds);
  if (!(seconds >= 15 && seconds <= 600)) throw new UsageError('--seconds takes a number from 15 to 600.');
  if (values.lang !== 'en' && values.lang !== 'de') throw new UsageError('--lang takes en or de.');
  if (values.tasks && values.anonymize) throw new UsageError('--tasks shows text from the log, so it does not go with --anonymize.');
  if (!/\.html?$/i.test(values.out)) throw new UsageError('--out takes an .html file.');
  if (values.still && !/\.png$/i.test(values.still)) throw new UsageError('--still takes a .png file.');
  const out = resolve(values.out);
  if (existsSync(out) && !isFilm(readFileSync(out, 'utf8'))) throw new UsageError(`${out} exists and is not a Cranelapse film. Choose another --out.`);
  if (values.list) return list();

  const file = await choose(positionals[0], values.latest);
  if (!file) return;
  const { timeline, root } = await readSession(file);
  if (!timeline.events.length) throw new UsageError('Nothing to build: this session used no tools that Cranelapse can show.');

  const touched = new Set(timeline.files.map((f) => f.path));
  const backdrop = values['no-backdrop'] ? [] : readBackdrop(root, touched, 160);
  const film = direct(timeline, {
    title: values.title ?? (values.lang === 'de' ? 'Eine Claude-Code-Session' : 'A Claude Code session'),
    lang: values.lang as Lang,
    maxSeconds: seconds,
    chapterTitles: values.chapters?.split('|').map((s) => s.trim()),
    backdrop,
    taskTitles: values.tasks,
    ...(values.anonymize && { rename: createAnonymizer() }),
  });

  const html = renderHtml(film);
  writeFileSync(out, html);
  console.log(`${out}\n${Math.round(film.length)} s film, ${film.chapters.length} chapters, ${touched.size} files touched, ${film.workers.length} helpers, ${Math.round(html.length / 1024)} KB`);
  console.log(`Chapters: ${film.chapters.map((c, i) => `${i + 1}. ${c.title}`).join(' | ')}`);
  if (backdrop.length) console.log(`${backdrop.length} untouched files stand in the background, without names.`);
  if (timeline.outside) console.log(`${timeline.outside} actions outside the project folder were left out.`);
  console.log(values.anonymize ? 'File names are anonymized.' : 'File names are readable. Use --anonymize before sharing private work.');
  if (values.still) { await takeStill(out, values.still); console.log(resolve(values.still)); }
  if (!values['no-open']) open(out);
}

async function choose(wanted: string | undefined, latest: boolean): Promise<string | undefined> {
  if (wanted && existsSync(wanted)) return resolve(wanted);
  if (wanted) {
    if (/[\\/]|\.jsonl$/.test(wanted)) throw new UsageError(`No file at ${wanted}`);
    const hits = findSession(wanted);
    if (hits.length === 1) return hits[0]!.file;
    throw new UsageError(hits.length ? `${hits.length} sessions start with ${wanted}. Add a few more characters.` : `No session starts with ${wanted}`);
  }
  const sessions = listSessions(latest ? 1 : 15);
  if (!sessions.length) throw new UsageError(`No Claude Code sessions in ${projectsDir()}`);
  if (latest) return sessions[0]!.file;
  if (!process.stdin.isTTY) throw new UsageError('Pass a session id, a session file or --latest. --list shows recent sessions.');
  sessions.forEach((s, i) => console.log(`${String(i + 1).padStart(3)}  ${row(s)}`));
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = (await rl.question('\nWhich session? [1] ')).trim() || '1';
    const pick = sessions[Number(answer) - 1];
    if (!pick) throw new UsageError(`Pick a number from 1 to ${sessions.length}.`);
    return pick.file;
  } finally { rl.close(); }
}

function list(): void {
  const sessions = listSessions(15);
  if (!sessions.length) throw new UsageError(`No Claude Code sessions in ${projectsDir()}`);
  for (const s of sessions) console.log(`${s.id}  ${row(s)}`);
}

function row(s: SessionInfo): string {
  const when = s.modified.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  return `${when}  ${s.project.slice(0, 22).padEnd(22)}  ${s.hint.slice(0, 60)}`;
}

function open(file: string): void {
  const [command, args] = process.platform === 'darwin' ? ['open', [file]]
    : process.platform === 'win32' ? ['explorer.exe', [file]] : ['xdg-open', [file]];
  const child = spawn(command as string, args as string[], { stdio: 'ignore', detached: true });
  child.on('error', () => console.log('Open the file in your browser to watch it.'));
  child.unref();
}

main().catch((error: Error) => {
  console.error(error instanceof UsageError ? `${error.message}\nRun cranelapse --help for all options.` : error);
  process.exitCode = 1;
});
