/**
 * Two data shapes live here.
 *
 * `Timeline` is what the log reader extracts: real time, real order.
 * `Film` is what ends up inside the exported HTML file. Everything in `Film`
 * is visible to whoever receives the file, so any new field is a privacy decision.
 */

export type Action =
  | 'read' | 'search' | 'edit' | 'create'
  | 'test' | 'build' | 'commit' | 'command'
  | 'web' | 'delegate';

export type Verdict = 'pass' | 'fail' | 'unknown';

export interface TimelineEvent {
  /** Milliseconds since the first event of the session. */
  at: number;
  action: Action;
  /** Index into `Timeline.files`. */
  file?: number;
  /** Lines added and removed by an edit. */
  add?: number;
  del?: number;
  /** Line count of the file after the event, when the log reveals it. */
  lines?: number;
  /** The tool call itself failed. */
  failed?: boolean;
  /** Only for tests. */
  verdict?: Verdict;
  /** Files a failing test points at. */
  blames?: number[];
  /** Run by a subagent. */
  sub?: boolean;
}

export interface TimelineFile {
  /** Path relative to the project root, with forward slashes. */
  path: string;
  /** Line count when the session first met the file. 0 means it did not exist. */
  startLines: number;
}

export interface Timeline {
  files: TimelineFile[];
  events: TimelineEvent[];
  /** Start of each prompt, in milliseconds since the first event. */
  prompts: number[];
  durationMs: number;
  /** Tool calls on files outside the project. Counted, never named. */
  outside: number;
}

export interface FilmEvent {
  /** Seconds in the film. */
  t: number;
  /** Seconds this beat lasts. */
  d: number;
  /** Seconds in the real session. */
  r: number;
  a: Action;
  /** Index into `lots`. */
  f?: number;
  add?: number;
  del?: number;
  /** Lines before and after. */
  from?: number;
  to?: number;
  x?: 1;
  v?: Verdict;
  b?: number[];
  s?: 1;
}

/** A piece of ground for one folder. `name` is null if the session never touched it. */
export interface Plate { x: number; z: number; w: number; d: number; depth: number; name: string | null }

/** A building site for one file. `name` is null for untouched files. */
export interface Lot { x: number; z: number; lines: number; name: string | null; plate: number }

export interface Chapter { t: number; title: string }

export type Lang = 'en' | 'de';

export interface Film {
  version: 1;
  title: string;
  lang: Lang;
  /** Length of the film in seconds. */
  length: number;
  /** Length of the real session in seconds. */
  real: number;
  plates: Plate[];
  lots: Lot[];
  events: FilmEvent[];
  chapters: Chapter[];
}
