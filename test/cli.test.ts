import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { session } from './session.ts';

// Runs the copy inside the plugin, because that is what people install.
const cli = join(import.meta.dirname, '../plugin/skills/film/scripts/cranelapse.mjs');
const id = '9b7e0d24-1111-4222-8333-444455556666';

const log = session('/home/mia/shop');
log.prompt('Fix the discount');
log.read('src/price.ts', 40);
log.edit('src/price.ts', 40, 3, 1);

function sandbox() {
  const cwd = mkdtempSync(join(tmpdir(), 'cranelapse-test-'));
  const env = { ...process.env, CLAUDE_CONFIG_DIR: cwd };
  mkdirSync(join(cwd, 'projects/shop'), { recursive: true });
  writeFileSync(join(cwd, `projects/shop/${id}.jsonl`), log.lines.join('\n'));
  return { cwd, run: (...args: string[]) => spawnSync(process.execPath, [cli, ...args], { cwd, env, encoding: 'utf8' }) };
}

describe('plugin', () => {
  it('ships the current build', () => {
    expect(readFileSync(cli, 'utf8')).toBe(readFileSync(join(import.meta.dirname, '../dist/cli.js'), 'utf8'));
  });
  it('lists sessions with their full id', () => expect(sandbox().run('--list').stdout).toContain(id));
  it('films a session by id and prints its chapters', () => {
    const { cwd, run } = sandbox();
    expect(run(id, '--no-open', '--chapters', 'Bug hunt').stdout).toContain('Chapters: 1. Bug hunt');
    expect(run(id, '--no-open').status).toBe(0); // replaces its own film
    expect(readFileSync(join(cwd, 'cranelapse.html'), 'utf8')).toContain('Made with Cranelapse.');
  });
  it('never replaces a file that is not a film', () => {
    const { cwd, run } = sandbox();
    writeFileSync(join(cwd, 'index.html'), 'mine');
    expect(run(id, '--no-open', '-o', 'index.html').status).toBe(1);
    expect(run(id, '--no-open', '-o', 'app.ts').status).toBe(1);
    expect(run(id, '--no-open', '--still', 'app.ts').status).toBe(1);
    expect(readFileSync(join(cwd, 'index.html'), 'utf8')).toBe('mine');
  });
});
