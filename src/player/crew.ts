import type { Film, FilmEvent } from '../film/types.ts';
import { AISLE_Z, avenue, DESK_X, HALL_X, HQ, KERB, LIFT_X, LIFT_Z, SEAT_Z, SIDE, streetOf, type Campus } from './campus.ts';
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

export interface Pose { x: number; y: number; z: number; turn: number; /** Distance walked on this way, 0 when standing. */ walked: number; walking: number; riding: boolean; size: number; carries: boolean; working: boolean }

interface Point { x: number; y: number; z: number }

/** Units per second. A brisk walk for someone 1.4 units tall. */
const SPEED = 6.5;
/** Everyone keeps to the right on the street, so people pass each other. */
const LANE = 0.36;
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
        next.to = report ? report.t + 3.6 : Infinity;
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
    if (e.f !== undefined) return this.free({ at: 'floor', file: e.f, desk: p.seat % 2 }, 2, e.t);
    if (p.who < 0) return { at: 'home' };
    return this.free({ at: this.film.workers[p.who]!.kind === 'task' ? 'yard' : 'team', desk: (p.seat - 1) % 4 }, 4, e.t);
  }

  /** Two people at one desk look like one odd person, so newcomers take the next free one. */
  private free<T extends Extract<Place, { desk: number }>>(wish: T, desks: number, t: number): T {
    for (let i = 0; i < desks; i++) {
      const place = { ...wish, desk: (wish.desk + i) % desks };
      const used = this.people.some((p) => p.stints.some((s) => s.stops.some((stop, k) => stop.from <= t && t < (s.stops[k + 1]?.from ?? s.to) && same(stop.place, place) && 'desk' in stop.place && stop.place.desk === place.desk)));
      if (!used) return place;
    }
    return wish;
  }

  private plan(p: Person): void {
    for (const s of p.stints) {
      const host = p.who < 0 ? -1 : (this.film.events.find((e) => e.o === p.who && e.t === s.from)?.w ?? -1);
      const side = (p.seat + 3) % 8;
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
        const next = this.leg(here, place, ready, e.a === 'create' ? e.t + e.d + 0.25 : e.t + 0.1);
        // Fast work in many places: skip the stops nobody could reach in time.
        if (next.to > e.t + e.d + 1.6 && e.a !== 'delegate' && s.stops.length > 1) continue;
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
    const length = lengthOf(route);
    const takes = clamp(length / SPEED, 0.5, 3.4);
    const from = Math.max(ready, due - takes);
    return { place, from, to: from + takes };
  }

  /** Where someone stands at a place, and how they get from there to the street. Last point is on the street. */
  private exit(place: Place, t: number): Point[] {
    if (place.at === 'floor') {
      const h = this.campus.houses[this.campus.rooms[place.file]!.house]!;
      const y = this.floorY(place.file, t);
      const seat = h.x + DESK_X[place.desk]!;
      const lift = h.x + LIFT_X;
      const door = h.z + LIFT_Z;
      return [{ x: seat, y, z: h.z + SEAT_Z }, { x: seat, y, z: h.z + AISLE_Z }, { x: h.x + HALL_X, y, z: h.z + AISLE_Z }, { x: h.x + HALL_X, y, z: door },
        { x: lift, y, z: door }, { x: lift, y: KERB, z: door }, { x: lift, y: 0, z: streetOf(h.z) }];
    }
    if (place.at === 'visit' && place.host >= 0) {
      // Reporting to another helper: meet them at their current desk.
      const host = this.people.find((p) => p.who === place.host);
      const at = host && this.stopAt(host, t)?.place;
      if (at && at.at !== 'visit' && at.at !== 'home') return this.exit(at.at === 'floor' ? { ...at, desk: 1 - at.desk } : { ...at, desk: (at.desk + 1) % 4 }, t);
      return this.exit({ at: 'team', desk: place.side % 4 }, t);
    }
    const street = streetOf(0);
    if (place.at === 'home') return [{ x: 0, y: KERB, z: -0.45 }, { x: 1.85, y: KERB, z: -0.45 }, { x: HQ.gate, y: KERB, z: -1.1 }, { x: HQ.gate, y: 0, z: street }];
    if (place.at === 'visit') {
      const x = [-0.85, 0.85, -1.75, 1.75][place.side % 4]!;
      const z = place.side < 4 ? 1.35 : 2.35;
      const out = x < 0 ? -HQ.gate : HQ.gate;
      return [{ x, y: KERB, z }, { x: out, y: KERB, z: z < 2 ? z : 1.6 }, { x: out, y: KERB, z: -1.1 }, { x: out, y: 0, z: street }];
    }
    const mid = place.at === 'team' ? -SIDE.x : SIDE.x;
    const [x, z] = SIDE.spots[place.desk]!;
    return [{ x: mid + x, y: KERB, z }, { x: mid, y: KERB, z }, { x: mid, y: 0, z: street }];
  }

  private route(a: Place, b: Place, t: number): Point[] {
    const out = this.exit(a, t);
    const back = this.exit(b, t).reverse();
    if (a.at === 'floor' && b.at === 'floor' && this.campus.rooms[a.file]!.house === this.campus.rooms[b.file]!.house) return [...out.slice(0, 5), ...back.slice(2)];
    const p = out.pop()!;
    const q = back.shift()!;
    const street = [p];
    if (Math.abs(p.z - q.z) > 0.1) {
      // The avenue next to the building further back leads to both streets.
      const x = avenue((p.z < q.z ? p : q).x - LIFT_X);
      street.push({ x, y: 0, z: p.z }, { x, y: 0, z: q.z });
    }
    street.push(q);
    return [...out, ...keepRight(street), ...back];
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
      const total = lengthOf(route);
      const d = total * glide((t - stop.from) / (stop.to - stop.from));
      // Looking a little ahead and behind rounds off every corner.
      const a = along(route, d - CORNER); const b = along(route, d + CORNER);
      const near = Math.min(1, d / CORNER, (total - d) / CORNER);
      const here = along(route, d);
      const at = { x: mix(here.x, (a.x + b.x) / 2, near), y: here.y, z: mix(here.z, (a.z + b.z) / 2, near) };
      const flat = Math.hypot(b.x - a.x, b.z - a.z);
      const riding = flat < 0.12;
      const heading = riding ? 0 : Math.atan2(b.x - a.x, b.z - a.z);
      const start = i > 1 || main ? this.facing(s.stops[i - 1]!.place, this.exit(s.stops[i - 1]!.place, t)[0]!) : heading;
      return { ...at, turn: turnTo(start, heading, smooth((t - stop.from) / 0.22)), walked: d, walking: riding ? 0 : 1, riding, size, carries, working: false };
    }
    const at = this.exit(stop.place, t)[0]!;
    let turn = this.facing(stop.place, at);
    if (i > 0 && t < stop.to + 0.3) {
      const route = this.route(s.stops[i - 1]!.place, stop.place, t);
      const before = along(route, lengthOf(route) - 0.4);
      turn = turnTo(Math.atan2(at.x - before.x, at.z - before.z), turn, smooth((t - stop.to) / 0.3));
    }
    const e = p.events[lastBefore(p.events, t)];
    return { ...at, turn, walked: 0, walking: 0, riding: false, size, carries, working: stop.place.at !== 'visit' && (main ? !!e && t < e.t + e.d + 0.6 : true) };
  }

  /** Everyone faces the camera at work, and the main desk when handing over. */
  private facing(place: Place, at: Point): number {
    return place.at === 'visit' && place.host < 0 ? Math.atan2(-at.x, -0.4 - at.z) : 0;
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

const CORNER = 0.3;

/** Starts and stops softly, but keeps an even pace in between. */
function glide(k: number): number {
  const c = clamp(k); const r = 0.12;
  if (c < r) return (c * c) / (2 * r * (1 - r));
  if (c > 1 - r) return 1 - ((1 - c) ** 2) / (2 * r * (1 - r));
  return (c - r / 2) / (1 - r);
}

function turnTo(a: number, b: number, k: number): number {
  return a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;
}

function lengthOf(route: Point[]): number {
  let total = 0;
  for (let i = 1; i < route.length; i++) total += distance(route[i - 1]!, route[i]!);
  return total;
}

/** Moves a way along the streets to its right-hand side. */
function keepRight(street: Point[]): Point[] {
  const legs = street.slice(1).map((b, i) => { const a = street[i]!; const d = Math.hypot(b.x - a.x, b.z - a.z); return d < 0.01 ? undefined : { x: -(b.z - a.z) / d, z: (b.x - a.x) / d }; });
  return street.map((p, i) => {
    // Streets run at right angles, so the two shifts of a corner never fight each other.
    const before = legs[i - 1]; const after = legs[i];
    const x = (before?.x ?? 0) || (after?.x ?? 0); const z = (before?.z ?? 0) || (after?.z ?? 0);
    return { x: p.x + x * LANE, y: p.y, z: p.z + z * LANE };
  });
}

function along(route: Point[], at: number): Point {
  let left = Math.max(0, at);
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1]!;
    const b = route[i]!;
    const d = distance(a, b);
    if (left <= d && d > 0) { const f = left / d; return { x: mix(a.x, b.x, f), y: mix(a.y, b.y, f), z: mix(a.z, b.z, f) }; }
    left -= d;
  }
  return route.at(-1)!;
}
