import { createReadStream, existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import type { Timeline, TimelineEvent, TimelineFile, Action, Worker } from '../film/types.ts';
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

interface Call { id: string; at: number; name: string; input: Json; agent: string | undefined }

/** What Claude Code notes next to a subagent's log. */
export interface AgentMeta { toolUseId?: string; agentType?: string; isBuiltIn?: boolean; description?: string }

/** Event with the log's own ids. They are resolved to worker numbers at the end and never leave this file. */
interface RawEvent extends TimelineEvent { agent?: string | undefined; job?: string }
interface Job { kind: Worker['kind']; at: number; agent: string | undefined; role?: string | undefined; title?: string | undefined; action?: Action; reports: { at: number; failed: boolean; code?: number }[] }

const BUILT_IN = new Set(['Explore', 'Plan', 'general-purpose', 'claude']);

export class LogReader {
  private files: TimelineFile[] = [];
  private known: boolean[] = [];
  private byPath = new Map<string, number>();
  private events: RawEvent[] = [];
  /** Everything handed out, by the id of the tool call that did it. */
  private jobs = new Map<string, Job>();
  /** Agent id or background task id to tool call id. */
  private jobOf = new Map<string, string>();
  private metas = new Map<string, AgentMeta>();
  private prompts: number[] = [];
  private calls = new Map<string, Call>();
  private seen = new Set<string>();
  private edited: number[] = [];
  private outside = 0;

  constructor(private root?: string) {}

  /** The project folder: the first working directory the log mentions. */
  get projectRoot(): string | undefined { return this.root; }

  /** Tells the reader which tool call started an agent. */
  meet(agentId: string, meta: AgentMeta): void {
    this.metas.set(agentId, meta);
    if (meta.toolUseId) this.jobOf.set(agentId, meta.toolUseId);
  }

  add(line: string): void {
    const row = parse(line);
    if (row) this.addRow(row);
  }

  addRow(row: Json): void {
    this.notice(row);
    if ((row.type !== 'user' && row.type !== 'assistant')) return;

    // Resumed sessions repeat rows.
    const id = str(row.uuid);
    if (id) { if (this.seen.has(id)) return; this.seen.add(id); }

    this.root ??= str(row.cwd);
    const at = Date.parse(str(row.timestamp) ?? '');
    if (Number.isNaN(at)) return;
    const content = obj(row.message)?.content;
    const agent = str(row.agentId) ?? (row.isSidechain ? 'sidechain' : undefined);

    if (row.type === 'assistant') {
      if (!Array.isArray(content)) return;
      for (const raw of content) {
        const block = obj(raw);
        const callId = str(block?.id);
        const name = str(block?.name);
        if (block?.type !== 'tool_use' || !callId || !name) continue;
        this.calls.set(callId, { id: callId, at, name, input: obj(block.input) ?? {}, agent });
        if (name === 'Agent' || name === 'Task') this.launch(this.calls.get(callId)!);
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

  private launch(call: Call): void {
    const type = str(call.input.subagent_type);
    this.jobs.set(call.id, { kind: 'agent', at: call.at, agent: call.agent, role: type && BUILT_IN.has(type) ? type : undefined, title: str(call.input.description), reports: [] });
    this.events.push({ at: call.at, action: 'delegate', agent: call.agent, job: call.id });
  }

  /** Background work reports back in a note from the CLI. Only the id, the status and the exit code are read. */
  private notice(row: Json): void {
    const text = row.type === 'queue-operation' && row.operation === 'enqueue' ? str(row.content)
      : row.type === 'attachment' ? str(obj(row.attachment)?.prompt)
      : row.type === 'user' ? str(obj(row.message)?.content) : undefined;
    if (!text?.startsWith('<task-notification>')) return;
    const at = Date.parse(str(row.timestamp) ?? '');
    const id = /<tool-use-id>([^<]+)</.exec(text)?.[1] ?? this.jobOf.get(/<task-id>([^<]+)</.exec(text)?.[1] ?? '');
    const status = /<status>([^<]+)</.exec(text)?.[1];
    const job = id === undefined ? undefined : this.jobs.get(id);
    if (!job || !status || Number.isNaN(at)) return;
    const code = /\(exit code (\d+)\)/.exec(text)?.[1];
    job.reports.push({ at, failed: status !== 'completed' || (code !== undefined && code !== '0'), ...(code !== undefined && { code: Number(code) }) });
  }

  private finish(call: Call, at: number, block: Json, result: Json | undefined): void {
    const failed = block.is_error === true;
    const push = (action: Action, more: Partial<TimelineEvent> = {}) =>
      this.events.push({ at, action, ...(failed && { failed }), ...(call.agent && { agent: call.agent }), ...more });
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
        const taskId = str(result?.backgroundTaskId);
        if (taskId) {
          this.jobOf.set(taskId, call.id);
          this.jobs.set(call.id, { kind: 'task', at: call.at, agent: call.agent, title: str(input.description), action, reports: [] });
          this.events.push({ at: call.at, action: 'delegate', agent: call.agent, job: call.id });
          return;
        }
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
      case 'Agent': case 'Task': {
        const agentId = str(result?.agentId);
        if (agentId) this.jobOf.set(agentId, call.id);
        if (result?.isAsync === true || result?.status === 'async_launched') return;
        this.jobs.get(call.id)?.reports.push({ at, failed });
        return;
      }
      case 'SendMessage': {
        const job = this.jobOf.get(str(input.to) ?? '');
        if (job && !failed) this.events.push({ at: call.at, action: 'delegate', agent: call.agent, job });
        return;
      }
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

  /** Replaces log ids with worker numbers and adds the moments when work comes back. */
  private crew(): { events: TimelineEvent[]; workers: Worker[] } {
    const raw = [...this.events];
    // Older logs name an agent only in its own rows. It still gets a worker.
    for (const e of this.events) {
      if (!e.agent || this.jobs.has(this.jobOf.get(e.agent) ?? '')) continue;
      this.jobOf.set(e.agent, e.agent);
      this.jobs.set(e.agent, { kind: 'agent', at: e.at, agent: undefined, reports: [] });
      raw.push({ at: e.at - 1, action: 'delegate', job: e.agent });
    }
    const order = [...this.jobs].sort((a, b) => a[1].at - b[1].at);
    const index = new Map(order.map(([id], i) => [id, i]));
    const who = (agent: string | undefined) => (agent === undefined ? undefined : index.get(this.jobOf.get(agent) ?? ''));

    for (const [agentId, meta] of this.metas) {
      const job = this.jobs.get(this.jobOf.get(agentId) ?? '');
      if (job && meta.isBuiltIn === true) job.role ??= meta.agentType;
      if (job) job.title ??= meta.description;
    }
    for (const [id, job] of order) {
      const me = index.get(id)!;
      const own = this.events.filter((e) => who(e.agent) === me).map((e) => e.at);
      const briefed = this.events.filter((e) => e.job === id).map((e) => e.at);
      let last = -Infinity;
      // The same note can be in the log up to three times. A second report counts only after new work.
      for (const r of job.reports.sort((a, b) => a.at - b.at)) {
        if (last !== -Infinity && ![...own, ...briefed].some((at) => at > last && at <= r.at)) continue;
        last = r.at;
        // An agent's last tool result can carry the same or a later stamp than its report.
        const at = Math.max(r.at, ...own.filter((o) => o - r.at < 1000));
        if (job.action === 'test' && r.code !== undefined) raw.push({ at, action: 'test', job: id, verdict: r.failed ? 'fail' : 'pass', who: me });
        raw.push({ at, action: 'report', who: me, ...(r.failed && { failed: true }) });
      }
    }
    const events = raw.map(({ agent, job, ...e }): TimelineEvent => {
      const actor = e.who ?? who(agent);
      const to = e.action === 'delegate' && job !== undefined ? index.get(job) : undefined;
      return { ...e, ...(actor !== undefined && { who: actor }), ...(to !== undefined && { to }) };
    }).sort((a, b) => a.at - b.at);
    const workers = order.map(([, job]): Worker => {
      const by = who(job.agent);
      return {
        kind: job.kind, ...(job.role && { role: job.role }), ...(job.title && { title: job.title }),
        ...(by !== undefined && { by }), ...(job.action && { action: job.action }),
      };
    });
    return { events, workers };
  }

  timeline(): Timeline {
    const { events, workers } = this.crew();
    const start = Math.min(events[0]?.at ?? Infinity, this.prompts[0] ?? Infinity);
    const end = events.at(-1)?.at ?? start;
    return {
      files: this.files,
      events: events.map((e) => ({ ...e, at: e.at - start })),
      prompts: this.prompts.sort((a, b) => a - b).map((p) => p - start),
      workers,
      durationMs: Number.isFinite(start) ? end - start : 0,
      outside: this.outside,
    };
  }
}

function parse(line: string): Json | undefined {
  if (!line.trim()) return undefined;
  try { return obj(JSON.parse(line)); } catch { return undefined; } // half-written last line of a live session
}

/** One log file, row by row. `at` never runs backwards, so files can be merged by time. */
async function* rows(path: string): AsyncGenerator<{ at: number; row: Json }> {
  let at = 0;
  for await (const line of createInterface({ input: createReadStream(path, 'utf8'), crlfDelay: Infinity })) {
    const row = parse(line);
    if (!row) continue;
    const stamp = Date.parse(str(row.timestamp) ?? '');
    if (stamp > at) at = stamp;
    yield { at, row };
  }
}

/**
 * Reads a session file and the logs of its subagents, which sit in a folder next to it.
 * The files are merged by time, so a failing test can blame what a subagent just edited.
 */
export async function readSession(file: string): Promise<{ timeline: Timeline; root: string | undefined }> {
  const reader = new LogReader();
  const paths = [file];
  const dir = join(file.replace(/\.jsonl$/, ''), 'subagents');
  if (existsSync(dir)) {
    for (const name of readdirSync(dir).sort()) {
      const id = /^agent-(.*?)(\.meta\.json|\.jsonl)$/.exec(name);
      if (id?.[2] === '.jsonl') paths.push(join(dir, name));
      else if (id) {
        const meta = parse(readFileSync(join(dir, name), 'utf8').replace(/\n/g, ' '));
        if (meta) reader.meet(id[1]!, { toolUseId: str(meta.toolUseId)!, agentType: str(meta.agentType)!, isBuiltIn: meta.isBuiltIn === true, description: str(meta.description)! });
      }
    }
  }
  const streams = await Promise.all(paths.map(async (path) => { const it = rows(path); return { it, head: await it.next() }; }));
  for (;;) {
    let first: (typeof streams)[number] | undefined;
    for (const s of streams) if (!s.head.done && (!first || s.head.value.at < first.head.value!.at)) first = s;
    if (!first) break;
    reader.addRow(first.head.value!.row);
    first.head = await first.it.next();
  }
  return { timeline: reader.timeline(), root: reader.projectRoot };
}
