import {
  AdditiveBlending, BoxGeometry, CanvasTexture, CircleGeometry, Color, CylinderGeometry, DoubleSide, InstancedBufferAttribute,
  InstancedMesh, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, NormalBlending, PlaneGeometry, Quaternion,
  Scene, ShaderMaterial, SRGBColorSpace, Vector3, type WebGLRenderer, PCFShadowMap,
} from 'three';
import type { Film } from '../film/types.ts';
import { Crane, craneSites } from './crane.ts';
import { Sky } from './sky.ts';
import { CityState } from './state.ts';

const SLAB = 0.13;
const FOOTPRINT = 1.02;
const PLATES = ['#c3ced2', '#e6eae6', '#d3dddf', '#eff0eb', '#dbe3e2'];
const CONCRETE = ['#d9dfe1', '#e2e4e1', '#ced7db', '#e8e7e0'];
/** A building gets its district's colour once the session has worked on it. */
const PAINT = ['#3d6fd6', '#e7b75a', '#46a096', '#b58ad2', '#ea9468', '#6fa8dc'];

export class City {
  readonly scene = new Scene();
  readonly state: CityState;
  readonly sky: Sky;
  private buildings: InstancedMesh;
  private signals: InstancedBufferAttribute;
  private looks: InstancedBufferAttribute;
  private night = { value: 0 };
  private padColors: InstancedBufferAttribute;
  private beams: InstancedMesh;
  private beamPower: InstancedBufferAttribute;
  private cranes: { crane: Crane; base: number }[];
  private ground: MeshBasicMaterial;
  private paint: Color[];
  private concrete: Color[];
  private base: number[];
  private touched: number[];

  constructor(private film: Film, accent: string, private renderer: WebGLRenderer) {
    this.state = new CityState(film);
    this.sky = new Sky(this.scene, this.state.radius);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;

    const { plates, lots } = film;
    this.base = lots.map((l) => (plates[l.plate]!.depth + 1) * SLAB);
    this.touched = lots.flatMap((l, i) => (l.name === null ? [] : [i]));
    const districts = [...new Set(lots.filter((l) => l.name !== null).map((l) => l.plate))].sort((a, b) => a - b);
    this.paint = lots.map((l) => new Color(PAINT[Math.max(0, districts.indexOf(l.plate)) % PAINT.length]));
    this.concrete = lots.map((_, i) => new Color(CONCRETE[(i * 7) % CONCRETE.length]));

    this.ground = new MeshBasicMaterial({ color: '#fff' });
    // Faint survey grid that fades with distance, like a site plan.
    this.ground.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vPlan;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvPlan = position.xy;');
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vPlan;').replace('#include <color_fragment>', `
        vec2 plan = vPlan / 3.0; vec2 line = abs(fract(plan - 0.5) - 0.5) / fwidth(plan);
        float ink = (1.0 - min(min(line.x, line.y), 1.0)) * smoothstep(${(this.state.radius * 4).toFixed(1)}, ${(this.state.radius * 0.8).toFixed(1)}, length(vPlan));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0), ink * 0.22);`);
    };
    const ground = new Mesh(new CircleGeometry(this.state.radius * 14, 48), this.ground);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.02;
    this.scene.add(ground);

    this.addPlates();
    this.buildings = this.addBuildings();
    this.signals = this.buildings.geometry.getAttribute('aSignal') as InstancedBufferAttribute;
    this.looks = this.buildings.geometry.getAttribute('aLook') as InstancedBufferAttribute;
    this.padColors = this.addPads();
    [this.beams, this.beamPower] = this.addBeams();

    this.cranes = craneSites(film).map((site) => {
      const lot = lots[site.events[0]!.f!]!;
      const base = this.base[lots.indexOf(lot)]!;
      const crane = new Crane(film, site, accent);
      crane.group.position.y = base;
      this.scene.add(crane.group);
      return { crane, base };
    });
  }

  private addPlates() {
    const { plates } = this.film;
    const mesh = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshLambertMaterial(), plates.length);
    const m = new Matrix4();
    plates.forEach((p, i) => {
      const top = (p.depth + 1) * SLAB;
      m.compose(new Vector3(p.x + p.w / 2, top - SLAB / 2, p.z + p.d / 2), new Quaternion(), new Vector3(p.w, SLAB, p.d));
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, new Color(PLATES[p.depth % PLATES.length]));
    });
    mesh.receiveShadow = true;
    this.scene.add(mesh);

    // Folder names, painted on the kerb.
    plates.filter((p) => p.name && p.w > 1.6).sort((a, b) => b.w * b.d - a.w * a.d).slice(0, 48).forEach((p) => {
      const canvas = document.createElement('canvas');
      const g = canvas.getContext('2d')!;
      const font = '600 56px Mona, sans-serif';
      g.font = font;
      const width = Math.ceil(g.measureText(p.name!).width) + 8;
      canvas.width = width; canvas.height = 76;
      g.font = font; g.fillStyle = '#1b2029'; g.textBaseline = 'middle';
      g.fillText(p.name!, 4, 40);
      const map = new CanvasTexture(canvas);
      map.colorSpace = SRGBColorSpace; map.minFilter = LinearMipmapLinearFilter; map.magFilter = LinearFilter;
      map.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
      const h = Math.min(0.72, ((p.w - 0.7) * 76) / width);
      const label = new Mesh(new PlaneGeometry((h * width) / 76, h), new MeshLambertMaterial({ map, transparent: true, depthWrite: false }));
      label.rotation.x = -Math.PI / 2;
      label.position.set(p.x + 0.45 + (h * width) / 152, (p.depth + 1) * SLAB + 0.012, p.z + p.d - 0.58);
      this.scene.add(label);
    });
  }

  private addBuildings(): InstancedMesh {
    const n = this.film.lots.length;
    const box = new BoxGeometry(FOOTPRINT, 1, FOOTPRINT).translate(0, 0.5, 0);
    box.setAttribute('aSignal', new InstancedBufferAttribute(new Float32Array(n * 4), 4)); // edit, read, red, green
    box.setAttribute('aLook', new InstancedBufferAttribute(new Float32Array(n * 3), 3)); // lit, height, seed
    const material = new MeshLambertMaterial();
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uNight = this.night;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          attribute vec4 aSignal; attribute vec3 aLook;
          varying vec4 vSignal; varying vec3 vSpot; flat varying vec3 vLook; flat varying vec3 vSide;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vSignal = aSignal; vLook = aLook; vSide = normal;
          vSpot = vec3(position.x, position.y * aLook.y, position.z);`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform float uNight;
          varying vec4 vSignal; varying vec3 vSpot; flat varying vec3 vLook; flat varying vec3 vSide;
          float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }`)
        .replace('#include <emissivemap_fragment>', `
          float wall = 1.0 - step(0.5, abs(vSide.y));
          float along = (abs(vSide.x) > 0.5 ? vSpot.z : vSpot.x) + ${(FOOTPRINT / 2).toFixed(2)};
          vec2 grid = vec2(along / ${(FOOTPRINT / 4).toFixed(4)}, (vSpot.y - 0.08) / 0.34);
          vec2 cell = fract(grid);
          vec2 soft = fwidth(grid) * 0.8 + 0.001;
          vec2 pane = smoothstep(vec2(0.2, 0.24) - soft, vec2(0.2, 0.24) + soft, cell)
                    * (1.0 - smoothstep(vec2(0.8, 0.78) - soft, vec2(0.8, 0.78) + soft, cell));
          float fits = step(ceil(grid.y) * 0.34 + 0.05, vLook.y) * step(0.0, grid.y);
          float window = pane.x * pane.y * wall * fits;
          float who = hash(floor(grid) + vLook.z * 17.0 + vSide.xz * 5.0);
          float on = smoothstep(who - 0.02, who + 0.02, vLook.x * 0.92);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.42, 0.5, 0.62), window * 0.8);
          float crown = smoothstep(vLook.y - 0.5, vLook.y - 0.42, vSpot.y);
          vec3 amber = vec3(1.0, 0.62, 0.07), red = vec3(0.93, 0.07, 0.04), green = vec3(0.16, 0.86, 0.38), blue = vec3(0.16, 0.36, 1.0);
          diffuseColor.rgb = mix(diffuseColor.rgb, amber, vSignal.x * (0.25 + 0.75 * crown));
          diffuseColor.rgb = mix(diffuseColor.rgb, blue, vSignal.y * 0.45);
          diffuseColor.rgb = mix(diffuseColor.rgb, red, vSignal.z * 0.88);
          diffuseColor.rgb = mix(diffuseColor.rgb, green, vSignal.w * 0.92);
          totalEmissiveRadiance += vec3(1.0, 0.68, 0.3) * window * on * (0.1 + 1.0 * uNight) * (1.0 - vSignal.z);
          totalEmissiveRadiance += (amber * vSignal.x * (0.12 + 0.5 * crown) + blue * vSignal.y * 0.25
            + red * vSignal.z * 0.5 + green * vSignal.w * 0.4) * (0.45 + 0.55 * uNight);`);
    };
    const mesh = new InstancedMesh(box, material, n);
    mesh.setColorAt(0, new Color()); // allocates the colour buffer
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    return mesh;
  }

  /** Light on the ground around a building: amber for work, blue for reading, red for trouble. */
  private addPads(): InstancedBufferAttribute {
    const n = Math.max(1, this.touched.length);
    const g = new PlaneGeometry(4.4, 4.4).rotateX(-Math.PI / 2);
    const color = new InstancedBufferAttribute(new Float32Array(n * 4), 4);
    g.setAttribute('aGlow', color);
    const mesh = new InstancedMesh(g, new ShaderMaterial({
      transparent: true, depthWrite: false, blending: NormalBlending,
      vertexShader: 'attribute vec4 aGlow; varying vec4 vGlow; varying vec2 vUv; void main(){ vGlow=aGlow; vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.0); }',
      fragmentShader: 'varying vec4 vGlow; varying vec2 vUv; void main(){ float d=length(vUv-0.5)*2.0; float a=pow(max(0.0,1.0-d),1.7)*vGlow.a; if(a<0.004) discard; gl_FragColor=vec4(vGlow.rgb,a); }',
    }), n);
    const m = new Matrix4();
    this.touched.forEach((lot, i) => { const l = this.film.lots[lot]!; mesh.setMatrixAt(i, m.makeTranslation(l.x, this.base[lot]! + 0.02, l.z)); });
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    this.scene.add(mesh);
    return color;
  }

  private addBeams(): [InstancedMesh, InstancedBufferAttribute] {
    const n = Math.max(1, this.touched.length);
    const g = new CylinderGeometry(0.95, 0.72, 1, 20, 1, true).translate(0, 0.5, 0);
    const power = new InstancedBufferAttribute(new Float32Array(n), 1);
    g.setAttribute('aPower', power);
    const mesh = new InstancedMesh(g, new ShaderMaterial({
      transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending,
      vertexShader: 'attribute float aPower; varying float vP; varying float vY; void main(){ vP=aPower; vY=position.y; gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.0); }',
      fragmentShader: 'varying float vP; varying float vY; void main(){ float a=vP*pow(1.0-vY,1.4)*0.5; if(a<0.004) discard; gl_FragColor=vec4(0.3,0.55,1.0,a); }',
    }), n);
    mesh.frustumCulled = false;
    mesh.renderOrder = 2;
    this.scene.add(mesh);
    return [mesh, power];
  }

  update(t: number, cameraDistance: number) {
    this.sky.update(t / this.film.length, cameraDistance);
    const { night } = this.sky;
    this.night.value = night;
    this.ground.color.copy(this.sky.horizon).multiplyScalar(0.94);

    const m = new Matrix4();
    const spot = new Vector3();
    const size = new Vector3(1, 1, 1);
    const turn = new Quaternion();
    const tint = new Color();
    let k = 0;
    this.film.lots.forEach((lot, i) => {
      const s = this.state.lot(i, t);
      const h = Math.max(0.001, s.height);
      m.compose(spot.set(lot.x, this.base[i]!, lot.z), turn, size.set(h < 0.01 ? 0.001 : 1, h, h < 0.01 ? 0.001 : 1));
      this.buildings.setMatrixAt(i, m);
      this.buildings.setColorAt(i, tint.copy(this.concrete[i]!).lerp(this.paint[i]!, s.worked));
      this.signals.setXYZW(i, s.edit, s.read, s.red, s.green);
      this.looks.setXYZ(i, s.lit, h, (i * 0.618) % 1);
      if (lot.name === null) return;
      const glow = Math.max(s.red, s.edit * 0.8, s.read * 0.55);
      if (s.red >= glow) this.padColors.setXYZW(k, 1, 0.16, 0.1, s.red * 0.85);
      else if (s.edit * 0.8 >= glow) this.padColors.setXYZW(k, 1, 0.72, 0.16, s.edit * 0.75);
      else this.padColors.setXYZW(k, 0.24, 0.45, 1, s.read * 0.6);
      m.compose(spot, turn, size.set(1, h + 2.6, 1));
      this.beams.setMatrixAt(k, m);
      this.beamPower.setX(k, s.read * (0.75 + 0.25 * night));
      k++;
    });
    this.buildings.instanceMatrix.needsUpdate = true;
    this.buildings.instanceColor!.needsUpdate = true;
    this.beams.instanceMatrix.needsUpdate = true;
    this.signals.needsUpdate = this.looks.needsUpdate = this.padColors.needsUpdate = this.beamPower.needsUpdate = true;
    for (const { crane, base } of this.cranes) crane.update(t, base, night);
  }
}
