import { describe, expect, it } from 'vitest';
import { renderHtml } from '../src/cli/html.ts';
import { createAnonymizer } from '../src/film/anonymize.ts';
import { direct } from '../src/film/direct.ts';
import { layoutCity } from '../src/film/layout.ts';
import { LogReader } from '../src/log/read.ts';
import { session } from './session.ts';

const SECRET = 'sk-ant-CANARY-9f3a';
const options = { title: 'T', lang: 'en' as const, maxSeconds: 60 };
const read = (log: string[]) => { const r = new LogReader(); log.forEach((l) => r.add(l)); return r.timeline(); };

function leaky() {
  const s = session('/Users/mia.muster/clients/acme');
  s.row({ type: 'api-request-shape', shape: { system: [{ text: SECRET }] } });
  s.row({ type: 'attachment', attachment: { type: 'prompt_snapshot', systemPrompt: [SECRET] } });
  s.prompt(`Deploy with ${SECRET}`);
  s.say(SECRET);
  s.read('src/pay.ts', 40, SECRET);
  s.write('src/new.ts', 12, SECRET);
  s.edit('src/pay.ts', 40, 3, 1, SECRET);
  s.bash(`TOKEN=${SECRET} npm test`, `1 failed ${SECRET}`, true);
  s.tool('Grep', { pattern: SECRET, path: '/' }, SECRET);
  s.tool('WebFetch', { url: `https://x.test/?k=${SECRET}` }, SECRET);
  s.tool(`mcp__${SECRET}__go`, { a: SECRET }, SECRET);
  s.read(`/etc/${SECRET}`, 4);
  s.tool('Read', { file_path: `/Users/mia.muster/clients/acme/${SECRET}.txt` }, 'no such file', undefined, true);
  return read(s.lines);
}

describe('privacy', () => {
  it('lets no prompt, code, command, output or outside path into the film', () => {
    const film = direct(leaky(), { ...options, backdrop: [{ path: `lib/${SECRET}/hidden.ts`, lines: 9 }] });
    const json = JSON.stringify(film);
    for (const word of [SECRET, 'CANARY', 'mia', 'acme', 'Users', 'hidden', 'Deploy', '2026']) expect(json).not.toContain(word);
    expect(json).toContain('src/pay.ts');
  });

  it('hides names with --anonymize, consistently', () => {
    const film = direct(leaky(), { ...options, rename: createAnonymizer() });
    const json = JSON.stringify(film);
    for (const word of ['pay', 'new', 'src']) expect(json).not.toContain(word);
    expect(film.lots.every((l) => /^[a-z-0-9]+\/[a-z-0-9]+\.ts$/.test(l.name!))).toBe(true);
    const rename = createAnonymizer();
    expect(rename('a/b.test.ts')).toBe(rename('a/b.test.ts'));
    expect(rename('a/b.test.ts').split('/')[0]).toBe(rename('a/c.ts').split('/')[0]);
    expect(rename('a/b.test.ts')).toMatch(/\.test\.ts$/);
  });

  it('keeps a hostile file name inside the data block', () => {
    const film = { ...direct(leaky(), options), title: '</script><script>alert(1)</script>' };
    const html = renderHtml(film, '<title>{{TITLE}}</title><script type="application/json">{{FILM}}</script>');
    expect(html.match(/<script/g)).toHaveLength(1);
    expect(JSON.parse(/json">(.*)<\/script>/s.exec(html)![1]!).title).toBe(film.title);
  });
});

describe('directing', () => {
  const busy = (edits: number) => {
    const s = session('/p');
    for (let p = 0; p < 4; p++) {
      s.prompt('next');
      for (let i = 0; i < edits; i++) s.edit(`src/f${i % 30}.ts`, 50 + p * 10, 3, 1);
      s.bash('npm test', p % 2 ? '3 passed' : '1 failed', p % 2 === 0);
    }
    return direct(read(s.lines), options);
  };

  it('fits long sessions into the time limit and keeps test results visible', () => {
    const film = busy(400);
    expect(film.length).toBeLessThanOrEqual(60.5);
    expect(film.length).toBeGreaterThan(55);
    const test = film.events.find((e) => e.a === 'test')!;
    const edit = film.events.find((e) => e.a === 'edit')!;
    expect(test.d).toBeGreaterThan(edit.d * 5);
  });

  it('does not stretch short sessions', () => expect(busy(2).length).toBeLessThan(40));

  it('opens one chapter per prompt that led to work, in order', () => {
    const film = busy(3);
    expect(film.chapters).toHaveLength(4);
    expect(film.chapters[0]).toMatchObject({ t: 0, title: 'f0.ts' });
    const times = film.chapters.map((c) => c.t);
    expect(times).toEqual([...times].sort((a, b) => a - b));
  });

  it('tracks how tall each file is', () => {
    const s = session('/p');
    s.prompt('go'); s.write('a.ts', 10); s.edit('a.ts', 10, 6, 1);
    expect(direct(read(s.lines), options).events.map((e) => [e.from, e.to])).toEqual([[0, 10], [10, 15]]);
  });
});

describe('city layout', () => {
  const files = Array.from({ length: 300 }, (_, i) => ({ path: `${'abc'[i % 3]}/${i % 7}/${i % 2 ? 'deep/er/' : ''}f${i}.ts`, lines: i, touched: i < 9 }));
  const { plates, lots } = layoutCity(files);

  it('gives every file its own ground', () => {
    for (let i = 0; i < lots.length; i++) for (let j = i + 1; j < lots.length; j++) {
      const a = lots[i]!; const b = lots[j]!;
      expect(Math.max(Math.abs(a.x - b.x), Math.abs(a.z - b.z))).toBeGreaterThan(1.1);
    }
  });
  it('keeps every building on its plate', () => {
    for (const l of lots) {
      const p = plates[l.plate]!;
      expect(l.x > p.x && l.x < p.x + p.w && l.z > p.z && l.z < p.z + p.d).toBe(true);
    }
  });
  it('names only what the session touched', () => {
    expect(lots.filter((l) => l.name)).toHaveLength(9);
    expect(plates.some((p) => p.name === null && p.depth > 0)).toBe(true);
  });
});
