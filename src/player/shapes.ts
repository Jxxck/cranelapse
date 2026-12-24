import { BufferAttribute, BufferGeometry, Color } from 'three';

/** x, y, z of the centre, then width, height, depth, then colour, then a turn around the vertical axis. */
export type Block = [x: number, y: number, z: number, w: number, h: number, d: number, color: string, turn?: number];

const AXES = [[0, 1, 2], [1, 2, 0], [2, 0, 1]] as const;

/**
 * Boxes merged into one geometry with vertex colours. Everything in the city is made of these.
 * Every edge is bevelled, and the bevel blends the normals of its two faces, so
 * edges catch the light like moulded parts without costing extra vertices.
 */
export function blocks(list: Block[], bevel = 0.028): BufferGeometry {
  const position: number[] = []; const normal: number[] = []; const color: number[] = []; const index: number[] = [];
  const c = new Color();
  for (const [x, y, z, w, h, d, hex, turn = 0] of list) {
    const half = [w / 2, h / 2, d / 2];
    const cut = Math.min(bevel, w * 0.3, h * 0.3, d * 0.3);
    const offset = position.length / 3;
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    c.set(hex);
    // One vertex per face and corner: `at(axis, bits)` finds it again for the bevels.
    const at = (axis: number, bits: number) => offset + axis * 8 + bits;
    const corners: number[][] = [];
    for (let axis = 0; axis < 3; axis++) for (let bits = 0; bits < 8; bits++) {
      const p = [0, 1, 2].map((a) => (bits & (1 << a) ? 1 : -1) * (half[a]! - (a === axis ? 0 : cut)));
      const n = [0, 1, 2].map((a) => (a === axis ? (bits & (1 << a) ? 1 : -1) : 0));
      corners.push(p);
      position.push(x + p[0]! * cos + p[2]! * sin, y + p[1]!, z - p[0]! * sin + p[2]! * cos);
      normal.push(n[0]! * cos + n[2]! * sin, n[1]!, -n[0]! * sin + n[2]! * cos);
      color.push(c.r, c.g, c.b);
    }
    // The box is convex, so a triangle faces the right way when it points away from the centre.
    const triangle = (i: number, j: number, k: number) => {
      const [p, q, r] = [corners[i - offset]!, corners[j - offset]!, corners[k - offset]!];
      const u = [q[0]! - p[0]!, q[1]! - p[1]!, q[2]! - p[2]!]; const v = [r[0]! - p[0]!, r[1]! - p[1]!, r[2]! - p[2]!];
      const out = (u[1]! * v[2]! - u[2]! * v[1]!) * (p[0]! + q[0]! + r[0]!) + (u[2]! * v[0]! - u[0]! * v[2]!) * (p[1]! + q[1]! + r[1]!) + (u[0]! * v[1]! - u[1]! * v[0]!) * (p[2]! + q[2]! + r[2]!);
      if (out >= 0) index.push(i, j, k); else index.push(i, k, j);
    };
    const quad = (i: number, j: number, k: number, l: number) => { triangle(i, j, k); triangle(i, k, l); };
    for (const [a, b, e] of AXES) {
      const [A, B, E] = [1 << a, 1 << b, 1 << e];
      for (const s of [0, A]) quad(at(a, s), at(a, s | B), at(a, s | B | E), at(a, s | E));
      for (const s of [0, A]) for (const r of [0, B]) quad(at(a, s | r), at(a, s | r | E), at(b, s | r | E), at(b, s | r));
    }
    for (let bits = 0; bits < 8; bits++) triangle(at(0, bits), at(1, bits), at(2, bits));
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(color), 3));
  g.setIndex(index);
  return g;
}

/** Repeatable random numbers, so the same film always looks the same. */
export function dice(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let r = Math.imul(s ^ (s >>> 15), 1 | s); r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r; return ((r ^ (r >>> 14)) >>> 0) / 4294967296; };
}
