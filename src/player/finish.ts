import {
  DepthTexture, HalfFloatType, LinearFilter, Mesh, NearestFilter, OrthographicCamera, PlaneGeometry, RGBAFormat, Scene, ShaderMaterial,
  UnsignedIntType, Vector2, WebGLRenderTarget, type PerspectiveCamera, type WebGLRenderer,
} from 'three';

const VERTEX = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

/** Soft shade where things meet, from the depth picture alone. */
const SHADE = `
  varying vec2 vUv; uniform sampler2D uDepth; uniform mat4 uProjection, uInverse; uniform vec2 uTexel; uniform float uReach;
  // Reads whole pixels: this pass is half as wide, so its own centres fall between them.
  vec3 at(ivec2 px) { vec4 p = uInverse * vec4(vec3((vec2(px) + 0.5) * uTexel, texelFetch(uDepth, px, 0).r) * 2.0 - 1.0, 1.0); return p.xyz / p.w; }
  void main() {
    ivec2 here = ivec2(gl_FragCoord.xy) * 2; ivec2 most = ivec2(1.0 / uTexel + 0.5) - 1; here = min(here, most);
    float raw = texelFetch(uDepth, here, 0).r;
    if (raw > 0.99999) { gl_FragColor = vec4(1.0, 1e4, 0.0, 1.0); return; }
    vec3 p = at(here);
    vec3 l = p - at(max(here - ivec2(1, 0), ivec2(0))), r = at(min(here + ivec2(1, 0), most)) - p;
    vec3 d = p - at(max(here - ivec2(0, 1), ivec2(0))), u = at(min(here + ivec2(0, 1), most)) - p;
    vec3 n = normalize(cross(abs(l.z) < abs(r.z) ? l : r, abs(d.z) < abs(u.z) ? d : u));
    vec2 cell = mod(gl_FragCoord.xy, 4.0);
    float turn = (floor(cell.x) * 4.0 + mod(floor(cell.y) * 5.0 + floor(cell.x) * 2.0, 16.0)) / 16.0;
    vec2 size = 0.5 * uReach * vec2(uProjection[0][0], uProjection[1][1]) / -p.z / uTexel;
    float sum = 0.0;
    for (int i = 0; i < 11; i++) {
      float k = (float(i) + 0.35 + 0.5 * turn) / 11.0; float a = (float(i) * 0.618 + turn) * 6.2832;
      vec3 v = at(clamp(here + ivec2(vec2(cos(a), sin(a)) * k * size), ivec2(0), most)) - p;
      float dd = dot(v, v);
      sum += max(0.0, dot(v, n) - 0.012 + p.z * 0.0006) / (dd + 0.02) * max(0.0, 1.0 - dd / (uReach * uReach * 1.6));
    }
    gl_FragColor = vec4(clamp(1.0 - sum * 0.21 * uReach, 0.0, 1.0), -p.z, 0.0, 1.0);
  }`;

const DOWN = `
  varying vec2 vUv; uniform sampler2D uFrom; uniform vec2 uTexel; uniform float uFirst;
  vec3 pick(vec2 o) { vec3 c = min(texture2D(uFrom, vUv + o * uTexel).rgb, vec3(12.0)); if (uFirst > 0.5) { float m = max(c.r, max(c.g, c.b)); c *= smoothstep(1.0, 2.2, m); } return c; }
  void main() { gl_FragColor = vec4(pick(vec2(0.0)) * 0.5 + (pick(vec2(1.0)) + pick(vec2(-1.0)) + pick(vec2(1.0, -1.0)) + pick(vec2(-1.0, 1.0))) * 0.125, 1.0); }`;

const UP = `
  varying vec2 vUv; uniform sampler2D uFrom, uSame; uniform vec2 uTexel;
  vec3 pick(float x, float y) { return texture2D(uFrom, vUv + vec2(x, y) * uTexel).rgb; }
  void main() {
    vec3 c = (pick(-1.0, 0.0) + pick(1.0, 0.0) + pick(0.0, 1.0) + pick(0.0, -1.0)) / 6.0 + (pick(-0.7, -0.7) + pick(0.7, 0.7) + pick(-0.7, 0.7) + pick(0.7, -0.7)) / 12.0;
    gl_FragColor = vec4(texture2D(uSame, vUv).rgb + c * 0.85, 1.0);
  }`;

const DEVELOP = `
  varying vec2 vUv; uniform sampler2D uPicture, uShade, uGlow; uniform vec2 uShadeTexel; uniform float uNight, uFar, uShaded, uAspect;
  // Filmic curve by Krzysztof Narkowicz, softened so that white walls stay white.
  vec3 curve(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
  void main() {
    vec3 c = texture2D(uPicture, vUv).rgb;
    if (uShaded > 0.5) {
      vec2 here = texture2D(uShade, vUv).rg; float sum = 0.0, all = 0.0;
      for (int x = 0; x < 4; x++) for (int y = 0; y < 4; y++) {
        vec2 s = texture2D(uShade, vUv + (vec2(float(x), float(y)) - 1.5) * uShadeTexel).rg;
        float w = 1.0 / (0.02 + abs(s.g - here.g)); sum += s.r * w; all += w;
      }
      float shade = mix(sum / all, 1.0, smoothstep(uFar, uFar * 2.6, here.g));
      // Shade is cool by day and never swallows lamps.
      float bright = smoothstep(0.9, 2.0, max(c.r, max(c.g, c.b)));
      c *= mix(mix(vec3(0.16, 0.19, 0.28), vec3(1.0), shade), vec3(1.0), bright);
    }
    c += texture2D(uGlow, vUv).rgb * mix(0.10, 0.2, uNight);
    c = curve(c * mix(0.74, 0.92, uNight));
    float gray = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = mix(vec3(gray), c, 1.12);
    vec2 v = (vUv - 0.5) * vec2(min(1.0, uAspect * 0.7), 1.0);
    c *= 1.0 - 0.5 * smoothstep(0.32, 0.95, length(v));
    c = pow(max(c, 0.0), vec3(1.0 / 2.2));
    c += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
    gl_FragColor = vec4(c, 1.0);
  }`;

const LEVELS = 5;

/** Develops the picture: contact shade, glow around lights, tone curve and a soft vignette. */
export class Finish {
  /** Off on machines that struggle. */
  shaded = true;
  private picture: WebGLRenderTarget;
  private shade: WebGLRenderTarget;
  private down: WebGLRenderTarget[] = [];
  private up: WebGLRenderTarget[] = [];
  private scene = new Scene();
  private flat = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private quad = new Mesh(new PlaneGeometry(2, 2));
  private size = new Vector2();
  private pass: Record<'shade' | 'down' | 'up' | 'develop', ShaderMaterial>;

  constructor(private renderer: WebGLRenderer) {
    const make = (fragmentShader: string, names: string[]) => new ShaderMaterial({
      vertexShader: VERTEX, fragmentShader, depthTest: false, depthWrite: false, toneMapped: false,
      uniforms: Object.fromEntries(names.map((n) => [n, { value: n.endsWith('exel') ? new Vector2() : null }])),
    });
    this.pass = {
      shade: make(SHADE, ['uDepth', 'uProjection', 'uInverse', 'uTexel', 'uReach']),
      down: make(DOWN, ['uFrom', 'uTexel', 'uFirst']), up: make(UP, ['uFrom', 'uSame', 'uTexel']),
      develop: make(DEVELOP, ['uPicture', 'uShade', 'uGlow', 'uShadeTexel', 'uNight', 'uFar', 'uShaded', 'uAspect']),
    };
    const options = { type: HalfFloatType, format: RGBAFormat, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false } as const;
    this.picture = new WebGLRenderTarget(4, 4, { ...options, depthBuffer: true, samples: 4, depthTexture: new DepthTexture(4, 4, UnsignedIntType) });
    this.shade = new WebGLRenderTarget(4, 4, { ...options, minFilter: NearestFilter, magFilter: NearestFilter });
    for (let i = 0; i < LEVELS; i++) { this.down.push(new WebGLRenderTarget(4, 4, options)); this.up.push(new WebGLRenderTarget(4, 4, options)); }
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  resize() {
    const { width: w, height: h } = this.renderer.getDrawingBufferSize(this.size);
    this.picture.setSize(w, h);
    this.shade.setSize(Math.ceil(w / 2), Math.ceil(h / 2));
    for (let i = 0; i < LEVELS; i++) for (const t of [this.down[i]!, this.up[i]!]) t.setSize(Math.max(2, Math.ceil(w / 2 ** (i + 1))), Math.max(2, Math.ceil(h / 2 ** (i + 1))));
  }

  private run(pass: ShaderMaterial, values: Record<string, unknown>, target: WebGLRenderTarget | null) {
    for (const [name, value] of Object.entries(values)) { const u = pass.uniforms[name]!; if (u.value instanceof Vector2) u.value.copy(value as Vector2); else u.value = value; }
    this.quad.material = pass;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.scene, this.flat);
  }

  render(scene: Scene, camera: PerspectiveCamera, distance: number, night: number) {
    const texel = (t: WebGLRenderTarget) => new Vector2(1 / t.width, 1 / t.height);
    this.renderer.setRenderTarget(this.picture);
    this.renderer.render(scene, camera);
    if (this.shaded) this.run(this.pass.shade, { uDepth: this.picture.depthTexture, uProjection: camera.projectionMatrix, uInverse: camera.projectionMatrixInverse, uTexel: texel(this.picture), uReach: 0.75 }, this.shade);
    let from = this.picture;
    for (let i = 0; i < LEVELS; i++) { this.run(this.pass.down, { uFrom: from.texture, uTexel: texel(from), uFirst: i ? 0 : 1 }, this.down[i]!); from = this.down[i]!; }
    for (let i = LEVELS - 2; i >= 0; i--) { this.run(this.pass.up, { uFrom: from.texture, uSame: this.down[i]!.texture, uTexel: texel(from) }, this.up[i]!); from = this.up[i]!; }
    this.run(this.pass.develop, {
      uPicture: this.picture.texture, uShade: this.shade.texture, uGlow: from.texture, uShadeTexel: texel(this.shade),
      uNight: night, uFar: distance * 1.3, uShaded: this.shaded ? 1 : 0, uAspect: camera.aspect,
    }, null);
  }
}
