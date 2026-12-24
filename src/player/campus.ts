import type { Film } from '../film/types.ts';

/**
 * The town plan. The whole session is one company: the main chat sits in the
 * headquarters at the front, every folder is an office building behind it and
 * every file is a floor. All streets run on one grid, so routes stay simple.
 */

export const WIDTH = 3.8;
export const DEPTH = 2.7;
export const PITCH_X = 6.6;
export const PITCH_Z = 6;
/** Height of the kerb under everything. */
export const KERB = 0.12;
const MOST_FLOORS = 7;
/** Distance from the edge of the company's ground to the middle of the road around it. */
export const ROAD = 1.75;

export interface House { x: number; z: number; label: string; floors: number[] }
export interface Room { house: number; level: number }

export interface Campus {
  houses: House[];
  /** For each file: its building and floor. */
  rooms: Room[];
  /** Blocks of the town around the company. */
  town: { x: number; z: number; lines: number }[];
  halfX: number;
  front: number;
  back: number;
}

/** Floors get taller with the file, but slowly: people have to fit in and see over. */
export const floorHeight = (lines: number) => (lines <= 0 ? 0 : 1.72 + Math.min(0.9, Math.sqrt(lines) / 32));

/** Where things are inside and next to a building, seen from its centre. */
export const DESK_X = [-1.15, 0.1] as const;
export const SEAT_Z = 0.1;
/** The way behind the desks. */
export const AISLE_Z = -0.42;
export const HALL_X = 1.22;
export const LIFT_X = WIDTH / 2 + 0.5;
export const LIFT_Z = 0.8;

/** Headquarters in the middle of the front row, team room and machine yard beside it. */
export const HQ = { half: 3.4, wall: 1.9, wallZ: -1.95, gate: 2.36 } as const;
export const SIDE = { x: 6.6, half: 2.6, spots: [[-1.3, 0.75], [1.3, 0.75], [-1.3, -0.95], [1.3, -0.95]] } as const;

/** Clear lane beside every building, for the building at `x`. */
export const avenue = (x: number) => x + 3.8;
/** The street in front of a row. The front row uses the one behind it. */
export const streetOf = (z: number) => (z > -1 ? -PITCH_Z + 2.6 : z + 2.6);

export function planCampus(film: Film): Campus {
  const folders = new Map<string, number[]>();
  film.files.forEach((f, i) => {
    const folder = f.name.slice(0, Math.max(0, f.name.lastIndexOf('/')));
    folders.set(folder, [...(folders.get(folder) ?? []), i]);
  });
  const grown = film.files.map((f) => f.lines);
  for (const e of film.events) if (e.f !== undefined && e.to) grown[e.f] = Math.max(grown[e.f]!, e.to);

  const blocks: { label: string; floors: number[]; height: number }[] = [];
  for (const [folder, files] of folders) {
    // Files that already exist carry the ones built later.
    const order = [...files].sort((a, b) => Number(film.files[a]!.lines === 0) - Number(film.files[b]!.lines === 0) || a - b);
    const towers = Math.ceil(order.length / MOST_FLOORS);
    const per = Math.ceil(order.length / towers);
    for (let i = 0; i < towers; i++) {
      const floors = order.slice(i * per, (i + 1) * per);
      blocks.push({ label: folder.slice(folder.lastIndexOf('/') + 1), floors, height: floors.reduce((s, f) => s + floorHeight(grown[f]!), 0) });
    }
  }
  // Low buildings in front, so nothing hides behind a tower.
  blocks.sort((a, b) => a.height - b.height);
  const columns = Math.max(3, Math.min(blocks.length, Math.ceil(Math.sqrt(blocks.length * 1.9))));
  const rooms: Room[] = [];
  const houses = blocks.map(({ label, floors }, i): House => {
    const row = Math.floor(i / columns);
    const inRow = Math.min(columns, blocks.length - row * columns);
    floors.forEach((f, level) => { rooms[f] = { house: i, level }; });
    // Every row keeps to the same columns, so the avenues run straight through.
    return { x: ((i % columns) + Math.floor((columns - inRow) / 2) - (columns - 1) / 2) * PITCH_X, z: -(row + 1) * PITCH_Z, label, floors };
  });
  const rows = Math.ceil(blocks.length / columns);
  const halfX = Math.max(9.8, ((columns - 1) / 2) * PITCH_X + 4.9);
  const front = 3.4;
  const back = -(rows * PITCH_Z) - DEPTH / 2 - 0.8;

  // The rest of the repo fills the ground behind and beside the company.
  const town: Campus['town'] = [];
  const step = 3.4;
  for (let ring = 1; town.length < film.rest.length && ring < 30; ring++) {
    const x1 = halfX + ROAD * 2 + 0.6 + (ring - 0.5) * step;
    const z1 = back - ROAD * 2 - 0.6 - (ring - 0.5) * step;
    const spots: [number, number][] = [];
    for (let x = -x1; x <= x1; x += step) spots.push([x, z1]);
    for (let z = z1 + step; z < front - 7; z += step) spots.push([-x1, z], [x1, z]);
    for (const [x, z] of spots.sort((a, b) => Math.abs(a[0]) - Math.abs(b[0]))) {
      const lines = film.rest[town.length];
      if (lines === undefined) break;
      town.push({ x, z, lines });
    }
  }
  return { houses, rooms, town, halfX, front, back };
}

/** Something nobody can walk through: centre, half sizes, and the heights it covers. */
export interface Solid { x: number; z: number; hx: number; hz: number; low: number; high: number }

const solid = (x: number, z: number, hx: number, hz: number, high = 2, low = 0): Solid => ({ x, z, hx, hz, low, high });

export const treesOf = (campus: Campus) => campus.houses.flatMap((h, i) => [
  { x: h.x + 2.5, z: h.z - 0.95, size: 0.85 + ((i * 37) % 10) / 40 },
  // Behind the buildings, clear of the crane.
  { x: h.x + 0.4, z: h.z - 1.98, size: 0.62 + ((i * 53) % 10) / 60 }, { x: h.x + 1.45, z: h.z - 1.98, size: 0.7 + ((i * 29) % 10) / 60 },
]);
export const lampsOf = (campus: Campus) => campus.houses.map((h) => ({ x: h.x - 1.65, z: h.z + 1.62 }));
export const craneSpot = (h: House) => ({ x: h.x - 1.3, z: h.z - 1.95 });
/** Parking bays left and right of the front row, some of them taken. */
export function bays(campus: Campus): { x: number; z: number; taken: boolean }[] {
  const out: { x: number; z: number; taken: boolean }[] = [];
  const from = SIDE.x + SIDE.half + 0.75; const n = Math.floor((campus.halfX - 0.3 - from) / 1.2);
  if (n < 2) return out;
  for (const side of [-1, 1]) for (let i = 0; i < n; i++) out.push({ x: side * (from + 0.6 + i * 1.2), z: 1.55, taken: (i * 7 + (side > 0 ? 3 : 0)) % 5 < 3 });
  return out;
}
export const PLANTS = [[-3, 1.8], [3, 1.8], [-1.7, -1.6]] as const;

/** Furniture and walls of one floor, seen from the middle of the building. */
export const FLOOR_SOLIDS: Solid[] = [
  solid(0, -DEPTH / 2 + 0.05, WIDTH / 2, 0.05), solid(-WIDTH / 2 + 0.05, 0, 0.05, DEPTH / 2),
  solid(WIDTH / 2 - 0.05, -0.55, 0.05, 0.8), // the rest of this side is the way to the lift
  ...DESK_X.map((x) => solid(x, 0.86, 0.5, 0.2, 0.7)),
  solid(-1.5, -1.12, 0.28, 0.16), solid(1.55, -1.1, 0.16, 0.16),
];

/** Everything solid outside the buildings. */
export function solids(campus: Campus): Solid[] {
  return [
    solid(0, HQ.wallZ, HQ.wall, 0.08, 2.4), solid(-HQ.half + 0.1, 0.1, 0.07, 1.9), solid(HQ.half - 0.1, 0.1, 0.07, 1.9), solid(0, 0.42, 1.15, 0.33),
    ...PLANTS.map(([x, z]) => solid(x, z, 0.2, 0.2)),
    ...[-1, 1].flatMap((side) => SIDE.spots.map(([x, z]) => solid(side * SIDE.x + x, z + 0.68, 0.63, 0.23))),
    ...treesOf(campus).map((t) => solid(t.x, t.z, 0.3 * t.size, 0.3 * t.size, 3)),
    ...lampsOf(campus).map((l) => solid(l.x, l.z, 0.05, 0.05, 3)),
    ...campus.houses.map((h) => { const c = craneSpot(h); return solid(c.x, c.z, 0.2, 0.2, 40); }),
  ];
}
