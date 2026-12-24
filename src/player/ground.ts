import {
  CanvasTexture, Color, InstancedMesh, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, MeshStandardMaterial, PlaneGeometry, Quaternion,
  CircleGeometry, Scene, SRGBColorSpace, Vector3, type WebGLRenderer,
} from 'three';
import { avenue, bays, DEPTH, HQ, lampsOf, ROAD, SIDE, streetOf, treesOf, type Campus } from './campus.ts';
import { leafy, matter, placed } from './materials.ts';
import { blocks, dice, type Block } from './shapes.ts';

/** Draws streets, markings, lawns and all the small wear of a used place onto one texture. */
function paint(campus: Campus, width: number, depth: number, midZ: number): HTMLCanvasElement {
  const { halfX, front, back, houses } = campus;
  const canvas = document.createElement('canvas');
  const scale = Math.min(84, 2048 / Math.max(width, depth));
  canvas.width = Math.round(width * scale); canvas.height = Math.round(depth * scale);
  const g = canvas.getContext('2d')!;
  g.scale(scale, scale); g.translate(width / 2, depth / 2 - midZ);
  const random = dice(7);
  const rect = (x: number, z: number, w: number, d: number, color: string) => { g.fillStyle = color; g.fillRect(x - w / 2, z - d / 2, w, d); };
  const midCampus = (front + back) / 2; const long = front - back;

  // Road around the company, with a kerb on both sides.
  rect(0, midZ, width, depth, '#8a9298');
  rect(0, midCampus, halfX * 2 + ROAD * 4 - 0.5, long + ROAD * 4 - 0.5, '#5e666f');
  rect(0, midCampus, halfX * 2 + 0.7, long + 0.7, '#c9cdca');
  rect(0, midCampus, halfX * 2 + 0.44, long + 0.44, '#7f8890');

  const rows = [...new Set(houses.map((h) => h.z))];
  const columns = [...new Set(houses.map((h) => h.x))];
  const dash = (x0: number, z0: number, x1: number, z1: number, on: number, off: number, wide: number, color: string) => {
    g.strokeStyle = color; g.lineWidth = wide; g.setLineDash([on, off]); g.beginPath(); g.moveTo(x0, z0); g.lineTo(x1, z1); g.stroke(); g.setLineDash([]);
  };
  // Centre lines of the company streets and of the road around it.
  for (const z of rows) dash(-halfX + 0.4, streetOf(z), halfX - 0.4, streetOf(z), 0.42, 0.5, 0.055, 'rgba(255,255,255,.55)');
  g.strokeStyle = 'rgba(255,255,255,.8)'; g.lineWidth = 0.08; g.setLineDash([0.8, 0.8]);
  g.strokeRect(-halfX - ROAD, back - ROAD, halfX * 2 + ROAD * 2, long + ROAD * 2); g.setLineDash([]);

  // Zebra crossings: in front of every lift, and from the headquarters to the first street.
  const zebra = (x: number, z: number, along: number) => { for (let i = -2; i <= 2; i++) rect(x, z + i * 0.23, along, 0.12, 'rgba(255,255,255,.86)'); };
  for (const h of houses) zebra(h.x + 2.4, h.z + 2.6, 0.62);
  for (const x of [-HQ.gate, HQ.gate]) zebra(x, streetOf(0), 0.62);
  for (const x of columns) for (const z of rows) if (avenue(x) < halfX - 0.4) dash(avenue(x), z - 1.6, avenue(x), z + 1.6, 0.42, 0.5, 0.055, 'rgba(255,255,255,.4)');

  g.strokeStyle = 'rgba(255,255,255,.75)'; g.lineWidth = 0.06;
  for (const b of bays(campus)) g.strokeRect(b.x - 0.6, b.z - 1.05, 1.2, 2.1);

  // Tyre marks, repairs, drains and stains.
  for (let i = 0; i < 90; i++) {
    const x = (random() - 0.5) * width; const z = midZ + (random() - 0.5) * depth;
    g.fillStyle = `rgba(${random() < 0.6 ? '25,30,38' : '235,238,240'},${0.03 + random() * 0.05})`;
    g.beginPath(); g.ellipse(x, z, 0.2 + random() * 0.9, 0.1 + random() * 0.4, random() * 3, 0, 7); g.fill();
  }
  for (const z of rows) for (let k = 0; k < 3; k++) {
    const x = (random() * 2 - 1) * (halfX - 1);
    g.fillStyle = '#69727b'; g.beginPath(); g.arc(x, streetOf(z) + 0.5, 0.16, 0, 7); g.fill();
    g.strokeStyle = '#59616a'; g.lineWidth = 0.03; g.stroke();
  }
  const grain = g.getImageData(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < grain.data.length; i += 4) { const n = (random() - 0.5) * 13; grain.data[i]! += n; grain.data[i + 1]! += n; grain.data[i + 2]! += n; }
  g.putImageData(grain, 0, 0);
  return canvas;
}

/** A tree of stacked leaf blocks. `kind` 0 is round, 1 is a conifer. */
function tree(kind: number): Block[] {
  const out: Block[] = [[0, 0.34, 0, 0.13, 0.7, 0.13, '#7a5a43']];
  if (kind) {
    [[0.78, 0.6], [1.12, 0.48], [1.42, 0.34], [1.68, 0.18]].forEach(([y, w], i) => out.push([0, y!, 0, w!, 0.36, w!, i % 2 ? '#3f7d62' : '#4a8b6c', i * 0.5]));
    return out;
  }
  const leaf = ['#5c9c62', '#6bab6b', '#4f8f5c', '#7db873'];
  out.push([0, 1.02, 0, 0.66, 0.6, 0.66, leaf[0]!, 0.3], [0.24, 0.9, 0.16, 0.4, 0.38, 0.4, leaf[1]!, 0.9], [-0.25, 1.0, 0.13, 0.4, 0.42, 0.38, leaf[2]!, 0.2],
    [-0.08, 1.38, -0.03, 0.44, 0.34, 0.44, leaf[3]!, 0.7], [0.13, 1.2, -0.22, 0.42, 0.42, 0.4, leaf[1]!, 0.1]);
  return out;
}

/** Everything that lies or grows on the ground and stays the same through the whole film. */
export function layGround(scene: Scene, campus: Campus, renderer: WebGLRenderer, radius: number, accent: string) {
  const { halfX, front, back, houses, town } = campus;
  const midZ = (front + back) / 2;
  const random = dice(11);

  // Meadow to the horizon.
  const meadow = new MeshStandardMaterial({ color: '#8fae74', roughness: 1 });
  meadow.onBeforeCompile = (shader) => {
    placed(shader);
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      float patchy = soft3(vec3(vPlace.xz * 0.22, 1.0)) * 0.6 + soft3(vec3(vPlace.xz * 1.3, 4.0)) * 0.4;
      diffuseColor.rgb = mix(diffuseColor.rgb * 0.8, diffuseColor.rgb * vec3(1.12, 1.1, 0.95), patchy);
      float mown = step(0.5, fract((vPlace.x + vPlace.z) * 0.18)); diffuseColor.rgb *= 0.97 + 0.05 * mown;
      diffuseColor.rgb *= 0.94 + 0.12 * grain3(floor(vPlace * 14.0)) * (1.0 - smoothstep(0.02, 0.09, fwidth(vPlace.x)));`);
  };
  const field = new Mesh(new CircleGeometry(radius * 12, 64), meadow);
  field.rotation.x = -Math.PI / 2; field.position.set(0, -0.12, midZ); field.receiveShadow = true;
  scene.add(field);

  const width = halfX * 2 + ROAD * 4; const depth = front - back + ROAD * 4;
  const map = new CanvasTexture(paint(campus, width, depth, midZ));
  map.colorSpace = SRGBColorSpace; map.minFilter = LinearMipmapLinearFilter; map.magFilter = LinearFilter;
  map.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const plan = new Mesh(new PlaneGeometry(width, depth), new MeshStandardMaterial({ map, roughness: 0.92 }));
  plan.rotation.x = -Math.PI / 2; plan.position.set(0, 0, midZ); plan.receiveShadow = true;
  scene.add(plan);

  const list: Block[] = [[0, -0.07, midZ, width + 0.24, 0.13, depth + 0.24, '#c9cdca']];
  const pave = '#dcdcd4';
  for (const h of houses) {
    list.push([h.x + 0.32, 0.05, h.z - 0.2, 5.24, 0.14, DEPTH + 1.55, pave]);
    list.push([h.x + 0.95, 0.13, h.z - 1.98, 1.75, 0.06, 0.52, '#7fa869'], [h.x + 2.5, 0.13, h.z - 0.95, 0.66, 0.06, 0.66, '#7fa869']);
    // A bench and a bin next to the entrance.
    list.push([h.x - 0.55, 0.32, h.z + 1.66, 0.95, 0.06, 0.24, '#b98a5c'], [h.x - 0.92, 0.2, h.z + 1.66, 0.07, 0.2, 0.2, '#3a424f'], [h.x - 0.18, 0.2, h.z + 1.66, 0.07, 0.2, 0.2, '#3a424f'], [h.x + 0.32, 0.29, h.z + 1.68, 0.2, 0.34, 0.2, '#4a5362'], [h.x + 0.32, 0.47, h.z + 1.68, 0.23, 0.04, 0.23, accent]);
  }
  list.push([0, 0.05, 0.3, HQ.half * 2, 0.14, 5.4, '#ece6da']);
  for (const side of [-1, 1]) list.push([side * SIDE.x, 0.05, 0.3, SIDE.half * 2, 0.14, 5.4, side < 0 ? '#dde4ec' : '#d8dad6']);
  // Low hedge at the front, open in the middle, with a post at each end.
  for (const side of [-1, 1]) {
    const from = 3.7; const length = halfX - from - 0.1;
    list.push([side * (from + length / 2), 0.12, front - 0.12, length, 0.2, 0.36, '#c9cdca']);
    for (let x = from + 0.25; x < halfX - 0.2; x += 0.5) list.push([side * x, 0.36, front - 0.12, 0.5, 0.34 + random() * 0.08, 0.3, ['#5c9c62', '#66a566', '#548f5b'][Math.floor(random() * 3)]!, random() * 0.12]);
  }
  const base = new Mesh(blocks(list), matter({ paving: true }));
  base.castShadow = base.receiveShadow = true;
  scene.add(base);

  // Trees: along the avenues, and a loose park around the road.
  const planted = treesOf(campus).map((t) => ({ ...t, y: 0.14, kind: 0 }));
  const outside = Math.min(170, Math.round(radius * 9));
  for (let i = 0; i < outside * 3 && planted.length < outside + houses.length * 3; i++) {
    const a = random() * Math.PI * 2; const far = 1 + random() ** 1.6 * 1.9;
    const x = Math.cos(a) * (halfX + ROAD * 2 + 1.2) * far; const z = midZ + Math.sin(a) * ((front - back) / 2 + ROAD * 2 + 1.2) * far;
    const clear = Math.abs(x) > halfX + ROAD * 2 + 0.7 || z > front + ROAD * 2 + 0.7 || z < back - ROAD * 2 - 0.7;
    if (!clear || (z > front && Math.abs(x) < halfX * 0.9 && z < front + 9) || town.some((b) => Math.hypot(b.x - x, b.z - z) < 1.75)) continue;
    planted.push({ x, z, y: -0.12, size: 0.9 + random() * 0.9, kind: random() < 0.42 ? 1 : 0 });
  }
  const m = new Matrix4(); const up = new Vector3(0, 1, 0);
  for (const kind of [0, 1]) {
    const these = planted.filter((t) => t.kind === kind);
    if (!these.length) continue;
    const mesh = new InstancedMesh(blocks(tree(kind), 0.05), leafy(), these.length);
    these.forEach((t, i) => {
      mesh.setMatrixAt(i, m.compose(new Vector3(t.x, t.y, t.z), new Quaternion().setFromAxisAngle(up, i * 1.7), new Vector3(t.size, t.size * (0.92 + (i % 5) * 0.05), t.size)));
      mesh.setColorAt(i, new Color().setHSL(0.27 + (i % 7) * 0.012, 0.12, 0.86 + (i % 4) * 0.04));
    });
    mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false;
    scene.add(mesh);
  }

  const poles: Block[] = [];
  for (const l of lampsOf(campus)) poles.push([l.x, 0.9, l.z, 0.06, 1.7, 0.06, '#2f3742'], [l.x, 0.2, l.z, 0.13, 0.2, 0.13, '#2f3742'], [l.x + 0.17, 1.76, l.z, 0.42, 0.05, 0.07, '#2f3742'], [l.x + 0.32, 1.72, l.z, 0.24, 0.07, 0.16, '#2f3742']);
  if (poles.length) { const mesh = new Mesh(blocks(poles, 0.015), matter()); mesh.castShadow = true; scene.add(mesh); }
}
