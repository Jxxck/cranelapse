import { Color, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Quaternion, Scene, Vector3 } from 'three';
import type { Film } from '../film/types.ts';
import { bays, KERB, ROAD, treesOf, type Campus } from './campus.ts';
import { matter } from './materials.ts';
import { blocks, dice, type Block } from './shapes.ts';
import { clamp, smooth, verdictAt } from './state.ts';

/** Things that have nothing to do with the session, but make the place feel lived in. All of it follows film time. */

const CAR = 2.6; // units per second
const PAINTS = ['#d8503f', '#f4f4f0', '#3d6fd6', '#f2b632', '#2f8f7f', '#6b7480'];

interface Car { group: Group; way: 1 | -1; start: number }

export class Traffic {
  private cars: Car[] = [];
  private beams = new MeshBasicMaterial({ color: '#fff' });
  private tails = new MeshBasicMaterial({ color: '#f33' });
  private plain = matter({ rough: 0.35 });
  private length: number;

  constructor(scene: Scene, private campus: Campus) {
    this.length = 2 * (campus.halfX * 2 + campus.front - campus.back + ROAD * 4);
    const n = Math.min(10, Math.max(5, Math.round(this.length / 15)));
    for (let i = 0; i < n; i++) {
      const group = this.car(i);
      scene.add(group);
      const way = i % 2 ? 1 : -1;
      this.cars.push({ group, way, start: ((i + (i % 3) * 0.22) / n) * this.length });
    }
    bays(campus).forEach((b, i) => {
      if (!b.taken) return;
      const parked = this.car(i + 1);
      parked.children.slice(1).forEach((lamp) => { lamp.visible = false; });
      parked.position.set(b.x, 0, b.z); parked.rotation.y = i % 3 ? 0 : Math.PI;
      scene.add(parked);
    });
  }

  private car(i: number): Group {
    const van = i % 4 === 2; const paint = PAINTS[i % PAINTS.length]!;
    const l = van ? 1.7 : 1.42; const list: Block[] = [
      [0, 0.27, 0, 0.7, 0.26, l, paint], [0, van ? 0.62 : 0.52, van ? -0.12 : -0.06, 0.62, van ? 0.5 : 0.28, l * (van ? 0.78 : 0.52), van ? paint : '#2b3340'],
      van ? [0, 0.62, l / 2 - 0.3, 0.6, 0.28, 0.12, '#2b3340'] : [0, 0.68, -0.06, 0.56, 0.05, l * 0.44, paint],
      ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, z]): Block => [x! * 0.33, 0.14, z! * l * 0.3, 0.12, 0.27, 0.27, '#1d222a']),
    ];
    const lights = (z: number, material: MeshBasicMaterial) => new Mesh(blocks([-0.22, 0.22].map((x): Block => [x, 0.3, z, 0.14, 0.08, 0.02, '#fff']), 0), material);
    const body = new Mesh(blocks(list, 0.045), this.plain); body.castShadow = body.receiveShadow = true;
    return new Group().add(body, lights(l / 2 + 0.005, this.beams), lights(-l / 2 - 0.005, this.tails));
  }

  /** A point on the lane, `at` units along the road. Corners are rounded. */
  private lane(at: number, way: number): { x: number; z: number } {
    const { halfX, front, back } = this.campus;
    const off = ROAD - way * 0.7; const r = 1.1;
    const x1 = halfX + off; const z0 = back - off; const z1 = front + off;
    const w = x1 * 2; const d = z1 - z0; const total = 2 * (w + d);
    let s = (((at / this.length) * total) % total + total) % total;
    const corner = (x: number, z: number) => ({ x, z });
    let p = corner(0, 0);
    for (const [len, ax, az, dx, dz] of [[w, -x1, z1, 1, 0], [d, x1, z1, 0, -1], [w, x1, z0, -1, 0], [d, -x1, z0, 0, 1]] as const) {
      if (s <= len) { p = corner(ax + dx * s, az + dz * s); break; }
      s -= len;
    }
    // Pull points inside the corner square onto a circle.
    const cx = clamp(p.x, -x1 + r, x1 - r); const cz = clamp(p.z, z0 + r, z1 - r);
    const [ox, oz] = [p.x - cx, p.z - cz]; const far = Math.hypot(ox, oz);
    return far > r ? { x: cx + (ox / far) * r, z: cz + (oz / far) * r } : p;
  }

  update(t: number, night: number) {
    for (const { group, way, start } of this.cars) {
      const at = way * (start + t * CAR);
      const p = this.lane(at, way); const q = this.lane(at + way * 0.4, way);
      group.position.set(p.x, 0, p.z);
      group.rotation.y = Math.atan2(q.x - p.x, q.z - p.z);
    }
    this.beams.color.set('#fff1cf').multiplyScalar(0.9 + night * 5);
    this.tails.color.set('#ff2a1a').multiplyScalar(0.5 + night * 3);
  }

  /** Nearest car to a point, for its sound. */
  near(t: number, x: number, z: number): { distance: number; x: number } {
    let best = { distance: Infinity, x: 0 };
    for (const { way, start } of this.cars) { const p = this.lane(way * (start + t * CAR), way); const d = Math.hypot(p.x - x, p.z - z); if (d < best.distance) best = { distance: d, x: p.x }; }
    return best;
  }
}

/** A small flock that crosses the town now and then during the day. */
export class Birds {
  private birds: { group: Group; wings: Mesh[]; seed: number }[] = [];
  constructor(scene: Scene, private radius: number, private center: { x: number; z: number }) {
    const mat = matter();
    for (let i = 0; i < 9; i++) {
      const group = new Group();
      const wings = [-1, 1].map((side) => { const w = new Mesh(blocks([[side * 0.17, 0, 0, 0.32, 0.025, 0.14, '#f4f6f4'], [side * 0.36, 0, -0.02, 0.1, 0.025, 0.1, '#4a5362']], 0.01), mat); group.add(w); return w; });
      group.add(new Mesh(blocks([[0, 0, 0, 0.09, 0.08, 0.3, '#ffffff'], [0, 0.01, 0.18, 0.04, 0.03, 0.08, '#f2a032']], 0.02), mat));
      scene.add(group);
      this.birds.push({ group, wings, seed: i });
    }
  }
  update(t: number, night: number) {
    const every = 21; const round = Math.floor((t + 14) / every); const k = ((t + 14) % every) / 13;
    const side = round % 2 ? -1 : 1; const r = this.radius * 1.5 + 6;
    for (const { group, wings, seed } of this.birds) {
      group.visible = k < 1 && night < 0.5;
      if (!group.visible) continue;
      const row = Math.ceil(seed / 2); const flank = seed % 2 ? -1 : 1;
      const x = side * (-r + k * 2 * r - row * 0.75); const z = this.center.z + 2 + side * (k - 0.5) * r * 0.5 + flank * row * 0.55;
      group.position.set(x, 8.4 + Math.sin(t * 0.9 + seed) * 0.25 + round % 3, z);
      group.rotation.y = side > 0 ? Math.PI / 2 - 0.25 : -Math.PI / 2 - 0.25;
      const beat = Math.sin(t * 13 + seed * 1.3) * (0.35 + 0.35 * Math.max(0, Math.sin(t * 1.1 + seed * 0.4)));
      wings.forEach((w, i) => { w.rotation.z = (i ? 1 : -1) * beat; });
    }
  }
}

const GRAVITY = 5.2;
const MOST = 1100;

/**
 * Confetti, dust, smoke, steam, fireflies and fireworks. Every piece is
 * computed from the film's events, never simulated, so scrubbing works.
 */
export class Bits {
  private mesh: InstancedMesh;
  private n = 0;
  private m = new Matrix4(); private p = new Vector3(); private q = new Quaternion(); private s = new Vector3(); private axis = new Vector3(); private c = new Color();
  private random: number[];
  private passes: number[];
  private builds: { t: number; f: number }[];
  private lights: { x: number; z: number }[];
  private party: boolean;

  constructor(scene: Scene, private film: Film, private campus: Campus, private topOf: (house: number, t: number) => number, private accent: string) {
    this.mesh = new InstancedMesh(blocks([[0, 0, 0, 1, 1, 1, '#fff']], 0.12), new MeshBasicMaterial({ vertexColors: true }), MOST);
    this.mesh.frustumCulled = false;
    this.mesh.setColorAt(0, new Color());
    scene.add(this.mesh);
    const next = dice(23); this.random = Array.from({ length: 4096 }, next);
    this.passes = film.events.filter((e) => e.v === 'pass').map(verdictAt);
    this.builds = film.events.filter((e) => e.f !== undefined && !e.x && (e.a === 'create' || (e.a === 'edit' && (e.add ?? 0) > 20))).map((e) => ({ t: e.t + e.d * 0.45, f: e.f! }));
    this.lights = treesOf(campus);
    this.party = film.events.findLast((e) => e.v === 'pass' || e.v === 'fail')?.v === 'pass';
  }

  private r(i: number) { return this.random[i & 4095]!; }

  private bit(x: number, y: number, z: number, w: number, h: number, spin: number, glow = 1) {
    if (this.n >= MOST) return;
    this.axis.set(Math.sin(spin), 0.6, Math.cos(spin * 1.3)).normalize();
    this.mesh.setMatrixAt(this.n, this.m.compose(this.p.set(x, y, z), this.q.setFromAxisAngle(this.axis, spin), this.s.set(w, h, w)));
    this.mesh.setColorAt(this.n++, this.c.multiplyScalar(glow));
  }

  update(t: number, night: number, red: (file: number) => number) {
    this.n = 0;
    const { houses, rooms } = this.campus;
    const day = 1 - night * 0.65;
    const colors = [this.accent, '#3ecf6f', '#ff6a55', '#6f93ff', '#ffffff', '#ff9fc0'];

    // Fireworks over the finished day, but only if the tests passed.
    const show = t - (this.film.length - 4.1);
    if (this.party && show > 0) for (let b = 0; b < 8; b++) {
      const age = show - b * 0.42; const life = 1.7;
      if (age < 0 || age > life) continue;
      const x = (this.r(b * 9) * 2 - 1) * this.campus.halfX * 0.75; const z = this.campus.back * (0.55 + 0.5 * this.r(b * 9 + 1)); const y = 7.5 + this.r(b * 9 + 2) * 3.2;
      const drag = (1 - Math.exp(-3.2 * age)) / 3.2;
      for (let i = 0; i < 64; i++) {
        const up = 1 - (2 * (i + 0.5)) / 64; const a = i * 2.39996; const flat = Math.sqrt(1 - up * up); const power = 7.4 + this.r(b + i) * 1.2;
        this.c.set(colors[(b + (i % 2 ? 0 : 2)) % colors.length]!);
        const fade = 1 - age / life; const size = 0.13 * smooth(fade * 1.8) * (0.75 + 0.25 * Math.sin(age * 30 + i));
        this.bit(x + Math.cos(a) * flat * power * drag, y + up * power * drag - age * age * 0.7, z + Math.sin(a) * flat * power * drag, size, size, i, 1.2 + 5 * fade);
      }
    }

    for (const at of this.passes) {
      const age = t - at; if (age < 0 || age > 3) continue;
      for (let i = 0; i < 170; i++) {
        const from = i % (houses.length + 1); const h = houses[from]; const k = i * 5;
        const x = h ? h.x : 0; const z = h ? h.z + 0.6 : 0.6; const y = h ? this.topOf(from, t) + 0.3 : 2.2;
        const wait = this.r(k) * 0.3; const a = age - wait; if (a < 0) continue;
        const angle = this.r(k + 1) * 6.283; const speed = 0.8 + this.r(k + 2) * 2; const rise = 4.2 + this.r(k + 3) * 2.6;
        const air = (1 - Math.exp(-2.2 * a)) / 2.2;
        const height = y + rise * air - Math.max(0, a - 0.35) ** 1.35 * GRAVITY * 0.36;
        if (height < 0.05) continue;
        this.c.set(colors[i % colors.length]!);
        const size = 0.12 * (1 - smooth((age - 2.3) / 0.7));
        this.bit(x + Math.cos(angle) * speed * air + Math.sin(a * 4 + i) * 0.09, height, z + Math.sin(angle) * speed * air, size, size * 0.25, a * (5 + this.r(k + 4) * 8) + i, day * 1.05);
      }
    }

    // Dust where the crane sets something down.
    for (const { t: at, f } of this.builds) {
      const age = t - at; if (age < 0 || age > 0.8) continue;
      const h = houses[rooms[f]!.house]!; const y = this.topOf(rooms[f]!.house, t);
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * 6.283 + this.r(i); const out = smooth(age / 0.7) * 0.75; const size = 0.17 * Math.sin(Math.PI * clamp(age / 0.8)) * (0.6 + this.r(i + 40) * 0.7);
        this.c.set('#e9e2d2');
        this.bit(h.x + Math.cos(a) * (1.7 + out), y + 0.05 + age * 0.35 * this.r(i + 9), h.z + Math.sin(a) * (1.1 + out), size, size, i + age * 2, day);
      }
    }

    // Smoke from floors with failing code.
    let smoking = 0;
    for (let f = 0; f < this.film.files.length && smoking < 8; f++) {
      const heat = red(f); if (heat < 0.05) continue;
      smoking++;
      const { house, level } = rooms[f]!; const h = houses[house]!;
      for (let i = 0; i < 9; i++) {
        const k = (t * 0.42 + i / 9 + f * 0.13) % 1;
        this.c.set('#3b3f49').lerp(new Color('#a9adb5'), k);
        const size = (0.12 + k * 0.38) * heat * Math.sin(Math.PI * Math.min(1, k * 1.05));
        this.bit(h.x - 1.2 + Math.sin(i * 2.4 + t * 0.7) * 0.2 + k * 0.8, KERB + level * 2.1 + 1.7 + k * 2.6, h.z + 1.5 + k * 0.4, size, size, i + t * 0.6, day);
      }
    }

    // Steam from the coffee at the main desk.
    for (let i = 0; i < 5; i++) {
      const k = (t * 0.5 + i / 5) % 1; const size = 0.065 * Math.sin(Math.PI * k);
      this.c.set('#ffffff'); this.bit(0.86 + Math.sin(t * 2 + i * 2) * 0.035, 0.93 + k * 0.5, 0.42, size, size, i, day * 0.95);
    }

    // Fireflies around the trees at night.
    if (night > 0.3) for (let i = 0; i < 26; i++) {
      const tree = this.lights[(i * 5) % this.lights.length]; if (!tree) break;
      const a = t * (0.4 + this.r(i) * 0.5) + i * 2; const blink = Math.max(0, Math.sin(t * 1.9 + i * 1.7));
      this.c.set('#d9ff7a'); const size = 0.045 * blink * smooth((night - 0.3) / 0.5);
      this.bit(tree.x + Math.cos(a) * 0.75, 0.8 + this.r(i + 8) + Math.sin(a * 1.7) * 0.3, tree.z + Math.sin(a * 0.8) * 0.75, size, size, i, 5);
    }

    this.mesh.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
  }
}

/** A paper plane takes off from the headquarters with every commit. */
export class Post {
  private plane: Mesh;
  private times: number[];
  constructor(scene: Scene, film: Film) {
    this.times = film.events.filter((e) => e.a === 'commit' && !e.x).map((e) => e.t + 0.2);
    const wing = (side: number): Block[] => [[side * 0.13, 0.05, -0.05, 0.26, 0.02, 0.5, '#ffffff', side * -0.32]];
    this.plane = new Mesh(blocks([...wing(-1), ...wing(1), [0, -0.01, 0, 0.03, 0.13, 0.55, '#d7dde0']], 0.008), new MeshStandardMaterial({ vertexColors: true, roughness: 0.8, emissive: '#ffffff', emissiveIntensity: 0.15 }));
    this.plane.castShadow = true;
    scene.add(this.plane);
  }
  update(t: number) {
    const at = this.times.findLast((s) => s <= t); const k = at === undefined ? 1 : (t - at) / 3.4;
    this.plane.visible = k < 1;
    if (k >= 1) return;
    const where = (u: number) => { const a = -0.6 + u * 5.2; return new Vector3(Math.sin(a) * (1 + u * 5), 1.6 + smooth(u) * 9.5, 0.4 + Math.cos(a) * (0.8 + u * 3.4) - u * 6); };
    this.plane.position.copy(where(k));
    this.plane.lookAt(where(k + 0.02));
    this.plane.scale.setScalar(1.35 * Math.min(1, k * 8) * (1 - smooth((k - 0.85) / 0.15)));
  }
}
