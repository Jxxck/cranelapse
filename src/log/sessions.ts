import { closeSync, existsSync, openSync, readdirSync, readSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';

export interface SessionInfo { file: string; id: string; project: string; modified: Date; bytes: number; hint: string }

export function projectsDir(): string {
  return join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'projects');
}

/** Newest sessions first. Only the ones shown get opened. */
export function listSessions(limit = 15, dir = projectsDir()): SessionInfo[] {
  if (!existsSync(dir)) return [];
  const found: { file: string; modified: Date; bytes: number }[] = [];
  for (const project of readdirSync(dir, { withFileTypes: true })) {
    if (!project.isDirectory()) continue;
    for (const name of readdirSync(join(dir, project.name))) {
      if (!name.endsWith('.jsonl')) continue;
      const file = join(dir, project.name, name);
      const stat = statSync(file);
      if (stat.isFile() && stat.size > 0) found.push({ file, modified: stat.mtime, bytes: stat.size });
    }
  }
  found.sort((a, b) => b.modified.getTime() - a.modified.getTime());
  return found.slice(0, limit).map((s) => ({ ...s, id: basename(s.file, '.jsonl'), ...peek(s.file) }));
}

/** Finds a session by the start of its id. */
export function findSession(id: string, dir = projectsDir()): SessionInfo[] {
  return listSessions(Infinity, dir).filter((s) => s.id.startsWith(id));
}

/** Project folder and first prompt, for the picker in your own terminal. Never written anywhere. */
function peek(file: string): { project: string; hint: string } {
  const buffer = Buffer.alloc(256 * 1024);
  const fd = openSync(file, 'r');
  let text: string;
  try { text = buffer.toString('utf8', 0, readSync(fd, buffer, 0, buffer.length, 0)); } finally { closeSync(fd); }
  let project = '';
  let hint = '';
  for (const line of text.split('\n')) {
    let row;
    try { row = JSON.parse(line); } catch { continue; }
    if (!project && typeof row?.cwd === 'string') project = basename(row.cwd.replaceAll('\\', '/'));
    if (!hint && row?.type === 'user' && !row.isMeta) {
      const content = row.message?.content;
      const raw = typeof content === 'string' ? content : Array.isArray(content) ? content.map((b) => b?.text ?? '').join(' ') : '';
      // eslint-disable-next-line no-control-regex
      const clean = raw.replace(/<([\w-]+)>[\s\S]*?<\/\1>/g, ' ').replace(/[\u0000-\u001f\u007f-\u009f\s]+/g, ' ').trim();
      hint = clean;
    }
    if (project && hint) break;
  }
  return { project, hint };
}
