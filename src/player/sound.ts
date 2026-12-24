import type { Film, FilmEvent } from '../film/types.ts';
import type { Person, Pose } from './crew.ts';
import { STRIDE } from './figure.ts';
import { dice } from './shapes.ts';
import { clamp, mix, verdictAt } from './state.ts';

/** What the microphone needs to know about one moment of the film. */
export interface Scene {
  cast: Map<Person, Pose>;
  night: number;
  /** How close the camera is: 0 for the whole company, 1 for one desk. */
  near: number;
  /** Nearest car: 0 is far away, 1 is right here. */
  car: { near: number; pan: number };
  /** Where something is in the picture, from -1 (left) to 1 (right), and how well it can be heard. */
  hear(x: number, y: number, z: number): { pan: number; gain: number };
  /** Where an event happens. */
  place(e: FilmEvent): { x: number; y: number; z: number };
}

type Cue = { t: number; play: (at: number, scene: Scene) => void };

/** Four chords that go round slowly. Everything that rings picks its notes from the one playing. */
const CHORDS = [[48, 55, 64, 71, 74], [45, 52, 60, 67, 71], [41, 53, 60, 69, 72], [43, 50, 59, 69, 74]];
const WORRIED = [[45, 52, 60, 64, 71], [38, 50, 57, 65, 72]];
const BAR = 6;
const hertz = (note: number) => 440 * 2 ** ((note - 69) / 12);

/**
 * All sounds are made on the spot from oscillators and noise. There are no
 * recordings, so the file stays small and nothing has to be loaded.
 */
export class Sound {
  private out: GainNode;
  private room: GainNode;
  private noise: AudioBuffer;
  private wind: GainNode;
  private hum: GainNode;
  private car: { gain: GainNode; pan: StereoPannerNode; tone: BiquadFilterNode };
  private cues: Cue[] = [];
  private failing: { from: number; to: number }[] = [];
  private steps = new Map<Person, number>();
  private riding = new Set<Person>();
  private last: Record<string, number> = {};
  private random: number[];

  constructor(private ctx: BaseAudioContext, private film: Film) {
    const next = dice(5); this.random = Array.from({ length: 997 }, next);
    this.out = ctx.createGain();
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -14; limit.ratio.value = 5; limit.attack.value = 0.004; limit.release.value = 0.2;
    this.out.connect(limit).connect(ctx.destination);

    const rate = ctx.sampleRate;
    this.noise = ctx.createBuffer(1, rate * 3, rate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = next() * 2 - 1;

    // A small, soft room, so nothing sounds glued to the speaker.
    const echo = ctx.createBuffer(2, Math.floor(rate * 1.7), rate);
    for (const c of [0, 1]) { const d = echo.getChannelData(c); let low = 0; for (let i = 0; i < d.length; i++) { low += (next() * 2 - 1 - low) * 0.32; d[i] = low * Math.exp((-i / rate) * 3.6) * 0.9; } }
    const hall = ctx.createConvolver(); hall.buffer = echo;
    this.room = ctx.createGain(); this.room.gain.value = 0.5;
    this.room.connect(hall).connect(this.out);

    this.wind = this.bed('bandpass', 420, 0.5).gain;
    this.hum = this.bed('lowpass', 130, 0.4).gain;
    this.car = this.bed('bandpass', 300, 0.7);
    this.script();
  }

  /** Overall volume, with a short fade so nothing clicks. */
  volume(v: number, slow = 0.05) { const g = this.out.gain; const now = this.ctx.currentTime; g.cancelScheduledValues(now); g.setTargetAtTime(v, now, slow); }

  /** Noise that runs all the time and is only made louder or quieter. */
  private bed(type: BiquadFilterType, f: number, q: number) {
    const src = this.ctx.createBufferSource(); src.buffer = this.noise; src.loop = true; src.playbackRate.value = 0.7;
    const tone = this.ctx.createBiquadFilter(); tone.type = type; tone.frequency.value = f; tone.Q.value = q;
    const gain = this.ctx.createGain(); gain.gain.value = 0;
    const pan = this.ctx.createStereoPanner();
    src.connect(tone).connect(gain).connect(pan).connect(this.out);
    src.start();
    return { gain, pan, tone };
  }

  /** Sends a sound to the speakers and the room, and unplugs it once it is over. */
  private end(source: AudioScheduledSourceNode, gain: GainNode, pan: number, wet: number) {
    const p = this.ctx.createStereoPanner(); p.pan.value = clamp(pan, -0.85, 0.85);
    gain.connect(p); p.connect(this.out);
    const w = wet ? this.ctx.createGain() : undefined;
    if (w) { w.gain.value = wet; p.connect(w).connect(this.room); }
    source.onended = () => { gain.disconnect(); p.disconnect(); w?.disconnect(); };
  }

  /** One ringing or gliding tone. */
  private tone(at: number, f: number, length: number, volume: number, o: { pan?: number; type?: OscillatorType; to?: number; attack?: number; wet?: number } = {}) {
    if (volume < 0.0008) return;
    const osc = this.ctx.createOscillator(); const gain = this.ctx.createGain(); const attack = o.attack ?? 0.004;
    osc.type = o.type ?? 'sine'; osc.frequency.setValueAtTime(f, at);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, at + length);
    gain.gain.setValueAtTime(0.0001, at); gain.gain.linearRampToValueAtTime(volume, at + attack); gain.gain.exponentialRampToValueAtTime(0.0001, at + Math.max(length, attack + 0.02));
    osc.connect(gain); this.end(osc, gain, o.pan ?? 0, o.wet ?? 0.3);
    osc.start(at); osc.stop(at + length + 0.05);
  }

  /** One puff of filtered noise. */
  private puff(at: number, f: number, length: number, volume: number, o: { pan?: number; type?: BiquadFilterType; to?: number; q?: number; attack?: number; wet?: number } = {}) {
    if (volume < 0.0008) return;
    const src = this.ctx.createBufferSource(); src.buffer = this.noise; const tone = this.ctx.createBiquadFilter(); const gain = this.ctx.createGain(); const attack = o.attack ?? 0.002;
    tone.type = o.type ?? 'bandpass'; tone.Q.value = o.q ?? 1; tone.frequency.setValueAtTime(f, at);
    if (o.to) tone.frequency.exponentialRampToValueAtTime(o.to, at + length);
    gain.gain.setValueAtTime(0.0001, at); gain.gain.linearRampToValueAtTime(volume, at + attack); gain.gain.exponentialRampToValueAtTime(0.0001, at + Math.max(length, attack + 0.02));
    src.connect(tone).connect(gain); this.end(src, gain, o.pan ?? 0, o.wet ?? 0.12);
    src.start(at, (at * 7.31) % 2, length + 0.1);
  }

  /** A wooden bar, like a small marimba. */
  private bar(at: number, note: number, volume: number, pan = 0) {
    const f = hertz(note);
    this.tone(at, f, 0.55, volume, { pan, wet: 0.45 });
    this.tone(at, f * 3.93, 0.12, volume * 0.3, { pan, wet: 0.2 });
  }

  private bell(at: number, note: number, volume: number, pan = 0, length = 1.6) {
    const f = hertz(note);
    this.tone(at, f, length, volume, { pan, wet: 0.8 }); this.tone(at, f * 2.76, length * 0.45, volume * 0.25, { pan, wet: 0.6 });
  }

  /** Stops the same sound from piling up when a lot happens at once. */
  private rested(name: string, at: number, gap: number) { if (at - (this.last[name] ?? -9) < gap) return false; this.last[name] = at; return true; }

  private chord(t: number): number[] {
    const set = this.failing.some((f) => t >= f.from && t < f.to) ? WORRIED : CHORDS;
    return set[Math.floor(t / BAR) % set.length]!;
  }

  /** Writes down every sound that belongs to an event, once, before the film starts. */
  private script() {
    const { film } = this;
    const add = (t: number, play: Cue['play']) => this.cues.push({ t, play });
    let red: { from: number; to: number } | undefined;
    for (const [i, e] of film.events.entries()) {
      const heard = (s: Scene) => { const p = s.place(e); const h = s.hear(p.x, p.y, p.z); return { pan: h.pan, gain: Math.max(0.45, h.gain) }; };
      const note = (t: number, k: number) => this.chord(t)[k % 5]! + 12;
      if (e.a === 'test') {
        add(e.t, (at) => { for (let k = 0; k < 4; k++) this.bar(at + k * 0.13, 60, 0.05 + k * 0.012); });
        const t = verdictAt(e);
        if (e.v === 'fail') {
          red ??= { from: t, to: film.length }; if (!this.failing.includes(red)) this.failing.push(red);
          add(t, (at) => {
            this.tone(at, 196, 0.5, 0.17, { type: 'triangle', to: 185 }); this.tone(at + 0.2, 146.8, 0.9, 0.17, { type: 'triangle', to: 110 });
            this.puff(at, 900, 1.1, 0.16, { type: 'lowpass', to: 60 }); this.tone(at, 70, 0.6, 0.3, { to: 38 }); // power going down
          });
        } else if (e.v === 'pass') {
          if (red) { red.to = t; red = undefined; }
          add(t, (at) => {
            [60, 64, 67, 72, 76, 79].forEach((n, k) => this.bell(at + k * 0.07, n, 0.085, (k - 2.5) * 0.2));
            this.puff(at, 2500, 1.3, 0.07, { type: 'highpass', to: 9000, attack: 0.25, wet: 0.5 });
            for (let k = 0; k < 14; k++) this.puff(at + 0.12 + this.random[k]! * 1.1, 1900 + this.random[k + 20]! * 1800, 0.05, 0.05, { q: 3, pan: this.random[k + 40]! * 1.6 - 0.8, wet: 0.3 }); // applause
          });
        }
        continue;
      }
      if (e.x) { add(e.t + 0.1, (at, s) => { const h = heard(s); this.tone(at, 165, 0.18, 0.12 * h.gain, { type: 'triangle', to: 120, pan: h.pan }); this.tone(at + 0.12, 124, 0.25, 0.12 * h.gain, { type: 'triangle', to: 92, pan: h.pan }); }); continue; }
      switch (e.a) {
        case 'read': add(e.t, (at, s) => { if (!this.rested('page', at, 0.13)) return; const h = heard(s); this.puff(at, 2600, 0.13, 0.055 * h.gain, { to: 5200, q: 0.8, attack: 0.05, pan: h.pan }); this.bar(at, note(e.t, 2 + (i % 3)) + 12, 0.022 * h.gain, h.pan); }); break;
        case 'edit': add(e.t, (at, s) => { const h = heard(s); this.bar(at, note(e.t, i), 0.085 * h.gain, h.pan); if (e.d > 0.5) this.bar(at + 0.18, note(e.t, i + 2), 0.055 * h.gain, h.pan); }); break;
        case 'create': {
          add(e.t, (at, s) => { if (!this.rested('crane', at, 0.5)) return; const h = heard(s); this.tone(at, 92, Math.max(0.3, e.d * 0.45), 0.035 * h.gain, { type: 'sawtooth', to: 74, attack: 0.08, pan: h.pan, wet: 0.2 }); });
          add(e.t + e.d * 0.45, (at, s) => { if (!this.rested('thud', at, 0.12)) return; const h = heard(s); this.tone(at, 110, 0.32, 0.36 * h.gain, { to: 42, pan: h.pan }); this.puff(at, 700, 0.2, 0.15 * h.gain, { type: 'lowpass', to: 180, pan: h.pan }); this.bar(at + 0.03, note(e.t, i), 0.09 * h.gain, h.pan); this.bar(at + 0.13, note(e.t, i + 1) + 12, 0.06 * h.gain, h.pan); });
          break;
        }
        case 'delegate': add(e.t, (at) => { this.puff(at, 1800, 0.18, 0.09, { to: 4200, q: 0.7, attack: 0.05 }); this.bar(at + 0.05, note(e.t, 2), 0.09, -0.1); this.bar(at + 0.15, note(e.t, 4), 0.09, 0.1); }); break;
        case 'report': add(e.t + 2.8, (at) => { this.puff(at, 3600, 0.16, 0.08, { to: 1700, q: 0.7, attack: 0.03 }); this.bar(at + 0.04, note(e.t, 4), 0.08, 0.1); this.bar(at + 0.14, note(e.t, 3), 0.08); this.bar(at + 0.26, note(e.t, 1) + 12, 0.09, -0.1); }); break;
        case 'commit': add(e.t + 0.2, (at) => { this.puff(at, 700, 1.5, 0.11, { to: 3800, q: 0.9, attack: 0.5, wet: 0.5 }); this.bell(at, 79, 0.05); this.bell(at + 0.14, 84, 0.05); }); break;
        default: add(e.t, (at, s) => { if (!this.rested('blip', at, 0.2)) return; const h = heard(s); this.tone(at, 880, 0.05, 0.03 * h.gain, { type: 'triangle', pan: h.pan }); this.tone(at + 0.07, 1174, 0.06, 0.03 * h.gain, { type: 'triangle', pan: h.pan }); });
      }
    }
    for (const c of film.chapters.slice(1)) add(c.t, (at) => { this.bell(at, 72, 0.05, -0.2, 2.2); this.bell(at + 0.2, 67, 0.05, 0.2, 2.4); });
    // The same moments as the fireworks in life.ts.
    if (film.events.findLast((e) => e.v === 'pass' || e.v === 'fail')?.v === 'pass') for (let b = 0; b < 8; b++) add(film.length - 4.1 + b * 0.42, (at) => {
      const pan = this.random[b + 60]! * 1.4 - 0.7;
      this.tone(at, 82, 0.5, 0.2, { to: 34, pan, wet: 0.7 }); this.puff(at, 1100, 0.7, 0.11, { type: 'lowpass', to: 160, pan, wet: 0.8 });
      for (let k = 0; k < 9; k++) this.puff(at + 0.25 + this.random[b * 9 + k]! * 0.8, 5200, 0.03, 0.03, { type: 'highpass', pan: pan + this.random[k]! * 0.4 - 0.2, wet: 0.4 });
    });
    for (let bar = 0; bar * BAR < film.length; bar++) add(bar * BAR, (at) => {
      // A warm chord in the far background keeps the scenes together.
      this.chord(bar * BAR + 0.01).forEach((n, k) => {
        const osc = this.ctx.createOscillator(); const soft = this.ctx.createBiquadFilter(); const gain = this.ctx.createGain();
        osc.type = 'triangle'; osc.frequency.value = hertz(n); osc.detune.value = (k - 2) * 3; soft.type = 'lowpass'; soft.frequency.value = 520;
        gain.gain.setValueAtTime(0.0001, at); gain.gain.linearRampToValueAtTime(k ? 0.0095 : 0.015, at + 2.2); gain.gain.setTargetAtTime(0.0001, at + BAR, 1.1);
        osc.connect(soft).connect(gain); this.end(osc, gain, (k - 2) * 0.25, 0.6); osc.start(at); osc.stop(at + BAR + 5);
      });
    });
    this.cues.sort((a, b) => a.t - b.t);
  }

  /** Plays everything between two moments of the film. `at` is the time on the audio clock. */
  advance(from: number, to: number, scene: Scene, at = this.ctx.currentTime + 0.01, speed = 1) {
    for (const cue of this.cues) { if (cue.t > to) break; if (cue.t > from || (from === 0 && cue.t === 0)) cue.play(at + (cue.t - from) / speed, scene); }

    const day = 1 - scene.night;
    const slow = 0.5 + 0.5 * Math.sin(to * 0.31) * Math.sin(to * 0.13 + 1);
    this.wind.gain.setTargetAtTime(0.012 + 0.02 * slow, at, 0.4);
    this.hum.gain.setTargetAtTime(mix(0.075, 0.04, scene.night), at, 0.6);
    this.car.gain.gain.setTargetAtTime(scene.car.near ** 2 * 0.075, at, 0.12);
    this.car.pan.pan.setTargetAtTime(clamp(scene.car.pan, -0.8, 0.8), at, 0.1);
    this.car.tone.frequency.setTargetAtTime(220 + scene.car.near * 260, at, 0.1);

    // Birds by day, crickets by night, each on its own little timetable.
    const slot = Math.floor(to / 0.55);
    if (slot !== Math.floor(from / 0.55) && this.rested('nature', at, 0.3)) {
      const r = this.random[(slot * 13) % 997]!; const r2 = this.random[(slot * 29 + 7) % 997]!;
      if (r < 0.42 * day) {
        const pan = r2 * 1.7 - 0.85; const f = 2500 + r2 * 1900; const n = 2 + Math.floor(r * 8);
        for (let k = 0; k < n; k++) this.tone(at + k * (0.085 + r2 * 0.05), f * (1 + (k % 2) * 0.12), 0.07, 0.013 + r2 * 0.008, { to: f * (k % 2 ? 0.86 : 1.25), attack: 0.012, pan, wet: 0.7 });
      } else if (r < 0.75 * scene.night) for (let k = 0; k < 4; k++) this.tone(at + k * 0.045, 4300 + r2 * 500, 0.032, 0.009, { attack: 0.008, pan: r2 * 1.6 - 0.8, wet: 0.3 });
    }

    let typing = 0;
    for (const [p, pose] of scene.cast) {
      const { pan, gain } = scene.hear(pose.x, pose.y, pose.z);
      // Two steps per stride.
      const step = pose.walking ? Math.floor((pose.walked / STRIDE) * 2) : -1; const before = this.steps.get(p) ?? -1;
      this.steps.set(p, step);
      if (step > 0 && step !== before && this.rested('step', at, 0.055)) { const left = step % 2; this.puff(at, left ? 520 : 610, 0.055, 0.17 * gain, { type: 'lowpass', to: 190, pan }); this.puff(at, 2300, 0.02, 0.02 * gain, { pan }); }
      if (pose.riding && !this.riding.has(p)) { this.riding.add(p); if (this.rested('lift', at, 0.6)) { this.tone(at, 170, 0.8, 0.022 * gain, { type: 'triangle', to: 235, attack: 0.15, pan }); this.bell(at, 88, 0.02 * gain, pan, 0.7); } } else if (!pose.riding) this.riding.delete(p);
      if (pose.working && gain > 0.35 && typing < 2) {
        typing++;
        const key = Math.floor(to * 13 + p.seat * 0.37); const r = this.random[(key * 7 + p.seat * 31) % 997]!;
        if (key !== Math.floor(from * 13 + p.seat * 0.37) && r > 0.35 && Math.sin(to * 1.3 + p.seat * 3.57) > -0.55) this.puff(at + r * 0.02, 1700 + r * 1500, 0.022, 0.08 * gain * (0.3 + 0.7 * scene.near), { q: 1.6, pan, wet: 0.08 });
      }
    }
  }

  /** Small answers to the viewer's own clicks. */
  hello() { const at = this.ctx.currentTime + 0.01; this.tone(at, 520, 0.12, 0.1, { to: 820 }); this.tone(at + 0.11, 700, 0.16, 0.1, { to: 1050 }); }
  click() { this.puff(this.ctx.currentTime + 0.005, 1500, 0.03, 0.07, { q: 1.2, wet: 0.05 }); }
}
