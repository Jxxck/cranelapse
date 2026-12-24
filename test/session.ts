/** Builds log lines in the shape Claude Code 2.1 writes them, checked against real transcripts. */
export function session(root: string, start = Date.UTC(2026, 0, 5, 9)) {
  const lines: string[] = [];
  let now = start;
  let n = 0;
  const abs = (p: string) => (p.startsWith('/') ? p : `${root}/${p}`);
  const row = (o: object) => {
    now += 1000;
    lines.push(JSON.stringify({ uuid: `row-${++n}`, isSidechain: false, cwd: root, timestamp: new Date(now).toISOString(), ...o }));
  };
  const tool = (name: string, input: object, content: string, toolUseResult?: unknown, isError = false) => {
    const id = `toolu_${n}`;
    row({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id, name, input }] } });
    row({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content, is_error: isError }] }, toolUseResult });
  };
  const text = (count: number, line = 'x') => `${line}\n`.repeat(count);
  return {
    lines, row, tool,
    wait: (seconds: number) => { now += seconds * 1000; },
    prompt: (content: string) => row({ type: 'user', message: { role: 'user', content } }),
    say: (t: string) => row({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: t }] } }),
    read: (path: string, total: number, body = 'x') =>
      tool('Read', { file_path: abs(path) }, body, { type: 'text', file: { filePath: abs(path), content: body, numLines: total, startLine: 1, totalLines: total } }),
    write: (path: string, count: number, body = 'x') =>
      tool('Write', { file_path: abs(path), content: text(count, body) }, 'File created', { type: 'create', filePath: abs(path), content: text(count, body), structuredPatch: [], originalFile: null }),
    edit: (path: string, before: number, add: number, del: number, body = 'x') =>
      tool('Edit', { file_path: abs(path), old_string: body, new_string: body }, 'File updated', {
        filePath: abs(path), oldString: body, newString: body, originalFile: text(before, body),
        structuredPatch: [{ oldStart: 1, oldLines: del, newStart: 1, newLines: add, lines: [...Array(del).fill('-' + body), ...Array(add).fill('+' + body)] }],
      }),
    bash: (command: string, stdout: string, isError = false) =>
      tool('Bash', { command, description: 'run' }, isError ? `Exit code 1\n${stdout}` : stdout, isError ? `Error: Exit code 1\n${stdout}` : { stdout, stderr: '', interrupted: false }, isError),
  };
}
