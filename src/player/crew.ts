import type { Film, FilmEvent } from '../film/types.ts';
import { avenue, DEPTH, KERB, streetOf, WIDTH, type Campus } from './campus.ts';
import { clamp, lastBefore, mix, smooth } from './state.ts';

/**
 * Who is where, and when. The main chat and every helper get an itinerary
 * planned from the events before the film starts, so a figure's position is a
 * pure function of film time.
 */

export type Place =
  | { at: 'home' }
  /** In front of someone's desk, to hand something over. */
  | { at: 'visit'; host: number; side: number }
  | { at: 'floor'; file: number; desk: number }
  /** Team room for agents without a file, machine yard for background commands. */
  | { at: 'team' | 'yard'; desk: number };

interface Stop { place: Place; from: number; to: number }
interface Stint { from: number; report: number; to: number; stops: Stop[] }

export interface Person {
  /** Index into `film.workers`, or -1 for the main chat. */
  who: number;
  /** Which body plays this person. Bodies are reused once someone has left. */
  seat: number;
  events: FilmEvent[];
  stints: Stint[];
}

export interface Pose { x: number; y: number; z: number; turn: number; walking: number; size: number; carries: boolean; working: boolean }

interface Point { x: number; y: number; z: number }

export const DESKS = [-0.85, 0.35] as const;
export const TEAM_X = -6.1;
export const YARD_X = 6.1;
const SPEED = 10;
const HAND = 0.35;

export class Crew {
  readonly people: Person[] = [];
  readonly seats: number;

  constructor(private film: Film, private campus: Campus, private floorY: (file: number, t: number) => number) {
    const by = (who: number) => film.events.filter((e) => (e.w ?? -1) === who);
    const main: Person = { who: -1, seat: 0, events: by(-1), stints: [{ from: 0, report: Infinity, to: Infinity, stops: [{ place: { at: 'home' }, from: 0, to: 0 }] }] };
    this.people.push(main);

    // A stint runs from getting a task to handing in the result.
    const free: number[] = [];
    film.workers.forEach((_, who) => {
      const given = film.events.filter((e) => e.o === who);
      const events = by(who);
      const reports = events.filter((e) => e.a === 'report');
      const stints: Stint[] = [];
      for (const g of given) {
        const last = stints.at(-1);
        if (last && g.t < last.report) continue;
        const report = reports.find((r) => r.t >= g.t);
        const next: Stint = { from: g.t, report: report?.t ?? Infinity, to: Infinity, stops: [] };
        if (last && last.to > g.t) last.to = g.t;
        next.to = report ? report.t + 2.2 : Infinity;
        stints.push(next);
      }
      if (!stints.length) return;
      const from = stints[0]!.from;
      let seat = free.findIndex((until) => until <= from);
      if (seat < 0) seat = free.length;
      free[seat] = Math.max(...stints.map((s) => s.to));
      this.people.push({ who, seat: seat + 1, events, stints });
    });
    this.seats = free.length + 1;
    for (const p of this.people) this.plan(p);
  }

  private place(p: Person, e: FilmEvent): Place {
    if (e.f !== undefined) return { at: 'floor', file: e.f, desk: p.seat % 2 };
    if (p.who < 0) return { at: 'home' };
    return { at: this.film.workers[p.who]!.kind === 'task' ? 'yard' : 'team', desk: (p.seat - 1) % 4 };
  }

  private plan(p: Person): void {
    for (const s of p.stints) {
      const host = p.who < 0 ? -1 : (this.film.events.find((e) => e.o === p.who && e.t === s.from)?.w ?? -1);
      const side = p.seat % 4;
      if (p.who >= 0) s.stops.push({ place: { at: 'visit', host, side }, from: s.from, to: s.from });
      const jobs = p.events.filter((e) => e.t >= s.from && e.t < s.report && e.a !== 'report');
      // Someone without a single logged step still goes to work.
      if (p.who >= 0 && !jobs.some((e) => e.f !== undefined)) {
        s.stops.push(this.leg(s.stops.at(-1)!, this.place(p, { t: 0, d: 0, r: 0, a: 'command' }), s.from + HAND, s.from + 2));
      }
      for (const e of jobs) {
        const here = s.stops.at(-1)!;
        // Commands and searches happen wherever the person already is, except for handing out work.
        const place = e.f === undefined && p.who >= 0 && here.place.at !== 'visit' ? here.place : e.f === undefined && p.who < 0 && e.a !== 'delegate' && e.a !== 'test' && e.a !== 'commit' ? here.place : this.place(p, e);
        if (same(place, here.place)) continue;
        const ready = here.to + (p.who >= 0 && s.stops.length === 1 ? HAND : e.a === 'delegate' ? 0.1 : 0.45);
        const next = this.leg(here, place, ready, e.t + 0.1);
        // Fast work in many places: skip the stops nobody could reach in time.
        if (next.to > e.t + e.d + 0.9 && e.a !== 'delegate' && s.stops.length > 1) continue;
        s.stops.push(next);
      }
      if (Number.isFinite(s.report)) {
        const here = s.stops.at(-1)!;
        const from = Math.min(Math.max(s.report, here.to), s.to - 1);
        s.stops.push({ place: { at: 'visit', host, side }, from, to: s.to - 0.7 });
      }
    }
  }

  private leg(here: Stop, place: Place, ready: number, due: number): Stop {
    const route = this.route(here.place, place, due);
    let length = 0;
    for (let i = 1; i < route.length; i++) length += distance(route[i - 1]!, route[i]!);
    const takes = clamp(length / SPEED, 0.5, 1.7);
    const from = Math.max(ready, due - takes);
    return { place, from, to: from + takes };
  }

  /** Where someone stands at a place, and how they get from there to the street. Last point is on the street. */
  private exit(place: Place, t: number): Point[] {
    if (place.at === 'floor') {
      const h = this.campus.houses[this.campus.rooms[place.file]!.house]!;
      const y = this.floorY(place.file, t);
      const z = h.z + 0.1;
      const lift = h.x + WIDTH / 2 + 0.36;
      const door = h.z + DEPTH / 2 - 0.35;
      return [{ x: h.x + DESKS[place.desk]!, y, z }, { x: h.x + 1.2, y, z }, { x: lift, y, z: door }, { x: lift, y: KERB, z: door }, { x: lift, y: 0, z: streetOf(h.z) }];
    }
    if (place.at === 'visit' && place.host >= 0) {
      // Reporting to another helper: meet them at their current desk.
      const host = this.people.find((p) => p.who === place.host);
      const at = host && this.stopAt(host, t)?.place;
      if (at && at.at !== 'visit') return this.exit(at.at === 'floor' ? { ...at, desk: 1 - at.desk } : at, t);
      return this.exit({ at: 'team', desk: place.side }, t);
    }
    const street = streetOf(0);
    if (place.at === 'home') return [{ x: 0, y: KERB, z: -0.35 }, { x: 1.7, y: KERB, z: -0.35 }, { x: 2.35, y: KERB, z: -1.2 }, { x: 2.35, y: 0, z: street }];
    if (place.at === 'visit') {
      const x = [-0.95, 0.95, -1.9, 1.9][place.side]!;
      const out = x < 0 ? -2.35 : 2.35;
      return [{ x, y: KERB, z: 1.25 }, { x: out, y: KERB, z: 0.9 }, { x: out, y: 0, z: street }];
    }
    const x = (place.at === 'team' ? TEAM_X : YARD_X) + [-1.05, 1.05, -1.05, 1.05][place.desk]!;
    const z = place.desk < 2 ? 0.75 : -0.95;
    const mid = place.at === 'team' ? TEAM_X : YARD_X;
    return [{ x, y: KERB, z }, { x: mid, y: KERB, z }, { x: mid, y: 0, z: street }];
  }

  private route(a: Place, b: Place, t: number): Point[] {
    const out = this.exit(a, t);
    const back = this.exit(b, t).reverse();
    if (a.at === 'floor' && b.at === 'floor' && this.campus.rooms[a.file]!.house === this.campus.rooms[b.file]!.house) return [...out.slice(0, 3), ...back.slice(2)];
    const p = out.at(-1)!;
    const q = back[0]!;
    if (Math.abs(p.z - q.z) < 0.1) return [...out, ...back];
    // The avenue next to the building further back leads to both streets.
    const far = p.z < q.z ? p : q;
    const x = avenue(far.x - WIDTH / 2 - 0.36);
    return [...out, { x, y: 0, z: p.z }, { x, y: 0, z: q.z }, ...back];
  }

  private stintAt(p: Person, t: number): Stint | undefined {
    return p.stints.find((s) => t >= s.from && t < s.to);
  }

  private stopAt(p: Person, t: number): Stop | undefined {
    const s = this.stintAt(p, t);
    return s?.stops.findLast((stop) => stop.from <= t) ?? s?.stops[0];
  }

  pose(p: Person, t: number): Pose | undefined {
    const s = this.stintAt(p, t);
    if (!s) return undefined;
    const i = Math.max(0, s.stops.findLastIndex((stop) => stop.from <= t));
    const stop = s.stops[i]!;
    const main = p.who < 0;
    const size = main ? 1 : smooth((t - s.from) / 0.3) * (Number.isFinite(s.report) ? 1 - smooth((t - s.to + 0.35) / 0.35) : 1);
    const last = Number.isFinite(s.report) && i === s.stops.length - 1;
    const carries = !main && (i === 0 || (i === 1 && t < stop.to) || (last && t < stop.to + 0.2));
    if (i > 0 && t < stop.to) {
      const route = this.route(s.stops[i - 1]!.place, stop.place, t);
      const k = smooth((t - stop.from) / (stop.to - stop.from));
      const [at, next] = along(route, k);
      return { ...at, turn: Math.atan2(next.x - at.x, next.z - at.z), walking: 1, size, carries, working: false };
    }
    const at = this.exit(stop.place, t)[0]!;
    // Everyone faces the camera at work, and the main desk when handing over.
    const turn = stop.place.at === 'visit' && stop.place.host < 0 ? Math.PI * (at.x < 0 ? 0.75 : -0.75) : 0;
    const e = p.events[lastBefore(p.events, t)];
    return { ...at, turn, walking: 0, size, carries, working: stop.place.at !== 'visit' && (main ? !!e && t < e.t + e.d + 0.6 : true) };
  }

  /** Handed-out work that has not come back yet. */
  waitingFor(t: number): number {
    return this.people.filter((p) => p.who >= 0 && p.stints.some((s) => s.from <= t && t < s.report && Number.isFinite(s.report))).length;
  }
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

function same(a: Place, b: Place): boolean {
  if (a.at === 'floor' && b.at === 'floor') return a.file === b.file;
  return a.at === b.at && a.at !== 'visit';
}

function along(route: Point[], k: number): [Point, Point] {
  let total = 0;
  for (let i = 1; i < route.length; i++) total += distance(route[i - 1]!, route[i]!);
  let left = total * clamp(k);
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1]!;
    const b = route[i]!;
    const d = distance(a, b);
    if (left <= d && d > 0) {
      const f = left / d;
      return [{ x: mix(a.x, b.x, f), y: mix(a.y, b.y, f), z: mix(a.z, b.z, f) }, { x: b.x + (b.x - a.x) * 0.01, y: b.y, z: b.z + (b.z - a.z) * 0.01 }];
    }
    left -= d;
  }
  return [route.at(-1)!, { ...route.at(-1)!, z: route.at(-1)!.z + 1 }];
}
