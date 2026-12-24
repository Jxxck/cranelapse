import { basename } from 'node:path/posix';
import { INTRO, OUTRO } from './timing.ts';
import type { Chapter, Film, FilmEvent, Lang, Timeline, TimelineEvent } from './types.ts';

export interface DirectOptions {
  title: string;
  lang: Lang;
  /** Longest film in seconds. Short sessions end earlier. */
  maxSeconds: number;
  /** Names for the chapters, in order. */
  chapterTitles?: string[];
  /** Line counts of untouched files, shown as nameless buildings. */
  backdrop?: number[];
  rename?: (path: string) => string;
  /** Keep the short task descriptions of subagents and background commands. */
  taskTitles?: boolean;
}

const CHAPTER_PAUSE = 1.1;

/** How long a beat wants to be on screen, and whether it resists being shortened. */
function pace(e: TimelineEvent): { seconds: number; key: boolean } {
  if (e.action === 'test') {
    if (e.verdict === 'fail') return { seconds: 2.4, key: true };
    if (e.verdict === 'pass') return { seconds: 2.8, key: true };
    return { seconds: 1, key: false };
  }
  // Handovers are the plot of a session with subagents, so they stay visible in long ones too.
  if (e.action === 'delegate') return { seconds: 1.3, key: true };
  if (e.action === 'report') return { seconds: 1.5, key: true };
  if (e.failed) return { seconds: 1.1, key: false };
  switch (e.action) {
    case 'create': return { seconds: 1.5, key: false };
    case 'edit': return { seconds: 1.2, key: false };
    case 'commit': return { seconds: 1.2, key: false };
    case 'read': return { seconds: 0.55, key: false };
    default: return { seconds: 0.6, key: false };
  }
}

/** Turns a real session into a film: hours become seconds, and the moments that matter keep their weight. */
export function direct(timeline: Timeline, options: DirectOptions): Film {
  const rename = options.rename ?? ((p: string) => p);
  const names = timeline.files.map((f) => rename(f.path));
  // Every prompt that led to work opens a chapter.
  const starts: number[] = [];
  timeline.prompts.forEach((at, i) => {
    const next = timeline.prompts[i + 1] ?? Infinity;
    const first = timeline.events.findIndex((e) => e.at >= at && e.at < next);
    if (first !== -1) starts.push(first);
  });
  if (starts[0] !== 0 && timeline.events.length) starts.unshift(0);

  const beats = timeline.events.map(pace);
  const fixed = INTRO + OUTRO;
  const total = (s: number) => {
    const pause = CHAPTER_PAUSE * Math.sqrt(s);
    return beats.reduce((sum, b) => sum + b.seconds * (b.key ? Math.sqrt(s) : s), pause * Math.max(0, starts.length - 1));
  };
  const room = Math.max(5, options.maxSeconds - fixed);
  let scale = 1;
  if (total(1) > room) {
    let lo = 0; let hi = 1;
    for (let i = 0; i < 40; i++) { scale = (lo + hi) / 2; if (total(scale) > room) hi = scale; else lo = scale; }
  }

  const lines = timeline.files.map((f) => f.startLines);
  const events: FilmEvent[] = [];
  const chapters: Chapter[] = [];
  let t = INTRO;
  timeline.events.forEach((e, i) => {
    const chapter = starts.indexOf(i);
    if (chapter !== -1) {
      if (chapter > 0) t += CHAPTER_PAUSE * Math.sqrt(scale);
      const span = timeline.events.slice(i, starts[chapter + 1]);
      chapters.push({
        t: chapter === 0 ? 0 : round(t - CHAPTER_PAUSE * Math.sqrt(scale) * 0.6),
        title: options.chapterTitles?.[chapter] ?? subject(span, names, options.lang),
      });
    }
    const beat = beats[i]!;
    const d = beat.seconds * (beat.key ? Math.sqrt(scale) : scale);
    const event: FilmEvent = { t: round(t), d: round(d), r: Math.round(e.at / 1000), a: e.action };
    if (e.file !== undefined) {
      event.f = e.file;
      event.from = lines[e.file]!;
      const change = (e.add ?? 0) - (e.del ?? 0);
      if (!e.failed) lines[e.file] = e.lines ?? Math.max(0, event.from + change);
      event.to = lines[e.file]!;
    }
    if (e.add) event.add = e.add;
    if (e.del) event.del = e.del;
    if (e.failed) event.x = 1;
    if (e.verdict) event.v = e.verdict;
    if (e.blames?.length) event.b = e.blames;
    if (e.who !== undefined) event.w = e.who;
    if (e.to !== undefined) event.o = e.to;
    events.push(event);
    t += d;
  });

  return {
    version: 1,
    title: options.title,
    lang: options.lang,
    length: round(t + OUTRO),
    real: Math.round(timeline.durationMs / 1000),
    files: timeline.files.map((f, i) => ({ name: names[i]!, lines: f.startLines })),
    rest: options.backdrop ?? [],
    events, chapters,
    workers: timeline.workers.map(({ title, ...w }) => ({ ...w, ...(options.taskTitles && title && { title: redact(title) }) })),
  };
}

/** Task descriptions are free text, so anything that looks like a key or a full path is struck out. */
export function redact(text: string): string {
  return text
    .replace(/\b(sk|pk|rk|ghp|gho|ghs|github_pat|glpat|xox[a-z]|AKIA|AIza|eyJ)[\w.\-]{8,}/g, '•••')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '•••')
    .replace(/(^|\s)(~|[a-z]:)?[\\/][\w.\-]+[\\/]\S*/gi, '$1•••')
    .replace(/\b(?=\w*\d)(?=\w*[a-z])\w{24,}\b/gi, '•••')
    .replace(/\s+/g, ' ').trim().slice(0, 70);
}

const round = (n: number) => Math.round(n * 1000) / 1000;

/** Names a chapter after what happened in it. The prompt itself stays private. */
function subject(events: TimelineEvent[], names: string[], lang: Lang): string {
  const score = new Map<number, number>();
  for (const e of events) {
    if (e.file === undefined || e.failed) continue;
    const weight = e.action === 'read' ? 1 : 10 + (e.add ?? 0) + (e.del ?? 0);
    score.set(e.file, (score.get(e.file) ?? 0) + weight);
  }
  const top = [...score].sort((a, b) => b[1] - a[1])[0];
  if (top) return basename(names[top[0]]!);
  if (events.some((e) => e.action === 'test')) return 'Tests';
  return lang === 'de' ? 'Umsehen' : 'Looking around';
}
