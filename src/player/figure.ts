import { Color, Group, Mesh, MeshLambertMaterial } from 'three';
import { blocks } from './shapes.ts';
import type { Pose } from './crew.ts';

const DARK = '#1b2029';

/** Height of a helper from sole to helmet. */
export const TALL = 1.36;

/** A small block person: one wide body with a face, stub arms, two legs and a hard hat. */
export class Figure {
  readonly group = new Group();
  private body = new Group();
  private skin = new MeshLambertMaterial({ vertexColors: false });
  private hat = new MeshLambertMaterial();
  private legs: Mesh[];
  private arms: Mesh[];
  private paper: Mesh;

  constructor() {
    const plain = new MeshLambertMaterial({ vertexColors: true });
    const add = (parent: Group, mesh: Mesh) => { mesh.castShadow = true; parent.add(mesh); return mesh; };
    const leg = (x: number) => add(this.group, new Mesh(blocks([[0, -0.11, 0, 0.17, 0.24, 0.2, '#fff']]), this.skin)).translateX(x) as Mesh;
    const arm = (x: number) => add(this.body, new Mesh(blocks([[0, -0.02, 0.08, 0.13, 0.17, 0.3, '#fff']]), this.skin)).translateX(x) as Mesh;
    this.legs = [leg(-0.2), leg(0.2)];
    this.arms = [arm(-0.48), arm(0.48)];
    add(this.body, new Mesh(blocks([[0, 0.56, 0, 0.84, 0.74, 0.54, '#fff']]), this.skin));
    add(this.body, new Mesh(blocks([[-0.19, 0.6, 0.275, 0.11, 0.24, 0.02, DARK], [0.19, 0.6, 0.275, 0.11, 0.24, 0.02, DARK]]), plain));
    add(this.body, new Mesh(blocks([[0, 1.03, -0.05, 0.6, 0.2, 0.42, '#fff'], [0, 1.14, -0.05, 0.18, 0.07, 0.44, '#fff'], [0, 0.95, -0.02, 0.88, 0.05, 0.62, '#fff']]), this.hat));
    this.paper = add(this.body, new Mesh(blocks([[0, 0.42, 0.46, 0.46, 0.06, 0.34, '#ffffff'], [0, 0.455, 0.46, 0.3, 0.02, 0.05, '#2546c7'], [0, 0.455, 0.36, 0.3, 0.02, 0.05, '#2546c7']]), plain));
    this.arms.forEach((a) => a.position.setY(0.45));
    this.group.add(this.body);
  }

  dress(skin: string, hat: string) {
    this.skin.color.set(skin);
    this.skin.emissive.copy(new Color(skin)).multiplyScalar(0.18);
    this.hat.color.set(hat);
    this.hat.emissive.copy(new Color(hat)).multiplyScalar(0.18);
  }

  /** `joy` is 1 right after the tests pass, `beat` tells what the hands are doing. */
  show(pose: Pose | undefined, t: number, seed: number, busy: number, joy: number, scale: number) {
    this.group.visible = !!pose && pose.size > 0.01;
    if (!pose) return;
    const stride = t * 13 + seed;
    const hop = pose.walking ? Math.abs(Math.sin(stride)) * 0.09 : joy * Math.abs(Math.sin(t * 9 + seed)) * 0.4;
    const type = pose.working ? busy : 0;
    this.group.position.set(pose.x, pose.y + hop + 0.22 * scale, pose.z);
    this.group.rotation.set(0, pose.turn, pose.walking ? Math.sin(stride) * 0.06 : 0);
    this.group.scale.setScalar(Math.max(0.001, pose.size * scale));
    this.legs.forEach((l, i) => { l.rotation.x = pose.walking ? Math.sin(stride + i * Math.PI) * 0.75 : 0; });
    this.arms.forEach((a, i) => {
      a.rotation.x = pose.carries ? -0.25 : joy > 0.05 && !pose.walking ? -2.2 * joy : pose.walking ? Math.sin(stride + (1 - i) * Math.PI) * 0.6 : -0.15 + type * Math.sin(t * 22 + i * 2.4 + seed) * 0.38;
    });
    this.body.position.y = type * Math.sin(t * 11 + seed) * 0.018 + (1 - type) * Math.sin(t * 2.2 + seed) * 0.012;
    this.body.rotation.x = pose.working ? 0.07 : 0;
    this.paper.visible = pose.carries;
  }
}
