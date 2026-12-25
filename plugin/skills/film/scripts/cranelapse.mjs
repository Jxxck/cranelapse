#!/usr/bin/env node

// src/cli/main.ts
import { spawn as spawn2 } from "node:child_process";
import { existsSync as existsSync5, readFileSync as readFileSync4, writeFileSync } from "node:fs";
import { resolve as resolve2 } from "node:path";
import { createInterface as createInterface2 } from "node:readline/promises";
import { parseArgs } from "node:util";

// src/film/anonymize.ts
import { randomInt } from "node:crypto";
var WORDS = "anchor arch atlas basin beacon beam birch bolt brick bridge canal cedar chalk cliff cobalt copper coral delta dome dune ember fern flint forge gable garnet girder granite harbor hazel hinge iron ivory jetty kiln lantern larch ledge lime linden marble mason meadow mortar oak onyx orchard pier pillar pine plaster plaza quarry rafter ridge rivet sand shale slate spire steel stone terrace tide timber tower truss vault viaduct willow zinc".split(" ");
function createAnonymizer(pick = randomInt) {
  const names = /* @__PURE__ */ new Map();
  const used = /* @__PURE__ */ new Set();
  const alias = (name) => {
    const known = names.get(name);
    if (known) return known;
    let word = "";
    for (let i = 0; !word || used.has(word); i++) {
      word = WORDS[pick(WORDS.length)];
      if (i > 20) word += "-" + (pick(9e3) + 1e3);
    }
    used.add(word);
    names.set(name, word);
    return word;
  };
  return (path) => {
    const parts = path.split("/");
    const file = parts.pop();
    const ext = /((\.(test|spec|d|config))?\.[a-z][a-z0-9]{0,5})$/i.exec(file)?.[1] ?? "";
    const stem = file.slice(0, file.length - ext.length);
    return [...parts.map((p) => alias("dir:" + p)), alias("file:" + stem) + ext].join("/");
  };
}

// src/film/direct.ts
import { basename } from "node:path/posix";

// src/film/timing.ts
var INTRO = 1.6;
var OUTRO = 4.5;

// src/film/direct.ts
var CHAPTER_PAUSE = 1.1;
function pace(e) {
  if (e.action === "test") {
    if (e.verdict === "fail") return { seconds: 2.4, key: true };
    if (e.verdict === "pass") return { seconds: 2.8, key: true };
    return { seconds: 1, key: false };
  }
  if (e.action === "delegate") return { seconds: 1.3, key: true };
  if (e.action === "report") return { seconds: 1.5, key: true };
  if (e.failed) return { seconds: 1.1, key: false };
  switch (e.action) {
    case "create":
      return { seconds: 1.5, key: false };
    case "edit":
      return { seconds: 1.2, key: false };
    case "commit":
      return { seconds: 1.2, key: false };
    case "read":
      return { seconds: 0.55, key: false };
    default:
      return { seconds: 0.6, key: false };
  }
}
function direct(timeline, options) {
  const rename = options.rename ?? ((p) => p);
  const names = timeline.files.map((f) => rename(f.path));
  const starts = [];
  timeline.prompts.forEach((at, i) => {
    const next = timeline.prompts[i + 1] ?? Infinity;
    const first = timeline.events.findIndex((e) => e.at >= at && e.at < next);
    if (first !== -1) starts.push(first);
  });
  if (starts[0] !== 0 && timeline.events.length) starts.unshift(0);
  const beats = timeline.events.map(pace);
  const fixed = INTRO + OUTRO;
  const total = (s) => {
    const pause = CHAPTER_PAUSE * Math.sqrt(s);
    return beats.reduce((sum, b) => sum + b.seconds * (b.key ? Math.sqrt(s) : s), pause * Math.max(0, starts.length - 1));
  };
  const room = Math.max(5, options.maxSeconds - fixed);
  let scale = 1;
  if (total(1) > room) {
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 40; i++) {
      scale = (lo + hi) / 2;
      if (total(scale) > room) hi = scale;
      else lo = scale;
    }
  }
  const lines = timeline.files.map((f) => f.startLines);
  const events = [];
  const chapters = [];
  let t = INTRO;
  timeline.events.forEach((e, i) => {
    const chapter = starts.indexOf(i);
    if (chapter !== -1) {
      if (chapter > 0) t += CHAPTER_PAUSE * Math.sqrt(scale);
      const span = timeline.events.slice(i, starts[chapter + 1]);
      chapters.push({
        t: chapter === 0 ? 0 : round(t - CHAPTER_PAUSE * Math.sqrt(scale) * 0.6),
        title: options.chapterTitles?.[chapter] ?? subject(span, names, options.lang)
      });
    }
    const beat = beats[i];
    const d = beat.seconds * (beat.key ? Math.sqrt(scale) : scale);
    const event = { t: round(t), d: round(d), r: Math.round(e.at / 1e3), a: e.action };
    if (e.file !== void 0) {
      event.f = e.file;
      event.from = lines[e.file];
      const change = (e.add ?? 0) - (e.del ?? 0);
      if (!e.failed) lines[e.file] = e.lines ?? Math.max(0, event.from + change);
      event.to = lines[e.file];
    }
    if (e.add) event.add = e.add;
    if (e.del) event.del = e.del;
    if (e.failed) event.x = 1;
    if (e.verdict) event.v = e.verdict;
    if (e.blames?.length) event.b = e.blames;
    if (e.who !== void 0) event.w = e.who;
    if (e.to !== void 0) event.o = e.to;
    events.push(event);
    t += d;
  });
  return {
    version: 1,
    title: options.title,
    lang: options.lang,
    length: round(t + OUTRO),
    real: Math.round(timeline.durationMs / 1e3),
    files: timeline.files.map((f, i) => ({ name: names[i], lines: f.startLines })),
    rest: options.backdrop ?? [],
    events,
    chapters,
    workers: timeline.workers.map(({ title, ...w }) => ({ ...w, ...options.taskTitles && title && { title: redact(title) } }))
  };
}
function redact(text) {
  return text.replace(/\b(sk|pk|rk|ghp|gho|ghs|github_pat|glpat|xox[a-z]|AKIA|AIza|eyJ)[\w.\-]{8,}/g, "\u2022\u2022\u2022").replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "\u2022\u2022\u2022").replace(/(^|\s)(~|[a-z]:)?[\\/][\w.\-]+[\\/]\S*/gi, "$1\u2022\u2022\u2022").replace(/\b(?=\w*\d)(?=\w*[a-z])\w{24,}\b/gi, "\u2022\u2022\u2022").replace(/\s+/g, " ").trim().slice(0, 70);
}
var round = (n) => Math.round(n * 1e3) / 1e3;
function subject(events, names, lang) {
  const score = /* @__PURE__ */ new Map();
  for (const e of events) {
    if (e.file === void 0 || e.failed) continue;
    const weight = e.action === "read" ? 1 : 10 + (e.add ?? 0) + (e.del ?? 0);
    score.set(e.file, (score.get(e.file) ?? 0) + weight);
  }
  const top = [...score].sort((a, b) => b[1] - a[1])[0];
  if (top) return basename(names[top[0]]);
  if (events.some((e) => e.action === "test")) return "Tests";
  return lang === "de" ? "Umsehen" : "Looking around";
}

// src/log/read.ts
import { createReadStream, existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";

// src/log/verdict.ts
var TEST = /(^|[\s;&|(])((npm|pnpm|yarn|bun|deno)\s+(run\s+)?(-\S+\s+)*(test|t|check)(:\S+)?|(npx|pnpm|bunx|yarn)\s+(exec\s+)?(vitest|jest|mocha|ava|playwright|cypress)|vitest|jest|mocha|pytest|python3?\s+-m\s+(pytest|unittest)|node\s+(\S+\s+)*--test|go\s+test|cargo\s+(test|nextest)|dotnet\s+test|(\.\/)?gradlew?\s+(\S+\s+)*test|mvn\s+(\S+\s+)*(test|verify)|rspec|bundle\s+exec\s+rspec|rails\s+test|phpunit|\S*\/phpunit|swift\s+test|make\s+(test|check)|mix\s+test|ctest)(?=$|[\s;&|):])/;
var BUILD = /(^|[\s;&|(])((npm|pnpm|yarn|bun)\s+(run\s+)?(build|lint|typecheck|compile)|(npx\s+|pnpm\s+)?(tsc|eslint|vite\s+build|next\s+build|biome|prettier)|cargo\s+(build|check|clippy)|go\s+(build|vet)|make|cmake|docker\s+build|(\.\/)?gradlew?\s+(\S+\s+)*(build|assemble)|mvn\s+(\S+\s+)*(package|compile))(?=$|[\s;&|):])/;
var COMMIT = /(^|[\s;&|(])git\s+(-\S+\s+(\S+\s+)?)*commit(?=$|\s)/;
function classifyCommand(command) {
  const bare = command.replace(/<<-?\s*(['"]?)(\w+)\1[\s\S]*?\n\s*\2/g, " ").replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, " ");
  if (TEST.test(bare)) return "test";
  if (COMMIT.test(bare)) return "commit";
  if (BUILD.test(bare)) return "build";
  return "command";
}
var FAILED = /\b[1-9]\d* (failed|failing|failures?)\b|\b(failures|errors)[=:] ?[1-9]|^\W*fail [1-9]|^(FAIL|FAILED)\b|^--- FAIL|^not ok\b|test result: FAILED/im;
var PASSED = /\b[1-9]\d* (passed|passing)\b|^\W*pass [1-9]|^(PASS|ok)\b|test result: ok|^OK\b|\b[1-9]\d* examples?, 0 failures/im;
function judgeTest(command, output, errored) {
  const text = output.replace(/\u001b\[[0-9;]*m/g, "");
  if (/command not found|Missing script|No tests? (files? )?found/i.test(text) && !PASSED.test(text)) return "unknown";
  if (FAILED.test(text)) return "fail";
  if (errored) return "fail";
  if (PASSED.test(text)) return "pass";
  if (/\||;|\n/.test(command) || /running in (the )?background/i.test(text)) return "unknown";
  return "pass";
}

// src/log/read.ts
var obj = (v) => v && typeof v === "object" && !Array.isArray(v) ? v : void 0;
var str = (v) => typeof v === "string" ? v : void 0;
var num = (v) => typeof v === "number" && Number.isFinite(v) ? v : void 0;
function countLines(text) {
  if (!text) return 0;
  let n = 0;
  for (let i = text.indexOf("\n"); i !== -1; i = text.indexOf("\n", i + 1)) n++;
  return text.endsWith("\n") ? n : n + 1;
}
var slashes = (p) => p.replaceAll("\\", "/").replace(/\/+$/, "");
function relativeTo(root, path) {
  let p = slashes(path);
  const r = slashes(root);
  if (/^([a-z]:)?\//i.test(p)) {
    const windows = /^[a-z]:/i.test(r);
    const inside = windows ? p.toLowerCase().startsWith(r.toLowerCase() + "/") : p.startsWith(r + "/");
    if (!inside) return void 0;
    p = p.slice(r.length + 1);
  }
  const parts = [];
  for (const part of p.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      if (!parts.pop()) return void 0;
    } else parts.push(part);
  }
  return parts.length ? parts.join("/") : void 0;
}
function isPrompt(row2) {
  if (row2.isMeta || row2.isSidechain || row2.isCompactSummary || row2.isVisibleInTranscriptOnly) return false;
  const content = obj(row2.message)?.content;
  let text = "";
  if (typeof content === "string") text = content;
  else if (Array.isArray(content)) {
    if (content.some((b) => obj(b)?.type === "tool_result")) return false;
    if (content.some((b) => obj(b)?.type === "image")) return true;
    text = content.map((b) => str(obj(b)?.text) ?? "").join("\n");
  }
  text = text.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, "").trim();
  return text !== "" && !/^(<(local-command|bash-|task-notification|user-memory)|\[Request interrupted)/.test(text);
}
function resultText(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) return content.map((b) => str(obj(b)?.text) ?? "").join("\n");
  return "";
}
var BUILT_IN = /* @__PURE__ */ new Set(["Explore", "Plan", "general-purpose", "claude"]);
var LogReader = class {
  constructor(root) {
    this.root = root;
  }
  root;
  files = [];
  known = [];
  byPath = /* @__PURE__ */ new Map();
  events = [];
  /** Everything handed out, by the id of the tool call that did it. */
  jobs = /* @__PURE__ */ new Map();
  /** Agent id or background task id to tool call id. */
  jobOf = /* @__PURE__ */ new Map();
  metas = /* @__PURE__ */ new Map();
  prompts = [];
  calls = /* @__PURE__ */ new Map();
  seen = /* @__PURE__ */ new Set();
  edited = [];
  outside = 0;
  /** The project folder: the first working directory the log mentions. */
  get projectRoot() {
    return this.root;
  }
  /** Tells the reader which tool call started an agent. */
  meet(agentId, meta) {
    this.metas.set(agentId, meta);
    if (meta.toolUseId) this.jobOf.set(agentId, meta.toolUseId);
  }
  add(line) {
    const row2 = parse(line);
    if (row2) this.addRow(row2);
  }
  addRow(row2) {
    this.notice(row2);
    if (row2.type !== "user" && row2.type !== "assistant") return;
    const id = str(row2.uuid);
    if (id) {
      if (this.seen.has(id)) return;
      this.seen.add(id);
    }
    this.root ??= str(row2.cwd);
    const at = Date.parse(str(row2.timestamp) ?? "");
    if (Number.isNaN(at)) return;
    const content = obj(row2.message)?.content;
    const agent = str(row2.agentId) ?? (row2.isSidechain ? "sidechain" : void 0);
    if (row2.type === "assistant") {
      if (!Array.isArray(content)) return;
      for (const raw of content) {
        const block = obj(raw);
        const callId = str(block?.id);
        const name = str(block?.name);
        if (block?.type !== "tool_use" || !callId || !name) continue;
        this.calls.set(callId, { id: callId, at, name, input: obj(block.input) ?? {}, agent });
        if (name === "Agent" || name === "Task") this.launch(this.calls.get(callId));
      }
      return;
    }
    if (isPrompt(row2)) {
      this.prompts.push(at);
      return;
    }
    if (!Array.isArray(content)) return;
    for (const raw of content) {
      const block = obj(raw);
      const callId = str(block?.tool_use_id);
      if (block?.type !== "tool_result" || !callId) continue;
      const call = this.calls.get(callId);
      this.calls.delete(callId);
      if (call) this.finish(call, at, block, obj(row2.toolUseResult));
    }
  }
  launch(call) {
    const type = str(call.input.subagent_type);
    this.jobs.set(call.id, { kind: "agent", at: call.at, agent: call.agent, role: type && BUILT_IN.has(type) ? type : void 0, title: str(call.input.description), reports: [] });
    this.events.push({ at: call.at, action: "delegate", agent: call.agent, job: call.id });
  }
  /** Background work reports back in a note from the CLI. Only the id, the status and the exit code are read. */
  notice(row2) {
    const text = row2.type === "queue-operation" && row2.operation === "enqueue" ? str(row2.content) : row2.type === "attachment" ? str(obj(row2.attachment)?.prompt) : row2.type === "user" ? str(obj(row2.message)?.content) : void 0;
    if (!text?.startsWith("<task-notification>")) return;
    const at = Date.parse(str(row2.timestamp) ?? "");
    const id = /<tool-use-id>([^<]+)</.exec(text)?.[1] ?? this.jobOf.get(/<task-id>([^<]+)</.exec(text)?.[1] ?? "");
    const status = /<status>([^<]+)</.exec(text)?.[1];
    const job = id === void 0 ? void 0 : this.jobs.get(id);
    if (!job || !status || Number.isNaN(at)) return;
    const code = /\(exit code (\d+)\)/.exec(text)?.[1];
    job.reports.push({ at, failed: status !== "completed" || code !== void 0 && code !== "0", ...code !== void 0 && { code: Number(code) } });
  }
  finish(call, at, block, result) {
    const failed = block.is_error === true;
    const push = (action, more = {}) => this.events.push({ at, action, ...failed && { failed }, ...call.agent && { agent: call.agent }, ...more });
    const { input } = call;
    switch (call.name) {
      case "Read":
      case "Edit":
      case "MultiEdit":
      case "Write":
      case "NotebookEdit": {
        const path = str(input.file_path) ?? str(input.notebook_path);
        if (!path) return;
        const rel = this.root ? relativeTo(this.root, path) : void 0;
        if (!rel) {
          this.outside++;
          return;
        }
        const reading = call.name === "Read";
        if (failed) {
          if (/doesn't want to (proceed|take this action)|rejected/i.test(resultText(block.content))) return;
          const file = this.byPath.get(rel);
          push(reading ? "read" : "edit", file === void 0 ? {} : { file });
          return;
        }
        if (reading) {
          const lines = num(obj(result?.file)?.totalLines);
          push("read", { file: this.file(rel, lines), ...lines !== void 0 && { lines } });
          return;
        }
        this.edit(call, rel, result, push);
        return;
      }
      case "Bash":
      case "PowerShell": {
        const command = str(input.command) ?? "";
        const action = classifyCommand(command);
        const taskId = str(result?.backgroundTaskId);
        if (taskId) {
          this.jobOf.set(taskId, call.id);
          this.jobs.set(call.id, { kind: "task", at: call.at, agent: call.agent, title: str(input.description), action, reports: [] });
          this.events.push({ at: call.at, action: "delegate", agent: call.agent, job: call.id });
          return;
        }
        if (action !== "test") {
          push(action);
          return;
        }
        const output = [str(result?.stdout), str(result?.stderr), resultText(block.content)].filter(Boolean).join("\n");
        const verdict = judgeTest(command, output, failed);
        push("test", { failed: void 0, verdict, ...verdict === "fail" && { blames: this.blame(output) } });
        if (verdict === "pass") this.edited = [];
        return;
      }
      case "Grep":
      case "Glob":
      case "LS":
      case "ToolSearch":
        if (call.name !== "ToolSearch") push("search");
        return;
      case "WebFetch":
      case "WebSearch":
        push("web");
        return;
      case "Agent":
      case "Task": {
        const agentId = str(result?.agentId);
        if (agentId) this.jobOf.set(agentId, call.id);
        if (result?.isAsync === true || result?.status === "async_launched") return;
        this.jobs.get(call.id)?.reports.push({ at, failed });
        return;
      }
      case "SendMessage": {
        const job = this.jobOf.get(str(input.to) ?? "");
        if (job && !failed) this.events.push({ at: call.at, action: "delegate", agent: call.agent, job });
        return;
      }
    }
  }
  edit(call, rel, result, push) {
    let add = 0;
    let del = 0;
    const hunks = Array.isArray(result?.structuredPatch) ? result.structuredPatch : [];
    for (const hunk of hunks) {
      const lines = obj(hunk)?.lines;
      if (!Array.isArray(lines)) continue;
      for (const l of lines) {
        if (typeof l === "string") {
          if (l[0] === "+") add++;
          else if (l[0] === "-") del++;
        }
      }
    }
    const original = str(result?.originalFile);
    let before = original === void 0 ? void 0 : countLines(original);
    let after;
    if (call.name === "Write") {
      after = countLines(str(call.input.content) ?? "");
      const isNew = result?.type === "create" || result?.type === void 0 && !this.byPath.has(rel);
      if (isNew) {
        before = 0;
        add = after;
        del = 0;
      }
    } else if (!hunks.length) {
      const pairs = Array.isArray(call.input.edits) ? call.input.edits : [call.input];
      for (const p of pairs) {
        del += countLines(str(obj(p)?.old_string) ?? "");
        add += countLines(str(obj(p)?.new_string) ?? str(obj(p)?.new_source) ?? "");
      }
    }
    if (after === void 0 && before !== void 0) after = Math.max(0, before + add - del);
    const file = this.file(rel, before);
    this.edited = [file, ...this.edited.filter((f) => f !== file)].slice(0, 3);
    push(before === 0 ? "create" : "edit", { file, add, del, ...after !== void 0 && { lines: after } });
  }
  file(path, lines) {
    let i = this.byPath.get(path);
    if (i === void 0) {
      i = this.files.push({ path, startLines: lines ?? 60 }) - 1;
      this.byPath.set(path, i);
      this.known.push(lines !== void 0);
    } else if (!this.known[i] && lines !== void 0) {
      this.files[i].startLines = lines;
      this.known[i] = true;
    }
    return i;
  }
  /** Which buildings turn red: files the output names, else what was just edited. */
  blame(output) {
    const hits = /* @__PURE__ */ new Set();
    for (const [token] of output.matchAll(/[\w@.\-/\\:[\]()]+\.[a-z]\w{0,4}/gi)) {
      const clean = token.replace(/^\(|^file:\/\//g, "");
      const rel = this.root ? relativeTo(this.root, clean) : void 0;
      const file = rel === void 0 ? void 0 : this.byPath.get(rel);
      if (file !== void 0) hits.add(file);
      if (hits.size >= 6) break;
    }
    for (const f of this.edited) if (hits.size < 6) hits.add(f);
    return [...hits];
  }
  /** Replaces log ids with worker numbers and adds the moments when work comes back. */
  crew() {
    const raw = [...this.events];
    for (const e of this.events) {
      if (!e.agent || this.jobs.has(this.jobOf.get(e.agent) ?? "")) continue;
      this.jobOf.set(e.agent, e.agent);
      this.jobs.set(e.agent, { kind: "agent", at: e.at, agent: void 0, reports: [] });
      raw.push({ at: e.at - 1, action: "delegate", job: e.agent });
    }
    const order = [...this.jobs].sort((a, b) => a[1].at - b[1].at);
    const index = new Map(order.map(([id], i) => [id, i]));
    const who = (agent) => agent === void 0 ? void 0 : index.get(this.jobOf.get(agent) ?? "");
    for (const [agentId, meta] of this.metas) {
      const job = this.jobs.get(this.jobOf.get(agentId) ?? "");
      if (job && meta.isBuiltIn === true) job.role ??= meta.agentType;
      if (job) job.title ??= meta.description;
    }
    for (const [id, job] of order) {
      const me = index.get(id);
      const own = this.events.filter((e) => who(e.agent) === me).map((e) => e.at);
      const briefed = this.events.filter((e) => e.job === id).map((e) => e.at);
      let last = -Infinity;
      for (const r of job.reports.sort((a, b) => a.at - b.at)) {
        if (last !== -Infinity && ![...own, ...briefed].some((at2) => at2 > last && at2 <= r.at)) continue;
        last = r.at;
        const at = Math.max(r.at, ...own.filter((o) => o - r.at < 1e3));
        if (job.action === "test" && r.code !== void 0) raw.push({ at, action: "test", job: id, verdict: r.failed ? "fail" : "pass", who: me });
        raw.push({ at, action: "report", who: me, ...r.failed && { failed: true } });
      }
    }
    const events = raw.map(({ agent, job, ...e }) => {
      const actor = e.who ?? who(agent);
      const to = e.action === "delegate" && job !== void 0 ? index.get(job) : void 0;
      return { ...e, ...actor !== void 0 && { who: actor }, ...to !== void 0 && { to } };
    }).sort((a, b) => a.at - b.at);
    const workers = order.map(([, job]) => {
      const by = who(job.agent);
      return {
        kind: job.kind,
        ...job.role && { role: job.role },
        ...job.title && { title: job.title },
        ...by !== void 0 && { by },
        ...job.action && { action: job.action }
      };
    });
    return { events, workers };
  }
  timeline() {
    const { events, workers } = this.crew();
    const start = Math.min(events[0]?.at ?? Infinity, this.prompts[0] ?? Infinity);
    const end = events.at(-1)?.at ?? start;
    return {
      files: this.files,
      events: events.map((e) => ({ ...e, at: e.at - start })),
      prompts: this.prompts.sort((a, b) => a - b).map((p) => p - start),
      workers,
      durationMs: Number.isFinite(start) ? end - start : 0,
      outside: this.outside
    };
  }
};
function parse(line) {
  if (!line.trim()) return void 0;
  try {
    return obj(JSON.parse(line));
  } catch {
    return void 0;
  }
}
async function* rows(path) {
  let at = 0;
  for await (const line of createInterface({ input: createReadStream(path, "utf8"), crlfDelay: Infinity })) {
    const row2 = parse(line);
    if (!row2) continue;
    const stamp = Date.parse(str(row2.timestamp) ?? "");
    if (stamp > at) at = stamp;
    yield { at, row: row2 };
  }
}
async function readSession(file) {
  const reader = new LogReader();
  const paths = [file];
  const dir = join(file.replace(/\.jsonl$/, ""), "subagents");
  if (existsSync(dir)) {
    for (const name of readdirSync(dir).sort()) {
      const id = /^agent-(.*?)(\.meta\.json|\.jsonl)$/.exec(name);
      if (id?.[2] === ".jsonl") paths.push(join(dir, name));
      else if (id) {
        const meta = parse(readFileSync(join(dir, name), "utf8").replace(/\n/g, " "));
        if (meta) reader.meet(id[1], { toolUseId: str(meta.toolUseId), agentType: str(meta.agentType), isBuiltIn: meta.isBuiltIn === true, description: str(meta.description) });
      }
    }
  }
  const streams = await Promise.all(paths.map(async (path) => {
    const it = rows(path);
    return { it, head: await it.next() };
  }));
  for (; ; ) {
    let first;
    for (const s of streams) if (!s.head.done && (!first || s.head.value.at < first.head.value.at)) first = s;
    if (!first) break;
    reader.addRow(first.head.value.row);
    first.head = await first.it.next();
  }
  return { timeline: reader.timeline(), root: reader.projectRoot };
}

// src/log/sessions.ts
import { closeSync, existsSync as existsSync2, openSync, readdirSync as readdirSync2, readSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename as basename2, join as join2 } from "node:path";
function projectsDir() {
  return join2(process.env.CLAUDE_CONFIG_DIR || join2(homedir(), ".claude"), "projects");
}
function listSessions(limit = 15, dir = projectsDir()) {
  if (!existsSync2(dir)) return [];
  const found = [];
  for (const project of readdirSync2(dir, { withFileTypes: true })) {
    if (!project.isDirectory()) continue;
    for (const name of readdirSync2(join2(dir, project.name))) {
      if (!name.endsWith(".jsonl")) continue;
      const file = join2(dir, project.name, name);
      const stat = statSync(file);
      if (stat.isFile() && stat.size > 0) found.push({ file, modified: stat.mtime, bytes: stat.size });
    }
  }
  found.sort((a, b) => b.modified.getTime() - a.modified.getTime());
  return found.slice(0, limit).map((s) => ({ ...s, id: basename2(s.file, ".jsonl"), ...peek(s.file) }));
}
function findSession(id, dir = projectsDir()) {
  return listSessions(Infinity, dir).filter((s) => s.id.startsWith(id));
}
function peek(file) {
  const buffer = Buffer.alloc(256 * 1024);
  const fd = openSync(file, "r");
  let text;
  try {
    text = buffer.toString("utf8", 0, readSync(fd, buffer, 0, buffer.length, 0));
  } finally {
    closeSync(fd);
  }
  let project = "";
  let hint = "";
  for (const line of text.split("\n")) {
    let row2;
    try {
      row2 = JSON.parse(line);
    } catch {
      continue;
    }
    if (!project && typeof row2?.cwd === "string") project = basename2(row2.cwd.replaceAll("\\", "/"));
    if (!hint && row2?.type === "user" && !row2.isMeta) {
      const content = row2.message?.content;
      const raw = typeof content === "string" ? content : Array.isArray(content) ? content.map((b) => b?.text ?? "").join(" ") : "";
      const clean = raw.replace(/<([\w-]+)>[\s\S]*?<\/\1>/g, " ").replace(/[\u0000-\u001f\u007f-\u009f\s]+/g, " ").trim();
      hint = clean;
    }
    if (project && hint) break;
  }
  return { project, hint };
}

// src/cli/backdrop.ts
import { execFileSync } from "node:child_process";
import { existsSync as existsSync3, lstatSync, readFileSync as readFileSync2 } from "node:fs";
import { join as join3 } from "node:path";
var BINARY = /\.(png|jpe?g|gif|webp|avif|ico|icns|pdf|zip|gz|tgz|woff2?|ttf|otf|mp[34]|mov|webm|wasm|jar|exe|dll|so|dylib|bin|db|sqlite)$/i;
function readBackdrop(root, touched, limit) {
  if (!root || limit <= 0 || !existsSync3(root)) return [];
  let listed;
  try {
    listed = execFileSync("git", ["-C", root, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 64e6, stdio: ["ignore", "pipe", "ignore"] }).split("\0");
  } catch {
    return [];
  }
  const files = listed.filter((p) => p && !p.startsWith('"') && !touched.has(p) && !BINARY.test(p));
  const near = neighbours(files, touched);
  const out = [];
  for (const path of near) {
    if (out.length >= limit) break;
    try {
      const full = join3(root, path);
      const stat = lstatSync(full);
      if (!stat.isFile() || stat.size > 2e6) continue;
      let lines = 0;
      for (const byte of readFileSync2(full)) if (byte === 10) lines++;
      out.push(lines);
    } catch {
    }
  }
  return out;
}
function neighbours(files, touched) {
  const home = /* @__PURE__ */ new Map();
  for (const path of touched) {
    const parts = path.split("/").slice(0, -1);
    for (let up = 0; up <= parts.length; up++) {
      const folder = parts.slice(0, parts.length - up).join("/");
      home.set(folder, Math.min(up, home.get(folder) ?? Infinity));
    }
  }
  const distance = (path) => {
    const parts = path.split("/").slice(0, -1);
    for (let up = 0; up <= parts.length; up++) {
      const known = home.get(parts.slice(0, parts.length - up).join("/"));
      if (known !== void 0) return up + known;
    }
    return Infinity;
  };
  return files.map((path, i) => ({ path, i, d: distance(path) })).sort((a, b) => a.d - b.d || a.i - b.i).map((f) => f.path);
}

// src/cli/html.ts
import { readFileSync as readFileSync3 } from "node:fs";
var escape = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
var isFilm = (html) => html.includes("Made with Cranelapse.");
function renderHtml(film, template = readFileSync3(new URL("./player.html", import.meta.url), "utf8")) {
  const data = JSON.stringify(film).replace(/</g, "\\u003c");
  return template.replace("{{LANG}}", () => film.lang).replace("{{TITLE}}", () => escape(film.title)).replace("{{FILM}}", () => data);
}

// src/cli/still.ts
import { spawn, spawnSync } from "node:child_process";
import { existsSync as existsSync4, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join as join4, resolve } from "node:path";
import { pathToFileURL } from "node:url";
function findChrome() {
  if (process.env.CRANELAPSE_CHROME) return process.env.CRANELAPSE_CHROME;
  const fixed = process.platform === "darwin" ? ["Google Chrome", "Chromium", "Microsoft Edge", "Brave Browser"].map((n) => `/Applications/${n}.app/Contents/MacOS/${n}`) : process.platform === "win32" ? [process.env.PROGRAMFILES, process.env["PROGRAMFILES(X86)"], process.env.LOCALAPPDATA].filter(Boolean).flatMap((d) => [join4(d, "Google/Chrome/Application/chrome.exe"), join4(d, "Microsoft/Edge/Application/msedge.exe")]) : [];
  const hit = fixed.find((p) => existsSync4(p));
  if (hit || process.platform === "win32") return hit;
  for (const name of ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge"]) {
    const r = spawnSync("which", [name], { encoding: "utf8" });
    if (r.status === 0) return r.stdout.trim();
  }
  return void 0;
}
async function takeStill(html, png) {
  const chrome = findChrome();
  if (!chrome) throw new Error("A still needs Chrome, Chromium or Edge. Install one, or set CRANELAPSE_CHROME to its path.");
  const profile = mkdtempSync(join4(tmpdir(), "cranelapse-"));
  try {
    const args = [
      "--headless=new",
      "--hide-scrollbars",
      "--mute-audio",
      "--no-first-run",
      "--proxy-server=127.0.0.1:9",
      "--enable-unsafe-swiftshader",
      `--user-data-dir=${profile}`,
      "--window-size=1600,900",
      "--virtual-time-budget=4000",
      `--screenshot=${resolve(png)}`
    ];
    if (process.getuid?.() === 0) args.push("--no-sandbox");
    const child = spawn(chrome, [...args, pathToFileURL(resolve(html)).href + "?still=1"], { stdio: "ignore" });
    const timer = setTimeout(() => child.kill(), 6e4);
    await new Promise((done, fail) => {
      child.on("error", fail);
      child.on("exit", () => done());
    });
    clearTimeout(timer);
    if (!existsSync4(png)) throw new Error("Chrome did not produce a still.");
  } finally {
    rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  }
}

// src/cli/main.ts
var HELP = `cranelapse: a Claude Code session as a small 3D company at work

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
var UsageError = class extends Error {
};
async function main() {
  let parsed;
  try {
    parsed = parseArgs({
      allowPositionals: true,
      options: {
        out: { type: "string", short: "o", default: "cranelapse.html" },
        still: { type: "string" },
        "no-open": { type: "boolean", default: false },
        latest: { type: "boolean", default: false },
        list: { type: "boolean", default: false },
        title: { type: "string" },
        tasks: { type: "boolean", default: false },
        chapters: { type: "string" },
        seconds: { type: "string", default: "75" },
        lang: { type: "string", default: "en" },
        anonymize: { type: "boolean", default: false },
        "no-backdrop": { type: "boolean", default: false },
        help: { type: "boolean", short: "h", default: false },
        version: { type: "boolean", short: "v", default: false }
      }
    });
  } catch (error) {
    throw new UsageError(error.message);
  }
  const { values, positionals } = parsed;
  if (values.help) return console.log(HELP);
  if (values.version) return console.log("0.1.0");
  if (positionals.length > 1) throw new UsageError("One session at a time, please.");
  const seconds = Number(values.seconds);
  if (!(seconds >= 15 && seconds <= 600)) throw new UsageError("--seconds takes a number from 15 to 600.");
  if (values.lang !== "en" && values.lang !== "de") throw new UsageError("--lang takes en or de.");
  if (values.tasks && values.anonymize) throw new UsageError("--tasks shows text from the log, so it does not go with --anonymize.");
  if (!/\.html?$/i.test(values.out)) throw new UsageError("--out takes an .html file.");
  if (values.still && !/\.png$/i.test(values.still)) throw new UsageError("--still takes a .png file.");
  const out = resolve2(values.out);
  if (existsSync5(out) && !isFilm(readFileSync4(out, "utf8"))) throw new UsageError(`${out} exists and is not a Cranelapse film. Choose another --out.`);
  if (values.list) return list();
  const file = await choose(positionals[0], values.latest);
  if (!file) return;
  const { timeline, root } = await readSession(file);
  if (!timeline.events.length) throw new UsageError("Nothing to build: this session used no tools that Cranelapse can show.");
  const touched = new Set(timeline.files.map((f) => f.path));
  const backdrop = values["no-backdrop"] ? [] : readBackdrop(root, touched, 160);
  const film = direct(timeline, {
    title: values.title ?? (values.lang === "de" ? "Eine Claude-Code-Session" : "A Claude Code session"),
    lang: values.lang,
    maxSeconds: seconds,
    chapterTitles: values.chapters?.split("|").map((s) => s.trim()),
    backdrop,
    taskTitles: values.tasks,
    ...values.anonymize && { rename: createAnonymizer() }
  });
  const html = renderHtml(film);
  writeFileSync(out, html);
  console.log(`${out}
${Math.round(film.length)} s film, ${film.chapters.length} chapters, ${touched.size} files touched, ${film.workers.length} helpers, ${Math.round(html.length / 1024)} KB`);
  console.log(`Chapters: ${film.chapters.map((c, i) => `${i + 1}. ${c.title}`).join(" | ")}`);
  if (backdrop.length) console.log(`${backdrop.length} untouched files stand in the background, without names.`);
  if (timeline.outside) console.log(`${timeline.outside} actions outside the project folder were left out.`);
  console.log(values.anonymize ? "File names are anonymized." : "File names are readable. Use --anonymize before sharing private work.");
  if (values.still) {
    await takeStill(out, values.still);
    console.log(resolve2(values.still));
  }
  if (!values["no-open"]) open(out);
}
async function choose(wanted, latest) {
  if (wanted && existsSync5(wanted)) return resolve2(wanted);
  if (wanted) {
    if (/[\\/]|\.jsonl$/.test(wanted)) throw new UsageError(`No file at ${wanted}`);
    const hits = findSession(wanted);
    if (hits.length === 1) return hits[0].file;
    throw new UsageError(hits.length ? `${hits.length} sessions start with ${wanted}. Add a few more characters.` : `No session starts with ${wanted}`);
  }
  const sessions = listSessions(latest ? 1 : 15);
  if (!sessions.length) throw new UsageError(`No Claude Code sessions in ${projectsDir()}`);
  if (latest) return sessions[0].file;
  if (!process.stdin.isTTY) throw new UsageError("Pass a session id, a session file or --latest. --list shows recent sessions.");
  sessions.forEach((s, i) => console.log(`${String(i + 1).padStart(3)}  ${row(s)}`));
  const rl = createInterface2({ input: process.stdin, output: process.stdout });
  try {
    const answer = (await rl.question("\nWhich session? [1] ")).trim() || "1";
    const pick = sessions[Number(answer) - 1];
    if (!pick) throw new UsageError(`Pick a number from 1 to ${sessions.length}.`);
    return pick.file;
  } finally {
    rl.close();
  }
}
function list() {
  const sessions = listSessions(15);
  if (!sessions.length) throw new UsageError(`No Claude Code sessions in ${projectsDir()}`);
  for (const s of sessions) console.log(`${s.id}  ${row(s)}`);
}
function row(s) {
  const when = s.modified.toLocaleString(void 0, { dateStyle: "medium", timeStyle: "short" });
  return `${when}  ${s.project.slice(0, 22).padEnd(22)}  ${s.hint.slice(0, 60)}`;
}
function open(file) {
  const [command, args] = process.platform === "darwin" ? ["open", [file]] : process.platform === "win32" ? ["explorer.exe", [file]] : ["xdg-open", [file]];
  const child = spawn2(command, args, { stdio: "ignore", detached: true });
  child.on("error", () => console.log("Open the file in your browser to watch it."));
  child.unref();
}
main().catch((error) => {
  console.error(error instanceof UsageError ? `${error.message}
Run cranelapse --help for all options.` : error);
  process.exitCode = 1;
});
