import type { Film, FilmEvent } from '../film/types.ts';

/**
 * What the city looks like at a given second. Everything here is a pure
 * function of film time, so scrubbing backwards works like playing forwards.
 */

export const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
export const mix = (a: number, b: number, k: number) => a + (b - a) * k;
export const smooth = (k: number) => { const c = clamp(k); return c * c * (3 - 2 * c); };
/** Rises fast, holds, fades: 0 outside [start, end + tail]. */
export const pulse = (t: number, start: number, end: number, tail: number) =>
  smooth((t - start) / 0.14) * (1 - smooth((t - end) / tail));

/** Storey count grows slower than line count, so one giant file cannot hide its street. */
export const heightOf = (lines: number) => (lines <= 0 ? 0 : Math.min(13, 0.35 + 0.13 * lines ** 0.6));

/** Moment inside a test beat when the result is known. */
export const verdictAt = (e: FilmEvent) => e.t + Math.min(0.9, e.d * 0.35);

export interface LotState { height: number; worked: number; edit: number; read: number; red: number; green: number; lit: number }

interface Wave { t: number; pass: boolean; x: number; z: number }

/** Index of the last item with t <= now, or -1. */
export function lastBefore<T extends { t: number }>(items: T[], now: number): number {
  let lo = 0; let hi = items.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (items[m]!.t <= now) lo = m + 1; else hi = m; }
  return lo - 1;
}

export class CityState {
  readonly radius: number;
  private byLot: FilmEvent[][];
  private firstEdit: number[];
  private red: { from: number; to: number }[][];
  private waves: Wave[] = [];
  private speed: number;

  constructor(readonly film: Film) {
    const base = film.plates[0]!;
    this.radius = Math.max(4, Math.hypot(base.w, base.d) / 2);
    this.speed = this.radius / 0.8;
    this.byLot = film.lots.map(() => []);
    this.firstEdit = film.lots.map(() => Infinity);
    this.red = film.lots.map(() => []);
    let at = { x: 0, z: 0 };
    let burning = new Set<number>();
    for (const e of film.events) {
      if (e.f !== undefined) {
        this.byLot[e.f]!.push(e);
        if ((e.a === 'edit' || e.a === 'create') && !e.x) {
          at = film.lots[e.f]!;
          this.firstEdit[e.f] = Math.min(this.firstEdit[e.f]!, e.t);
        }
        if (e.x) this.red[e.f]!.push({ from: e.t, to: e.t + Math.max(0.7, e.d) });
      }
      if (e.a === 'test' && (e.v === 'pass' || e.v === 'fail')) {
        const t = verdictAt(e);
        for (const i of burning) { const r = this.red[i]!.at(-1)!; r.to = Math.min(r.to, t); }
        burning = new Set(e.v === 'fail' ? e.b : []);
        for (const i of burning) this.red[i]!.push({ from: t, to: Infinity });
        this.waves.push({ t, pass: e.v === 'pass', x: at.x, z: at.z });
      }
    }
  }

  lot(i: number, t: number): LotState {
    const lot = this.film.lots[i]!;
    const events = this.byLot[i]!;
    const s: LotState = { height: heightOf(lot.lines), worked: 0, edit: 0, read: 0, red: 0, green: 0, lit: 0.4 };

    const last = lastBefore(events, t);
    for (let k = last; k >= 0; k--) {
      const e = events[k]!;
      if (k === last) {
        // Failed calls leave the height alone, because `from` equals `to`.
        const grow = clamp((t - e.t) / Math.max(0.3, e.d * 0.8));
        const settle = 1 + Math.sin(grow * Math.PI) * 0.06 * (e.a === 'read' ? 0 : 1);
        s.height = mix(heightOf(e.from!), heightOf(e.to!), smooth(grow)) * settle;
      }
      if (t - e.t > e.d + 1.2 && k < last) break;
      const glow = pulse(t, e.t, e.t + e.d, 0.7);
      if (e.x) continue;
      if (e.a === 'read') s.read = Math.max(s.read, glow); else s.edit = Math.max(s.edit, glow);
    }
    s.worked = smooth((t - this.firstEdit[i]!) / 0.6);
    for (const r of this.red[i]!) if (t >= r.from) s.red = Math.max(s.red, smooth((t - r.from) / 0.2) * (1 - smooth((t - r.to) / 0.5)));

    for (const w of this.waves) {
      if (w.t > t) break;
      const since = t - w.t - Math.hypot(lot.x - w.x, lot.z - w.z) / this.speed;
      s.lit = mix(s.lit, w.pass ? 1 : 0.06, smooth(since / 0.25));
      if (w.pass) s.green = Math.max(s.green, pulse(since, 0, 0.12, 0.65));
    }
    return s;
  }

  /** Real session time in seconds. */
  realTime(t: number): number {
    const { events, real } = this.film;
    const i = lastBefore(events, t);
    if (i < 0) return 0;
    const a = events[i]!;
    const b = events[i + 1];
    if (!b) return real;
    return mix(a.r, b.r, clamp((t - a.t) / Math.max(0.01, b.t - a.t)));
  }
}

/** Which event the caption talks about. Short beats are skipped, so the text stays readable. */
export function captions(events: FilmEvent[], hold = 0.45): { t: number; event: FilmEvent }[] {
  const weight = (e: FilmEvent) => (e.a === 'test' ? 5 : e.x ? 4 : e.a === 'create' ? 3 : e.a === 'edit' || e.a === 'commit' ? 2 : 1);
  const out: { t: number; event: FilmEvent }[] = [];
  for (const e of events) {
    const prev = out.at(-1);
    if (!prev || e.t - prev.t >= hold) out.push({ t: e.t, event: e });
    else if (weight(e) > weight(prev.event)) prev.event = e;
  }
  return out;
}
