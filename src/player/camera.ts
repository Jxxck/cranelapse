import { PerspectiveCamera, Vector3 } from 'three';
import type { Film } from '../film/types.ts';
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

/**
 * Plans the whole camera move before the film starts: close on the work,
 * wide for test results, chapter changes and the ending.
 */
export class Director {
  readonly camera = new PerspectiveCamera(FOV, 1, 0.5, 2000);
  /** Rotation the viewer added by dragging. */
  yaw = 0;
  tilt = 0;
  private x: Float32Array;
  private z: Float32Array;
  private zoom: Float32Array;
  /** Moves the picture aside for the poster, as a share of the frame. */
  shift = { x: 0, y: 0 };
  private aspect = 1;
  private target = new Vector3();

  /** Where the session worked. Wide shots frame this, not the untouched rest of the repo. */
  private home = { x: 0, z: 0 };
  private reach: number;

  constructor(private film: Film, private radius: number, private still: boolean) {
    const visited = [...new Set(film.events.flatMap((e) => (e.f === undefined ? [] : [e.f])))].map((f) => film.lots[f]!);
    const span = (values: number[]) => ({ mid: (Math.min(...values) + Math.max(...values)) / 2, size: Math.max(...values) - Math.min(...values) });
    this.reach = radius;
    if (visited.length) {
      const [sx, sz] = [span(visited.map((l) => l.x)), span(visited.map((l) => l.z))];
      this.home = { x: sx.mid, z: sz.mid };
      this.reach = Math.min(radius, Math.hypot(sx.size, sz.size) * 0.55 + 4);
    }
    const n = Math.ceil(film.length / STEP) + 1;
    const x = new Float32Array(n);
    const z = new Float32Array(n);
    const zoom = new Float32Array(n);
    let at = 0;
    let focus = this.home;
    for (let i = 0; i < n; i++) {
      const t = i * STEP + LEAD;
      while (at < film.events.length && film.events[at]!.t <= t) {
        const e = film.events[at++]!;
        if (e.f !== undefined) focus = film.lots[e.f]!;
      }
      const now = film.events[at - 1];
      const chapter = film.chapters.some((c) => t >= c.t && t < c.t + 0.9);
      const wide = t < INTRO || t > film.length - OUTRO || chapter || (now?.a === 'test' && now.v !== 'unknown');
      zoom[i] = wide ? 0 : now?.f === undefined ? 0.45 : now.a === 'read' ? 0.55 : 1;
      x[i] = focus.x;
      z[i] = focus.z;
    }
    this.x = blur(x, 0.6);
    this.z = blur(z, 0.6);
    this.zoom = blur(zoom, 0.75);
  }

  resize(width: number, height: number) {
    this.aspect = width / Math.max(1, height);
    this.camera.aspect = this.aspect;
    this.camera.updateProjectionMatrix();
  }

  update(t: number) {
    const i = clamp(t / STEP, 0, this.x.length - 1);
    const a = Math.floor(i);
    const b = Math.min(a + 1, this.x.length - 1);
    const at = (v: Float32Array) => mix(v[a]!, v[b]!, i - a);
    const zoom = this.still ? 0 : smooth(at(this.zoom));
    const p = this.still ? 0.8 : t / this.film.length;

    const narrow = Math.max(1, 1.35 / this.aspect);
    const wide = this.reach * 2.75 * narrow + 5;
    const close = Math.min(wide * 0.8, 19 + this.reach * 0.45) * Math.sqrt(narrow);
    const distance = Math.exp(mix(Math.log(wide), Math.log(close), zoom));
    const pull = 0.12 + 0.88 * zoom;
    this.target.set(mix(this.home.x, at(this.x), pull), mix(1.2, 1.7, zoom), mix(this.home.z, at(this.z), pull));

    const yaw = mix(-0.62, 0.72, p) + this.yaw;
    const tilt = clamp(mix(0.6, 0.5, zoom) + this.tilt, 0.12, 1.35);
    this.camera.position.set(
      this.target.x + Math.sin(yaw) * Math.cos(tilt) * distance,
      this.target.y + Math.sin(tilt) * distance,
      this.target.z + Math.cos(yaw) * Math.cos(tilt) * distance,
    );
    this.camera.lookAt(this.target);
    if (this.shift.x || this.shift.y) this.camera.setViewOffset(1, 1, -this.shift.x, this.shift.y, 1, 1);
    else this.camera.clearViewOffset();
    this.camera.far = distance + this.radius * 14;
    this.camera.updateProjectionMatrix();
  }
}
