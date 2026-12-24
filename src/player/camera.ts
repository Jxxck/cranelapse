import { PerspectiveCamera, Vector3 } from 'three';
import type { Film, FilmEvent } from '../film/types.ts';
import { INTRO, OUTRO } from '../film/timing.ts';
import { clamp, mix, smooth } from './state.ts';

const STEP = 0.1;
/** The camera starts moving before the work does, like an operator who knows the script. */
const LEAD = 0.35;
const FOV = 30;

/** Weighted average over neighbours in time. Turns jumps into camera moves. */
function blur(values: Float32Array, seconds: number): Float32Array {
  const reach = Math.ceil((seconds * 2.5) / STEP);
  const weights = Array.from({ length: reach * 2 + 1 }, (_, i) => Math.exp(-0.5 * (((i - reach) * STEP) / seconds) ** 2));
  const sum = weights.reduce((a, b) => a + b, 0);
  return values.map((_, i) => {
    let total = 0;
    for (let k = -reach; k <= reach; k++) total += values[clamp(i + k, 0, values.length - 1)]! * weights[k + reach]!;
    return total / sum;
  });
}

/** What to look at: a point in the city, and how close to go (0 = the whole company, 1 = one desk). */
export interface Shot { x: number; y: number; z: number; zoom: number }

/**
 * Plans the whole camera move before the film starts: close on the work,
 * wide for test results, chapter changes and the ending.
 */
export class Director {
  readonly camera = new PerspectiveCamera(FOV, 1, 0.5, 2000);
  /** Rotation the viewer added by dragging. */
  yaw = 0;
  tilt = 0;
  /** Moves the picture aside for the poster, as a share of the frame. */
  shift = { x: 0, y: 0 };
  private path: Record<keyof Shot, Float32Array>;
  private aspect = 1;
  private target = new Vector3();

  constructor(private film: Film, private radius: number, private home: { x: number; z: number }, look: (e: FilmEvent) => Shot, private still: boolean) {
    const n = Math.ceil(film.length / STEP) + 1;
    const raw = { x: new Float32Array(n), y: new Float32Array(n), z: new Float32Array(n), zoom: new Float32Array(n) };
    let at = 0;
    let focus: Shot = { x: 0, y: 1, z: 0, zoom: 0.5 };
    for (let i = 0; i < n; i++) {
      const t = i * STEP + LEAD;
      while (at < film.events.length && film.events[at]!.t <= t) focus = look(film.events[at++]!);
      const now = film.events[at - 1];
      const chapter = film.chapters.some((c) => c.t > 0 && t >= c.t && t < c.t + 0.9);
      const wide = t < INTRO * 0.6 || t > film.length - OUTRO || chapter || (now?.a === 'test' && now.v !== 'unknown');
      raw.x[i] = focus.x; raw.y[i] = focus.y; raw.z[i] = focus.z;
      raw.zoom[i] = wide ? 0 : focus.zoom;
    }
    const ease = 0.95;
    this.path = { x: blur(raw.x, ease), y: blur(raw.y, ease), z: blur(raw.z, ease), zoom: blur(raw.zoom, ease) };
    // When several helpers work far apart, the picture has to hold all of them.
    const spread = blur(raw.x.map((v, i) => Math.hypot(v - this.path.x[i]!, raw.z[i]! - this.path.z[i]!)), 1.2);
    this.path.zoom = this.path.zoom.map((v, i) => v * clamp(1.15 - spread[i]! / (radius * 0.75), 0.25, 1));
  }

  resize(width: number, height: number) {
    this.aspect = width / Math.max(1, height);
    this.camera.aspect = this.aspect;
    this.camera.updateProjectionMatrix();
  }

  update(t: number) {
    const i = clamp(t / STEP, 0, this.path.x.length - 1);
    const a = Math.floor(i);
    const b = Math.min(a + 1, this.path.x.length - 1);
    const at = (v: Float32Array) => mix(v[a]!, v[b]!, i - a);
    const zoom = this.still ? 0 : smooth(at(this.path.zoom));
    const p = this.still ? 0.72 : t / this.film.length;

    const narrow = Math.max(1, 1.45 / this.aspect);
    const wide = this.radius * 1.95 * narrow ** 0.85 + 7;
    const close = Math.min(wide * 0.8, 17.5) * Math.sqrt(narrow);
    const distance = Math.exp(mix(Math.log(wide), Math.log(close), zoom));
    const pull = smooth(zoom * 1.6);
    this.target.set(mix(this.home.x + 0.6, at(this.path.x), pull), mix(1.6, at(this.path.y), pull), mix(this.home.z, at(this.path.z), pull));

    // The buildings are open at the front, so the camera never leaves that side.
    const yaw = mix(-0.4, 0.42, p) + this.yaw;
    const tilt = clamp(mix(0.62, 0.5, zoom) + this.tilt, 0.12, 1.35);
    this.camera.position.set(
      this.target.x + Math.sin(yaw) * Math.cos(tilt) * distance,
      this.target.y + Math.sin(tilt) * distance,
      this.target.z + Math.cos(yaw) * Math.cos(tilt) * distance,
    );
    this.camera.lookAt(this.target);
    // An offset view takes its proportions from the numbers given here.
    if (this.shift.x || this.shift.y) this.camera.setViewOffset(this.aspect, 1, -this.shift.x * this.aspect, this.shift.y, this.aspect, 1);
    else { this.camera.clearViewOffset(); this.camera.aspect = this.aspect; }
    this.camera.far = distance + this.radius * 14;
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
  }

  get distance() { return this.camera.position.distanceTo(this.target); }
}
