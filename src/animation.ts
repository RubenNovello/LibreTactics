import { AppState, Keyframe, PlayerObject, SceneObject, Vec2 } from './types';
import { uid } from './types';

export interface AnimationHandle {
  stop(): void;
}

const MovableKinds = ['player', 'equipment'];

export function isMovable(o: SceneObject): boolean {
  return MovableKinds.includes(o.kind);
}

export function captureKeyframe(state: AppState): Keyframe {
  const positions: Record<string, Vec2> = {};
  const rotations: Record<string, number> = {};
  for (const o of state.objects) {
    if (!isMovable(o)) continue;
    positions[o.id] = { ...o.pos };
    rotations[o.id] = o.rotation;
  }
  return { id: uid(), durationMs: 900, positions, rotations };
}

export function applyKeyframe(state: AppState, frame: Keyframe): AppState {
  const next = JSON.parse(JSON.stringify(state)) as AppState;
  for (const o of next.objects) {
    if (o.kind === 'drawing') continue;
    const p = frame.positions[o.id];
    if (p) o.pos = { ...p };
    const r = frame.rotations[o.id];
    if (r !== undefined) o.rotation = r;
  }
  return next;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function easeInOut(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

export function interpolate(state: AppState, from: Keyframe, to: Keyframe, t: number): AppState {
  const next = JSON.parse(JSON.stringify(state)) as AppState;
  const k = easeInOut(Math.min(1, Math.max(0, t)));
  for (const o of next.objects) {
    if (o.kind === 'drawing') continue;
    const a = from.positions[o.id];
    const b = to.positions[o.id];
    if (a && b) o.pos = { x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k) };
    const ra = from.rotations[o.id];
    const rb = to.rotations[o.id];
    if (ra !== undefined && rb !== undefined) {
      let d = rb - ra;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      o.rotation = ra + d * k;
    }
  }
  return next;
}

export function shortestRotationDelta(a: PlayerObject, target: number): number {
  let d = target - a.rotation;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export class Playback {
  private raf = 0;
  private startTime = 0;
  private segmentIndex = 0;
  private segmentStart = 0;
  playing = false;

  constructor(
    private state: AppState,
    private render: (s: AppState) => void,
    private options: { speed: number; loop: boolean; onFinish?: () => void }
  ) {}

  start(): void {
    const frames = this.state.keyframes;
    if (frames.length < 2) {
      this.options.onFinish?.();
      return;
    }
    this.playing = true;
    this.segmentIndex = 0;
    this.segmentStart = performance.now();
    const tick = (now: number): void => {
      if (!this.playing) return;
      const frames = this.state.keyframes;
      const seg = frames[Math.min(this.segmentIndex, frames.length - 2)];
      const next = frames[this.segmentIndex + 1];
      const duration = Math.max(50, seg.durationMs / this.options.speed);
      const t = (now - this.segmentStart) / duration;
      if (t >= 1) {
        this.segmentIndex++;
        this.segmentStart = now;
        if (this.segmentIndex >= frames.length - 1) {
          if (this.options.loop) {
            this.segmentIndex = 0;
            this.render(applyKeyframe(this.state, frames[frames.length - 1]));
          } else {
            this.playing = false;
            this.render(applyKeyframe(this.state, frames[frames.length - 1]));
            this.options.onFinish?.();
            return;
          }
        }
        this.render(applyKeyframe(this.state, frames[this.segmentIndex]));
      } else {
        this.render(interpolate(this.state, seg, next, t));
      }
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  stop(): void {
    this.playing = false;
    cancelAnimationFrame(this.raf);
  }
}

// ------------------------------------------------------------- video export

function loadOverlayImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

export async function exportWebM(
  canvas: HTMLCanvasElement,
  state: AppState,
  render: (s: AppState) => void,
  speed: number,
  loop: boolean,
  loops = 2,
  logo?: string | null
): Promise<void> {
  const out = document.createElement('canvas');
  out.width = canvas.width;
  out.height = canvas.height;
  const octx = out.getContext('2d');
  const logoImg = logo && octx ? await loadOverlayImage(logo) : null;
  const renderFrame = (s: AppState): void => {
    render(s);
    if (!octx) return;
    octx.drawImage(canvas, 0, 0, out.width, out.height);
    if (logoImg && logoImg.naturalWidth && logoImg.naturalHeight) {
      const h = out.height * 0.09;
      const w = (logoImg.naturalWidth / logoImg.naturalHeight) * h;
      const margin = out.width * 0.02;
      octx.drawImage(logoImg, out.width - w - margin, out.height - h - margin, w, h);
    }
  };
  const stream = out.captureStream(30);
  const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
    ? 'video/webm;codecs=vp9'
    : 'video/webm';
  const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6_000_000 });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };
  const done = new Promise<void>((resolve) => {
    recorder.onstop = () => resolve();
  });
  recorder.start();

  const frames = state.keyframes;
  if (frames.length >= 2) {
    const loopsToDo = loop ? loops : 1;
    for (let l = 0; l < loopsToDo; l++) {
      for (let i = 0; i < frames.length - 1; i++) {
        const seg = frames[i];
        const next = frames[i + 1];
        const duration = Math.max(50, seg.durationMs / speed);
        const start = performance.now();
        await new Promise<void>((resolve) => {
          const tick = (now: number): void => {
            const t = (now - start) / duration;
            if (t >= 1) {
              renderFrame(applyKeyframe(state, next));
              resolve();
            } else {
              renderFrame(interpolate(state, seg, next, t));
              requestAnimationFrame(tick);
            }
          };
          requestAnimationFrame(tick);
        });
      }
    }
  }

  recorder.stop();
  await done;
  stream.getTracks().forEach((tr) => tr.stop());
  const blob = new Blob(chunks, { type: 'video/webm' });
  downloadBlob(blob, `libretactics-${stamp()}.webm`);
}

export function stamp(): string {
  const d = new Date();
  const p = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function downloadText(text: string, filename: string): void {
  downloadBlob(new Blob([text], { type: 'application/json' }), filename);
}
