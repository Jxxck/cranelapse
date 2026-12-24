import {
  BoxGeometry, BufferAttribute, BufferGeometry, Group, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Quaternion, Vector3,
} from 'three';
import type { Film } from '../film/types.ts';
import { craneSpot, type Campus } from './campus.ts';
import { matter } from './materials.ts';
import { blocks } from './shapes.ts';
import { clamp, lastBefore, mix, smooth } from './state.ts';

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

interface Job { t: number; d: number; x: number; z: number; /** Height of the roof the load lands on. */ top: number }
interface Site { x: number; z: number; height: number; jobs: Job[] }

/** Cranes stand behind the buildings that grow the most. Each serves its nearest work. */
export function craneSites(film: Film, campus: Campus, topOf: (file: number, t: number) => number, limit = 3): Site[] {
  const work = film.events.filter((e) => e.f !== undefined && !e.x && (e.a === 'create' || (e.a === 'edit' && (e.add ?? 0) >= 20)));
  const added = new Map<number, number>();
  for (const e of work) { const h = campus.rooms[e.f!]!.house; added.set(h, (added.get(h) ?? 0) + (e.a === 'create' ? 1000 : 0) + (e.add ?? 0)); }
  const sites = [...added].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([i]): Site => {
    const h = campus.houses[i]!;
    return { ...craneSpot(h), height: 0, jobs: [] };
  });
  for (const e of work) {
    const h = campus.houses[campus.rooms[e.f!]!.house]!;
    const site = sites.reduce((a, b) => (Math.hypot(b.x - h.x, b.z - h.z) < Math.hypot(a.x - h.x, a.z - h.z) ? b : a));
    // Too far for any jib: the floor simply grows.
    if (Math.hypot(site.x - h.x, site.z - h.z) > 9) continue;
    site.jobs.push({ t: e.t, d: e.d, x: h.x, z: h.z, top: topOf(e.f!, e.t + e.d) });
  }
  // The jib must clear everything it could sweep over.
  for (const s of sites) for (const h of campus.houses) {
    if (h.floors.length && Math.hypot(s.x - h.x, s.z - h.z) < 11) s.height = Math.max(s.height, topOf(h.floors.at(-1)!, film.length) + 2.4);
  }
  return sites.filter((s) => s.jobs.length);
}

export class Crane {
  readonly group = new Group();
  private top = new Group();
  private trolley: Mesh;
  private cable: Mesh;
  private load: Mesh;
  private lamp: MeshBasicMaterial;
  private turns: number[] = [];

  constructor(private site: Site, color: string) {
    const reach = Math.max(4, ...site.jobs.map((j) => Math.hypot(j.x - site.x, j.z - site.z) + 0.8));
    const steel = new MeshStandardMaterial({ color, roughness: 0.45, emissive: color, emissiveIntensity: 0.06 });
    const dark = new MeshStandardMaterial({ color: '#2a2f3a', roughness: 0.6 });
    const mesh = (g: BufferGeometry, m: MeshStandardMaterial | MeshBasicMaterial) => { const o = new Mesh(g, m); o.castShadow = true; return o; };

    this.group.position.set(site.x, 0, site.z);
    this.group.add(mesh(bars(lattice(this.site.height, 0.16, 0.06)), steel));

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
    this.load = mesh(blocks([
      // A stack of wall panels on a pallet, held by two straps.
      [0, -0.2, 0, 1.6, 0.06, 1.2, '#a97a4c'], [0, -0.09, 0, 1.5, 0.12, 1.1, '#f1efe8'], [0, 0.04, 0, 1.44, 0.12, 1.06, color], [0, 0.16, 0, 1.5, 0.1, 1.1, '#f1efe8'],
      [-0.45, 0.02, 0, 0.05, 0.44, 1.22, '#2a2f3a'], [0.45, 0.02, 0, 0.05, 0.44, 1.22, '#2a2f3a'], [0, 0.32, 0, 0.98, 0.04, 0.04, '#2a2f3a'],
    ]), matter());
    this.lamp = new MeshBasicMaterial({ color: '#ff4a3d' });
    const lamp = new Mesh(new BoxGeometry(0.12, 0.12, 0.12), this.lamp);
    lamp.position.copy(peak).setY(1.24);
    this.top.add(weight, cabin, this.trolley, this.cable, this.load, lamp);
    this.top.position.y = this.site.height;
    this.group.add(this.top);

    // Unwrapped angles, so the jib always takes the short way round.
    for (const j of site.jobs) {
      const angle = Math.atan2(-(j.z - site.z), j.x - site.x);
      const prev = this.turns.at(-1) ?? angle - 0.9;
      this.turns.push(prev + Math.atan2(Math.sin(angle - prev), Math.cos(angle - prev)));
    }
  }

  update(t: number, night: number) {
    const { jobs } = this.site;
    const i = lastBefore(jobs, t);
    const now = jobs[i];
    const next = jobs[i + 1];
    const arm = (k: number) => Math.hypot(jobs[k]!.x - this.site.x, jobs[k]!.z - this.site.z);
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
    const full = Math.max(0.6, this.site.height - (now?.top ?? 0) - 0.3);
    const drop = mix(0.55, full, k < 0.45 ? smooth(k / 0.45) : 1 - smooth((k - 0.45) / 0.55));
    this.top.rotation.y = angle;
    this.trolley.position.set(radius, -0.05, 0);
    this.cable.position.set(radius, -drop / 2, 0);
    this.cable.scale.y = drop;
    this.load.position.set(radius, -drop, 0);
    this.load.visible = k < 0.45 || (!!next && next.t - t < 1.1 && k >= 1);
    this.lamp.color.set('#ff4a3d').multiplyScalar(0.5 + (0.6 + 3.4 * night) * (Math.sin(t * 5) > 0.3 ? 1 : 0.15));
  }
}
