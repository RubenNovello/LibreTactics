import { AppState, SceneObject, Vec2 } from './types';

const STORAGE_KEY = 'libretactics:autosave';

export class Store {
  private state: AppState;
  private undoStack: string[] = [];
  private redoStack: string[] = [];
  private listeners: Array<(s: AppState) => void> = [];

  constructor(initial?: AppState) {
    this.state = initial ?? this.defaultState();
  }

  defaultState(): AppState {
    return {
      objects: [],
      pitch: {
        sport: 'football',
        variant: 'full',
        zones: 'none',
        style: 'grass-stripes',
        showLines: true,
        showGoals: true
      },
      camera: 'broadcast',
      keyframes: []
    };
  }

  get(): AppState {
    return this.state;
  }

  subscribe(fn: (s: AppState) => void): () => void {
    this.listeners.push(fn);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== fn);
    };
  }

  private emit(): void {
    for (const l of this.listeners) l(this.state);
  }

  update(mutator: (s: AppState) => void, options?: { silent?: boolean }): void {
    const snapshot = JSON.stringify(this.state);
    const next = JSON.parse(snapshot) as AppState;
    mutator(next);
    this.state = next;
    if (!options?.silent) {
      this.undoStack.push(snapshot);
      if (this.undoStack.length > 100) this.undoStack.shift();
      this.redoStack = [];
      this.save();
    }
    this.emit();
  }

  replaceState(s: AppState): void {
    const snapshot = JSON.stringify(this.state);
    this.state = s;
    this.undoStack.push(snapshot);
    this.redoStack = [];
    this.save();
    this.emit();
  }

  undo(): void {
    const snap = this.undoStack.pop();
    if (!snap) return;
    this.redoStack.push(JSON.stringify(this.state));
    this.state = JSON.parse(snap) as AppState;
    this.save();
    this.emit();
  }

  redo(): void {
    const snap = this.redoStack.pop();
    if (!snap) return;
    this.undoStack.push(JSON.stringify(this.state));
    this.state = JSON.parse(snap) as AppState;
    this.save();
    this.emit();
  }

  add(obj: SceneObject): void {
    this.update((s) => {
      s.objects.push(obj);
    });
  }

  getObject(id: string): SceneObject | undefined {
    return this.state.objects.find((o) => o.id === id);
  }

  serialize(): string {
    return JSON.stringify({ app: 'LibreTactics', version: 1, state: this.state }, null, 2);
  }

  loadSerialized(text: string): boolean {
    try {
      const data = JSON.parse(text) as { app?: string; state?: AppState };
      if (data.app !== 'LibreTactics' || !data.state) return false;
      if (!data.state.pitch.sport) data.state.pitch.sport = 'football';
      this.replaceState(data.state);
      return true;
    } catch {
      return false;
    }
  }

  save(): void {
    try {
      localStorage.setItem(STORAGE_KEY, this.serialize());
    } catch {
      /* storage unavailable */
    }
  }

  loadAutosave(): boolean {
    try {
      const text = localStorage.getItem(STORAGE_KEY);
      if (!text) return false;
      return this.loadSerialized(text);
    } catch {
      return false;
    }
  }
}

export function centroid(objects: SceneObject[]): Vec2 {
  if (objects.length === 0) return { x: 0, y: 0 };
  let x = 0;
  let y = 0;
  for (const o of objects) {
    x += o.pos.x;
    y += o.pos.y;
  }
  return { x: x / objects.length, y: y / objects.length };
}
