import { describe, expect, it } from 'vitest';
import { renderHtml } from '../src/cli/html.ts';
import { createAnonymizer } from '../src/film/anonymize.ts';
import { direct, redact } from '../src/film/direct.ts';
import { LogReader } from '../src/log/read.ts';
import { DEPTH, FLOOR_SOLIDS, KERB, planCampus, solids, WIDTH } from '../src/player/campus.ts';
import { Crew } from '../src/player/crew.ts';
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
  s.launch('a1', `spy-${SECRET}`, `Look at ${SECRET}`, SECRET);
  s.as('a1', () => s.read('src/pay.ts', 40, SECRET));
  s.agentDone('a1');
  s.background('b1', `curl ${SECRET}`, `Call ${SECRET}`);
  s.taskDone('b1', 1);
  s.tool('Grep', { pattern: SECRET, path: '/' }, SECRET);
  s.tool('WebFetch', { url: `https://x.test/?k=${SECRET}` }, SECRET);
  s.tool(`mcp__${SECRET}__go`, { a: SECRET }, SECRET);
  s.read(`/etc/${SECRET}`, 4);
  s.tool('Read', { file_path: `/Users/mia.muster/clients/acme/${SECRET}.txt` }, 'no such file', undefined, true);
  return read(s.lines);
}

describe('privacy', () => {
  it('lets no prompt, code, command, output or outside path into the film', () => {
    const film = direct(leaky(), { ...options, backdrop: [9] });
    const json = JSON.stringify(film);
    for (const word of [SECRET, 'CANARY', 'mia', 'acme', 'Users', 'spy', 'Look at', 'Call', 'toolu', 'Deploy', '2026']) expect(json).not.toContain(word);
    expect(json).toContain('src/pay.ts');
  });

  it('shows task titles only when asked, and strikes out keys and paths', () => {
    const film = direct(leaky(), { ...options, taskTitles: true });
    expect(film.workers.map((w) => w.title)).toEqual(['Look at •••', 'Call •••']);
    expect(redact('Fix /Users/mia/acme/x.ts for a@b.de with ghp_0123456789abcdef')).toBe('Fix ••• for ••• with •••');
    expect(redact('Build the stamp API')).toBe('Build the stamp API');
  });

  it('hides names with --anonymize, consistently', () => {
    const film = direct(leaky(), { ...options, rename: createAnonymizer() });
    const json = JSON.stringify(film);
    for (const word of ['pay', 'new', 'src']) expect(json).not.toContain(word);
    expect(film.files.every((f) => /^[a-z-0-9]+\/[a-z-0-9]+\.ts$/.test(f.name))).toBe(true);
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

describe('the company', () => {
  const s = session('/p');
  s.prompt('go');
  for (let i = 0; i < 40; i++) s.read(`${'abcdefgh'[i % 8]}/f${i}.ts`, i * 20);
  for (const id of ['x', 'y', 'z']) s.launch(id, 'Explore', id);
  s.as('x', () => { s.edit('a/f0.ts', 10, 3, 1); s.write('new/one.ts', 50); });
  s.as('y', () => { s.read('b/f1.ts', 20); });
  s.agentDone('y'); s.agentDone('x');
  s.background('t', 'npm test', 'tests'); s.taskDone('t', 1);
  s.launch('w', 'Plan', 'later'); s.agentDone('w');
  const film = direct(read(s.lines), options);
  const campus = planCampus(film);
  const crew = new Crew(film, campus, (f) => KERB + 0.14 + campus.rooms[f]!.level * 2);

  it('gives every file one floor and every building its own ground', () => {
    expect(campus.houses.flatMap((h) => h.floors).sort((a, b) => a - b)).toEqual(film.files.map((_, i) => i));
    const spots = campus.houses.map((h) => `${h.x}|${h.z}`);
    expect(new Set(spots).size).toBe(spots.length);
  });

  it('lets everyone walk without jumps', () => {
    for (const p of crew.people) {
      let before = crew.pose(p, 0);
      for (let t = 0; t < film.length; t += 1 / 60) {
        const now = crew.pose(p, t);
        if (now) for (const n of [now.x, now.y, now.z, now.turn, now.size]) expect(Number.isFinite(n)).toBe(true);
        if (now && before && before.size > 0.05 && now.size > 0.05) expect(Math.hypot(now.x - before.x, now.y - before.y, now.z - before.z)).toBeLessThan(0.75);
        before = now;
      }
    }
  });

  it('never lets anyone walk through a wall, a desk, a tree or a lamp', () => {
    const around = solids(campus);
    const R = 0.4;
    const hits = new Set<string>();
    const touches = (x: number, z: number, o: { x: number; z: number; hx: number; hz: number }) =>
      Math.hypot(Math.max(0, Math.abs(x - o.x) - o.hx), Math.max(0, Math.abs(z - o.z) - o.hz)) < R - 0.03;
    for (const p of crew.people) for (let t = 0; t < film.length; t += 1 / 30) {
      const at = crew.pose(p, t);
      if (!at) continue;
      for (const o of around) if (at.y < o.high && touches(at.x, at.z, o)) hits.add(`outside ${JSON.stringify(o)} at ${at.x.toFixed(2)},${at.z.toFixed(2)}`);
      for (const h of campus.houses) {
        const [x, z] = [at.x - h.x, at.z - h.z];
        if (at.y > KERB + 0.01) { for (const o of FLOOR_SOLIDS) if (touches(x, z, o)) hits.add(`inside ${JSON.stringify(o)} at ${x.toFixed(2)},${z.toFixed(2)}`); }
        else if (touches(x, z, { x: 0, z: 0, hx: WIDTH / 2, hz: DEPTH / 2 })) hits.add(`house at ${x.toFixed(2)},${z.toFixed(2)}`);
      }
    }
    expect([...hits]).toEqual([]);
  });

  it('sends helpers home once they reported, and keeps the others', () => {
    const there = (who: number, t: number) => !!crew.pose(crew.people.find((p) => p.who === who)!, t);
    const report = (who: number) => film.events.find((e) => e.a === 'report' && e.w === who)!.t;
    expect(there(1, report(1) + 1)).toBe(true);
    expect(there(1, report(1) + 4)).toBe(false);
    expect(there(2, film.length)).toBe(true); // never reported
    expect(film.events.find((e) => e.a === 'test')).toMatchObject({ v: 'fail', w: 3 });
  });
});
