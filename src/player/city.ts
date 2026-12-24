import {
  BoxGeometry, BufferGeometry, CanvasTexture, Color, DoubleSide, InstancedBufferAttribute, InstancedMesh, LinearFilter,
  LinearMipmapLinearFilter, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, PCFShadowMap, PlaneGeometry, PointLight,
  Quaternion, Raycaster, Scene, SRGBColorSpace, Vector2, Vector3, type PerspectiveCamera, type WebGLRenderer,
} from 'three';
import type { Film, Lang } from '../film/types.ts';
import { DEPTH, DESK_X, HQ, KERB, lampsOf, LIFT_X, LIFT_Z, planCampus, PLANTS, SIDE, WIDTH, type Campus } from './campus.ts';
import { Crane, craneSites } from './crane.ts';
import { Crew, type Person, type Pose } from './crew.ts';
import { Figure } from './figure.ts';
import { layGround } from './ground.ts';
import { Birds, Bits, Post, Traffic } from './life.ts';
import { clockUniform, matter, placed } from './materials.ts';
import { blocks, type Block } from './shapes.ts';
import { Sky } from './sky.ts';
import { CityState, lastBefore, pulse, verdictAt } from './state.ts';

const SLAB = 0.14;
/** A floor gets its folder's colour once the session has worked on it. */
const PAINT = ['#2f62d0', '#e9ab38', '#2f9486', '#a676cc', '#e87b4c', '#4f97d6'];
const CONCRETE = '#e6e6e0';
const MAIN = '#d9795a';
export const SKINS = ['#e39a7c', '#8fb4e8', '#8cc7a4', '#e6c063', '#c3a0dd', '#e58fa0'];
const WHITE = new Color('#fff');
const MACHINE = '#a9b2bd';
const WOOD = '#c4935f';
const STEEL = '#3a424f';

export class City {
  readonly scene = new Scene();
  readonly campus: Campus;
  readonly state: CityState;
  readonly crew: Crew;
  readonly sky: Sky;
  readonly traffic: Traffic;
  readonly radius: number;
  readonly center: { x: number; z: number };
  /** Everyone on stage in the last drawn picture. */
  readonly cast = new Map<Person, Pose>();
  private night = { value: 0 };
  private signals!: InstancedBufferAttribute;
  private looks!: InstancedBufferAttribute;
  private floors: { mesh: InstancedMesh; stretch: boolean; tinted: boolean; pick?: (floor: number) => boolean }[];
  private faces: MeshStandardMaterial[] = [];
  private signs: { mesh: Mesh; house: number }[];
  private roofs: { mesh: InstancedMesh; kind: number }[];
  private fans: InstancedMesh;
  private lifts: InstancedMesh;
  private panes: InstancedMesh;
  private caps: InstancedMesh;
  private figures: Figure[];
  private cranes: Crane[];
  private birds: Birds;
  private bits: Bits;
  private post: Post;
  private bulbs = new MeshBasicMaterial();
  private lamps = new MeshBasicMaterial();
  private pools = new MeshBasicMaterial({ color: '#ffb765', transparent: true, opacity: 0, depthWrite: false });
  private leds = new MeshBasicMaterial({ vertexColors: true });
  private flag!: Mesh;
  private wall!: { canvas: CanvasTexture; g: CanvasRenderingContext2D; key: string; material: MeshBasicMaterial };
  private light = new PointLight('#ffb768', 0, 13, 1.5);
  private paint: Color[];
  private concrete = new Color(CONCRETE);
  /** Height of every floor's slab and total height per building, cached per frame. */
  private cache = { t: NaN, base: [] as number[], top: [] as number[] };
  private hello = { seat: -1, until: 0 };

  constructor(private film: Film, private accent: string, private renderer: WebGLRenderer, private lang: Lang) {
    this.campus = planCampus(film);
    const { houses, rooms, halfX, front, back } = this.campus;
    this.radius = Math.hypot(halfX, (front - back) / 2);
    this.center = { x: 0, z: (front + back) / 2 };
    this.state = new CityState(film, rooms.map((r) => houses[r.house]!), this.radius);
    this.crew = new Crew(film, this.campus, (f, t) => this.levels(t).base[f]!);
    this.sky = new Sky(this.scene, renderer, this.radius, this.center);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;

    this.paint = rooms.map((r) => new Color(PAINT[r.house % PAINT.length]));
    layGround(this.scene, this.campus, renderer, this.radius, accent);
    this.addTown();
    this.addHeadquarters();
    this.addLamps();

    const n = film.files.length;
    this.floors = this.addFloors(n);
    const parapet = (c: string): Block[] => [
      [0, 0.06, 0, WIDTH + 0.16, 0.12, DEPTH + 0.16, '#ffffff'], [0, 0.2, -DEPTH / 2, WIDTH + 0.16, 0.2, 0.1, c], [0, 0.2, DEPTH / 2, WIDTH + 0.16, 0.2, 0.1, c], [-WIDTH / 2, 0.2, 0, 0.1, 0.2, DEPTH + 0.1, c], [WIDTH / 2, 0.2, 0, 0.1, 0.2, DEPTH + 0.1, c],
    ];
    const kits: Block[][] = [
      // Plant room with an aerial.
      [[-1, 0.42, -0.5, 1.1, 0.6, 0.8, '#ccd3d4'], [-1, 0.74, -0.5, 1.2, 0.06, 0.9, STEEL], [-1.35, 1.25, -0.7, 0.04, 1, 0.04, STEEL], [-1.35, 1.5, -0.7, 0.34, 0.03, 0.03, STEEL], [-1.35, 1.3, -0.7, 0.24, 0.03, 0.03, STEEL], [0.8, 0.26, -0.55, 0.72, 0.3, 0.72, '#b7c0c4']],
      // Solar panels.
      [...[-1.2, -0.4, 0.4].flatMap((x): Block[] => [[x, 0.32, -0.55, 0.66, 0.05, 1, '#22386b'], [x, 0.35, -0.55, 0.02, 0.02, 0.98, '#8fa3cf'], [x, 0.35, -0.55, 0.62, 0.02, 0.02, '#8fa3cf'], [x, 0.2, -0.55, 0.06, 0.2, 0.8, STEEL]]), [1.25, 0.26, -0.55, 0.72, 0.3, 0.72, '#b7c0c4']],
      // Roof garden with a small terrace.
      [[-1, 0.24, -0.6, 1.3, 0.24, 0.9, WOOD], [-1.25, 0.55, -0.7, 0.42, 0.42, 0.42, '#5c9c62', 0.4], [-0.78, 0.48, -0.5, 0.36, 0.3, 0.36, '#7db873', 0.2], [-0.95, 0.5, -0.86, 0.3, 0.3, 0.3, '#e58fa0', 0.6], [0.05, 0.26, 0.1, 0.4, 0.06, 0.4, WOOD], [0.05, 0.18, 0.1, 0.06, 0.16, 0.06, STEEL], [0.9, 0.26, -0.55, 0.72, 0.3, 0.72, '#b7c0c4']],
    ];
    this.roofs = kits.map((kit, kind) => ({ kind, mesh: this.instanced(blocks([...parapet('#f1f1ec'), ...kit]), houses.length) }));
    this.fans = this.instanced(blocks([[0, 0, 0, 0.56, 0.03, 0.12, STEEL], [0, 0, 0, 0.12, 0.031, 0.56, STEEL]], 0.005), houses.length);
    this.lifts = this.instanced(blocks([
      ...[[-0.46, -0.46], [0.46, -0.46], [-0.46, 0.46], [0.46, 0.46]].map(([x, z]): Block => [x!, 0.5, z!, 0.05, 1, 0.05, '#77838f']),
    ], 0.01), houses.length);
    this.panes = this.instanced(new BoxGeometry(0.9, 1, 0.9).translate(0, 0.5, 0), houses.length, new MeshStandardMaterial({ color: '#a9d4ea', transparent: true, opacity: 0.17, roughness: 0.05, metalness: 0.2, depthWrite: false, side: DoubleSide }));
    this.panes.castShadow = false;
    this.caps = this.instanced(blocks([[0, 0.06, 0, 1.04, 0.12, 1.04, accent], [0, 0.17, 0, 0.6, 0.1, 0.6, STEEL]]), houses.length);
    this.signs = houses.map((h, i) => ({ mesh: this.sign(h.label || film.title, 3, 0.62), house: i }));
    for (const { mesh } of this.signs) {
      const legs = new Mesh(blocks([[-0.4, -0.42, 0, 0.05, 0.3, 0.05, STEEL], [0.4, -0.42, 0, 0.05, 0.3, 0.05, STEEL]], 0.01), matter());
      mesh.add(legs);
    }

    this.figures = Array.from({ length: Math.min(24, this.crew.seats) }, () => { const f = new Figure(); this.scene.add(f.group); return f; });
    this.cranes = craneSites(film, this.campus, (f, t) => this.levels(t).top[rooms[f]!.house]!).map((site) => new Crane(site, accent));
    for (const c of this.cranes) this.scene.add(c.group);
    this.traffic = new Traffic(this.scene, this.campus);
    this.birds = new Birds(this.scene, this.radius, this.center);
    this.bits = new Bits(this.scene, film, this.campus, (house, t) => this.levels(t).top[house]!, accent);
    this.post = new Post(this.scene, film);
  }

  private instanced(g: BufferGeometry, count: number, material: MeshStandardMaterial = matter()): InstancedMesh {
    const mesh = new InstancedMesh(g, material, Math.max(1, count));
    mesh.count = count;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    return mesh;
  }

  private solid(list: Block[], bevel?: number): Mesh {
    const mesh = new Mesh(blocks(list, bevel), matter());
    mesh.castShadow = mesh.receiveShadow = true;
    this.scene.add(mesh);
    return mesh;
  }

  /** Files the session never touched: plain houses with windows, a few of them lit at night. */
  private addTown() {
    const { town } = this.campus;
    const mat = new MeshStandardMaterial({ roughness: 0.8 });
    mat.onBeforeCompile = (shader) => {
      placed(shader);
      shader.uniforms.uNight = this.night;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uNight; float pane; float lampOn;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          vec2 face = vec2(abs(vUpright.x) > 0.5 ? vPlace.z : vPlace.x, vPlace.y); vec2 cell = face / vec2(0.45, 0.62); vec2 f = fract(cell);
          pane = step(abs(vUpright.y), 0.5) * smoothstep(0.2, 0.26, f.x) * (1.0 - smoothstep(0.74, 0.8, f.x)) * smoothstep(0.25, 0.31, f.y) * (1.0 - smoothstep(0.76, 0.82, f.y));
          lampOn = step(0.72, grain3(vec3(floor(cell), floor(vPlace.x * 0.3) + vUpright.x * 3.0)));
          diffuseColor.rgb = mix(diffuseColor.rgb * (0.94 + 0.1 * soft3(vPlace * 1.7)), vec3(0.13, 0.19, 0.27), pane * 0.85);`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.12, pane);')
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += vec3(1.0, 0.62, 0.27) * pane * lampOn * uNight * 1.1;');
    };
    const mesh = this.instanced(blocks([[0, 0.5, 0, 1.9, 1, 1.9, '#fff']], 0.02), town.length, mat);
    const cap = this.instanced(blocks([[0, 0.05, 0, 2.02, 0.1, 2.02, '#fff'], [0.35, 0.2, -0.3, 0.5, 0.24, 0.5, '#ccc']]), town.length);
    const m = new Matrix4();
    town.forEach((b, i) => {
      const h = 0.8 + Math.min(4.6, Math.sqrt(b.lines) / 5.5);
      mesh.setMatrixAt(i, m.compose(new Vector3(b.x, -0.12, b.z), new Quaternion(), new Vector3(1, h, 1)));
      cap.setMatrixAt(i, m.compose(new Vector3(b.x, h - 0.12, b.z), new Quaternion(), new Vector3(1, 1, 1)));
      mesh.setColorAt(i, new Color(['#cbd0cf', '#d9d4c8', '#bcc5ca', '#d2c6b8'][i % 4]!));
      cap.setColorAt(i, new Color(['#8f9aa1', '#a48f7e', '#7f8b95'][i % 3]!));
    });
  }

  /** The main chat's place, with the team room on the left and the machine yard on the right. */
  private addHeadquarters() {
    const { accent } = this;
    const legs = (x: number, z: number, w: number, d: number): Block[] => [[x - w, 0.33, z, 0.07, 0.42, d, STEEL], [x + w, 0.33, z, 0.07, 0.42, d, STEEL]];
    const list: Block[] = [
      // Timber deck under the main desk, back wall and side walls.
      ...Array.from({ length: 13 }, (_, i): Block => [0, KERB + 0.008, -1.62 + i * 0.29, HQ.half * 2 - 0.5, 0.035, 0.27, i % 3 ? '#d9b689' : '#d1ab7b']),
      [0, 1.42, HQ.wallZ, HQ.wall * 2, 2.62, 0.16, '#f0eee6'], [0, 2.77, HQ.wallZ, HQ.wall * 2 + 0.16, 0.1, 0.26, STEEL],
      [-HQ.half + 0.1, 0.5, 0.1, 0.14, 0.76, 3.8, '#f0eee6'], [HQ.half - 0.1, 0.5, 0.1, 0.14, 0.76, 3.8, '#f0eee6'],
      [-HQ.half + 0.1, 0.92, 0.1, 0.2, 0.07, 3.86, STEEL], [HQ.half - 0.1, 0.92, 0.1, 0.2, 0.07, 3.86, STEEL],
      // The main desk: laptop, tray for finished work, coffee, lamp.
      [0, 0.63, 0.42, 2.3, 0.1, 0.66, WOOD], ...legs(0, 0.42, 1.02, 0.56), [0, 0.4, 0.68, 1.9, 0.36, 0.05, accent],
      [0, 0.695, 0.36, 0.52, 0.03, 0.34, '#c3cad0'], [0, 0.85, 0.53, 0.52, 0.32, 0.03, '#c3cad0'], [0, 0.86, 0.548, 0.1, 0.1, 0.012, '#ffffff'],
      [-0.78, 0.71, 0.4, 0.4, 0.06, 0.32, STEEL], [-0.78, 0.75, 0.4, 0.32, 0.05, 0.26, '#ffffff', 0.06], [-0.78, 0.795, 0.4, 0.32, 0.04, 0.26, '#ffffff', -0.08],
      [0.86, 0.76, 0.42, 0.15, 0.16, 0.15, '#c93a29'], [0.96, 0.76, 0.42, 0.06, 0.08, 0.04, '#c93a29'],
      [0.52, 0.7, 0.28, 0.18, 0.04, 0.18, STEEL], [0.52, 0.88, 0.28, 0.03, 0.34, 0.03, STEEL], [0.46, 1.06, 0.32, 0.22, 0.08, 0.16, accent],
    ];
    for (const [x, z] of PLANTS) list.push([x, 0.34, z, 0.36, 0.42, 0.36, '#f4f4f0'], [x, 0.76, z, 0.4, 0.5, 0.4, '#5c9c62', 0.5], [x + 0.08, 1.05, z - 0.04, 0.28, 0.36, 0.28, '#7db873', 0.2], [x - 0.1, 0.9, z + 0.1, 0.24, 0.3, 0.24, '#4f8f5c', 0.9]);
    const leds: Block[] = [];
    for (const [dx, dz] of SIDE.spots) {
      const z = dz + 0.68; const l = -SIDE.x + dx; const r = SIDE.x + dx;
      list.push([l, 0.53, z, 1.25, 0.08, 0.42, WOOD], ...legs(l, z, 0.52, 0.36), [l, 0.585, z - 0.06, 0.42, 0.025, 0.26, '#c3cad0'], [l, 0.71, z + 0.08, 0.42, 0.26, 0.025, '#c3cad0'], [l + 0.46, 0.62, z, 0.11, 0.12, 0.11, dx < 0 ? '#3d6fd6' : '#f2b632'], [l - 0.45, 0.6, z, 0.2, 0.05, 0.26, '#ffffff', 0.15]);
      // Server racks lying on their side, with a keyboard on top.
      list.push([r, 0.4, z, 1.2, 0.52, 0.44, '#39424f'], [r, 0.68, z, 1.26, 0.06, 0.5, accent], [r, 0.725, z - 0.05, 0.5, 0.03, 0.2, '#dfe4e6']);
      for (let row = 0; row < 3; row++) {
        list.push([r, 0.26 + row * 0.13, z + 0.222, 1.08, 0.02, 0.012, '#5b6675']);
        for (let i = 0; i < 9; i++) leds.push([r - 0.48 + i * 0.12, 0.32 + row * 0.13, z + 0.226, 0.055, 0.035, 0.012, ['#3ecf6f', '#ffd777', '#6f93ff', '#3ecf6f'][(i * 7 + row * 3) % 4]!]);
      }
    }
    // Team room: pinboard and sofa corner at the back. Machines: cable trays and a cooler.
    const back = -2.16;
    list.push([-SIDE.x - 1.35, 0.85, back, 1.9, 1.3, 0.1, '#f0eee6'], [-SIDE.x - 1.35, 0.95, back + 0.06, 1.7, 0.9, 0.03, '#c79a6a']);
    ['#f2b632', '#6f93ff', '#ff8b7a', '#ffffff', '#8cc7a4', '#f2b632', '#ffffff'].forEach((c, i) => list.push([-SIDE.x - 2 + i * 0.22, 0.95 + ((i * 5) % 4) * 0.14 - 0.2, back + 0.085, 0.17, 0.17, 0.015, c]));
    list.push([SIDE.x - 1.35, 0.8, back, 1.9, 1.3, 0.34, '#4b5563'], [SIDE.x - 1.35, 1.47, back, 1.96, 0.06, 0.4, STEEL]);
    for (let i = 0; i < 6; i++) { list.push([SIDE.x - 2.15 + i * 0.32, 0.82, back + 0.18, 0.24, 1.1, 0.02, '#2b323d']); for (let k = 0; k < 4; k++) leds.push([SIDE.x - 2.2 + i * 0.32 + (k % 2) * 0.1, 0.5 + k * 0.2, back + 0.196, 0.05, 0.03, 0.012, k % 3 ? '#3ecf6f' : '#6f93ff']); }
    // Festoon lights over the headquarters.
    const bulbs: Block[] = [];
    const [px, pz] = [HQ.half - 0.1, 1.95];
    for (const side of [-1, 1]) list.push([side * px, 1.5, pz, 0.07, 2.8, 0.07, STEEL], [side * px, 1.5, -1.85, 0.07, 2.8, 0.07, STEEL]);
    const wire = (x0: number, z0: number, x1: number, z1: number) => {
      const n = 11;
      for (let i = 0; i <= n; i++) {
        const k = i / n; const y = 2.86 - Math.sin(k * Math.PI) * 0.34; const x = x0 + (x1 - x0) * k; const z = z0 + (z1 - z0) * k;
        if (i && i < n) bulbs.push([x, y - 0.07, z, 0.085, 0.1, 0.085, '#fff']);
        if (i < n) { const k2 = (i + 0.5) / n; list.push([x0 + (x1 - x0) * k2, 2.87 - Math.sin(k2 * Math.PI) * 0.34, z0 + (z1 - z0) * k2, Math.abs(x1 - x0) / n + 0.015, 0.016, Math.abs(z1 - z0) / n + 0.015, STEEL]); }
      }
    };
    wire(-px, pz, px, pz); wire(-px, -1.85, -px, pz); wire(px, -1.85, px, pz);
    this.solid(list);
    this.scene.add(new Mesh(blocks(bulbs, 0.03), this.bulbs));
    this.blink(leds);

    const canvas = document.createElement('canvas'); canvas.width = 1024; canvas.height = 420;
    const texture = new CanvasTexture(canvas); texture.colorSpace = SRGBColorSpace; texture.minFilter = LinearMipmapLinearFilter; texture.anisotropy = 4;
    this.wall = { canvas: texture, g: canvas.getContext('2d')!, key: '', material: new MeshBasicMaterial({ map: texture }) };
    const wall = new Mesh(new PlaneGeometry(3.4, 1.394), this.wall.material);
    wall.position.set(0, 1.82, HQ.wallZ + 0.1);
    this.scene.add(wall);
    this.solid([[0, 1.82, HQ.wallZ + 0.07, 3.52, 1.51, 0.04, '#1b2029']]);

    const name = this.sign(this.lang === 'de' ? 'Zentrale' : 'Headquarters', 3.4, 0.6);
    name.position.set(0, 3.12, HQ.wallZ);
    for (const [x, label] of this.lang === 'de' ? [[-SIDE.x, 'Teamraum'], [SIDE.x, 'Maschinen']] as const : [[-SIDE.x, 'Team room'], [SIDE.x, 'Machines']] as const) this.sign(label, 2.4, 0.42).position.set(x, 0.36, 2.78);

    // The company flag.
    const pole = { x: -HQ.half + 0.1, z: -1.85 };
    this.solid([[pole.x, 2.3, pole.z, 0.06, 4.5, 0.06, '#c9d0d4'], [pole.x, 4.58, pole.z, 0.13, 0.1, 0.13, accent]], 0.01);
    const cloth = new PlaneGeometry(1.25, 0.72, 14, 4).translate(0.625, 0, 0);
    const waving = new MeshStandardMaterial({ color: accent, roughness: 0.85, side: DoubleSide });
    waving.onBeforeCompile = (shader) => {
      shader.uniforms.uClock = clockUniform;
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform float uClock;').replace('#include <begin_vertex>', `#include <begin_vertex>
        transformed.z += sin(position.x * 5.5 - uClock * 6.0 + position.y) * 0.13 * position.x; transformed.y -= position.x * position.x * 0.09;`)
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = normalize(vec3(-cos(position.x * 5.5 - uClock * 6.0 + position.y) * 0.7 * position.x, 0.0, 1.0));');
    };
    this.flag = new Mesh(cloth, waving);
    this.flag.position.set(pole.x + 0.03, 4.12, pole.z);
    this.flag.castShadow = true;
    this.scene.add(this.flag);

    this.light.position.set(0, 2.9, 0.9);
    this.scene.add(this.light);
  }

  /** Small lights that flicker on their own, faster while a background task runs. */
  private blink(list: Block[]) {
    const mat = this.leds;
    mat.onBeforeCompile = (shader) => {
      placed(shader);
      shader.uniforms.uClock = clockUniform;
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uClock;').replace('#include <color_fragment>', `#include <color_fragment>
        float led = grain3(floor(vPlace * vec3(9.0, 8.0, 3.0))); diffuseColor.rgb *= step(0.25, fract(uClock * (0.7 + led * 2.3) + led * 9.0)) * 2.1 + 0.12;`);
    };
    this.scene.add(new Mesh(blocks(list, 0), mat));
  }

  private addLamps() {
    const spots = lampsOf(this.campus);
    if (!spots.length) return;
    this.scene.add(new Mesh(blocks(spots.map((l): Block => [l.x + 0.32, 1.67, l.z, 0.19, 0.04, 0.12, '#fff']), 0.01), this.lamps));
    // Cheap pools of light instead of a real light per lamp.
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 64;
    const g = canvas.getContext('2d')!; const fade = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    fade.addColorStop(0, 'rgba(255,255,255,1)'); fade.addColorStop(0.45, 'rgba(255,255,255,.4)'); fade.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = fade; g.fillRect(0, 0, 64, 64);
    this.pools.map = new CanvasTexture(canvas);
    const pools = new InstancedMesh(new PlaneGeometry(4, 3.4).rotateX(-Math.PI / 2), this.pools, spots.length);
    spots.forEach((l, i) => pools.setMatrixAt(i, new Matrix4().setPosition(l.x + 0.4, KERB + 0.03, l.z + 0.2)));
    pools.renderOrder = 1; pools.frustumCulled = false;
    this.scene.add(pools);
  }

  /** The screen at the headquarters: who is out, who is back, and how the tests went. */
  private report(t: number) {
    const { film, wall } = this;
    const c = Math.max(0, lastBefore(film.chapters, t));
    const verdict = film.events.findLast((e) => (e.v === 'pass' || e.v === 'fail') && verdictAt(e) <= t)?.v;
    const jobs = film.workers.map((w, i) => {
      const p = this.crew.people.find((x) => x.who === i); const s = p?.stints.findLast((x) => x.from <= t);
      return { color: w.kind === 'task' ? MACHINE : SKINS[(i + 1) % SKINS.length]!, now: !s ? 0 : t < s.report ? 1 : 2 };
    });
    const start = film.chapters[c]?.t ?? 0; const end = film.chapters[c + 1]?.t ?? film.length;
    const done = Math.round(((t - start) / Math.max(0.1, end - start)) * 80);
    const key = `${c}|${verdict}|${jobs.map((j) => j.now).join('')}|${done}`;
    if (key === wall.key) return;
    wall.key = key;
    const { g } = wall; const de = this.lang === 'de';
    g.fillStyle = verdict === 'fail' ? '#3a1216' : '#101a33'; g.fillRect(0, 0, 1024, 420);
    g.fillStyle = verdict === 'pass' ? '#3ecf6f' : verdict === 'fail' ? '#ff5545' : '#6f93ff'; g.fillRect(0, 0, 1024, 14);
    g.textBaseline = 'alphabetic'; g.font = '760 66px Mona, sans-serif'; g.fillText(verdict === 'pass' ? (de ? 'Tests bestanden' : 'Tests passed') : verdict === 'fail' ? (de ? 'Tests fehlgeschlagen' : 'Tests failed') : (de ? 'In Arbeit' : 'At work'), 44, 104, 936);
    g.fillStyle = '#e8edf7'; g.font = '560 48px Mona, sans-serif'; g.fillText(film.chapters[c]?.title ?? '', 44, 172, 936);
    // One tile per helper: hollow, busy, back.
    const n = Math.max(1, jobs.length); const per = Math.min(n, 14); const size = Math.min(92, 936 / per - 12);
    jobs.slice(0, per * 1).forEach((j, i) => {
      const x = 44 + i * (size + 12); const y = 216;
      g.lineWidth = 5; g.strokeStyle = g.fillStyle = j.now ? j.color : '#3c4a6b';
      if (j.now === 1) { g.globalAlpha = 0.35; g.fillRect(x, y, size, size); g.globalAlpha = 1; g.strokeRect(x + 2.5, y + 2.5, size - 5, size - 5); for (let k = 0; k < 3; k++) g.fillRect(x + size * (0.27 + k * 0.2), y + size * 0.45, size * 0.1, size * 0.1); }
      else if (j.now === 2) { g.fillRect(x, y, size, size); g.strokeStyle = '#101a33'; g.lineWidth = size * 0.11; g.beginPath(); g.moveTo(x + size * 0.26, y + size * 0.52); g.lineTo(x + size * 0.44, y + size * 0.7); g.lineTo(x + size * 0.76, y + size * 0.32); g.stroke(); }
      else g.strokeRect(x + 2.5, y + 2.5, size - 5, size - 5);
    });
    g.fillStyle = '#2a3859'; g.fillRect(44, 356, 936, 22); g.fillStyle = this.accent; g.fillRect(44, 356, 936 * Math.min(1, done / 80), 22);
    wall.canvas.needsUpdate = true;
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
    const face = new MeshStandardMaterial({ map, roughness: 0.5, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: 0.12 });
    const edge = new MeshStandardMaterial({ color: '#2f3742', roughness: 0.6 });
    const mesh = new Mesh(new BoxGeometry((h * width) / 92, h, 0.08), [edge, edge, edge, edge, face, edge]);
    mesh.castShadow = true;
    this.faces.push(face);
    this.scene.add(mesh);
    return mesh;
  }

  /** Floors are open at the front, like a doll's house, so everyone can be seen at work. */
  private addFloors(n: number) {
    const W = WIDTH; const D = DEPTH; const T = 0.1;
    this.signals = new InstancedBufferAttribute(new Float32Array(Math.max(1, n) * 4), 4); // edit, read, red, green
    this.looks = new InstancedBufferAttribute(new Float32Array(Math.max(1, n) * 3), 3); // lit, height, seed
    const mat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.75 });
    mat.onBeforeCompile = (shader) => {
      placed(shader);
      shader.uniforms.uNight = this.night;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          attribute vec4 aSignal; attribute vec3 aLook;
          varying vec4 vSignal; varying vec3 vSpot; flat varying vec3 vLook; varying vec3 vSide;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vSignal = aSignal; vLook = aLook; vSide = normal; vSpot = position;`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform float uNight;
          varying vec4 vSignal; varying vec3 vSpot; flat varying vec3 vLook; varying vec3 vSide;
          float hash(float p) { return fract(sin(p * 41.3) * 43758.5453); }
          float pane, lampOn, inside;`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          // Faces that look into the room, against windows on the outer walls.
          bool outer = (abs(vSide.x) > 0.7 && vSide.x * vSpot.x > 0.0 && abs(vSpot.x) > ${(W / 2 - 0.02).toFixed(2)}) || (vSide.z < -0.7 && vSpot.z < ${(-D / 2 + 0.05).toFixed(2)});
          inside = outer ? 0.0 : 1.0;
          float along = (abs(vSide.x) > 0.5 ? vSpot.z + ${(D / 2).toFixed(2)} : vSpot.x + ${(W / 2).toFixed(2)}) / 0.63;
          float cell = fract(along); float tall = vSpot.y;
          pane = outer ? smoothstep(0.13, 0.16, cell) * (1.0 - smoothstep(0.84, 0.87, cell)) * smoothstep(0.26, 0.28, tall) * (1.0 - smoothstep(0.8, 0.82, tall)) : 0.0;
          float cross_ = pane * (1.0 - smoothstep(0.02, 0.035, abs(cell - 0.5)));
          pane *= 1.0 - smoothstep(0.018, 0.0, abs(cell - 0.5));
          lampOn = step(hash(floor(along) + floor(vLook.z * 97.0) + floor(vSide.x + 0.5) * 7.0), vLook.x * 0.95);
          diffuseColor.rgb *= 0.95 + 0.09 * soft3(vPlace * 2.1);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.10, 0.16, 0.24), pane * 0.9);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.62, 0.07), vSignal.x * 0.4);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.36, 1.0), vSignal.y * 0.28);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.07, 0.04), vSignal.z * 0.8);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.86, 0.38), vSignal.w * 0.7);`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.08, pane);')
        .replace('#include <emissivemap_fragment>', `
          vec3 amber = vec3(1.0, 0.55, 0.07), red = vec3(1.0, 0.06, 0.03), green = vec3(0.12, 0.9, 0.34), blue = vec3(0.16, 0.36, 1.0);
          float warm = inside * smoothstep(0.1, 0.6, vLook.x) * uNight;
          totalEmissiveRadiance += (vec3(1.0, 0.6, 0.25) * pane * lampOn * (0.04 + 1.25 * uNight) + vec3(1.0, 0.68, 0.36) * diffuseColor.rgb * warm * 1.15) * (1.0 - vSignal.z);
          totalEmissiveRadiance += (amber * vSignal.x * 0.3 + blue * vSignal.y * 0.22 + red * vSignal.z * 0.55 + green * vSignal.w * 0.4) * (0.5 + 0.7 * uNight);`);
    };
    const part = (list: Block[], stretch: boolean, tinted: boolean, bevel = 0.02, pick?: (floor: number) => boolean) => {
      const g = blocks(list, bevel);
      g.setAttribute('aSignal', this.signals);
      g.setAttribute('aLook', this.looks);
      const mesh = this.instanced(g, n, mat);
      mesh.setColorAt(0, new Color());
      return { mesh, stretch, tinted, pick };
    };
    const desk = (x: number, mug: string): Block[] => [
      [x, 0.43, 0.86, 1, 0.06, 0.4, WOOD], [x - 0.44, 0.2, 0.86, 0.06, 0.4, 0.34, STEEL], [x + 0.44, 0.2, 0.86, 0.06, 0.4, 0.34, STEEL],
      [x, 0.47, 0.8, 0.4, 0.025, 0.24, '#c3cad0'], [x, 0.59, 0.94, 0.4, 0.25, 0.025, '#c3cad0'], [x, 0.6, 0.955, 0.08, 0.08, 0.01, '#ffffff'],
      [x + 0.36, 0.51, 0.84, 0.1, 0.11, 0.1, mug], [x - 0.36, 0.475, 0.84, 0.16, 0.035, 0.22, '#ffffff', 0.2],
    ];
    const books = ['#c93a29', '#2546c7', '#f2b632', '#2f8f7f', '#e8e4d8', '#7b5ea7', '#e8773f'];
    const shelf = (x: number): Block[] => [
      [x, 0.55, -1.17, 0.66, 1.1, 0.2, '#e9e4d8'], ...[0.2, 0.5, 0.8].flatMap((y, row): Block[] => [[x, y + 0.02, -1.085, 0.58, 0.24, 0.05, '#6b5a48'], ...books.slice(0, 6).map((c, i): Block => [x - 0.23 + i * 0.085, y + ((i + row) % 3) * 0.012, -1.06, 0.06, 0.18 + ((i * 3 + row) % 3) * 0.02, 0.07, books[(i + row * 2) % 7]!])]),
    ];
    const plant: Block[] = [[1.55, 0.14, -1.1, 0.26, 0.28, 0.26, '#f4f4f0'], [1.55, 0.44, -1.1, 0.26, 0.36, 0.26, '#5c9c62', 0.4], [1.6, 0.66, -1.12, 0.18, 0.24, 0.18, '#7db873', 0.1]];
    const frame = (x: number, y: number, w: number, h: number, c: string): Block[] => [[x, y, -1.235, w, h, 0.03, STEEL], [x, y, -1.222, w - 0.07, h - 0.07, 0.02, c]];
    // Three kinds of rooms, so no two storeys next to each other look alike.
    const kits: Block[][] = [
      [...shelf(-1.5), ...frame(0.15, 1.02, 0.95, 0.6, '#f7f8f6'), [-0.05, 1.05, -1.208, 0.3, 0.04, 0.01, '#2546c7'], [0, 0.95, -1.208, 0.42, 0.04, 0.01, '#c93a29'], [0.35, 1.1, -1.208, 0.16, 0.16, 0.01, '#f2b632'], ...plant],
      [...frame(-1.35, 1.05, 0.5, 0.62, '#f2b632'), ...frame(-0.72, 1.12, 0.4, 0.42, '#6f93ff'), [-1.5, 0.22, -1.12, 0.52, 0.44, 0.3, '#8d99a6'], [-1.5, 0.35, -0.965, 0.14, 0.03, 0.02, STEEL], [-1.5, 0.16, -0.965, 0.14, 0.03, 0.02, STEEL], ...shelf(0.62), ...plant],
      [[-1.5, 0.35, -1.12, 0.3, 0.7, 0.28, '#e8ecec'], [-1.5, 0.86, -1.12, 0.24, 0.32, 0.24, '#8cc4e8'], ...frame(-0.1, 1.05, 1.5, 0.66, '#cbd8df'), [-0.5, 1.08, -1.208, 0.24, 0.3, 0.01, '#3d6fd6'], [-0.15, 1.02, -1.208, 0.24, 0.18, 0.01, '#46a096'], [0.2, 1.1, -1.208, 0.24, 0.34, 0.01, '#e7b75a'], ...plant],
    ];
    const kitOf = (floor: number) => { const r = this.campus.rooms[floor]!; return (r.level + r.house * 2) % 3; };
    const rug: Block = [-0.5, 0.012, 0.15, 2.3, 0.02, 1.2, '#8f9fb3'];
    return [
      part([[0, 0, 0, W + 0.1, SLAB, D + 0.1, '#ffffff']], false, true),
      part([[0, 0.5, -D / 2 + T / 2, W, 1, T, '#ffffff'], [-W / 2 + T / 2, 0.5, 0, T, 1, D, '#ffffff'], [W / 2 - T / 2, 0.5, -0.55, T, 1, D - 1.1, '#ffffff'], [W / 2 - T / 2, 0.5, D / 2 - T / 2, T, 1, T, '#ffffff']], true, true, 0.012),
      part([[0, 0.955, D / 2 - 0.03, W, 0.09, 0.06, '#ffffff'], [-0.52, 0.965, 0.2, 1.7, 0.03, 0.12, '#fff6e4']], true, false, 0.008),
      part([rug, ...desk(DESK_X[0], '#c93a29'), ...desk(DESK_X[1], '#2546c7')], false, false, 0.014),
      ...kits.map((kit, k) => part(kit, false, false, 0.012, (floor) => kitOf(floor) === k)),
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

  /** People on the street step aside for each other instead of walking through one another. */
  private makeWay() {
    const list = [...this.cast.values()];
    for (let i = 0; i < list.length; i++) for (let k = i + 1; k < list.length; k++) {
      const [a, b] = [list[i]!, list[k]!];
      if (!a.walking || !b.walking || a.y > 0.02 || b.y > 0.02) continue;
      const dx = b.x - a.x; const dz = b.z - a.z; const far = Math.hypot(dx, dz);
      if (far > 0.95) continue;
      const push = (0.95 - far) * 0.3; const [ux, uz] = far > 0.05 ? [dx / far, dz / far] : [1, 0];
      a.x -= ux * push; a.z -= uz * push; b.x += ux * push; b.z += uz * push;
    }
  }

  /** The figure under the pointer, if any. */
  find(x: number, y: number, camera: PerspectiveCamera): number {
    const ray = new Raycaster(); ray.setFromCamera(new Vector2(x, y), camera);
    let best = -1; let near = Infinity;
    this.figures.forEach((f, seat) => { if (!f.group.visible) return; const hit = ray.intersectObject(f.body, true)[0]; if (hit && hit.distance < near) { near = hit.distance; best = seat; } });
    return best;
  }

  greet(seat: number, now: number) { this.hello = { seat, until: now + 1.3 }; }
  greeting(now: number) { return this.hello.seat >= 0 && now < this.hello.until; }

  update(t: number, cameraDistance: number, now = 0) {
    clockUniform.value = t;
    this.sky.update(t / this.film.length, cameraDistance);
    const { night } = this.sky;
    this.night.value = night;
    this.lamps.color.set('#aab4bd').lerp(new Color('#ffc06a').multiplyScalar(5), night);
    this.bulbs.color.set('#f3ead6').lerp(new Color('#ffb04f').multiplyScalar(5), night);
    this.pools.opacity = night * 0.5;
    this.wall.material.color.setScalar(1.05 + night * 0.25);
    this.light.intensity = night * 34;
    for (const f of this.faces) f.emissiveIntensity = 0.06 + night * 0.62;
    this.report(t);

    const { houses, rooms } = this.campus;
    const { base, top } = this.levels(t);
    const m = new Matrix4();
    const spot = new Vector3(); const size = new Vector3(); const still = new Quaternion();
    const tint = new Color(); const red: number[] = [];
    this.film.files.forEach((_, i) => {
      const s = this.state.floor(i, t);
      const h = houses[rooms[i]!.house]!;
      const there = s.height > 0.02 ? 1 : 0.0001;
      const y = base[i]!;
      red[i] = s.red;
      // Broken floors flicker before the lights go out for good.
      const flicker = s.red > 0.05 ? 0.75 + 0.25 * Math.sin(t * 23 + i) * Math.sin(t * 7.3 + i * 2) : 1;
      this.signals.setXYZW(i, s.edit, s.read, s.red * flicker, s.green);
      this.looks.setXYZ(i, s.lit, s.height, (i * 0.618) % 1);
      tint.copy(this.concrete).lerp(this.paint[i]!, s.worked * 0.85);
      for (const { mesh, stretch, tinted, pick } of this.floors) {
        const clear = Math.max(0.0001, s.height - SLAB);
        const lift = stretch ? y : tinted ? y - SLAB / 2 : y;
        const show = pick && !pick(i) ? 0.0001 : there;
        mesh.setMatrixAt(i, m.compose(spot.set(h.x, lift, h.z), still, size.set(show, (stretch ? clear : Math.min(1, clear)) * show, show)));
        mesh.setColorAt(i, tinted ? tint : WHITE);
      }
    });
    for (const { mesh } of this.floors) { mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor!.needsUpdate = true; }
    this.signals.needsUpdate = this.looks.needsUpdate = true;

    const spin = new Quaternion(); const up = new Vector3(0, 1, 0);
    const fanX = [0.8, 1.25, 0.9];
    houses.forEach((h, i) => {
      const y = top[i]!;
      const there = y > KERB + 0.05 ? 1 : 0.0001;
      size.set(there, there, there);
      for (const { mesh, kind } of this.roofs) { const s = i % 3 === kind ? there : 0.0001; mesh.setMatrixAt(i, m.compose(spot.set(h.x, y, h.z), still, size.set(s, s, s))); }
      this.fans.setMatrixAt(i, m.compose(spot.set(h.x + fanX[i % 3]!, y + 0.43, h.z - 0.55), spin.setFromAxisAngle(up, t * 5 + i), size.set(there, there, there)));
      const shaft = size.set(there, Math.max(0.0001, y - KERB + 0.1), there);
      this.lifts.setMatrixAt(i, m.compose(spot.set(h.x + LIFT_X, KERB, h.z + LIFT_Z), still, shaft));
      this.panes.setMatrixAt(i, m);
      this.caps.setMatrixAt(i, m.compose(spot.setY(y + 0.1), still, size.set(there, there, there)));
    });
    for (const mesh of [this.caps, this.fans, this.lifts, this.panes, ...this.roofs.map((r) => r.mesh)]) mesh.instanceMatrix.needsUpdate = true;
    for (const { mesh, house } of this.signs) { const h = houses[house]!; mesh.position.set(h.x, top[house]! + 0.82, h.z + DEPTH / 2 - 0.02); }

    const joy = this.joy(t);
    this.cast.clear();
    const taken = new Set<number>();
    for (const p of this.crew.people) {
      if (!this.figures[p.seat] || taken.has(p.seat)) continue;
      const pose = this.crew.pose(p, t);
      if (pose) { taken.add(p.seat); this.cast.set(p, pose); }
    }
    this.makeWay();
    for (const f of this.figures) f.group.visible = false;
    for (const [p, pose] of this.cast) {
      const figure = this.figures[p.seat]!;
      const task = p.who >= 0 && this.film.workers[p.who]!.kind === 'task';
      figure.dress(p.who < 0 ? MAIN : task ? MACHINE : SKINS[(p.who + 1) % SKINS.length]!, p.who < 0 ? '#ffffff' : task ? '#ea7f4c' : '#f2b632');
      const hello = this.hello.seat === p.seat && now < this.hello.until ? Math.min(1, (this.hello.until - now) * 4) : 0;
      figure.show(pose, hello ? t + now : t, p.seat * 1.7, joy, hello, p.who < 0 ? 1.15 : 1);
    }
    for (const crane of this.cranes) crane.update(t, night);
    this.traffic.update(t, night);
    this.birds.update(t, night);
    this.post.update(t);
    this.bits.update(t, night, (f) => red[f]!);
  }
}
