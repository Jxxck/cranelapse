import { describe, expect, it } from 'vitest';
import { countLines, LogReader, relativeTo } from '../src/log/read.ts';
import { classifyCommand, judgeTest } from '../src/log/verdict.ts';
import { session } from './session.ts';

const read = (log: string[]) => { const r = new LogReader(); log.forEach((l) => r.add(l)); return r.timeline(); };

describe('commands', () => {
  it.each([
    ['npm test', 'test'], ['pnpm run test:unit -- --watch=false', 'test'], ['cd api && pytest -q', 'test'],
    ['node --test', 'test'], ['npx vitest run 2>&1 | tail -20', 'test'], ['go test ./...', 'test'],
    ['npm run build', 'build'], ['npx tsc --noEmit', 'build'], ['git commit -m "fix npm test"', 'commit'],
    ['git -C app commit -am x', 'commit'], ['cat test.txt', 'command'], ['ls tests', 'command'], ['echo "npm test"', 'command'],
    ['rm -rf latest', 'command'],
  ])('%s is %s', (command, action) => expect(classifyCommand(command)).toBe(action));

  it.each([
    ['npm test', 'Tests  2 failed | 5 passed (7)', true, 'fail'],
    ['npm test | tail', '# pass 4\n# fail 1', false, 'fail'],
    ['npm test | tail', 'ℹ pass 5\nℹ fail 0', false, 'pass'],
    ['pytest', '5 passed in 0.1s', false, 'pass'],
    ['npm test | head -3', 'compiling', false, 'unknown'],
    ['npm test', '', false, 'pass'],
    ['cargo test', 'test result: ok. 3 passed; 0 failed', false, 'pass'],
    ['rspec', '10 examples, 0 failures', false, 'pass'],
    ['npm test', 'npm error Missing script: "test"', true, 'unknown'],
  ] as const)('%s with %j', (command, output, errored, verdict) => expect(judgeTest(command, output, errored)).toBe(verdict));
});

describe('paths and lines', () => {
  it('keeps paths inside the project only', () => {
    expect(relativeTo('/home/mia/shop', '/home/mia/shop/src/a.ts')).toBe('src/a.ts');
    expect(relativeTo('/home/mia/shop', '/home/mia/shop-secret/a.ts')).toBeUndefined();
    expect(relativeTo('/home/mia/shop', '/home/mia/shop/../.ssh/id')).toBeUndefined();
    expect(relativeTo('C:\\Work\\Shop', 'c:\\work\\shop\\src\\a.ts')).toBe('src/a.ts');
    expect(relativeTo('/r', 'src/./b.ts')).toBe('src/b.ts');
  });
  it('counts lines', () => expect(['', 'a', 'a\n', 'a\nb'].map(countLines)).toEqual([0, 1, 1, 2]));
});

describe('session log', () => {
  it('extracts reads, edits, new files and test results', () => {
    const s = session('/home/mia/shop');
    s.prompt('Fix the cart');
    s.read('src/cart.ts', 120);
    s.edit('src/cart.ts', 120, 5, 2);
    s.write('test/cart.test.ts', 30);
    s.bash('npm test', '1 failed\n at /home/mia/shop/src/cart.ts:12:3', true);
    s.edit('src/cart.ts', 123, 1, 1);
    s.bash('npm test', '4 passed');
    const t = read(s.lines);
    expect(t.files).toEqual([{ path: 'src/cart.ts', startLines: 120 }, { path: 'test/cart.test.ts', startLines: 0 }]);
    expect(t.events.map((e) => e.action)).toEqual(['read', 'edit', 'create', 'test', 'edit', 'test']);
    expect(t.events[1]).toMatchObject({ file: 0, add: 5, del: 2, lines: 123 });
    expect(t.events[3]).toMatchObject({ verdict: 'fail', blames: [0, 1] });
    expect(t.events[5]!.verdict).toBe('pass');
    expect(t.prompts).toEqual([0]);
  });

  it('skips files outside the project, notes from the CLI, repeated and broken rows', () => {
    const s = session('/home/mia/shop');
    s.prompt('Go');
    s.read('/home/mia/.ssh/config', 9);
    s.row({ type: 'user', isMeta: true, message: { role: 'user', content: 'Caveat' } });
    s.row({ type: 'user', message: { role: 'user', content: '<local-command-stdout>x</local-command-stdout>' } });
    s.read('src/a.ts', 5);
    const t = read([...s.lines, ...s.lines, '{"type":"user","mess']);
    expect(t.outside).toBe(1);
    expect(t.files.map((f) => f.path)).toEqual(['src/a.ts']);
    expect(t.prompts).toHaveLength(1);
    expect(t.events).toHaveLength(1);
  });

  it('does not raise a building for a file that could not be read', () => {
    const s = session('/p');
    s.prompt('Go');
    s.tool('Read', { file_path: '/p/nope.ts' }, 'File does not exist.', undefined, true);
    const t = read(s.lines);
    expect(t.files).toEqual([]);
    expect(t.events[0]).toMatchObject({ action: 'read', failed: true });
  });
});

describe('helpers', () => {
  it('connects tasks, helpers and answers', () => {
    const s = session('/p');
    s.prompt('go');
    s.launch('a', 'Explore', 'look');
    s.launch('b', 'my-secret-agent', 'build');
    s.as('b', () => { s.launch('c', 'Plan', 'deeper'); s.write('x.ts', 5); });
    s.as('a', () => { s.read('y.ts', 5); });
    s.agentDone('a'); s.agentDone('c'); s.agentDone('b', 'failed');
    s.background('t', 'npm test', 'tests'); s.taskDone('t');
    s.tool('SendMessage', { to: 'a', message: 'x' }, 'ok');
    s.agentDone('a');
    const reader = new LogReader();
    s.lines.forEach((l) => reader.add(l));
    const t = reader.timeline();
    expect(t.workers.map((w) => [w.kind, w.role, w.by])).toEqual([['agent', 'Explore', undefined], ['agent', undefined, undefined], ['agent', 'Plan', 1], ['task', undefined, undefined]]);
    const steps = t.events.map((e) => `${e.who ?? 'main'} ${e.action}${e.to === undefined ? '' : ` ${e.to}`}${e.verdict ? ` ${e.verdict}` : ''}${e.failed ? ' failed' : ''}`);
    expect(steps).toEqual(['main delegate 0', 'main delegate 1', '1 delegate 2', '1 create', '0 read', '0 report', '2 report', '1 report failed',
      'main delegate 3', '3 test pass', '3 report', 'main delegate 0', '0 report']);
  });

  it('copes with old logs that only mark rows as a side chain', () => {
    const s = session('/p');
    s.prompt('go'); s.as('old', () => s.read('y.ts', 5));
    const reader = new LogReader();
    s.lines.forEach((l) => { const row = JSON.parse(l); delete row.agentId; reader.add(JSON.stringify(row)); });
    expect(reader.timeline().events.map((e) => [e.action, e.who])).toEqual([['delegate', undefined], ['read', 0]]);
  });
});
