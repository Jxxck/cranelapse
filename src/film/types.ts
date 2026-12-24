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
  | 'web' | 'delegate' | 'report';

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
  /** Who did it: index into `Timeline.workers`. Missing for the main chat. */
  who?: number;
  /** The worker a `delegate` hands a task to. */
  to?: number;
}

/** A subagent or a background command: someone the main chat, or another worker, put to work. */
export interface Worker {
  kind: 'agent' | 'task';
  /** Built-in agent type. Names of custom agents are private and stay out. */
  role?: string;
  /** The short task description from the log. The exporter drops it unless asked. */
  title?: string;
  /** Who gave the first task. Missing for the main chat. */
  by?: number;
  /** What a background command does. */
  action?: Action;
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
  workers: Worker[];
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
  /** Index into `files`. */
  f?: number;
  add?: number;
  del?: number;
  /** Lines before and after. */
  from?: number;
  to?: number;
  x?: 1;
  v?: Verdict;
  b?: number[];
  /** Who did it: index into `workers`. Missing for the main chat. */
  w?: number;
  /** The worker a `delegate` hands a task to. */
  o?: number;
}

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
  files: { name: string; lines: number }[];
  /** Line counts of files the session never touched. They have no names here. */
  rest: number[];
  events: FilmEvent[];
  chapters: Chapter[];
  workers: Worker[];
}
