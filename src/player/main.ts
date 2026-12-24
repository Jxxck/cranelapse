import { WebGLRenderer } from 'three';
import type { Film, FilmEvent, Lang } from '../film/types.ts';
import { Director } from './camera.ts';
import { Vector3 } from 'three';
import { Finish } from './finish.ts';
import { City } from './city.ts';
import { drawSkyline } from './skyline.ts';
import { Sound, type Scene } from './sound.ts';
import { Bubbles } from './bubbles.ts';
import { KERB } from './campus.ts';
import { clamp, lastBefore, verdictAt } from './state.ts';
import { clock, duration, summary, team, words } from './text.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const film = JSON.parse($('film').textContent!) as Film;
const query = new URLSearchParams(location.search);

const lang: Lang = query.get('lang') === 'de' ? 'de' : query.get('lang') === 'en' ? 'en' : film.lang;
const text = words[lang];
const hex = (key: string) => (/^[0-9a-f]{6}$/i.test(query.get(key) ?? '') ? `#${query.get(key)}` : undefined);
const accent = hex('accent') ?? '#f2b632';
for (const key of ['accent', 'ink', 'paper']) { const c = hex(key); if (c) document.documentElement.style.setProperty(`--${key}`, c); }
document.documentElement.lang = lang;

const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const verdicts = film.events.filter((e) => e.v === 'pass' || e.v === 'fail');
const ui = {
  stage: $('stage'), canvas: $<HTMLCanvasElement>('view'), board: $('board'), start: $<HTMLButtonElement>('start'),
  play: $<HTMLButtonElement>('play'), speed: $<HTMLButtonElement>('speed'), full: $<HTMLButtonElement>('full'), sound: $<HTMLButtonElement>('sound'),
  previous: $<HTMLButtonElement>('previous'), next: $<HTMLButtonElement>('next'),
  seek: $<HTMLInputElement>('seek'), skyline: $<HTMLCanvasElement>('skyline'),
  chapter: $('chapter'), clock: $('time'), sign: $('sign'), live: $('live'),
};

function boot() {
  let renderer: WebGLRenderer;
  try {
    renderer = new WebGLRenderer({ canvas: ui.canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: query.has('still') });
  } catch {
    $('facts').textContent = text.noWebgl;
    ui.start.hidden = true;
    document.body.classList.add('no-webgl');
    return;
  }
  const finish = new Finish(renderer);
  const city = new City(film, accent, renderer, lang);
  const director = new Director(film, city.radius, city.center, (e) => {
    if (e.f !== undefined) {
      const { house, level } = city.campus.rooms[e.f]!;
      const h = city.campus.houses[house]!;
      return { x: h.x, y: KERB + 1 + level * 1.8, z: h.z + 1, zoom: e.a === 'read' ? 0.7 : 1 };
    }
    return { x: 0, y: 1.8, z: e.a === 'delegate' ? -1.6 : -3, zoom: e.a === 'delegate' ? 0.95 : 0.6 };
  }, calm);
  const bubbles = new Bubbles($('bubbles'), film, city.crew, lang);

  // Sound starts with the first click on play. A page that starts the film by itself stays silent.
  let muted = query.get('sound') === '0' || query.get('autoplay') === '1';
  let speaker: { ctx: AudioContext; sound: Sound } | undefined;
  let hush = 0;
  const spot = new Vector3();
  const scene = (at: number, cast: Scene['cast']): Scene => {
    const far = director.distance;
    const car = city.traffic.near(at, director.camera.position.x, director.camera.position.z);
    return {
      cast, night: city.sky.night, near: clamp(26 / far - 0.35), car: { near: clamp(1 - car.distance / (far * 1.1)), pan: car.x / 14 },
      hear(x, y, z) {
        spot.set(x, y, z).project(director.camera);
        const off = Math.max(Math.abs(spot.x), Math.abs(spot.y));
        return { pan: clamp(spot.x, -1, 1) * 0.7, gain: clamp(20 / far) * (1 - 0.8 * clamp(off - 0.75)) };
      },
      place(e) { const h = e.f === undefined ? undefined : city.campus.houses[city.campus.rooms[e.f]!.house]; return h ? { x: h.x, y: 2, z: h.z } : { x: 0, y: 1, z: 0 }; },
    };
  };
  function listen(ended = false) {
    clearTimeout(hush);
    if (muted || calm || !playing) {
      if (!speaker) return;
      // The last chord may ring out.
      speaker.sound.volume(0, ended ? 0.7 : 0.05);
      hush = window.setTimeout(() => void speaker?.ctx.suspend(), ended ? 3200 : 260);
      return;
    }
    if (!speaker) { try { const ctx = new AudioContext({ latencyHint: 'interactive' }); speaker = { ctx, sound: new Sound(ctx, film) }; } catch { return; } }
    void speaker.ctx.resume();
    speaker.sound.volume(1.7);
  }

  let t = film.length;
  let playing = false;
  let started = false;
  let speed = 1;
  let queued = 0;
  let last = 0;
  let onScreen = true;
  let shown: FilmEvent | undefined | null = null;
  let slide = 0;

  // With reduced motion the film becomes a slide show: the end of each chapter, and each test result.
  const slides = [...new Set([
    ...film.chapters.map((_, i) => (film.chapters[i + 1]?.t ?? film.length) - 0.05),
    ...film.events.filter((e) => e.v === 'pass' || e.v === 'fail').map((e) => Math.min(film.length, e.t + e.d - 0.02)),
  ])].sort((a, b) => a - b);

  const request = () => { if (!queued) queued = requestAnimationFrame(frame); };

  function frame(now: number) {
    queued = 0;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (playing && !calm) {
      const before = t;
      t = Math.min(film.length, t + dt * speed);
      if (t >= film.length) stop(true);
      render(now / 1000);
      if (speaker?.ctx.state === 'running' && !muted) speaker.sound.advance(before, t, scene(t, city.cast), undefined, speed);
      judge(now);
    } else render(now / 1000);
    if ((playing && !calm) || city.greeting(now / 1000)) request();
  }

  /** Slow machines get a simpler picture instead of a stutter. */
  let ratio = Math.min(2, devicePixelRatio || 1);
  const pace = { since: 0, frames: 0 };
  function judge(now: number) {
    if (now - pace.since > 5000) { pace.since = now; pace.frames = 0; }
    if (++pace.frames < 40) return;
    const each = (now - pace.since) / pace.frames;
    pace.since = now; pace.frames = 0;
    if (each < 27) return;
    if (ratio > 1.25) ratio = Math.max(1, ratio * 0.75); else if (finish.shaded) finish.shaded = false; else if (ratio > 0.7) ratio *= 0.8; else return;
    resize();
  }

  function render(now = 0) {
    // The poster board covers a corner, so the city steps aside.
    const wide = ui.stage.clientWidth > 760;
    const poster = !ui.board.hidden && !document.body.classList.contains('still');
    director.shift = poster ? (wide ? { x: 0.17, y: 0 } : { x: 0, y: 0.2 }) : { x: 0, y: 0 };
    director.update(t);
    city.update(t, director.distance, now);
    finish.render(city.scene, director.camera, director.distance, city.sky.night);
    ui.stage.classList.toggle('night', city.sky.night > 0.35);
    drawSkyline(ui.skyline, film, t);
    if (document.activeElement !== ui.seek || playing) ui.seek.value = String(t);
    const c = Math.max(0, lastBefore(film.chapters, t));
    const chapter = `${c + 1}/${film.chapters.length}  ${film.chapters[c]?.title ?? ''}`;
    if (ui.chapter.textContent !== chapter) ui.chapter.textContent = chapter;
    ui.seek.setAttribute('aria-valuetext', `${Math.round(t)} s, ${film.chapters[c]?.title ?? ''}`);
    ui.clock.textContent = clock(city.state.realTime(t));
    bubbles.update(t, director.camera, ui.stage.clientWidth, ui.stage.clientHeight, poster);
    sign();
  }

  /** The big sign is for test results only. Everything else is said by the figures. */
  function sign() {
    const e = verdicts.findLast((v) => verdictAt(v) <= t);
    const show = e && t < e.t + e.d + 0.5 && t < film.length - 3 ? e : undefined;
    if (show === shown) return;
    shown = show;
    ui.sign.hidden = !show;
    if (!show) return;
    ui.sign.dataset.kind = show.v;
    ui.sign.textContent = ui.live.textContent = show.v === 'pass' ? text.pass : text.fail;
  }

  let timer = 0;
  function play() {
    if (!started || t >= film.length) { if (t >= film.length) { t = 0; slide = 0; } started = true; }
    ui.board.hidden = true;
    playing = true;
    label();
    listen();
    if (calm) { step(); return; }
    last = performance.now();
    request();
  }
  function step() {
    clearTimeout(timer);
    if (!playing) return;
    if (slide >= slides.length) { t = film.length; stop(true); request(); return; }
    t = slides[slide++]!;
    request();
    timer = window.setTimeout(step, 2600 / speed);
  }
  function stop(ended = false) {
    playing = false;
    clearTimeout(timer);
    listen(ended);
    if (ended) { ui.start.querySelector('span')!.textContent = text.again; ui.board.hidden = false; }
    label();
  }
  function label() {
    ui.play.setAttribute('aria-label', playing ? text.pause : text.play);
    ui.play.title = playing ? text.pause : text.play;
    ui.play.classList.toggle('on', playing);
  }
  function seek(to: number) {
    t = clamp(to, 0, film.length);
    slide = Math.max(0, slides.findIndex((s) => s > t));
    started = true;
    ui.board.hidden = t < film.length;
    if (calm && playing) timer = window.setTimeout(step, 2600 / speed);
    request();
  }
  function jump(direction: number) {
    const c = Math.max(0, lastBefore(film.chapters, t));
    const back = direction < 0 && t - (film.chapters[c]?.t ?? 0) > 1.5 ? 0 : direction;
    const to = film.chapters[c + back];
    seek(to ? to.t + 0.01 : direction < 0 ? 0 : film.length);
  }

  function resize() {
    const { clientWidth: w, clientHeight: h } = ui.stage;
    if (!w || !h) return;
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
    finish.resize();
    director.resize(w, h);
    // A photo cannot wait for the next animation frame.
    if (query.has('still')) render(); else request();
  }

  ui.start.onclick = play;
  ui.play.onclick = () => { if (playing) stop(); else play(); };
  ui.previous.onclick = () => jump(-1);
  ui.next.onclick = () => jump(1);
  const showSound = () => { const say = muted ? text.unmute : text.mute; ui.sound.classList.toggle('muted', muted); ui.sound.setAttribute('aria-label', say); ui.sound.title = say; };
  ui.sound.onclick = () => { muted = !muted; showSound(); listen(); };
  ui.sound.hidden = calm;
  showSound();
  ui.speed.onclick = () => {
    const speeds = [1, 2, 4, 0.5];
    speed = speeds[(speeds.indexOf(speed) + 1) % speeds.length]!;
    ui.speed.textContent = `${lang === 'de' ? String(speed).replace('.', ',') : speed}×`;
    ui.speed.setAttribute('aria-label', `${text.speed} ${speed}×`);
  };
  ui.seek.max = String(film.length);
  ui.seek.oninput = () => seek(Number(ui.seek.value));
  if (document.fullscreenEnabled) ui.full.onclick = () => { void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()); };
  else ui.full.hidden = true;

  addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const onButton = e.target instanceof HTMLButtonElement;
    if (e.key === ' ' && !onButton) { e.preventDefault(); ui.play.click(); }
    else if (e.key.toLowerCase() === 'm' && !calm) ui.sound.click();
    else if (e.key === 'ArrowRight' && e.target !== ui.seek) seek(t + 3);
    else if (e.key === 'ArrowLeft' && e.target !== ui.seek) seek(t - 3);
  });

  // Dragging turns the city. The wheel and vertical swipes stay with the page around it.
  let drag: { x: number; y: number; far: number } | undefined;
  ui.canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, far: 0 }; ui.canvas.setPointerCapture(e.pointerId); });
  ui.canvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    director.yaw -= (e.clientX - drag.x) * 0.006;
    if (e.pointerType === 'mouse') director.tilt = clamp(director.tilt + (e.clientY - drag.y) * 0.004, -0.5, 0.8);
    drag = { x: e.clientX, y: e.clientY, far: drag.far + Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) };
    request();
  });
  ui.canvas.addEventListener('pointercancel', () => { drag = undefined; });
  ui.canvas.addEventListener('pointerup', (e) => {
    const tap = drag && drag.far < 6; drag = undefined;
    if (!tap || calm) return;
    // Tap someone and they wave back.
    const box = ui.canvas.getBoundingClientRect();
    const seat = city.find(((e.clientX - box.left) / box.width) * 2 - 1, 1 - ((e.clientY - box.top) / box.height) * 2, director.camera);
    if (seat < 0) return;
    city.greet(seat, performance.now() / 1000);
    if (!muted && playing) speaker?.sound.hello();
    request();
  });
  ui.canvas.addEventListener('dblclick', () => { director.yaw = director.tilt = 0; request(); });

  // Out of sight, no frames. This also works inside an iframe.
  const sleep = () => { if (playing && (!onScreen || document.hidden)) { stop(); } };
  new IntersectionObserver(([entry]) => { onScreen = entry!.isIntersecting; sleep(); if (onScreen) request(); }).observe(ui.stage);
  document.addEventListener('visibilitychange', sleep);
  new ResizeObserver(resize).observe(ui.stage);
  ui.canvas.addEventListener('webglcontextrestored', request);

  label();
  resize();
  render();

  const chapter = Number(query.get('chapter'));
  if (chapter >= 1 && film.chapters[chapter - 1]) seek(film.chapters[chapter - 1]!.t + 0.01);
  if (query.has('t')) seek(Number(query.get('t')) || 0);
  if (query.has('still')) { document.body.classList.add('still'); resize(); render(); }
  else if (query.get('autoplay') === '1' && !calm) play();
  // For scripts that film the player frame by frame.
  Object.assign(window, { cranelapse: {
    film, render: (at: number) => { seek(at); render(); },
    /** The whole soundtrack as two channels of samples, made faster than real time. */
    async soundtrack(rate = 44100): Promise<{ rate: number; channels: Float32Array[] }> {
      const ctx = new OfflineAudioContext(2, Math.ceil(film.length * rate), rate);
      const sound = new Sound(ctx, film);
      sound.volume(1.7);
      const step = 1 / 30;
      const second = (n: number) => { for (let i = n * 30; i < (n + 1) * 30 && i * step < film.length; i++) {
        const [from, to] = [i * step, (i + 1) * step];
        director.update(to); city.sky.update(to / film.length, director.distance);
        const cast: Scene['cast'] = new Map();
        for (const p of city.crew.people) { const pose = city.crew.pose(p, to); if (pose) cast.set(p, pose); }
        sound.advance(from, to, scene(to, cast), from + 0.02);
      } };
      // Second by second, so that only what is audible has to be computed.
      second(0);
      for (let n = 1; n < film.length; n++) void ctx.suspend(n).then(() => { second(n); return ctx.resume(); });
      const made = await ctx.startRendering();
      render();
      return { rate, channels: [made.getChannelData(0), made.getChannelData(1)] };
    },
  } });
}

$('clock-label').textContent = text.real;
$('title').textContent = film.title;
$('facts').textContent = [team(film, lang), summary(film.events, lang)].filter(Boolean).join(' ');
$('span').textContent = lang === 'de'
  ? `${duration(film.real, lang)} Arbeit in ${Math.round(film.length)} Sekunden.`
  : `${duration(film.real, lang)} of work in ${Math.round(film.length)} seconds.`;
ui.start.querySelector('span')!.textContent = text.watch;
ui.seek.setAttribute('aria-label', text.timeline);
ui.speed.setAttribute('aria-label', `${text.speed} 1×`);
for (const [button, label] of [[ui.previous, text.previous], [ui.next, text.next], [ui.full, text.fullscreen]] as const) {
  button.setAttribute('aria-label', label); button.title = label;
}
// Folder names are drawn into textures, so the font has to be there first.
void document.fonts.load('600 56px Mona').catch(() => {}).then(boot);
