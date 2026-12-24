import { MeshStandardMaterial, type WebGLProgramParametersWithUniforms } from 'three';
import { KERB } from './campus.ts';

/** Film time for everything that moves inside a shader. */
export const clockUniform = { value: 0 };

const NOISE = `
  float grain3(vec3 p) { p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float soft3(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(grain3(i), grain3(i + vec3(1,0,0)), f.x), mix(grain3(i + vec3(0,1,0)), grain3(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(grain3(i + vec3(0,0,1)), grain3(i + vec3(1,0,1)), f.x), mix(grain3(i + vec3(0,1,1)), grain3(i + vec3(1,1,1)), f.x), f.y), f.z); }`;

type Shader = WebGLProgramParametersWithUniforms;

/** Gives a shader the place of every pixel in the world, and a little noise to use there. */
export function placed(shader: Shader) {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vPlace; varying vec3 vUpright;')
    .replace('#include <project_vertex>', `#include <project_vertex>
      vec4 placed = vec4(transformed, 1.0); vec3 upright = normal;
      #ifdef USE_INSTANCING
        placed = instanceMatrix * placed; upright = mat3(instanceMatrix) * upright;
      #endif
      vPlace = (modelMatrix * placed).xyz; vUpright = normalize(mat3(modelMatrix) * upright);`);
  shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vPlace; varying vec3 vUpright;${NOISE}`);
}

/** Painted, slightly uneven surfaces. Pavements get their slabs here instead of from a texture. */
export function matter(options: { rough?: number; paving?: boolean } = {}): MeshStandardMaterial {
  const mat = new MeshStandardMaterial({ vertexColors: true, roughness: options.rough ?? 0.78, metalness: 0 });
  mat.onBeforeCompile = (shader) => {
    placed(shader);
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      diffuseColor.rgb *= 0.955 + 0.09 * soft3(vPlace * 2.3);
      ${options.paving ? `if (vUpright.y > 0.9 && abs(vPlace.y - ${KERB.toFixed(3)}) < 0.012) {
        vec2 slab = vPlace.xz / 0.55; slab.x += step(1.0, mod(slab.y, 2.0)) * 0.5;
        vec2 edge = abs(fract(slab) - 0.5); vec2 wide = fwidth(vPlace.xz / 0.55) + 0.001;
        float joint = max(smoothstep(0.5 - 0.03 - wide.x, 0.5 - 0.03, edge.x), smoothstep(0.5 - 0.03 - wide.y, 0.5 - 0.03, edge.y));
        float far = 1.0 - smoothstep(0.1, 0.5, max(wide.x, wide.y));
        diffuseColor.rgb *= (0.93 + 0.1 * grain3(vec3(floor(slab), 3.0))) * (1.0 - joint * 0.2 * far);
      }` : ''}`);
  };
  mat.customProgramCacheKey = () => `matter${options.paving ? 1 : 0}`;
  return mat;
}

/** Leaves move in the wind, more at the top than at the trunk. */
export function leafy(): MeshStandardMaterial {
  const mat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
  mat.onBeforeCompile = (shader) => {
    placed(shader);
    shader.uniforms.uClock = clockUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uClock;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float gust = uClock * 1.5 + instanceMatrix[3].x * 0.7 + instanceMatrix[3].z * 0.4;
          float bend = max(0.0, transformed.y - 0.4);
          transformed.x += (sin(gust) + 0.4 * sin(gust * 2.7)) * 0.035 * bend;
          transformed.z += cos(gust * 0.8) * 0.025 * bend;
        #endif`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      diffuseColor.rgb *= 0.86 + 0.28 * soft3(vPlace * 6.0);`);
  };
  return mat;
}
