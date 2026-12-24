import { Color, DirectionalLight, Fog, HemisphereLight, type Scene } from 'three';
import { clamp, mix, smooth } from './state.ts';

/** One film is one day on the site: it starts in the morning and ends at night. */
const DAY: [at: number, top: string, horizon: string, sun: string, sunPower: number, fill: number][] = [
  [0.00, '#8fb4d6', '#f6dfc4', '#ffd9ae', 2.6, 1.7],
  [0.16, '#86b3d6', '#dbe7ec', '#fff0dc', 2.9, 1.75],
  [0.50, '#79aed9', '#d6e6ee', '#fff6ea', 3.0, 1.8],
  [0.68, '#7597c6', '#f3d2a2', '#ffd08a', 2.9, 1.5],
  [0.80, '#434f93', '#eba588', '#ff9a5c', 2.1, 1.15],
  [0.89, '#1f2860', '#7d5686', '#ff8f6b', 0.2, 0.75],
  [1.00, '#0d1236', '#2c3566', '#ff8f6b', 0.0, 0.62],
];

export class Sky {
  readonly top = new Color();
  readonly horizon = new Color();
  /** 0 by day, 1 at night. */
  night = 0;
  private sun = new DirectionalLight(0xffffff, 3);
  private moon = new DirectionalLight('#9db4ff', 0);
  private fill = new HemisphereLight('#dfeaff', '#b9ae9c', 1);
  private fog = new Fog('#ffffff', 10, 100);
  private other = new Color();

  constructor(scene: Scene, private radius: number, center: { x: number; z: number }) {
    this.sun.target.position.set(center.x, 0, center.z);
    const s = this.sun;
    s.castShadow = true;
    s.shadow.mapSize.set(2048, 2048);
    const r = radius * 1.15 + 3;
    Object.assign(s.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: r * 8 });
    s.shadow.bias = -0.0004;
    s.shadow.normalBias = 0.04;
    this.moon.position.set(-0.6, 1, -0.4);
    scene.add(s, s.target, this.moon, this.fill);
    scene.fog = this.fog;
  }

  update(p: number, cameraDistance: number) {
    let i = 0;
    while (i < DAY.length - 2 && p > DAY[i + 1]![0]) i++;
    const a = DAY[i]!;
    const b = DAY[i + 1]!;
    const k = clamp((p - a[0]) / (b[0] - a[0]));
    this.top.set(a[1]).lerp(this.other.set(b[1]), k);
    this.horizon.set(a[2]).lerp(this.other.set(b[2]), k);
    this.sun.color.set(a[3]).lerp(this.other.set(b[3]), k);
    this.sun.intensity = mix(a[4], b[4], k);
    this.fill.intensity = mix(a[5], b[5], k);
    this.night = smooth((p - 0.72) / 0.18);
    this.moon.intensity = this.night * 0.8;
    this.fill.color.set('#e3ecff').lerp(this.other.set('#6f86d6'), this.night);
    this.fill.groundColor.set('#c4b8a4').lerp(this.other.set('#2b2f55'), this.night);

    const day = clamp(p / 0.9);
    const height = Math.max(0.1, Math.sin(day * Math.PI) * 0.95 + 0.12);
    const angle = mix(-1.9, 1.5, day);
    const d = this.radius * 4 + 8;
    this.sun.position.set(Math.sin(angle), height, Math.cos(angle) * 0.75).normalize().multiplyScalar(d).add(this.sun.target.position);
    this.fog.color.copy(this.horizon);
    this.fog.near = cameraDistance + this.radius * 1.2;
    this.fog.far = cameraDistance + this.radius * 9;
  }
}
