import {
  BackSide, Color, DirectionalLight, Fog, HemisphereLight, Mesh, PMREMGenerator, Scene, ShaderMaterial, SphereGeometry, Vector3, type WebGLRenderer,
} from 'three';
import { clockUniform } from './materials.ts';
import { clamp, mix, smooth } from './state.ts';

/** One film is one day in town: it starts in the morning and ends at night. */
const DAY: [at: number, top: string, horizon: string, sun: string, sunPower: number, fill: number][] = [
  [0.00, '#6f9fd0', '#f4d9b8', '#ffc98f', 3.6, 0.85],
  [0.16, '#5f9ad4', '#d4e4ec', '#fff0d8', 4.3, 0.95],
  [0.50, '#4f93d6', '#cfe2ee', '#fff5e6', 4.5, 1.0],
  [0.68, '#5b86c4', '#f3cc98', '#ffc680', 4.3, 0.85],
  [0.80, '#3a4590', '#ee9a78', '#ff8a4a', 3.0, 0.62],
  [0.89, '#161e52', '#6d4a7c', '#ff7a55', 0.3, 0.5],
  [1.00, '#070b26', '#1d2650', '#ff8f6b', 0.0, 0.42],
];

const DOME = `
  varying vec3 vWay; uniform vec3 uTop, uHorizon, uSunWay, uSunColor; uniform float uNight, uClock;
  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y); }
  float clouds(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * noise(p); p = p * 2.1 + 7.0; a *= 0.5; } return s; }
  void main() {
    vec3 w = normalize(vWay); float up = max(w.y, 0.0);
    vec3 c = mix(uHorizon, uTop, pow(smoothstep(0.0, 0.75, up), 0.7));
    float sun = max(dot(w, uSunWay), 0.0);
    c += uSunColor * (pow(sun, 24.0) * 0.18 + pow(sun, 900.0) * 6.0) * (1.0 - uNight);
    vec2 p = w.xz / (w.y + 0.16);
    float cover = smoothstep(0.48, 0.78, clouds(p * 1.4 + uClock * 0.012)) * smoothstep(0.02, 0.2, up);
    c = mix(c, mix(vec3(1.0), uHorizon * 1.1, 0.35) * mix(1.05, 0.14, uNight), cover * 0.75);
    vec2 cell = floor(p * 38.0); float star = step(0.985, hash(cell)) * smoothstep(0.35, 0.0, length(fract(p * 38.0) - 0.5));
    c += star * (1.0 - cover) * smoothstep(0.6, 1.0, uNight) * (0.7 + 0.3 * sin(uClock * 3.0 + hash(cell + 3.0) * 40.0)) * 0.9;
    gl_FragColor = vec4(c, 1.0);
  }`;

export class Sky {
  readonly top = new Color();
  readonly horizon = new Color();
  /** 0 by day, 1 at night. */
  night = 0;
  private sun = new DirectionalLight(0xffffff, 3);
  private moon = new DirectionalLight('#a9b9f2', 0);
  private fill = new HemisphereLight('#dfeaff', '#b9ae9c', 1);
  private fog = new Fog('#ffffff', 10, 100);
  private other = new Color();
  private dome: ShaderMaterial;

  constructor(private scene: Scene, renderer: WebGLRenderer, private radius: number, center: { x: number; z: number }) {
    this.sun.target.position.set(center.x, 0, center.z);
    const s = this.sun;
    s.castShadow = true;
    s.shadow.mapSize.set(2048, 2048);
    const r = radius * 1.15 + 3;
    Object.assign(s.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: r * 8 });
    s.shadow.bias = -0.0004;
    s.shadow.normalBias = 0.045;
    s.shadow.radius = 2.2;
    this.moon.position.set(-0.6, 1, 0.5);
    scene.add(s, s.target, this.moon, this.fill);
    scene.fog = this.fog;

    this.dome = new ShaderMaterial({
      side: BackSide, depthWrite: false, fog: false, toneMapped: false, fragmentShader: DOME,
      vertexShader: 'varying vec3 vWay; void main() { vWay = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      uniforms: { uTop: { value: this.top }, uHorizon: { value: this.horizon }, uSunWay: { value: new Vector3(0, 1, 0) }, uSunColor: { value: this.sun.color }, uNight: { value: 0 }, uClock: clockUniform },
    });
    const dome = new Mesh(new SphereGeometry(1, 32, 20), this.dome);
    dome.renderOrder = -10;
    dome.frustumCulled = false;

    // Glass and paint reflect a plain midday sky. Its strength follows the time of day.
    this.update(0.4, 30);
    const studio = new Scene();
    studio.add(dome);
    const maker = new PMREMGenerator(renderer);
    scene.environment = maker.fromScene(studio, 0.02).texture;
    maker.dispose();
    dome.scale.setScalar(radius * 13);
    dome.position.set(center.x, 0, center.z);
    scene.add(dome);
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
    this.moon.intensity = this.night * 0.95;
    this.fill.color.set('#cfe0ff').lerp(this.other.set('#7484c4'), this.night);
    this.fill.groundColor.set('#c9b491').lerp(this.other.set('#2a2c50'), this.night);
    this.scene.environmentIntensity = mix(0.55, 0.1, this.night);

    const day = clamp(p / 0.9);
    const height = Math.max(0.16, Math.sin(day * Math.PI) * 0.95 + 0.12);
    const angle = mix(-1.35, 1.25, day);
    const way = this.dome.uniforms.uSunWay!.value as Vector3;
    way.set(Math.sin(angle), height, Math.cos(angle) * 0.75).normalize();
    this.dome.uniforms.uNight!.value = this.night;
    this.sun.position.copy(way).multiplyScalar(this.radius * 4 + 8).add(this.sun.target.position);
    this.fog.color.copy(this.horizon);
    this.fog.near = cameraDistance + this.radius * 1.4;
    this.fog.far = cameraDistance + this.radius * 9;
  }
}
