import { createReadStream, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import type { Timeline, TimelineEvent, TimelineFile, Action } from '../film/types.ts';
import { classifyCommand, judgeTest } from './verdict.ts';

/**
 * Reads a Claude Code session log.
 *
 * The log holds everything: prompts, code, command output, system prompts, API
 * requests. This reader is an allowlist. It pulls out paths, line counts,
 * timestamps and outcomes, and forgets the rest. Nothing is copied by default.
 */

type Json = Record<string, unknown>;
const obj = (v: unknown): Json | undefined => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : undefined);
const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

export function countLines(text: string): number {
  if (!text) return 0;
  let n = 0;
  for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) n++;
  return text.endsWith('\n') ? n : n + 1;
}

const slashes = (p: string) => p.replaceAll('\\', '/').replace(/\/+$/, '');

/** Path relative to root, or undefined if it lies outside. */
export function relativeTo(root: string, path: string): string | undefined {
  let p = slashes(path);
  const r = slashes(root);
  if (/^([a-z]:)?\//i.test(p)) {
    const windows = /^[a-z]:/i.test(r);
    const inside = windows ? p.toLowerCase().startsWith(r.toLowerCase() + '/') : p.startsWith(r + '/');
    if (!inside) return undefined;
    p = p.slice(r.length + 1);
  }
  const parts: string[] = [];
  for (const part of p.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') { if (!parts.pop()) return undefined; } else parts.push(part);
  }
  return parts.length ? parts.join('/') : undefined;
}

/** True for text a person typed, false for notes the CLI writes in the user's name. */
function isPrompt(row: Json): boolean {
  if (row.isMeta || row.isSidechain || row.isCompactSummary || row.isVisibleInTranscriptOnly) return false;
  const content = obj(row.message)?.content;
  let text = '';
  if (typeof content === 'string') text = content;
  else if (Array.isArray(content)) {
    if (content.some((b) => obj(b)?.type === 'tool_result')) return false;
    if (content.some((b) => obj(b)?.type === 'image')) return true;
    text = content.map((b) => str(obj(b)?.text) ?? '').join('\n');
  }
  text = text.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '').trim();
  return text !== '' && !/^(<(local-command|bash-|task-notification|user-memory)|\[Request interrupted)/.test(text);
}

function resultText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map((b) => str(obj(b)?.text) ?? '').join('\n');
  return '';
}

interface Call { name: string; input: Json; sub: boolean }

export class LogReader {
  private files: TimelineFile[] = [];
  private known: boolean[] = [];
  private byPath = new Map<string, number>();
  private events: TimelineEvent[] = [];
  private prompts: number[] = [];
  private calls = new Map<string, Call>();
  private seen = new Set<string>();
  private edited: number[] = [];
  private outside = 0;

  constructor(private root?: string) {}

  /** The project folder: the first working directory the log mentions. */
  get projectRoot(): string | undefined { return this.root; }

  add(line: string): void {
    if (!line.trim()) return;
    let row: Json | undefined;
    try { row = obj(JSON.parse(line)); } catch { return; } // half-written last line of a live session
    if (!row || (row.type !== 'user' && row.type !== 'assistant')) return;

    // Resumed sessions repeat rows.
    const id = str(row.uuid);
    if (id) { if (this.seen.has(id)) return; this.seen.add(id); }

    this.root ??= str(row.cwd);
    const at = Date.parse(str(row.timestamp) ?? '');
    if (Number.isNaN(at)) return;
    const content = obj(row.message)?.content;

    if (row.type === 'assistant') {
      if (!Array.isArray(content)) return;
      for (const raw of content) {
        const block = obj(raw);
        const callId = str(block?.id);
        const name = str(block?.name);
        if (block?.type !== 'tool_use' || !callId || !name) continue;
        this.calls.set(callId, { name, input: obj(block.input) ?? {}, sub: !!row.isSidechain });
      }
      return;
    }

    if (isPrompt(row)) { this.prompts.push(at); return; }
    if (!Array.isArray(content)) return;
    for (const raw of content) {
      const block = obj(raw);
      const callId = str(block?.tool_use_id);
      if (block?.type !== 'tool_result' || !callId) continue;
      const call = this.calls.get(callId);
      this.calls.delete(callId);
      if (call) this.finish(call, at, block, obj(row.toolUseResult));
    }
  }

  private finish(call: Call, at: number, block: Json, result: Json | undefined): void {
    const failed = block.is_error === true;
    const push = (action: Action, more: Partial<TimelineEvent> = {}) =>
      this.events.push({ at, action, ...(failed && { failed }), ...(call.sub && { sub: true }), ...more });
    const { input } = call;

    switch (call.name) {
      case 'Read': case 'Edit': case 'MultiEdit': case 'Write': case 'NotebookEdit': {
        const path = str(input.file_path) ?? str(input.notebook_path);
        if (!path) return;
        const rel = this.root ? relativeTo(this.root, path) : undefined;
        if (!rel) { this.outside++; return; }
        const reading = call.name === 'Read';
        if (failed) {
          // The user said no, or the file was not there. Only blame a building that exists.
          if (/doesn't want to (proceed|take this action)|rejected/i.test(resultText(block.content))) return;
          const file = this.byPath.get(rel);
          push(reading ? 'read' : 'edit', file === undefined ? {} : { file });
          return;
        }
        if (reading) {
          const lines = num(obj(result?.file)?.totalLines);
          push('read', { file: this.file(rel, lines), ...(lines !== undefined && { lines }) });
          return;
        }
        this.edit(call, rel, result, push);
        return;
      }
      case 'Bash': case 'PowerShell': {
        const command = str(input.command) ?? '';
        const action = classifyCommand(command);
        if (action !== 'test') { push(action); return; }
        const output = [str(result?.stdout), str(result?.stderr), resultText(block.content)].filter(Boolean).join('\n');
        const verdict = judgeTest(command, output, failed);
        push('test', { failed: undefined, verdict, ...(verdict === 'fail' && { blames: this.blame(output) }) });
        if (verdict === 'pass') this.edited = [];
        return;
      }
      case 'Grep': case 'Glob': case 'LS': case 'ToolSearch':
        if (call.name !== 'ToolSearch') push('search');
        return;
      case 'WebFetch': case 'WebSearch': push('web'); return;
      case 'Agent': case 'Task': push('delegate'); return;
    }
  }

  private edit(call: Call, rel: string, result: Json | undefined, push: (a: Action, m?: Partial<TimelineEvent>) => void): void {
    let add = 0;
    let del = 0;
    const hunks = Array.isArray(result?.structuredPatch) ? result.structuredPatch : [];
    for (const hunk of hunks) {
      const lines = obj(hunk)?.lines;
      if (!Array.isArray(lines)) continue;
      for (const l of lines) { if (typeof l === 'string') { if (l[0] === '+') add++; else if (l[0] === '-') del++; } }
    }
    const original = str(result?.originalFile);
    let before = original === undefined ? undefined : countLines(original);
    let after: number | undefined;

    if (call.name === 'Write') {
      after = countLines(str(call.input.content) ?? '');
      const isNew = result?.type === 'create' || (result?.type === undefined && !this.byPath.has(rel));
      if (isNew) { before = 0; add = after; del = 0; }
    } else if (!hunks.length) {
      const pairs = Array.isArray(call.input.edits) ? call.input.edits : [call.input];
      for (const p of pairs) {
        del += countLines(str(obj(p)?.old_string) ?? '');
        add += countLines(str(obj(p)?.new_string) ?? str(obj(p)?.new_source) ?? '');
      }
    }
    if (after === undefined && before !== undefined) after = Math.max(0, before + add - del);

    const file = this.file(rel, before);
    this.edited = [file, ...this.edited.filter((f) => f !== file)].slice(0, 3);
    push(before === 0 ? 'create' : 'edit', { file, add, del, ...(after !== undefined && { lines: after }) });
  }

  private file(path: string, lines: number | undefined): number {
    let i = this.byPath.get(path);
    if (i === undefined) {
      i = this.files.push({ path, startLines: lines ?? 60 }) - 1;
      this.byPath.set(path, i);
      this.known.push(lines !== undefined);
    } else if (!this.known[i] && lines !== undefined) {
      this.files[i]!.startLines = lines;
      this.known[i] = true;
    }
    return i;
  }

  /** Which buildings turn red: files the output names, else what was just edited. */
  private blame(output: string): number[] {
    const hits = new Set<number>();
    for (const [token] of output.matchAll(/[\w@.\-/\\:[\]()]+\.[a-z]\w{0,4}/gi)) {
      const clean = token.replace(/^\(|^file:\/\//g, '');
      const rel = this.root ? relativeTo(this.root, clean) : undefined;
      const file = rel === undefined ? undefined : this.byPath.get(rel);
      if (file !== undefined) hits.add(file);
      if (hits.size >= 6) break;
    }
    for (const f of this.edited) if (hits.size < 6) hits.add(f);
    return [...hits];
  }

  timeline(): Timeline {
    const events = this.events.sort((a, b) => a.at - b.at);
    const start = Math.min(events[0]?.at ?? Infinity, this.prompts[0] ?? Infinity);
    const end = events.at(-1)?.at ?? start;
    return {
      files: this.files,
      events: events.map((e) => ({ ...e, at: e.at - start })),
      prompts: this.prompts.sort((a, b) => a - b).map((p) => p - start),
      durationMs: Number.isFinite(start) ? end - start : 0,
      outside: this.outside,
    };
  }
}

/** Reads a session file and the logs of its subagents, which sit in a folder next to it. */
export async function readSession(file: string): Promise<{ timeline: Timeline; root: string | undefined }> {
  const reader = new LogReader();
  const feed = async (path: string) => {
    for await (const line of createInterface({ input: createReadStream(path, 'utf8'), crlfDelay: Infinity })) reader.add(line);
  };
  await feed(file);
  const dir = join(file.replace(/\.jsonl$/, ''), 'subagents');
  if (existsSync(dir)) {
    for (const name of readdirSync(dir).sort()) if (/^agent-.*\.jsonl$/.test(name)) await feed(join(dir, name));
  }
  return { timeline: reader.timeline(), root: reader.projectRoot };
}
