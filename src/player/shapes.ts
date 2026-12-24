import { BoxGeometry, BufferAttribute, BufferGeometry, Color } from 'three';

/** x, y, z of the centre, then width, height, depth, then colour. */
export type Block = [number, number, number, number, number, number, string];

/** Boxes merged into one geometry with vertex colours. Everything small in the city is made of these. */
export function blocks(list: Block[]): BufferGeometry {
  const position: number[] = []; const normal: number[] = []; const color: number[] = []; const index: number[] = [];
  for (const [x, y, z, w, h, d, hex] of list) {
    const box = new BoxGeometry(w, h, d).translate(x, y, z);
    const offset = position.length / 3;
    position.push(...box.getAttribute('position').array);
    normal.push(...box.getAttribute('normal').array);
    const c = new Color(hex);
    for (let i = 0; i < 24; i++) color.push(c.r, c.g, c.b);
    for (const i of box.getIndex()!.array) index.push(i + offset);
    box.dispose();
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(color), 3));
  g.setIndex(index);
  return g;
}
