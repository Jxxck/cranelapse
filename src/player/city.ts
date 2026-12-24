import {
  BoxGeometry, BufferGeometry, CanvasTexture, CircleGeometry, Color, InstancedBufferAttribute, InstancedMesh, LinearFilter,
  LinearMipmapLinearFilter, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, PCFShadowMap, PlaneGeometry, PointLight,
  Quaternion, Scene, SRGBColorSpace, Vector3, type WebGLRenderer,
} from 'three';
import type { Film, Lang } from '../film/types.ts';
import { avenue, DEPTH, KERB, PITCH_X, planCampus, streetOf, WIDTH, type Campus } from './campus.ts';
import { Crane, craneSites } from './crane.ts';
import { Crew, DESKS, TEAM_X, YARD_X } from './crew.ts';
import { Figure } from './figure.ts';
import { blocks, type Block } from './shapes.ts';
import { Sky } from './sky.ts';
import { CityState, pulse, verdictAt } from './state.ts';

const SLAB = 0.14;
/** A floor gets its folder's colour once the session has worked on it. */
const PAINT = ['#3d6fd6', '#e7b75a', '#46a096', '#b58ad2', '#ea9468', '#6fa8dc'];
const CONCRETE = '#dfe4e4';
const MAIN = '#d9795a';
export const SKINS = ['#e39a7c', '#8fb4e8', '#8cc7a4', '#e6c063', '#c3a0dd', '#e58fa0'];
const WHITE = new Color('#fff');
const MACHINE = '#a9b2bd';

export class City {
  readonly scene = new Scene();
  readonly campus: Campus;
  readonly state: CityState;
  readonly crew: Crew;
  readonly sky: Sky;
  readonly radius: number;
  readonly center: { x: number; z: number };
  private night = { value: 0 };
  private signals: InstancedBufferAttribute;
  private looks: InstancedBufferAttribute;
  private floors: { mesh: InstancedMesh; stretch: boolean; tinted: boolean }[];
  private signs: { mesh: Mesh; house: number }[];
  private roofs: InstancedMesh;
  private lifts: InstancedMesh;
  private caps: InstancedMesh;
  private figures: Figure[];
  private cranes: Crane[];
  private ground = new MeshBasicMaterial();
  private lamps = new MeshBasicMaterial();
  private screen = new MeshBasicMaterial();
  private light = new PointLight('#ffc27a', 0, 16, 1.4);
  private paint: Color[];
  private concrete = new Color(CONCRETE);
  /** Height of every floor's slab and total height per building, cached per frame. */
  private cache = { t: NaN, base: [] as number[], top: [] as number[] };

  constructor(private film: Film, accent: string, private renderer: WebGLRenderer, private lang: Lang) {
    this.campus = planCampus(film);
    const { houses, rooms, halfX, front, back } = this.campus;
    this.radius = Math.hypot(halfX, (front - back) / 2);
    this.center = { x: 0, z: (front + back) / 2 };
    this.state = new CityState(film, rooms.map((r) => houses[r.house]!), this.radius);
    this.crew = new Crew(film, this.campus, (f, t) => this.levels(t).base[f]!);
    this.sky = new Sky(this.scene, this.radius, this.center);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;

    this.paint = rooms.map((r) => new Color(PAINT[r.house % PAINT.length]));
    this.addGround();
    this.addTown();
    this.addStreets(accent);
    this.addHeadquarters(accent);

    const n = film.files.length;
    this.signals = new InstancedBufferAttribute(new Float32Array(Math.max(1, n) * 4), 4); // edit, read, red, green
    this.looks = new InstancedBufferAttribute(new Float32Array(Math.max(1, n) * 3), 3); // lit, height, seed
    this.floors = this.addFloors(n);
    this.roofs = this.instanced(blocks([[0, 0.06, 0, WIDTH + 0.16, 0.12, DEPTH + 0.16, '#fff'], [-0.8, 0.27, -0.6, 0.9, 0.3, 0.7, '#c3ccd0'], [0.55, 0.2, -0.75, 0.5, 0.16, 0.5, '#c3ccd0']]), houses.length);
    this.lifts = this.instanced(blocks([[-0.29, 0.5, -0.29], [0.29, 0.5, -0.29], [-0.29, 0.5, 0.29], [0.29, 0.5, 0.29]].map(([x, y, z]): Block => [x!, y!, z!, 0.045, 1, 0.045, '#8d99a6'])), houses.length);
    this.caps = this.instanced(blocks([[0, 0.05, 0, 0.72, 0.1, 0.72, accent]]), houses.length);
    this.signs = houses.map((h, i) => ({ mesh: this.sign(h.label || film.title, 3, 0.62), house: i }));

    this.figures = Array.from({ length: Math.min(24, this.crew.seats) }, () => { const f = new Figure(); this.scene.add(f.group); return f; });
    this.cranes = craneSites(film, this.campus, (f, t) => this.levels(t).top[rooms[f]!.house]!).map((site) => new Crane(site, accent));
    for (const c of this.cranes) this.scene.add(c.group);
  }

  private instanced(g: BufferGeometry, count: number, material = new MeshLambertMaterial({ vertexColors: true })): InstancedMesh {
    const mesh = new InstancedMesh(g, material, Math.max(1, count));
    mesh.count = count;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    return mesh;
  }

  private solid(list: Block[]): Mesh {
    const mesh = new Mesh(blocks(list), new MeshLambertMaterial({ vertexColors: true }));
    mesh.castShadow = mesh.receiveShadow = true;
    this.scene.add(mesh);
    return mesh;
  }

  private addGround() {
    const r = this.radius;
    // Faint survey grid that fades with distance, like a site plan.
    this.ground.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vPlan;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvPlan = position.xy;');
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vPlan;').replace('#include <color_fragment>', `
        vec2 plan = vPlan / 3.0; vec2 line = abs(fract(plan - 0.5) - 0.5) / fwidth(plan);
        float ink = (1.0 - min(min(line.x, line.y), 1.0)) * smoothstep(${(r * 4).toFixed(1)}, ${(r * 0.8).toFixed(1)}, length(vPlan));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0), ink * 0.2);`);
    };
    const ground = new Mesh(new CircleGeometry(r * 14, 48), this.ground);
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(this.center.x, -0.09, this.center.z);
    this.scene.add(ground);
  }

  private addTown() {
    const { town } = this.campus;
    const mesh = this.instanced(new BoxGeometry(1.8, 1, 1.8).translate(0, 0.5, 0), town.length, new MeshLambertMaterial());
    const m = new Matrix4();
    town.forEach((b, i) => {
      mesh.setMatrixAt(i, m.compose(new Vector3(b.x, -0.08, b.z), new Quaternion(), new Vector3(1, 0.5 + Math.min(4, Math.sqrt(b.lines) / 7), 1)));
      mesh.setColorAt(i, new Color(['#c9d1d4', '#d3d9da', '#bfc9cd'][i % 3]));
    });
  }

  private addStreets(accent: string) {
    const { houses, halfX, front, back } = this.campus;
    const depth = front - back;
    const list: Block[] = [[0, -0.04, this.center.z, halfX * 2, 0.08, depth, '#aab6bc']];
    for (const h of houses) list.push([h.x, KERB / 2, h.z - 0.1, WIDTH + 1.5, KERB, DEPTH + 0.9, '#e9ece8']);
    // Zebra crossings where the way to the headquarters meets the avenues.
    const rows = [...new Set(houses.map((h) => h.z))];
    for (const z of rows) for (let x = -halfX + 1; x < halfX - 0.6; x += 1.4) list.push([x, 0.002, streetOf(z) + 0.02, 0.6, 0.008, 0.09, '#f4f6f4']);
    // Trees along the avenues.
    for (const h of houses) for (const dz of [-0.7]) {
      const x = avenue(h.x) - 0.02; const z = h.z + dz;
      if (x > halfX - 0.5) continue;
      list.push([x, 0.3, z, 0.12, 0.6, 0.12, '#8a6a4f'], [x, 0.85, z, 0.62, 0.62, 0.62, '#5fa07a'], [x, 1.25, z, 0.4, 0.3, 0.4, '#74b58d']);
    }
    // Site fence at the front in the accent colour.
    for (let x = -halfX + 0.5; x <= halfX - 0.4; x += 1.5) list.push([x, 0.18, front - 0.25, 0.1, 0.36, 0.1, '#3a424f']);
    list.push([0, 0.3, front - 0.25, halfX * 2 - 0.9, 0.09, 0.05, accent]);
    this.solid(list).castShadow = false;
  }

  /** The main chat's place, with the team room on the left and the machine yard on the right. */
  private addHeadquarters(accent: string) {
    const wood = '#c99b6c';
    const list: Block[] = [
      [0, KERB / 2, 0, 6, KERB, 4.4, '#f1ede4'],
      [0, 1.25, -1.95, 4, 2.3, 0.16, '#e4e7e4'],
      [-2.9, 0.42, 0.1, 0.14, 0.6, 3.8, '#e4e7e4'], [2.9, 0.42, 0.1, 0.14, 0.6, 3.8, '#e4e7e4'],
      // the main desk
      [0, 0.6, 0.42, 2.3, 0.1, 0.66, wood], [-1.02, 0.34, 0.42, 0.1, 0.46, 0.56, '#4a5362'], [1.02, 0.34, 0.42, 0.1, 0.46, 0.56, '#4a5362'],
      [0, 0.38, 0.66, 1.9, 0.34, 0.05, accent],
      [-0.72, 0.71, 0.4, 0.34, 0.14, 0.26, '#ffffff'], [0.75, 0.71, 0.4, 0.14, 0.12, 0.14, '#c93a29'],
      // plants
      [-2.4, 0.35, -1.4, 0.36, 0.45, 0.36, '#4a5362'], [-2.4, 0.85, -1.4, 0.6, 0.65, 0.6, '#5fa07a'],
      [2.55, 0.35, -1.65, 0.3, 0.45, 0.3, '#4a5362'], [2.55, 0.8, -1.65, 0.45, 0.55, 0.45, '#74b58d'],
    ];
    for (const x of [TEAM_X, YARD_X]) list.push([x, KERB / 2, 0, 4.8, KERB, 4.4, x < 0 ? '#e4e9f0' : '#dfe2df']);
    for (const [dx, dz] of [[-1.05, 0.75], [1.05, 0.75], [-1.05, -0.95], [1.05, -0.95]] as const) {
      const z = dz + 0.66;
      list.push([TEAM_X + dx, 0.5, z, 1.25, 0.08, 0.42, wood], [TEAM_X + dx - 0.52, 0.31, z, 0.08, 0.38, 0.36, '#4a5362'], [TEAM_X + dx + 0.52, 0.31, z, 0.08, 0.38, 0.36, '#4a5362'], [TEAM_X + dx + 0.38, 0.59, z, 0.3, 0.1, 0.24, '#ffffff']);
      // Machines with a control panel.
      list.push([YARD_X + dx, 0.36, z, 1.2, 0.48, 0.42, '#5b6572'], [YARD_X + dx, 0.64, z, 1.26, 0.08, 0.46, accent]);
    }
    this.solid(list);
    const panels = new Mesh(blocks([
      ...[[-1.05, 0.75], [1.05, 0.75], [-1.05, -0.95], [1.05, -0.95]].flatMap(([dx, dz]): Block[] => [[YARD_X + dx! - 0.35, 0.38, dz! + 0.875, 0.14, 0.14, 0.02, '#3ecf6f'], [YARD_X + dx!, 0.38, dz! + 0.875, 0.14, 0.14, 0.02, '#ffd777'], [YARD_X + dx! + 0.35, 0.38, dz! + 0.875, 0.14, 0.14, 0.02, '#6f93ff']]),
    ]), new MeshBasicMaterial({ vertexColors: true }));
    this.scene.add(panels);
    const wall = new Mesh(new PlaneGeometry(3.3, 1.25), this.screen);
    wall.position.set(0, 1.62, -1.86);
    this.scene.add(wall);
    const name = this.sign(this.lang === 'de' ? 'Zentrale' : 'Headquarters', 3.4, 0.62);
    name.position.set(0, 2.75, -1.95);
    for (const [x, label] of this.lang === 'de' ? [[TEAM_X, 'Teamraum'], [YARD_X, 'Maschinen']] as const : [[TEAM_X, 'Team room'], [YARD_X, 'Machines']] as const) {
      const board = this.sign(label, 2.4, 0.46);
      board.position.set(x, 0.42, 2.12);
    }
    this.light.position.set(0, 3.4, 1);
    this.scene.add(this.light);
    // Street lamps
    const lamps: Block[] = [];
    const poles: Block[] = [];
    for (const h of this.campus.houses) { const x = h.x - PITCH_X / 2 + 0.45; const z = streetOf(h.z) - 0.55; poles.push([x, 0.8, z, 0.07, 1.6, 0.07, '#3a424f']); lamps.push([x, 1.66, z, 0.26, 0.14, 0.26, '#fff']); }
    if (poles.length) { this.solid(poles); this.scene.add(new Mesh(blocks(lamps), this.lamps)); }
  }

  /** A board with a name on it. */
  private sign(text: string, most: number, high: number): Mesh {
    const canvas = document.createElement('canvas');
    const g = canvas.getContext('2d')!;
    const font = '720 60px Mona, sans-serif';
    g.font = font;
    const width = Math.ceil(Math.min(900, g.measureText(text).width)) + 44;
    canvas.width = width; canvas.height = 92;
    g.fillStyle = '#f7f8f6'; g.fillRect(0, 0, width, 92);
    g.font = font; g.fillStyle = '#14181f'; g.textBaseline = 'middle';
    g.fillText(text, 22, 49, 900);
    const map = new CanvasTexture(canvas);
    map.colorSpace = SRGBColorSpace; map.minFilter = LinearMipmapLinearFilter; map.magFilter = LinearFilter;
    map.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    const h = Math.min(high, (most * 92) / width);
    const face = new MeshLambertMaterial({ map, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: 0.35 });
    const edge = new MeshLambertMaterial({ color: '#3a424f' });
    const mesh = new Mesh(new BoxGeometry((h * width) / 92, h, 0.08), [edge, edge, edge, edge, face, edge]);
    mesh.castShadow = true;
    this.scene.add(mesh);
    return mesh;
  }

  /** Floors are open at the front, like a doll's house, so everyone can be seen at work. */
  private addFloors(n: number) {
    const W = WIDTH; const D = DEPTH; const T = 0.1;
    const material = (vertexColors: boolean) => {
      const mat = new MeshLambertMaterial({ vertexColors });
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uNight = this.night;
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', `#include <common>
            attribute vec4 aSignal; attribute vec3 aLook;
            varying vec4 vSignal; varying vec3 vSpot; flat varying vec3 vLook; flat varying vec3 vSide;`)
          .replace('#include <begin_vertex>', `#include <begin_vertex>
            vSignal = aSignal; vLook = aLook; vSide = normal; vSpot = position;`);
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', `#include <common>
            uniform float uNight;
            varying vec4 vSignal; varying vec3 vSpot; flat varying vec3 vLook; flat varying vec3 vSide;
            float hash(float p) { return fract(sin(p * 41.3) * 43758.5453); }`)
          .replace('#include <emissivemap_fragment>', `
            vec3 amber = vec3(1.0, 0.62, 0.07), red = vec3(0.93, 0.07, 0.04), green = vec3(0.16, 0.86, 0.38), blue = vec3(0.16, 0.36, 1.0);
            // Faces that look into the room, against windows on the outer walls.
            bool outer = (abs(vSide.x) > 0.5 && vSide.x * vSpot.x > 0.0 && abs(vSpot.x) > ${(W / 2 - 0.02).toFixed(2)}) || vSide.z < -0.5;
            float inside = outer ? 0.0 : 1.0;
            float along = (abs(vSide.x) > 0.5 ? vSpot.z + ${(D / 2).toFixed(2)} : vSpot.x + ${(W / 2).toFixed(2)}) / 0.62;
            float cell = fract(along); float tall = vSpot.y;
            float window = outer ? smoothstep(0.16, 0.2, cell) * (1.0 - smoothstep(0.8, 0.84, cell)) * smoothstep(0.3, 0.33, tall) * (1.0 - smoothstep(0.78, 0.81, tall)) : 0.0;
            float on = step(hash(floor(along) + floor(vLook.z * 97.0) + vSide.x * 7.0), vLook.x * 0.95);
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.42, 0.5, 0.62), window * 0.8);
            diffuseColor.rgb = mix(diffuseColor.rgb, amber, vSignal.x * 0.5);
            diffuseColor.rgb = mix(diffuseColor.rgb, blue, vSignal.y * 0.35);
            diffuseColor.rgb = mix(diffuseColor.rgb, red, vSignal.z * 0.85);
            diffuseColor.rgb = mix(diffuseColor.rgb, green, vSignal.w * 0.75);
            float warm = inside * smoothstep(0.1, 0.6, vLook.x) * uNight;
            totalEmissiveRadiance += vec3(1.0, 0.68, 0.32) * (window * on * (0.08 + 0.95 * uNight) + warm * 0.42 * diffuseColor.r) * (1.0 - vSignal.z);
            totalEmissiveRadiance += (amber * vSignal.x * 0.34 + blue * vSignal.y * 0.24 + red * vSignal.z * 0.5 + green * vSignal.w * 0.35) * (0.5 + 0.5 * uNight);`);
      };
      return mat;
    };
    const part = (list: Block[], stretch: boolean, tinted: boolean) => {
      const g = blocks(list);
      g.setAttribute('aSignal', this.signals);
      g.setAttribute('aLook', this.looks);
      const mesh = this.instanced(g, n, material(true));
      mesh.setColorAt(0, new Color());
      return { mesh, stretch, tinted };
    };
    const desk = (x: number): Block[] => [
      [x, 0.42, 0.86, 1.05, 0.07, 0.4, '#c99b6c'], [x - 0.46, 0.2, 0.86, 0.07, 0.4, 0.34, '#4a5362'], [x + 0.46, 0.2, 0.86, 0.07, 0.4, 0.34, '#4a5362'],
      [x + 0.36, 0.52, 0.76, 0.24, 0.12, 0.2, '#ffffff'],
    ];
    return [
      part([[0, 0, 0, W + 0.1, SLAB, D + 0.1, '#ffffff']], false, true),
      part([[0, 0.5, -D / 2 + T / 2, W, 1, T, '#ffffff'], [-W / 2 + T / 2, 0.5, 0, T, 1, D, '#ffffff'], [W / 2 - T / 2, 0.5, -0.45, T, 1, D - 0.9, '#ffffff']], true, true),
      part([...DESKS.flatMap(desk), [-1.25, 0.45, -1.1, 0.5, 0.9, 0.28, '#8d99a6'], [1.2, 0.3, -1.05, 0.3, 0.5, 0.3, '#5fa07a']], false, false),
    ];
  }

  private levels(t: number) {
    if (this.cache.t !== t) {
      const base: number[] = []; const top: number[] = [];
      this.campus.houses.forEach((h, i) => {
        let y = KERB;
        for (const f of h.floors) { base[f] = y + SLAB; y += this.state.floor(f, t).height; }
        top[i] = y;
      });
      this.cache = { t, base, top };
    }
    return this.cache;
  }

  /** How joyful everyone is: a hop after every green test run. */
  private joy(t: number): number {
    let joy = 0;
    for (const e of this.film.events) { if (e.v !== 'pass') continue; const at = verdictAt(e); if (at > t) break; joy = Math.max(joy, pulse(t, at, at + 0.9, 0.5)); }
    return joy;
  }

  update(t: number, cameraDistance: number) {
    this.sky.update(t / this.film.length, cameraDistance);
    const { night } = this.sky;
    this.night.value = night;
    this.ground.color.copy(this.sky.horizon).multiplyScalar(0.92);
    this.lamps.color.set('#8d99a6').lerp(new Color('#ffd9a0'), night);
    this.light.intensity = night * 60;

    const { houses, rooms } = this.campus;
    const { base, top } = this.levels(t);
    const m = new Matrix4();
    const spot = new Vector3(); const size = new Vector3(); const still = new Quaternion();
    const tint = new Color();
    this.film.files.forEach((_, i) => {
      const s = this.state.floor(i, t);
      const h = houses[rooms[i]!.house]!;
      const there = s.height > 0.02 ? 1 : 0.0001;
      const y = base[i]!;
      this.signals.setXYZW(i, s.edit, s.read, s.red, s.green);
      this.looks.setXYZ(i, s.lit, s.height, (i * 0.618) % 1);
      tint.copy(this.concrete).lerp(this.paint[i]!, s.worked * 0.85);
      for (const { mesh, stretch, tinted } of this.floors) {
        const clear = Math.max(0.0001, s.height - SLAB);
        const lift = stretch ? y : tinted ? y - SLAB / 2 : y;
        mesh.setMatrixAt(i, m.compose(spot.set(h.x, lift, h.z), still, size.set(there, stretch ? clear : Math.min(1, clear) * there, there)));
        mesh.setColorAt(i, tinted ? tint : WHITE);
      }
    });
    for (const { mesh } of this.floors) { mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor!.needsUpdate = true; }
    this.signals.needsUpdate = this.looks.needsUpdate = true;

    houses.forEach((h, i) => {
      const y = top[i]!;
      const there = y > KERB + 0.05 ? 1 : 0.0001;
      this.roofs.setMatrixAt(i, m.compose(spot.set(h.x, y, h.z), still, size.set(there, there, there)));
      this.lifts.setMatrixAt(i, m.compose(spot.set(h.x + WIDTH / 2 + 0.36, KERB, h.z + DEPTH / 2 - 0.35), still, size.set(there, Math.max(0.0001, y - KERB), there)));
      this.caps.setMatrixAt(i, m.compose(spot.setY(y), still, size.set(there, there, there)));
    });
    this.caps.instanceMatrix.needsUpdate = this.roofs.instanceMatrix.needsUpdate = this.lifts.instanceMatrix.needsUpdate = true;
    for (const { mesh, house } of this.signs) { const h = houses[house]!; mesh.position.set(h.x, top[house]! + 0.42, h.z + DEPTH / 2 - 0.08); }

    const verdict = this.film.events.findLast((e) => (e.v === 'pass' || e.v === 'fail') && verdictAt(e) <= t)?.v;
    this.screen.color.set(verdict === 'pass' ? '#3ecf6f' : verdict === 'fail' ? '#ff5545' : '#6f93ff');

    const joy = this.joy(t);
    const shown = new Set<number>();
    for (const p of this.crew.people) {
      const figure = this.figures[p.seat];
      const pose = figure && this.crew.pose(p, t);
      if (!figure || !pose || shown.has(p.seat)) continue;
      shown.add(p.seat);
      const task = p.who >= 0 && this.film.workers[p.who]!.kind === 'task';
      figure.dress(p.who < 0 ? MAIN : task ? MACHINE : SKINS[(p.who + 1) % SKINS.length]!, p.who < 0 ? '#ffffff' : task ? '#ea9468' : '#f2b632');
      figure.show(pose, t, p.seat * 1.7, 1, joy, p.who < 0 ? 1.15 : 1);
    }
    this.figures.forEach((f, seat) => { if (!shown.has(seat)) f.group.visible = false; });
    for (const crane of this.cranes) crane.update(t, night);
  }
}
