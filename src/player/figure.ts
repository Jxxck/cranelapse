import { Color, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial } from 'three';
import { blocks } from './shapes.ts';
import type { Pose } from './crew.ts';

const DARK = '#1b2029';

/** Height of a helper from sole to helmet. */
export const TALL = 1.36;

/** Length of one full pair of steps, so feet never slide. */
export const STRIDE = 1.15;

/** Shared by all figures: they only differ in colour. */
let shapes: Record<'leg' | 'arm' | 'body' | 'eyes' | 'hat' | 'band' | 'vest' | 'paper' | 'lift' | 'glow', ReturnType<typeof blocks>> | undefined;
const parts = () => shapes ??= {
  leg: blocks([[0, -0.1, 0, 0.18, 0.24, 0.21, '#fff'], [0, -0.19, 0.03, 0.2, 0.08, 0.28, '#4a4238']], 0.035),
  arm: blocks([[0, -0.03, 0.08, 0.14, 0.18, 0.31, '#fff']], 0.045),
  body: blocks([[0, 0.56, 0, 0.84, 0.74, 0.54, '#fff']], 0.07),
  eyes: blocks([[-0.19, 0, 0.272, 0.11, 0.22, 0.02, DARK], [0.19, 0, 0.272, 0.11, 0.22, 0.02, DARK], [-0.165, 0.06, 0.284, 0.035, 0.05, 0.008, '#fff'], [0.215, 0.06, 0.284, 0.035, 0.05, 0.008, '#fff']], 0.012),
  hat: blocks([[0, 0.985, -0.01, 0.8, 0.2, 0.58, '#fff'], [0, 1.09, -0.01, 0.6, 0.11, 0.42, '#fff'], [0, 1.12, -0.01, 0.13, 0.1, 0.5, '#fff'], [0, 0.905, 0.07, 0.92, 0.055, 0.78, '#fff']], 0.045),
  band: blocks([[0, 0.94, -0.01, 0.815, 0.045, 0.595, DARK]], 0.01),
  vest: blocks([[0, 0.31, 0, 0.865, 0.09, 0.565, '#fff'], [-0.3, 0.285, 0, 0.09, 0.2, 0.568, '#fff'], [0.3, 0.285, 0, 0.09, 0.2, 0.568, '#fff']], 0.02),
  paper: blocks([[0, 0.42, 0.46, 0.46, 0.06, 0.34, '#ffffff'], [0, 0.455, 0.46, 0.3, 0.02, 0.05, '#2546c7'], [0, 0.455, 0.36, 0.3, 0.02, 0.05, '#2546c7']], 0.012),
  lift: blocks([[0, -0.04, 0, 0.94, 0.08, 0.9, '#3a424f']], 0.02),
  glow: blocks([[0, 0.012, 0.42, 0.8, 0.03, 0.03, '#fff']], 0),
};
const plain = new MeshStandardMaterial({ vertexColors: true, roughness: 0.6 });
const shine = new MeshBasicMaterial({ color: '#ffe0a0' });

/** A small block person: one wide body with a face, stub arms, two legs, a reflective vest and a hard hat. */
export class Figure {
  readonly group = new Group();
  readonly body = new Group();
  /** The platform under someone who rides the lift. */
  private lift = new Group();
  private skin = new MeshStandardMaterial({ vertexColors: true, roughness: 0.62 });
  private hat = new MeshStandardMaterial({ roughness: 0.3 });
  private vest = new MeshStandardMaterial({ roughness: 0.4 });
  private legs: Mesh[];
  private arms: Mesh[];
  private eyes: Mesh;
  private paper: Mesh;

  constructor() {
    const g = parts();
    const add = (parent: Group, mesh: Mesh) => { mesh.castShadow = mesh.receiveShadow = true; parent.add(mesh); return mesh; };
    this.legs = [-0.2, 0.2].map((x) => add(this.group, new Mesh(g.leg, this.skin)).translateX(x) as Mesh);
    this.arms = [-0.485, 0.485].map((x) => add(this.body, new Mesh(g.arm, this.skin)).translateX(x) as Mesh);
    add(this.body, new Mesh(g.body, this.skin));
    add(this.body, new Mesh(g.vest, this.vest));
    add(this.body, new Mesh(g.hat, this.hat));
    add(this.body, new Mesh(g.band, plain));
    this.eyes = add(this.body, new Mesh(g.eyes, plain));
    this.eyes.position.y = 0.62;
    this.paper = add(this.body, new Mesh(g.paper, plain));
    this.arms.forEach((a) => a.position.setY(0.45));
    this.group.add(this.body);
    this.lift.add(new Mesh(g.lift, plain), new Mesh(g.glow, shine));
    this.lift.children[0]!.castShadow = true;
    this.lift.position.y = -0.22;
    this.group.add(this.lift);
  }

  dress(skin: string, hat: string) {
    this.skin.color.set(skin);
    this.hat.color.set(hat);
    this.vest.color.set(hat).lerp(new Color('#ffffff'), 0.25);
    // A touch of their own light, so they stay readable at night.
    for (const m of [this.skin, this.hat, this.vest]) m.emissive.copy(m.color).multiplyScalar(0.12);
  }

  /** `joy` is 1 right after the tests pass, `hello` is 1 when the viewer has just tapped this figure. */
  show(pose: Pose, t: number, seed: number, joy: number, hello: number, scale: number) {
    this.group.visible = pose.size > 0.01;
    const step = (pose.walked / STRIDE) * Math.PI * 2;
    const walk = pose.walking;
    const party = Math.max(joy * (1 - walk), hello);
    const hop = walk * Math.abs(Math.sin(step)) * 0.075 + party * Math.abs(Math.sin(t * 9 + seed)) * 0.4;
    const type = pose.working && party < 0.05 ? 1 : 0;
    // Typing comes in bursts, with small pauses to think.
    const burst = type * (Math.sin(t * 1.3 + seed * 2.1) > -0.55 ? 1 : 0);
    const idle = 1 - walk;
    this.group.position.set(pose.x, pose.y + hop + 0.22 * scale, pose.z);
    this.group.rotation.set(0, pose.turn, walk * Math.sin(step) * 0.055);
    this.group.scale.setScalar(Math.max(0.001, pose.size * scale));
    this.legs.forEach((l, i) => { l.rotation.x = walk * Math.sin(step + i * Math.PI) * 0.75; });
    this.arms.forEach((a, i) => {
      const swing = walk * Math.sin(step + (1 - i) * Math.PI) * 0.6;
      const wave = hello && i ? -2.6 + Math.sin(t * 16) * 0.35 : -2.4 * party + Math.sin(t * 14 + i * 3) * 0.25 * party;
      // Short arms: they have to come up from the shoulder to be seen.
      a.position.y = 0.45 + 0.33 * (hello ? (i ? hello : 0) : party);
      a.rotation.x = party > 0.05 ? wave : pose.carries ? -0.25 : swing - idle * 0.15 + burst * Math.sin(t * 24 + i * 2.4 + seed) * 0.32;
    });
    this.body.position.y = burst * Math.sin(t * 12 + seed) * 0.014 + idle * Math.sin(t * 2.2 + seed) * 0.012;
    this.body.scale.set(1, 1 + idle * Math.sin(t * 2.2 + seed) * 0.008, 1);
    this.body.rotation.x = type * 0.07 + walk * 0.05;
    // Looking around while there is nothing to type.
    this.body.rotation.y = idle * (1 - burst) * Math.sin(t * 0.9 + seed * 3) * 0.22;
    const blink = (t * 0.37 + seed * 0.61) % 1;
    this.eyes.scale.y = party > 0.3 ? 0.4 : blink < 0.035 ? 0.12 : 1;
    this.paper.visible = pose.carries;
    this.lift.visible = pose.riding;
    this.lift.rotation.y = -pose.turn;
  }
}
