import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, Group, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, Quaternion, Vector3,
} from 'three';
import type { Film, FilmEvent } from '../film/types.ts';
import { clamp, heightOf, lastBefore, mix, smooth } from './state.ts';

/** Bars between points, merged into one geometry. Cheaper than a mesh per strut. */
function bars(list: [Vector3, Vector3, number][]): BufferGeometry {
  const position: number[] = []; const normal: number[] = []; const index: number[] = [];
  const up = new Vector3(0, 1, 0);
  for (const [a, b, thick] of list) {
    const box = new BoxGeometry(thick, a.distanceTo(b), thick);
    const turn = new Quaternion().setFromUnitVectors(up, b.clone().sub(a).normalize());
    box.applyMatrix4(new Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), turn, new Vector3(1, 1, 1)));
    const offset = position.length / 3;
    position.push(...box.getAttribute('position').array);
    normal.push(...box.getAttribute('normal').array);
    for (const i of box.getIndex()!.array) index.push(i + offset);
    box.dispose();
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3));
  g.setIndex(index);
  return g;
}

const v = (x: number, y: number, z: number) => new Vector3(x, y, z);

/** Square lattice column from y=0 to y=length. */
function lattice(length: number, half: number, thick: number): [Vector3, Vector3, number][] {
  const out: [Vector3, Vector3, number][] = [];
  const corners: [number, number][] = [[-half, -half], [half, -half], [half, half], [-half, half]];
  for (const [x, z] of corners) out.push([v(x, 0, z), v(x, length, z), thick]);
  const steps = Math.max(2, Math.round(length / (half * 3)));
  for (let i = 0; i < steps; i++) {
    const y0 = (i / steps) * length;
    const y1 = ((i + 1) / steps) * length;
    corners.forEach(([x, z], c) => {
      const [nx, nz] = corners[(c + 1) % 4]!;
      out.push(i % 2 ? [v(x, y0, z), v(nx, y1, nz), thick * 0.7] : [v(nx, y0, nz), v(x, y1, z), thick * 0.7]);
    });
  }
  return out;
}

interface Site { x: number; z: number; events: FilmEvent[] }

/** Picks up to four folders with the most edits. Every other edit goes to the nearest crane. */
export function craneSites(film: Film, limit = 4): Site[] {
  const work = film.events.filter((e) => e.f !== undefined && !e.x && (e.a === 'edit' || e.a === 'create'));
  const count = new Map<number, number>();
  for (const e of work) { const p = film.lots[e.f!]!.plate; count.set(p, (count.get(p) ?? 0) + 1); }
  const sites: Site[] = [...count].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([i]) => {
    const p = film.plates[i]!;
    // The back corner next to the middle of the city: inside the kerb, clear of every lot.
    const x = Math.abs(p.x) < Math.abs(p.x + p.w) ? p.x + 0.28 : p.x + p.w - 0.28;
    return { x, z: p.z + 0.28, events: [] };
  });
  for (const e of work) {
    const lot = film.lots[e.f!]!;
    let best = sites[0]!;
    for (const s of sites) if (Math.hypot(s.x - lot.x, s.z - lot.z) < Math.hypot(best.x - lot.x, best.z - lot.z)) best = s;
    best.events.push(e);
  }
  return sites.filter((s) => s.events.length);
}

export class Crane {
  readonly group = new Group();
  private top = new Group();
  private trolley: Mesh;
  private cable: Mesh;
  private load: Mesh;
  private lamp: MeshBasicMaterial;
  private height: number;
  private turns: number[] = [];

  constructor(private film: Film, private site: Site, color: string) {
    let reach = 3;
    let tallest = 2;
    for (const e of site.events) {
      const lot = film.lots[e.f!]!;
      reach = Math.max(reach, Math.hypot(lot.x - site.x, lot.z - site.z) + 0.8);
      tallest = Math.max(tallest, heightOf(e.to!));
    }
    // The jib must clear everything it could sweep over.
    film.lots.forEach((lot) => { if (Math.hypot(lot.x - site.x, lot.z - site.z) < reach + 1) tallest = Math.max(tallest, heightOf(lot.lines)); });
    this.height = tallest + 1.8;

    const steel = new MeshLambertMaterial({ color, emissive: color, emissiveIntensity: 0.16 });
    const dark = new MeshLambertMaterial({ color: '#2a2f3a' });
    const mesh = (g: BufferGeometry, m: MeshLambertMaterial | MeshBasicMaterial) => { const o = new Mesh(g, m); o.castShadow = true; return o; };

    this.group.position.set(site.x, 0, site.z);
    this.group.add(mesh(bars(lattice(this.height, 0.13, 0.05)), steel));

    // Jib along +x, counter jib along -x.
    const peak = v(0, 1.15, 0);
    const jib = bars([
      [v(-reach * 0.32, 0, 0.1), v(reach, 0, 0.1), 0.055], [v(-reach * 0.32, 0, -0.1), v(reach, 0, -0.1), 0.055],
      [v(0, 0.26, 0), v(reach, 0.1, 0), 0.045],
      ...Array.from({ length: Math.round(reach / 0.45) }, (_, i): [Vector3, Vector3, number] => {
        const x = i * 0.45;
        return [v(x, 0, i % 2 ? 0.1 : -0.1), v(Math.min(reach, x + 0.45), 0.24, 0), 0.03];
      }),
      [v(0, 0, 0), peak, 0.1], [peak, v(reach * 0.72, 0.16, 0), 0.025], [peak, v(-reach * 0.3, 0.05, 0), 0.025],
    ]);
    this.top.add(mesh(jib, steel));
    const weight = mesh(new BoxGeometry(0.5, 0.42, 0.42), dark);
    weight.position.set(-reach * 0.29, -0.16, 0);
    const cabin = mesh(new BoxGeometry(0.34, 0.36, 0.3), dark);
    cabin.position.set(0.2, -0.2, 0.2);
    this.trolley = mesh(new BoxGeometry(0.24, 0.1, 0.28), dark);
    this.cable = new Mesh(new BoxGeometry(0.025, 1, 0.025), dark);
    this.load = mesh(new BoxGeometry(0.62, 0.3, 0.62), new MeshLambertMaterial({ color: new Color(color).offsetHSL(0, 0, 0.08) }));
    this.lamp = new MeshBasicMaterial({ color: '#ff4a3d' });
    const lamp = new Mesh(new BoxGeometry(0.12, 0.12, 0.12), this.lamp);
    lamp.position.copy(peak).setY(1.24);
    this.top.add(weight, cabin, this.trolley, this.cable, this.load, lamp);
    this.top.position.y = this.height;
    this.group.add(this.top);

    // Unwrapped angles, so the jib always takes the short way round.
    for (const e of site.events) {
      const lot = film.lots[e.f!]!;
      const angle = Math.atan2(-(lot.z - site.z), lot.x - site.x);
      const prev = this.turns.at(-1) ?? angle - 0.9;
      this.turns.push(prev + Math.atan2(Math.sin(angle - prev), Math.cos(angle - prev)));
    }
  }

  update(t: number, base: number, night: number) {
    const { events } = this.site;
    const i = lastBefore(events, t);
    const now = events[i];
    const next = events[i + 1];
    const arm = (k: number) => {
      const lot = this.film.lots[events[k]!.f!]!;
      return Math.hypot(lot.x - this.site.x, lot.z - this.site.z);
    };
    let angle = now ? this.turns[i]! : this.turns[0]! - 0.9;
    let radius = now ? arm(i) : arm(0) * 0.6;
    if (next) {
      const start = Math.max(now ? now.t + now.d : 0, next.t - 1.1);
      const k = smooth((t - start) / Math.max(0.01, next.t - start));
      angle = mix(angle, this.turns[i + 1]!, k);
      radius = mix(radius, arm(i + 1), k);
    }
    // Lower the load during the first half of the beat, then lift the empty hook.
    const k = now ? clamp((t - now.t) / Math.max(0.3, now.d)) : 1;
    const roof = now ? heightOf(now.to!) : 0;
    const full = Math.max(0.5, this.height + this.group.position.y - base - roof - 0.35);
    const drop = mix(0.55, full, k < 0.45 ? smooth(k / 0.45) : 1 - smooth((k - 0.45) / 0.55));
    this.top.rotation.y = angle;
    this.trolley.position.set(radius, -0.05, 0);
    this.cable.position.set(radius, -drop / 2, 0);
    this.cable.scale.y = drop;
    this.load.position.set(radius, -drop, 0);
    this.load.visible = k < 0.45 || (!!next && next.t - t < 1.1 && k >= 1);
    this.lamp.color.set('#ff4a3d').multiplyScalar(0.45 + 0.55 * night);
  }
}
