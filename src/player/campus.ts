import type { Film } from '../film/types.ts';

/**
 * The town plan. The whole session is one company: the main chat sits in the
 * headquarters at the front, every folder is an office building behind it and
 * every file is a floor. All streets run on one grid, so routes stay simple.
 */

export const WIDTH = 3.2;
export const DEPTH = 2.7;
export const PITCH_X = 5.6;
export const PITCH_Z = 6;
/** Height of the kerb under everything. */
export const KERB = 0.12;
const MOST_FLOORS = 7;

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

export const avenue = (x: number) => x + PITCH_X / 2;
/** The street in front of a row. The front row uses the one behind it. */
export const streetOf = (z: number) => (z > -1 ? -PITCH_Z + DEPTH / 2 + 1.05 : z + DEPTH / 2 + 1.05);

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
  const halfX = Math.max(8.8, (columns * PITCH_X) / 2 + 0.6);
  const front = 3;
  const back = -(rows * PITCH_Z) - DEPTH / 2 - 0.8;

  // The rest of the repo fills the ground behind and beside the company.
  const town: Campus['town'] = [];
  const step = 3;
  for (let ring = 1; town.length < film.rest.length && ring < 30; ring++) {
    const x1 = Math.ceil(halfX / step) * step + ring * step;
    const z1 = back - ring * step;
    const spots: [number, number][] = [];
    for (let x = -x1; x <= x1; x += step) spots.push([x, z1]);
    for (let z = z1 + step; z < front - 6; z += step) spots.push([-x1, z], [x1, z]);
    for (const [x, z] of spots.sort((a, b) => Math.abs(a[0]) - Math.abs(b[0]))) {
      const lines = film.rest[town.length];
      if (lines === undefined) break;
      town.push({ x, z, lines });
    }
  }
  return { houses, rooms, town, halfX, front, back };
}
