import * as THREE from 'three';
import {
  AppState,
  EquipmentObject,
  GOAL_DEPTH,
  GOAL_HEIGHT,
  GOAL_WIDTH,
  PITCH_LENGTH,
  PITCH_WIDTH,
  PlayerObject,
  SceneObject,
  Vec2,
  pitchDims
} from './types';

export interface CameraPreset {
  id: string;
  labelKey: string;
  pos: [number, number, number]; // x, height, z
  target: [number, number, number];
  fov?: number;
}

// In the 3D scene the pitch lies on the XZ plane: world (x, y) -> (x, 0, -y).
export const CAMERA_PRESETS: CameraPreset[] = [
  { id: 'top', labelKey: 'camTop', pos: [0, 88, 0.01], target: [0, 0, 0], fov: 45 },
  { id: 'broadcast', labelKey: 'camBroadcast', pos: [0, 46, 74], target: [0, 0, 0], fov: 50 },
  { id: 'behind-goal', labelKey: 'camBehindGoal', pos: [0, 12, 66], target: [0, 2, -10], fov: 55 },
  { id: 'sideline', labelKey: 'camSideline', pos: [0, 18, 52], target: [0, 1, 0], fov: 55 },
  { id: 'gk-left', labelKey: 'camGkLeft', pos: [-38, 14, 30], target: [-30, 1, 0], fov: 55 },
  { id: 'gk-right', labelKey: 'camGkRight', pos: [38, 14, 30], target: [30, 1, 0], fov: 55 },
  { id: 'closeup', labelKey: 'camCloseup', pos: [10, 9, 22], target: [0, 1, 0], fov: 60 },
  { id: 'corner', labelKey: 'camCorner', pos: [-48, 22, -38], target: [10, 1, 10], fov: 55 }
];

export function presetById(id: string): CameraPreset {
  return CAMERA_PRESETS.find((p) => p.id === id) ?? CAMERA_PRESETS[1];
}

interface Entry {
  obj: SceneObject;
  group: THREE.Group;
}

export class Renderer3D {
  canvas: HTMLCanvasElement;
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  raycaster = new THREE.Raycaster();
  groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private entries: Entry[] = [];
  private pitchGroup = new THREE.Group();

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#0b2b1a');
    this.scene.fog = new THREE.Fog('#0b2b1a', 120, 260);
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.5, 500);

    const hemi = new THREE.HemisphereLight('#ffffff', '#1c4a2c', 1.1);
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight('#fff8e8', 1.6);
    sun.position.set(60, 90, 40);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -80;
    sun.shadow.camera.right = 80;
    sun.shadow.camera.top = 80;
    sun.shadow.camera.bottom = -80;
    this.scene.add(sun);

    this.scene.add(this.pitchGroup);
  }

  resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  applyCamera(id: string, scale = 1): void {
    const preset = presetById(id);
    const p = preset.pos;
    this.camera.position.set(p[0] * scale, p[1] * scale, p[2] * scale);
    const t = preset.target;
    this.camera.lookAt(t[0] * scale, t[1] * scale, t[2] * scale);
    if (preset.fov) {
      this.camera.fov = preset.fov;
      this.camera.updateProjectionMatrix();
    }
  }

  // ------------------------------------------------------------------ pitch

  private clearGroup(g: THREE.Group): void {
    for (const child of [...g.children]) {
      g.remove(child);
      disposeTree(child);
    }
  }

  buildPitch(state: AppState): void {
    this.clearGroup(this.pitchGroup);
    if (state.pitch.sport === 'volleyball') return this.buildVolleyball(state);
    if (state.pitch.sport === 'basketball') return this.buildBasketball(state);
    this.buildFootball(state);
  }

  private buildZones(state: AppState, len: number, halfW: number, x0: number): void {
    if (state.pitch.zones === 'none') return;
    const width = halfW * 2;
    const zoneMat = new THREE.MeshBasicMaterial({ color: '#ff8899', transparent: true, opacity: 0.85 });
    const vline = (x: number): void => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.16, width), zoneMat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, 0.03, 0);
      this.pitchGroup.add(m);
    };
    const fracs: number[] =
      state.pitch.zones === 'three'
        ? [1 / 3, 2 / 3]
        : state.pitch.zones === 'four'
          ? [0.25, 0.5, 0.75]
          : state.pitch.zones === 'halfspaces'
            ? [0.28, 0.72]
            : [1 / 3, 2 / 3];
    for (const f of fracs) vline(x0 + len * f);
    if (state.pitch.zones === 'positional') {
      for (const f of [1 / 3, 2 / 3]) {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(len, 0.16), zoneMat);
        m.rotation.x = -Math.PI / 2;
        m.position.set(0, 0.03, -halfW + width * f);
        this.pitchGroup.add(m);
      }
    }
  }

  private circleSegments(cx: number, cz: number, r: number, mat: THREE.Material, a0: number, a1: number, lw = 0.14): void {
    const segs = 48;
    for (let i = 0; i < segs; i++) {
      const t0 = a0 + ((a1 - a0) * i) / segs;
      const t1 = a0 + ((a1 - a0) * (i + 1)) / segs;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(r * (t1 - t0) + 0.06, lw), mat);
      m.rotation.x = -Math.PI / 2;
      m.rotation.z = (t0 + t1) / 2;
      m.position.set(cx + Math.cos((t0 + t1) / 2) * r, 0.02, cz + Math.sin((t0 + t1) / 2) * r);
      this.pitchGroup.add(m);
    }
  }

  private buildVolleyball(state: AppState): void {
    const D = pitchDims('volleyball');
    const white = state.pitch.style === 'white';
    const len = state.pitch.variant === 'full' ? D.length : state.pitch.variant === 'half' ? D.length / 2 : D.length / 3;
    const halfW = D.width / 2;
    const x0 = -len / 2;

    const apron = new THREE.Mesh(
      new THREE.PlaneGeometry(len + 24, D.width + 24),
      new THREE.MeshStandardMaterial({ color: white ? '#cccccc' : '#223a5e' })
    );
    apron.rotation.x = -Math.PI / 2;
    apron.position.y = -0.05;
    apron.receiveShadow = true;
    this.pitchGroup.add(apron);

    const court = new THREE.Mesh(
      new THREE.PlaneGeometry(len, D.width),
      new THREE.MeshStandardMaterial({ color: white ? '#f7f7f7' : '#2f7fa3' })
    );
    court.rotation.x = -Math.PI / 2;
    court.position.set(x0 + len / 2, 0, 0);
    court.receiveShadow = true;
    this.pitchGroup.add(court);

    const lineMat = new THREE.MeshBasicMaterial({ color: white ? '#222222' : '#ffffff' });
    const addLine = (x: number, z: number, w: number, h: number): void => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), lineMat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, 0.02, z);
      this.pitchGroup.add(m);
    };

    if (state.pitch.showLines) {
      addLine(x0 + len / 2, 0, len + 0.16, 0.08);
      addLine(x0 + len / 2, -halfW, len + 0.16, 0.08);
      addLine(x0 + len / 2, halfW, len + 0.16, 0.08);
      addLine(x0, 0, 0.08, D.width);
      addLine(0, 0, 0.14, D.width);
      for (const ax of [-3, 3]) {
        if (Math.abs(ax) < len / 2) addLine(ax, 0, 0.08, D.width);
      }
    }

    this.buildZones(state, len, halfW, x0);

    if (state.pitch.showGoals) {
      const postMat = new THREE.MeshStandardMaterial({ color: '#28323c' });
      for (const pz of [-halfW, halfW]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.55, 10), postMat);
        post.position.set(0, 1.275, pz);
        post.castShadow = true;
        this.pitchGroup.add(post);
      }
      const net = new THREE.Mesh(
        new THREE.PlaneGeometry(D.width, 1.0),
        new THREE.MeshBasicMaterial({ color: '#e8e8e8', transparent: true, opacity: 0.35, side: THREE.DoubleSide })
      );
      net.rotation.y = Math.PI / 2;
      net.position.set(0, 1.75, 0);
      this.pitchGroup.add(net);
      const tape = new THREE.Mesh(
        new THREE.BoxGeometry(0.06, 0.1, D.width),
        new THREE.MeshStandardMaterial({ color: '#ffffff' })
      );
      tape.position.set(0, 2.3, 0);
      this.pitchGroup.add(tape);
    }
  }

  private buildBasketball(state: AppState): void {
    const D = pitchDims('basketball');
    const white = state.pitch.style === 'white';
    const len = state.pitch.variant === 'full' ? D.length : state.pitch.variant === 'half' ? D.length / 2 : D.length / 3;
    const halfW = D.width / 2;
    const x0 = -len / 2;

    const apron = new THREE.Mesh(
      new THREE.PlaneGeometry(len + 16, D.width + 16),
      new THREE.MeshStandardMaterial({ color: white ? '#d5d5d5' : '#333a40' })
    );
    apron.rotation.x = -Math.PI / 2;
    apron.position.y = -0.05;
    apron.receiveShadow = true;
    this.pitchGroup.add(apron);

    const court = new THREE.Mesh(
      new THREE.PlaneGeometry(len, D.width),
      new THREE.MeshStandardMaterial({ color: white ? '#fbfbfb' : '#c68642' })
    );
    court.rotation.x = -Math.PI / 2;
    court.position.set(x0 + len / 2, 0, 0);
    court.receiveShadow = true;
    this.pitchGroup.add(court);

    const lineMat = new THREE.MeshBasicMaterial({ color: white ? '#222222' : '#ffffff' });
    const addLine = (x: number, z: number, w: number, h: number): void => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), lineMat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, 0.02, z);
      this.pitchGroup.add(m);
    };

    if (state.pitch.showLines) {
      addLine(x0 + len / 2, 0, len + 0.16, 0.08);
      addLine(x0 + len / 2, -halfW, len + 0.16, 0.08);
      addLine(x0 + len / 2, halfW, len + 0.16, 0.08);
      addLine(x0, 0, 0.08, D.width);
      addLine(0, 0, 0.08, D.width);
      this.circleSegments(0, 0, 1.8, lineMat, 0, Math.PI * 2, 0.08);

      const keyW = 4.9;
      const keyD = 5.8;
      const threeR = 6.75;
      for (const dir of [-1, 1]) {
        const bx = (dir * len) / 2;
        const inward = -dir;
        for (const s of [-1, 1]) {
          addLine(bx - (dir * keyD) / 2, (s * keyW) / 2, keyD, 0.08);
        }
        addLine(bx + inward * keyD, 0, 0.08, keyW);
        this.circleSegments(bx + inward * keyD, 0, 1.8, lineMat, 0, Math.PI * 2, 0.08);

        const cx = bx + inward * 1.575;
        const relx = -dir * 0.675;
        const sy = Math.sqrt(threeR * threeR - relx * relx);
        for (const s of [-1, 1]) {
          const px = cx + relx;
          addLine((bx + px) / 2, s * sy, Math.abs(bx - px), 0.08);
        }
        const a = Math.atan2(sy, Math.abs(relx));
        if (dir < 0) this.circleSegments(cx, 0, threeR, lineMat, -a, a, 0.08);
        else this.circleSegments(cx, 0, threeR, lineMat, Math.PI - a, Math.PI + a, 0.08);
      }
    }

    this.buildZones(state, len, halfW, x0);

    if (state.pitch.showGoals) {
      const postMat = new THREE.MeshStandardMaterial({ color: '#3c4650' });
      const boardMat = new THREE.MeshStandardMaterial({ color: '#f4f4f4', transparent: true, opacity: 0.85 });
      const rimMat = new THREE.MeshStandardMaterial({ color: '#e0642a' });
      for (const dir of [-1, 1]) {
        const bx = (dir * len) / 2;
        const inward = -dir;
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 3.9, 10), postMat);
        pole.position.set(bx + dir * 1.2, 1.95, 0);
        pole.castShadow = true;
        this.pitchGroup.add(pole);
        const arm = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.08, 0.08), postMat);
        arm.position.set(bx + (dir * 1.2) / 2, 3.85, 0);
        this.pitchGroup.add(arm);
        const board = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.05, 1.8), boardMat);
        board.position.set(bx + inward * 1.2, 3.4, 0);
        board.castShadow = true;
        this.pitchGroup.add(board);
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.23, 0.025, 8, 24), rimMat);
        rim.rotation.x = Math.PI / 2;
        rim.position.set(bx + inward * 1.575, 3.05, 0);
        this.pitchGroup.add(rim);
        const netCone = new THREE.Mesh(
          new THREE.CylinderGeometry(0.23, 0.12, 0.4, 12, 1, true),
          new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.4, side: THREE.DoubleSide })
        );
        netCone.position.set(bx + inward * 1.575, 2.85, 0);
        this.pitchGroup.add(netCone);
      }
    }
  }

  private buildFootball(state: AppState): void {
    const white = state.pitch.style === 'white';
    const len = state.pitch.variant === 'full' ? PITCH_LENGTH : state.pitch.variant === 'half' ? PITCH_LENGTH / 2 : PITCH_LENGTH / 3;
    const halfW = PITCH_WIDTH / 2;
    const x0 = -len / 2;

    // surrounding ground
    const apron = new THREE.Mesh(
      new THREE.PlaneGeometry(len + 60, PITCH_WIDTH + 60),
      new THREE.MeshStandardMaterial({ color: white ? '#dddddd' : '#1c4a2c' })
    );
    apron.rotation.x = -Math.PI / 2;
    apron.position.y = -0.05;
    apron.receiveShadow = true;
    this.pitchGroup.add(apron);

    // grass with stripes
    const stripes = 14;
    for (let i = 0; i < stripes; i++) {
      const sw = len / stripes;
      const color = white ? (i % 2 === 0 ? '#ffffff' : '#f0f0f0') : i % 2 === 0 ? '#2e7d3c' : '#287236';
      const tile = new THREE.Mesh(
        new THREE.PlaneGeometry(sw + 0.02, PITCH_WIDTH),
        new THREE.MeshStandardMaterial({ color })
      );
      tile.rotation.x = -Math.PI / 2;
      tile.position.set(x0 + sw / 2 + i * sw, 0, 0);
      tile.receiveShadow = true;
      this.pitchGroup.add(tile);
    }

    const lineMat = new THREE.MeshBasicMaterial({ color: white ? '#222222' : '#ffffff' });
    const addLine = (x: number, z: number, w: number, h: number): void => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), lineMat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, 0.02, z);
      this.pitchGroup.add(m);
    };

    if (state.pitch.showLines) {
      const lw = 0.14;
      // outer border
      addLine(x0 + len / 2, 0, len + lw, lw);
      addLine(x0 + len / 2, -halfW, len + lw, lw);
      addLine(x0 + len / 2, halfW, len + lw, lw);
      for (const ex of [-len / 2, len / 2]) addLine(x0 + len / 2 + ex, 0, lw, PITCH_WIDTH);
      if (state.pitch.variant === 'full') {
        addLine(0, 0, lw, PITCH_WIDTH);
        // center circle (approximated by segments)
        const segs = 64;
        for (let i = 0; i < segs; i++) {
          const a0 = (i / segs) * Math.PI * 2;
          const a1 = ((i + 1) / segs) * Math.PI * 2;
          const r = 9.15;
          const m = new THREE.Mesh(new THREE.PlaneGeometry(r * (a1 - a0) + 0.06, lw), lineMat);
          m.rotation.x = -Math.PI / 2;
          m.rotation.z = (a0 + a1) / 2;
          m.position.set(Math.cos((a0 + a1) / 2) * r, 0.02, Math.sin((a0 + a1) / 2) * r);
          this.pitchGroup.add(m);
        }
      }
      // penalty boxes
      const gaW = 40.32;
      const gaD = 16.5;
      const syW = 18.32;
      const syD = 5.5;
      for (const ex of state.pitch.variant === 'full' ? [-len / 2, len / 2] : [-len / 2]) {
        const s = ex > 0 ? -1 : 1;
        addLine(ex + (s * gaD) / 2, -gaW / 2, gaD, lw);
        addLine(ex + (s * gaD) / 2, gaW / 2, gaD, lw);
        addLine(ex + s * gaD, 0, lw, gaW);
        addLine(ex + (s * syD) / 2, -syW / 2, syD, lw);
        addLine(ex + (s * syD) / 2, syW / 2, syD, lw);
        addLine(ex + s * syD, 0, lw, syW);
      }
    }

    this.buildZones(state, len, halfW, x0);

    // goals
    if (state.pitch.showGoals) {
      for (const ex of state.pitch.variant === 'full' ? [-len / 2, len / 2] : [-len / 2]) {
        const s = ex > 0 ? -1 : 1;
        const goal = makeGoalMesh(ex, s);
        this.pitchGroup.add(goal);
      }
    }
  }

  // ---------------------------------------------------------------- objects

  syncObjects(state: AppState): void {
    const D = pitchDims(state.pitch.sport ?? 'football');
    const byId = new Map(this.entries.map((e) => [e.obj.id, e]));
    const seen = new Set<string>();

    for (const o of state.objects) {
      seen.add(o.id);
      const existing = byId.get(o.id);
      if (existing && sameVisual(existing.obj, o)) {
        existing.obj = o;
        existing.group.position.set(o.pos.x, 0, -o.pos.y);
        existing.group.rotation.y = -o.rotation;
        existing.group.scale.setScalar(o.scale * D.playerScale);
        continue;
      }
      if (existing) {
        this.clearGroup(existing.group); // rebuild visual only
        this.scene.remove(existing.group);
        this.entries = this.entries.filter((e) => e !== existing);
      }
      const group = this.buildObjectGroup(o);
      group.position.set(o.pos.x, 0, -o.pos.y);
      group.rotation.y = -o.rotation;
      group.scale.setScalar(o.scale * D.playerScale);
      this.scene.add(group);
      this.entries.push({ obj: o, group });
    }

    for (const e of [...this.entries]) {
      if (!seen.has(e.obj.id)) {
        this.scene.remove(e.group);
        disposeTree(e.group);
        this.entries = this.entries.filter((x) => x !== e);
      }
    }
  }

  private buildObjectGroup(o: SceneObject): THREE.Group {
    const g = new THREE.Group();
    if (o.kind === 'player') {
      const body = new THREE.Mesh(
        new THREE.CylinderGeometry(0.42, 0.5, 1.5, 16),
        new THREE.MeshStandardMaterial({ color: o.color })
      );
      body.position.y = 0.95;
      body.castShadow = true;
      const head = new THREE.Mesh(
        new THREE.SphereGeometry(0.3, 16, 12),
        new THREE.MeshStandardMaterial({ color: '#e8c39e' })
      );
      head.position.y = 1.95;
      head.castShadow = true;
      g.add(body, head);
      // direction indicator
      const notch = new THREE.Mesh(
        new THREE.ConeGeometry(0.18, 0.5, 8),
        new THREE.MeshStandardMaterial({ color: o.color })
      );
      notch.position.set(0, 0.25, -0.8);
      notch.rotation.x = Math.PI / 2;
      g.add(notch);
      if (o.label) g.add(makeLabelSprite(o.label, o.scale));
      g.scale.setScalar(o.scale);
    } else if (o.kind === 'equipment') {
      this.buildEquipment(g, o);
      if (o.label) g.add(makeLabelSprite(o.label, o.scale));
      g.scale.setScalar(o.scale);
    } else {
      this.buildDrawing(g, o);
    }
    return g;
  }

  private buildEquipment(g: THREE.Group, e: EquipmentObject): void {
    const mat = new THREE.MeshStandardMaterial({ color: e.color });
    switch (e.equipment) {
      case 'cone': {
        const cone = new THREE.Mesh(new THREE.ConeGeometry(0.5, 0.9, 20), mat);
        cone.position.y = 0.45;
        cone.castShadow = true;
        g.add(cone);
        break;
      }
      case 'ball': {
        const ball = new THREE.Mesh(
          new THREE.SphereGeometry(0.35, 20, 16),
          new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.4 })
        );
        ball.position.y = 0.35;
        ball.castShadow = true;
        const patch = new THREE.Mesh(
          new THREE.SphereGeometry(0.36, 8, 8, 0, Math.PI / 3, 0, Math.PI / 3),
          new THREE.MeshStandardMaterial({ color: '#222222' })
        );
        patch.position.y = 0.35;
        g.add(ball, patch);
        break;
      }
      case 'goal': {
        g.add(makeGoalMesh(0, 1));
        break;
      }
      case 'mannequin': {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 1.7, 10), mat);
        post.position.y = 0.85;
        post.castShadow = true;
        const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10), mat);
        head.position.y = 1.9;
        g.add(post, head);
        break;
      }
      case 'pole': {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 3, 8), mat);
        pole.position.y = 1.5;
        pole.castShadow = true;
        g.add(pole);
        break;
      }
      case 'bench': {
        const seat = new THREE.Mesh(new THREE.BoxGeometry(4.5, 0.5, 1.2), mat);
        seat.position.y = 0.5;
        seat.castShadow = true;
        g.add(seat);
        break;
      }
    }
  }

  private buildDrawing(g: THREE.Group, o: Extract<SceneObject, { kind: 'drawing' }>): void {
    const mat = new THREE.MeshBasicMaterial({ color: o.color });
    if (o.tool === 'text') {
      const sprite = makeLabelSprite(o.text || ' ', o.scale, o.color, 1.4);
      g.add(sprite);
      return;
    }
    if (o.tool === 'rect' || o.tool === 'ellipse') {
      const [a, b] = o.points;
      if (!a || !b) return;
      const w = Math.abs(b.x - a.x);
      const h = Math.abs(b.y - a.y);
      const fillMat = new THREE.MeshBasicMaterial({ color: o.color, transparent: true, opacity: 0.2 });
      const geo =
        o.tool === 'rect'
          ? new THREE.PlaneGeometry(w, h)
          : new THREE.CircleGeometry(Math.max(w, h) / 2, 40);
      const fill = new THREE.Mesh(geo, fillMat);
      fill.rotation.x = -Math.PI / 2;
      fill.position.set((a.x + b.x) / 2, 0.04, -(a.y + b.y) / 2);
      const edgeMat = new THREE.LineBasicMaterial({ color: o.color });
      const edges =
        o.tool === 'rect'
          ? new THREE.EdgesGeometry(new THREE.PlaneGeometry(w, h))
          : new THREE.EdgesGeometry(new THREE.CircleGeometry(Math.max(w, h) / 2, 40));
      const line = new THREE.LineSegments(edges, edgeMat);
      line.rotation.x = -Math.PI / 2;
      line.position.copy(fill.position);
      g.add(fill, line);
      return;
    }
    // lines: flat tubes following the path
    const pts = o.points;
    if (pts.length < 2) return;
    const curve = new THREE.CatmullRomCurve3(
      pts.map((p) => new THREE.Vector3(p.x, 0.06, -p.y))
    );
    const tube = new THREE.Mesh(
      new THREE.TubeGeometry(curve, Math.max(12, pts.length * 6), Math.max(0.06, o.lineWidth * 0.18), 6),
      new THREE.MeshBasicMaterial({ color: o.color, transparent: !o.dashed, opacity: o.dashed ? 0.75 : 1 })
    );
    g.add(tube);
    const headMat = new THREE.MeshBasicMaterial({ color: o.color });
    const addHead = (p: Vec2, dir: Vec2): void => {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.8, 10), headMat);
      cone.position.set(p.x, 0.06, -p.y);
      cone.rotation.z = Math.PI / 2;
      cone.rotation.y = -Math.atan2(dir.y, dir.x) + Math.PI / 2;
      g.add(cone);
    };
    const last = pts[pts.length - 1];
    const prev = pts[pts.length - 2];
    if (o.arrowEnd) addHead(last, { x: last.x - prev.x, y: last.y - prev.y });
    if (o.arrowStart) addHead(pts[0], { x: pts[0].x - pts[1].x, y: pts[0].y - pts[1].y });
  }

  // -------------------------------------------------------------- interaction

  pick(clientX: number, clientY: number): SceneObject | undefined {
    const rect = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    // 1) pick 3D objects (players/equipment)
    const meshes: THREE.Object3D[] = [];
    for (const e of this.entries) {
      if (e.obj.kind !== 'drawing') e.group.traverse((c) => c instanceof THREE.Mesh && meshes.push(c));
    }
    const hits = this.raycaster.intersectObjects(meshes, false);
    if (hits.length > 0) {
      let node: THREE.Object3D | null = hits[0].object;
      while (node) {
        const entry = this.entries.find((e) => e.group === node);
        if (entry && !entry.obj.locked) return entry.obj;
        node = node.parent;
      }
    }
    // 2) fall back to drawing objects via ground intersection
    const point = new THREE.Vector3();
    if (this.raycaster.ray.intersectPlane(this.groundPlane, point)) {
      const world = { x: point.x, y: -point.z };
      for (let i = this.entries.length - 1; i >= 0; i--) {
        const e = this.entries[i];
        if (e.obj.kind !== 'drawing' || e.obj.locked) continue;
        if (this.hitDrawing(e.obj, world)) return e.obj;
      }
    }
    return undefined;
  }

  private hitDrawing(o: Extract<SceneObject, { kind: 'drawing' }>, w: Vec2): boolean {
    const near = (p: Vec2, r: number): boolean => Math.hypot(p.x - w.x, p.y - w.y) < r;
    if (o.tool === 'text') return near(o.pos, 2.5);
    if (o.tool === 'rect' || o.tool === 'ellipse') {
      const [a, b] = o.points;
      if (!a || !b) return false;
      return w.x >= Math.min(a.x, b.x) && w.x <= Math.max(a.x, b.x) && w.y >= Math.min(a.y, b.y) && w.y <= Math.max(a.y, b.y);
    }
    return o.points.some((p) => near(p, 1.5));
  }

  groundPoint(clientX: number, clientY: number): Vec2 | undefined {
    const rect = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    const point = new THREE.Vector3();
    if (!this.raycaster.ray.intersectPlane(this.groundPlane, point)) return undefined;
    return { x: point.x, y: -point.z };
  }

  render(): void {
    this.renderer.render(this.scene, this.camera);
  }
}

// ------------------------------------------------------------------- helpers

function makeGoalMesh(atX: number, dir: number): THREE.Group {
  const g = new THREE.Group();
  const postMat = new THREE.MeshStandardMaterial({ color: '#f2f2f2', roughness: 0.5 });
  const half = GOAL_WIDTH / 2;
  const depth = GOAL_DEPTH * dir;
  for (const y of [-half, half]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, GOAL_HEIGHT, 10), postMat);
    post.position.set(atX, GOAL_HEIGHT / 2, y);
    post.castShadow = true;
    g.add(post);
  }
  const crossbar = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, GOAL_WIDTH, 10), postMat);
  crossbar.rotation.x = Math.PI / 2;
  crossbar.position.set(atX, GOAL_HEIGHT, 0);
  crossbar.castShadow = true;
  g.add(crossbar);
  // net (simple translucent box)
  const net = new THREE.Mesh(
    new THREE.BoxGeometry(Math.abs(depth), GOAL_HEIGHT * 0.85, GOAL_WIDTH),
    new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.12, side: THREE.DoubleSide })
  );
  net.position.set(atX + depth / 2, (GOAL_HEIGHT * 0.85) / 2, 0);
  g.add(net);
  // back frame
  const back = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, GOAL_WIDTH, 8), postMat);
  back.rotation.x = Math.PI / 2;
  back.position.set(atX + depth, 0.6, 0);
  g.add(back);
  return g;
}

function makeLabelSprite(text: string, scale: number, color = '#ffffff', height = 0.9): THREE.Sprite {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  const font = 'bold 48px system-ui, sans-serif';
  ctx.font = font;
  const pad = 16;
  canvas.width = Math.ceil(ctx.measureText(text).width + pad * 2);
  canvas.height = 72;
  ctx.font = font;
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = color;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, pad, canvas.height / 2 + 2);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false }));
  const aspect = canvas.width / canvas.height;
  sprite.scale.set(height * aspect * scale, height * scale, 1);
  sprite.position.y = 2.6 * scale;
  sprite.renderOrder = 10;
  return sprite;
}

function sameVisual(a: SceneObject, b: SceneObject): boolean {
  return JSON.stringify(stripTransient(a)) === JSON.stringify(stripTransient(b));
}

function stripTransient(o: SceneObject): Record<string, unknown> {
  const { pos, ...rest } = o as SceneObject & { pos?: unknown };
  void pos;
  return rest as Record<string, unknown>;
}

function disposeTree(node: THREE.Object3D): void {
  node.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
    else if (mat) mat.dispose();
  });
}
