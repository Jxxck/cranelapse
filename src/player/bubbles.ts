import { Vector3, type PerspectiveCamera } from 'three';
import type { Film, FilmEvent, Lang } from '../film/types.ts';
import { SKINS } from './city.ts';
import type { Crew, Person } from './crew.ts';
import { TALL } from './figure.ts';
import { clamp, lastBefore, verdictAt } from './state.ts';
import { results, waiting, words } from './text.ts';

interface Words { kind: string; what: string; name: string; detail: string; since: number }
interface Bubble { box: HTMLElement; who: HTMLElement; what: HTMLElement; name: HTMLElement; detail: HTMLElement; width: number; height: number; key: string }

/** Speech bubbles are plain HTML over the canvas, so their text stays sharp at every size. */
export class Bubbles {
  private pool = new Map<number, Bubble>();
  private spot = new Vector3();

  constructor(private host: HTMLElement, private film: Film, private crew: Crew, private lang: Lang) {}

  private label(p: Person): string {
    const text = words[this.lang];
    if (p.who < 0) return text.main;
    const w = this.film.workers[p.who]!;
    if (w.kind === 'task') return text.task;
    return w.role && w.role !== 'general-purpose' && w.role !== 'claude' ? w.role : text.agent;
  }

  private says(p: Person, t: number): Words | undefined {
    const text = words[this.lang];
    const e: FilmEvent | undefined = p.events[lastBefore(p.events, t)];
    const worker = p.who < 0 ? undefined : this.film.workers[p.who]!;
    if (worker) {
      const stint = p.stints.findLast((s) => s.from <= t);
      if (!stint || t >= stint.to) return undefined;
      if (!e || e.t < stint.from) return { kind: 'hand', what: worker.title ? '' : text.onMyWay, name: worker.title ?? (worker.action ? text[worker.action] : ''), detail: '', since: stint.from };
      if (e.a === 'report') return { kind: e.x ? 'fail' : 'hand', what: e.x ? text.failed : text.report, name: results(p.events.filter((x) => x.t >= stint.from && x.t <= e.t), worker, this.lang), detail: '', since: e.t };
    } else {
      const open = this.crew.waitingFor(t);
      if (!e || t > e.t + e.d + 1.2) return open ? { kind: 'wait', what: waiting(open, this.lang), name: '', detail: '', since: e ? e.t + e.d + 1.2 : 0 } : undefined;
      if (e.a === 'delegate') {
        const to = this.film.workers[e.o!];
        return { kind: 'hand', what: text.delegate, name: to?.title ?? '', detail: '', since: e.t };
      }
    }
    const verdict = (e.v === 'pass' || e.v === 'fail') && t >= verdictAt(e) ? e.v : undefined;
    const path = e.f === undefined ? '' : this.film.files[e.f]!.name;
    return {
      kind: verdict ?? (e.x ? 'fail' : e.a), what: verdict ? text[verdict] : e.x ? text.failed : text[e.a],
      name: path.slice(path.lastIndexOf('/') + 1), since: e.t,
      detail: [e.add ? `+${e.add}` : '', e.del ? `−${e.del}` : ''].filter(Boolean).join(' '),
    };
  }

  private make(p: Person): Bubble {
    const make = (tag: string, cls = '') => { const el = document.createElement(tag); el.className = cls; return el; };
    const box = make('div', 'bubble');
    const who = make('div', 'who');
    const [what, name, detail] = [make('div'), make('b'), make('i')];
    const worker = p.who < 0 ? undefined : this.film.workers[p.who]!;
    box.style.setProperty('--who', !worker ? '#d9795a' : worker.kind === 'task' ? '#5b6572' : SKINS[(p.who + 1) % SKINS.length]!);
    who.textContent = this.label(p);
    box.append(who, what, name, detail);
    this.host.append(box);
    return { box, who, what, name, detail, width: 0, height: 0, key: '' };
  }

  update(t: number, camera: PerspectiveCamera, width: number, height: number, quiet: boolean) {
    const small = width <= 760;
    this.host.classList.toggle('small', small);
    const list: { p: Person; say: Words; x: number; y: number; depth: number }[] = [];
    if (!quiet) for (const p of this.crew.people) {
      const pose = this.crew.pose(p, t);
      const say = pose && pose.size > 0.6 ? this.says(p, t) : undefined;
      if (!pose || !say) continue;
      this.spot.set(pose.x, pose.y + TALL + 0.25, pose.z).project(camera);
      if (this.spot.z > 1 || Math.abs(this.spot.x) > 1.02 || Math.abs(this.spot.y) > 1.05) continue;
      list.push({ p, say, x: (this.spot.x * 0.5 + 0.5) * width, y: (0.5 - this.spot.y * 0.5) * height, depth: this.spot.z });
    }
    // Too many voices at once are noise: the most recent ones speak.
    const rank = (l: (typeof list)[number]) => l.say.since - (l.say.kind === 'wait' ? 100 : 0);
    const speaking = list.sort((a, b) => rank(b) - rank(a)).slice(0, small ? 3 : 7).sort((a, b) => b.y - a.y);

    const used = new Set<number>();
    const taken: { x0: number; x1: number; y0: number; y1: number }[] = [];
    for (const { p, say, x, y } of speaking) {
      used.add(p.who);
      let b = this.pool.get(p.who);
      if (!b) { b = this.make(p); this.pool.set(p.who, b); }
      b.box.hidden = false;
      const key = `${small}|${say.kind}|${say.what}|${say.name}|${say.detail}`;
      if (key !== b.key) {
        b.key = key;
        b.box.dataset.kind = say.kind;
        b.what.textContent = say.what; b.name.textContent = say.name; b.detail.textContent = say.detail;
        b.width = b.box.offsetWidth; b.height = b.box.offsetHeight;
      }
      let left = clamp(x - b.width / 2, 6, Math.max(6, width - b.width - 6));
      let top = y - b.height - 8;
      // The clock keeps its corner.
      const dodge = () => { if (top < 84 && left + b.width > width - 150) left = Math.max(6, width - 156 - b.width); };
      dodge();
      // Bubbles further back move up until nothing covers them.
      for (let guard = 0; guard < 8; guard++) {
        const hit = taken.find((o) => left < o.x1 + 4 && left + b.width > o.x0 - 4 && top < o.y1 + 5 && top + b.height > o.y0 - 5);
        if (!hit) break;
        top = hit.y0 - b.height - 6;
      }
      top = Math.max(6, top);
      dodge();
      // No room left: better silent than unreadable.
      if (taken.some((o) => left < o.x1 && left + b.width > o.x0 && top < o.y1 && top + b.height > o.y0)) { b.box.hidden = true; continue; }
      taken.push({ x0: left, x1: left + b.width, y0: top, y1: top + b.height });
      b.box.style.transform = `translate(${left.toFixed(1)}px, ${top.toFixed(1)}px)`;
      b.box.style.setProperty('--lean', `${clamp(x - left - b.width / 2, -b.width / 2 + 10, b.width / 2 - 10).toFixed(1)}px`);
    }
    for (const [who, b] of this.pool) if (!used.has(who) && !b.box.hidden) b.box.hidden = true;
  }
}
