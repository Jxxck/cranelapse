import type { Lot, Plate } from './types.ts';

/** Distance between two buildings on the same block. */
const PITCH = 1.42;
const STREET = 0.95;
const PAD = 0.6;
/** Free strip at the front of a plate, for the folder name. */
const SIGN = 0.75;

export interface CityFile { path: string; lines: number; touched: boolean }

interface Folder { name: string; files: number[]; folders: Map<string, Folder>; touched: boolean }
interface Box { w: number; d: number; place(x: number, z: number): void }

/**
 * Lays the repo out as a city: every folder is a plate, every file a lot on it.
 * Nested folders sit on their parent's plate. The result only depends on the
 * file list, so the same session always gives the same city.
 */
export function layoutCity(files: CityFile[]): { plates: Plate[]; lots: Lot[] } {
  const root: Folder = { name: '', files: [], folders: new Map(), touched: false };
  files.forEach((file, i) => {
    const parts = file.path.split('/');
    let at = root;
    if (file.touched) at.touched = true;
    for (const part of parts.slice(0, -1)) {
      let next = at.folders.get(part);
      if (!next) at.folders.set(part, (next = { name: part, files: [], folders: new Map(), touched: false }));
      at = next;
      if (file.touched) at.touched = true;
    }
    at.files.push(i);
  });

  const plates: Plate[] = [];
  const lots: Lot[] = files.map((f) => ({ x: 0, z: 0, lines: f.lines, name: f.touched ? f.path : null, plate: 0 }));

  const block = (ids: number[], plate: number): Box => {
    ids.sort((a, b) => (files[a]!.path < files[b]!.path ? -1 : 1));
    const cols = Math.ceil(Math.sqrt(ids.length * 1.2));
    const rows = Math.ceil(ids.length / cols);
    return {
      w: cols * PITCH, d: rows * PITCH,
      place: (x, z) => ids.forEach((id, i) => {
        const lot = lots[id]!;
        lot.x = x + ((i % cols) + 0.5) * PITCH;
        lot.z = z + (Math.floor(i / cols) + 0.5) * PITCH;
        lot.plate = plate;
      }),
    };
  };

  const build = (folder: Folder, depth: number): Box => {
    let name = folder.name;
    // `src/main/java` with nothing beside it is one address, not three nested plates.
    while (depth > 0 && !folder.files.length && folder.folders.size === 1) {
      folder = [...folder.folders.values()][0]!;
      name += '/' + folder.name;
    }
    const index = plates.push({ x: 0, z: 0, w: 0, d: 0, depth, name: folder.touched && depth > 0 ? name : null }) - 1;
    const boxes = [...folder.folders.values()].sort((a, b) => (a.name < b.name ? -1 : 1)).map((f) => build(f, depth + 1));
    if (folder.files.length) boxes.push(block(folder.files, index));
    const packed = pack(boxes);
    const sign = depth > 0 ? SIGN : 0;
    const w = packed.w + PAD * 2;
    const d = packed.d + PAD * 2 + sign;
    return {
      w, d,
      place(x, z) {
        Object.assign(plates[index]!, { x, z, w, d });
        packed.place(x + PAD, z + PAD);
      },
    };
  };

  const city = build(root, 0);
  city.place(-city.w / 2, -city.d / 2);
  const round = (n: number) => Math.round(n * 1000) / 1000;
  for (const p of plates) { p.x = round(p.x); p.z = round(p.z); p.w = round(p.w); p.d = round(p.d); }
  for (const l of lots) { l.x = round(l.x); l.z = round(l.z); }
  return { plates, lots };
}

/** Shelf packing, deepest boxes first. Tries several row widths and keeps the most compact, squarest result. */
function pack(boxes: Box[]): Box {
  const order = [...boxes].sort((a, b) => b.d - a.d || b.w - a.w);
  const side = Math.sqrt(order.reduce((s, b) => s + (b.w + STREET) * (b.d + STREET), 0));
  const widest = Math.max(...order.map((b) => b.w));
  let best = shelves(order, Math.max(widest, side));
  const cost = (r: Shelves) => r.w * r.d * Math.max(r.w / r.d, r.d / r.w) ** 0.5;
  for (let f = 0.7; f <= 2; f += 0.05) {
    const next = shelves(order, Math.max(widest, side * f));
    if (cost(next) < cost(best)) best = next;
  }
  return { w: best.w, d: best.d, place: (x, z) => best.spots.forEach((s) => s.box.place(x + s.x, z + s.z)) };
}

interface Shelves { w: number; d: number; spots: { box: Box; x: number; z: number }[] }

function shelves(order: Box[], limit: number): Shelves {
  const spots: Shelves['spots'] = [];
  let x = 0; let z = 0; let rowDepth = 0; let width = 0;
  for (const box of order) {
    if (x > 0 && x + box.w > limit) { x = 0; z += rowDepth + STREET; rowDepth = 0; }
    spots.push({ box, x, z });
    x += box.w + STREET;
    rowDepth = Math.max(rowDepth, box.d);
    width = Math.max(width, x - STREET);
  }
  return { w: width, d: z + rowDepth, spots };
}
