import {
  AppState,
  DrawingObject,
  EquipmentObject,
  GOAL_DEPTH,
  GOAL_WIDTH,
  PITCH_LENGTH,
  PITCH_WIDTH,
  PlayerObject,
  SceneObject,
  Vec2,
  pitchDims,
  zonesForSport
} from './types';
import { parseAction } from './actions';
import { getLang, t } from './i18n';

const GOAL_AREA_W = 40.32; // 18-yard box width
const GOAL_AREA_D = 16.5;
const SIX_YARD_W = 18.32;
const SIX_YARD_D = 5.5;
const PEN_SPOT = 11;
const CIRCLE_R = 9.15;

function segDist(p: Vec2, a: Vec2, b: Vec2): number {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const wx = p.x - a.x;
  const wy = p.y - a.y;
  const l2 = vx * vx + vy * vy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, (wx * vx + wy * vy) / l2));
  return Math.hypot(p.x - (a.x + t * vx), p.y - (a.y + t * vy));
}

export class Renderer2D {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  private view = { cx: 0, cy: 0, scale: 6, w: 0, h: 0 };

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D unavailable');
    this.ctx = ctx;
  }

  worldToScreen(p: Vec2): Vec2 {
    return {
      x: this.view.w / 2 + (p.x - this.view.cx) * this.view.scale,
      y: this.view.h / 2 + (p.y - this.view.cy) * this.view.scale
    };
  }

  screenToWorld(p: Vec2): Vec2 {
    return {
      x: (p.x - this.view.w / 2) / this.view.scale + this.view.cx,
      y: (p.y - this.view.h / 2) / this.view.scale + this.view.cy
    };
  }

  getScale(): number {
    return this.view.scale;
  }

  setZoom(scale: number, centerScreen?: Vec2): void {
    const anchor = centerScreen
      ? this.screenToWorld(centerScreen)
      : { x: this.view.cx, y: this.view.cy };
    this.view.scale = Math.min(40, Math.max(1.5, scale));
    if (centerScreen) {
      const after = this.screenToWorld({ x: this.view.w / 2, y: this.view.h / 2 });
      this.view.cx += anchor.x - after.x;
      this.view.cy += anchor.y - after.y;
    }
  }

  pan(dxPx: number, dyPx: number): void {
    this.view.cx -= dxPx / this.view.scale;
    this.view.cy -= dyPx / this.view.scale;
  }

  private dims = pitchDims('football');

  fitToPitch(state: AppState, padding = 30): void {
    this.dims = pitchDims(state.pitch.sport ?? 'football');
    this.view.w = this.canvas.width / (window.devicePixelRatio || 1);
    this.view.h = this.canvas.height / (window.devicePixelRatio || 1);
    const extent =
      state.pitch.variant === 'full'
        ? { w: this.dims.length, h: this.dims.width }
        : state.pitch.variant === 'half'
          ? { w: this.dims.length / 2, h: this.dims.width }
          : { w: this.dims.length / 3, h: this.dims.width };
    const sx = (this.view.w - padding * 2) / extent.w;
    const sy = (this.view.h - padding * 2) / extent.h;
    this.view.scale = Math.min(sx, sy);
    this.view.cx = 0;
    this.view.cy = 0;
  }

  resize(): void {
    const dpr = window.devicePixelRatio || 1;
    const rect = this.canvas.getBoundingClientRect();
    this.canvas.width = Math.max(1, Math.floor(rect.width * dpr));
    this.canvas.height = Math.max(1, Math.floor(rect.height * dpr));
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.view.w = rect.width;
    this.view.h = rect.height;
  }

  // ---------------------------------------------------------------- rendering

  render(state: AppState, selectedIds: Set<string>, ghost?: Partial<DrawingObject>): void {
    this.dims = pitchDims(state.pitch.sport ?? 'football');
    const { ctx } = this;
    ctx.save();
    ctx.clearRect(0, 0, this.view.w, this.view.h);
    this.drawBackground(state);
    ctx.translate(this.view.w / 2, this.view.h / 2);
    ctx.scale(this.view.scale, this.view.scale);
    ctx.translate(-this.view.cx, -this.view.cy);

    this.drawPitch(state);
    for (const o of state.objects) this.drawObject(ctx, o, selectedIds.has(o.id));
    if (ghost && ghost.tool && ghost.points && ghost.points.length > 0) {
      this.drawObject(
        ctx,
        {
          ...ghost,
          kind: 'drawing',
          id: 'ghost',
          pos: { x: 0, y: 0 },
          rotation: 0,
          color: ghost.color ?? '#ffffff',
          scale: 1,
          locked: false
        } as DrawingObject,
        false
      );
    }
    ctx.restore();
  }

  private drawBackground(state: AppState): void {
    const { ctx } = this;
    ctx.fillStyle = state.pitch.style === 'white' ? '#ffffff' : '#0e3a24';
    ctx.fillRect(0, 0, this.view.w, this.view.h);
  }

  private grassColor(state: AppState, shade: number): string {
    if (state.pitch.style === 'white') return shade % 2 === 0 ? '#ffffff' : '#f2f2f2';
    if (state.pitch.style === 'grass') return shade % 2 === 0 ? '#2e7d3c' : '#2e7d3c';
    return shade % 2 === 0 ? '#2e7d3c' : '#287236';
  }

  private drawPitch(state: AppState): void {
    if (state.pitch.sport === 'volleyball') return this.drawVolleyball(state);
    if (state.pitch.sport === 'basketball') return this.drawBasketball(state);
    this.drawFootball(state);
  }

  private drawVolleyball(state: AppState): void {
    const { ctx } = this;
    const D = this.dims;
    const len = state.pitch.variant === 'full' ? D.length : state.pitch.variant === 'half' ? D.length / 2 : D.length / 3;
    const halfW = D.width / 2;
    const x0 = -len / 2;
    const white = state.pitch.style === 'white';

    ctx.fillStyle = white ? '#f7f7f7' : '#2f7fa3';
    ctx.fillRect(x0, -halfW, len, D.width);
    ctx.strokeStyle = white ? '#1a1a1a' : '#ffffff';
    ctx.lineWidth = 0.08;
    ctx.strokeRect(x0, -halfW, len, D.width);

    if (state.pitch.showLines) {
      ctx.lineWidth = 0.12;
      ctx.beginPath();
      ctx.moveTo(0, -halfW);
      ctx.lineTo(0, halfW);
      ctx.stroke();
      ctx.lineWidth = 0.08;
      for (const ax of [-3, 3]) {
        if (Math.abs(ax) < len / 2) {
          ctx.beginPath();
          ctx.moveTo(ax, -halfW);
          ctx.lineTo(ax, halfW);
          ctx.stroke();
        }
      }
    }

    this.drawZones(state, len, halfW);

    if (state.pitch.showGoals) {
      ctx.strokeStyle = '#555555';
      ctx.lineWidth = 0.25;
      ctx.beginPath();
      ctx.moveTo(0, -halfW);
      ctx.lineTo(0, halfW);
      ctx.stroke();
      ctx.fillStyle = '#444444';
      for (const py of [-halfW, halfW]) {
        ctx.beginPath();
        ctx.arc(0, py, 0.18, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  private drawBasketball(state: AppState): void {
    const { ctx } = this;
    const D = this.dims;
    const len = state.pitch.variant === 'full' ? D.length : state.pitch.variant === 'half' ? D.length / 2 : D.length / 3;
    const halfW = D.width / 2;
    const x0 = -len / 2;
    const white = state.pitch.style === 'white';

    ctx.fillStyle = white ? '#fbfbfb' : '#b5722f';
    ctx.fillRect(x0, -halfW, len, D.width);
    ctx.strokeStyle = white ? '#1a1a1a' : '#ffffff';
    ctx.lineWidth = 0.08;
    ctx.strokeRect(x0, -halfW, len, D.width);

    if (state.pitch.showLines) {
      ctx.beginPath();
      ctx.moveTo(0, -halfW);
      ctx.lineTo(0, halfW);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, 1.8, 0, Math.PI * 2);
      ctx.stroke();

      const keyW = 4.9;
      const keyD = 5.8;
      const ftR = 1.8;
      const threeR = 6.75;
      for (const dir of [-1, 1]) {
        const bx = (dir * len) / 2;
        const inward = -dir;
        ctx.strokeRect(dir > 0 ? bx - keyD : bx, -keyW / 2, keyD, keyW);
        const ftx = bx + inward * keyD;
        ctx.beginPath();
        ctx.arc(ftx, 0, ftR, 0, Math.PI * 2);
        ctx.stroke();
        const cx = bx + inward * 1.575;
        const relx = -dir * 0.675;
        const sy = Math.sqrt(threeR * threeR - relx * relx);
        for (const s of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(bx, s * sy);
          ctx.lineTo(cx + relx, s * sy);
          ctx.stroke();
        }
        const a = Math.atan2(sy, Math.abs(relx));
        ctx.beginPath();
        if (dir < 0) ctx.arc(cx, 0, threeR, -a, a);
        else ctx.arc(cx, 0, threeR, Math.PI - a, Math.PI + a);
        ctx.stroke();
      }
    }

    this.drawZones(state, len, halfW);

    if (state.pitch.showGoals) {
      for (const dir of [-1, 1]) {
        const bx = (dir * len) / 2;
        const inward = -dir;
        ctx.lineWidth = 0.12;
        ctx.beginPath();
        ctx.arc(bx + inward * 1.575, 0, 0.23, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(bx + inward * 1.2, -1.8);
        ctx.lineTo(bx + inward * 1.2, 1.8);
        ctx.stroke();
      }
    }
  }

  private drawFootball(state: AppState): void {
    const { ctx } = this;
    const len = state.pitch.variant === 'full' ? PITCH_LENGTH : state.pitch.variant === 'half' ? PITCH_LENGTH / 2 : PITCH_LENGTH / 3;
    const x0 = state.pitch.variant === 'full' ? -len / 2 : -len / 2;
    const halfW = PITCH_WIDTH / 2;
    const lineW = state.pitch.style === 'white' ? 0.08 : 0.12;

    // grass
    const stripes = 14;
    for (let i = 0; i < stripes; i++) {
      ctx.fillStyle = this.grassColor(state, i);
      const sw = len / stripes;
      ctx.fillRect(x0 + i * sw, -halfW, sw + 0.01, PITCH_WIDTH);
    }

    if (!state.pitch.showLines) {
      this.drawZones(state, len, halfW);
      return;
    }

    ctx.strokeStyle = state.pitch.style === 'white' ? '#1a1a1a' : '#ffffff';
    ctx.lineWidth = lineW;
    ctx.strokeRect(x0, -halfW, len, PITCH_WIDTH);
    // halfway line (full pitch only)
    if (state.pitch.variant === 'full') {
      ctx.beginPath();
      ctx.moveTo(0, -halfW);
      ctx.lineTo(0, halfW);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, CIRCLE_R, 0, Math.PI * 2);
      ctx.stroke();
    }

    // penalty areas at both visible ends
    const ends: number[] = state.pitch.variant === 'full' ? [-len / 2, len / 2] : [state.pitch.variant === 'half' ? len / 2 : len / 2, -len / 2];
    const unique = [...new Set(ends)];
    for (const ex of unique) {
      const dir = ex > 0 ? -1 : 1;
      // penalty box
      ctx.strokeRect(ex + (ex > 0 ? -GOAL_AREA_D : 0), -GOAL_AREA_W / 2, GOAL_AREA_D, GOAL_AREA_W);
      // six-yard box
      ctx.strokeRect(ex + (ex > 0 ? -SIX_YARD_D : 0), -SIX_YARD_W / 2, SIX_YARD_D, SIX_YARD_W);
      // penalty spot
      const spot = ex + dir * PEN_SPOT;
      ctx.beginPath();
      ctx.arc(spot, 0, 0.12, 0, Math.PI * 2);
      ctx.fillStyle = state.pitch.style === 'white' ? '#1a1a1a' : '#ffffff';
      ctx.fill();
      // arc
      ctx.beginPath();
      const a = Math.acos((GOAL_AREA_D - PEN_SPOT) / CIRCLE_R);
      if (dir > 0) ctx.arc(spot, 0, CIRCLE_R, -a, a);
      else ctx.arc(spot, 0, CIRCLE_R, Math.PI - a, Math.PI + a);
      ctx.stroke();
      // corner arcs
      for (const cy of [-halfW, halfW]) {
        ctx.beginPath();
        const cx0 = ex > 0 ? ex : ex;
        const ang = ex > 0 ? (cy < 0 ? 0 : Math.PI / 2) : cy < 0 ? -Math.PI / 2 : Math.PI;
        ctx.arc(cx0, cy, 1, ang, ang + Math.PI / 2);
        ctx.stroke();
      }
    }

    // center spot
    if (state.pitch.variant !== 'full') {
      const cx0 = state.pitch.variant === 'half' ? -len / 2 : -len / 2;
      ctx.beginPath();
      ctx.arc(cx0, 0, 0.12, 0, Math.PI * 2);
      ctx.fillStyle = state.pitch.style === 'white' ? '#1a1a1a' : '#ffffff';
      ctx.fill();
    }

    this.drawZones(state, len, halfW);

    // goals
    if (state.pitch.showGoals) {
      for (const ex of unique) {
        ctx.save();
        ctx.fillStyle = '#f5f5f5';
        ctx.strokeStyle = '#333333';
        ctx.lineWidth = 0.06;
        const depth = ex > 0 ? GOAL_DEPTH : -GOAL_DEPTH;
        ctx.fillRect(Math.min(ex, ex + depth), -GOAL_WIDTH / 2, GOAL_DEPTH, GOAL_WIDTH);
        ctx.strokeRect(Math.min(ex, ex + depth), -GOAL_WIDTH / 2, GOAL_DEPTH, GOAL_WIDTH);
        ctx.restore();
      }
    }
  }

  private drawZones(state: AppState, len: number, halfW: number): void {
    const zone = state.pitch.zones;
    if (zone === 'none' || !zonesForSport(state.pitch.sport ?? 'football').includes(zone)) return;
    const ctx = this.ctx;
    const x0 = -len / 2;
    const w = halfW * 2;
    ctx.save();
    ctx.strokeStyle = state.pitch.style === 'white' ? '#b04040' : '#ff8899';
    ctx.lineWidth = 0.1;
    ctx.setLineDash([0.8, 0.5]);

    const vLines = (fracs: number[]): void => {
      for (const f of fracs) {
        const x = x0 + len * f;
        ctx.beginPath();
        ctx.moveTo(x, -halfW);
        ctx.lineTo(x, halfW);
        ctx.stroke();
      }
    };
    const hLines = (fracs: number[]): void => {
      for (const f of fracs) {
        const y = -halfW + w * f;
        ctx.beginPath();
        ctx.moveTo(x0, y);
        ctx.lineTo(x0 + len, y);
        ctx.stroke();
      }
    };
    const vlineAt = (x: number): void => {
      if (Math.abs(x) > len / 2) return;
      ctx.beginPath();
      ctx.moveTo(x, -halfW);
      ctx.lineTo(x, halfW);
      ctx.stroke();
    };
    const fillStyle = state.pitch.style === 'white' ? 'rgba(176,64,64,0.08)' : 'rgba(255,136,153,0.12)';

    if (zone === 'three') vLines([1 / 3, 2 / 3]);
    else if (zone === 'four') vLines([0.25, 0.5, 0.75]);
    else if (zone === 'halfspaces') vLines([0.28, 0.72]);
    else if (zone === 'positional') {
      vLines([1 / 3, 2 / 3]);
      hLines([1 / 3, 2 / 3]);
    } else if (zone === 'attack') {
      const edge = Math.min(3, len / 2);
      ctx.setLineDash([]);
      ctx.fillStyle = fillStyle;
      ctx.fillRect(-edge, -halfW, edge * 2, w);
      ctx.setLineDash([0.8, 0.5]);
      vlineAt(3);
      vlineAt(-3);
    } else if (zone === 'positions') {
      vlineAt(4.5);
      vlineAt(-4.5);
      ctx.beginPath();
      ctx.moveTo(x0, -1.5);
      ctx.lineTo(x0 + len, -1.5);
      ctx.moveTo(x0, 1.5);
      ctx.lineTo(x0 + len, 1.5);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = state.pitch.style === 'white' ? '#b04040' : '#ff8899';
      ctx.font = 'bold 1.7px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const spots: Array<[number, number, string]> = [
        [-1.5, 3, '4'],
        [-1.5, 0, '3'],
        [-1.5, -3, '2'],
        [-7.5, 3, '5'],
        [-7.5, 0, '6'],
        [-7.5, -3, '1'],
        [1.5, 3, '2'],
        [1.5, 0, '3'],
        [1.5, -3, '4'],
        [7.5, 3, '1'],
        [7.5, 0, '6'],
        [7.5, -3, '5']
      ];
      for (const [px, py, n] of spots) {
        if (Math.abs(px) > len / 2) continue;
        ctx.fillText(n, px, py);
      }
    } else if (zone === 'halves') {
      ctx.setLineDash([]);
      ctx.fillStyle = fillStyle;
      ctx.fillRect(x0, -halfW, len / 2, w);
      ctx.fillStyle = state.pitch.style === 'white' ? 'rgba(64,96,176,0.08)' : 'rgba(136,170,255,0.12)';
      ctx.fillRect(0, -halfW, len / 2, w);
      ctx.setLineDash([0.8, 0.5]);
      ctx.beginPath();
      ctx.moveTo(0, -halfW);
      ctx.lineTo(0, halfW);
      ctx.stroke();
    } else if (zone === 'keys') {
      const keyW = 4.9;
      const keyD = 5.8;
      ctx.setLineDash([]);
      for (const dir of [-1, 1]) {
        const bx = (dir * len) / 2;
        const inward = -dir;
        ctx.fillStyle = fillStyle;
        ctx.fillRect(Math.min(bx, bx + inward * keyD), -keyW / 2, keyD, keyW);
        ctx.strokeRect(Math.min(bx, bx + inward * keyD), -keyW / 2, keyD, keyW);
        for (const s of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(bx, (s * keyW) / 6);
          ctx.lineTo(bx + inward * keyD, (s * keyW) / 6);
          ctx.stroke();
        }
      }
    }
    ctx.restore();
  }

  private drawObject(ctx: CanvasRenderingContext2D, o: SceneObject, selected: boolean): void {
    ctx.save();
    if (selected) this.drawSelectionHalo(ctx, o);
    switch (o.kind) {
      case 'player':
        this.drawPlayer(ctx, o);
        break;
      case 'equipment':
        this.drawEquipment(ctx, o);
        break;
      case 'drawing':
        this.drawDrawing(ctx, o);
        break;
    }
    ctx.restore();
  }

  private drawSelectionHalo(ctx: CanvasRenderingContext2D, o: SceneObject): void {
    ctx.strokeStyle = '#ffd400';
    ctx.lineWidth = 0.12;
    ctx.setLineDash([0.4, 0.3]);
    const r = 1.6 * o.scale * this.dims.playerScale;
    ctx.beginPath();
    ctx.arc(o.pos.x, o.pos.y, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  private drawPlayer(ctx: CanvasRenderingContext2D, p: PlayerObject): void {
    const k = this.dims.playerScale;
    const r = 1.1 * p.scale * k;
    // action drawn under the player
    if (p.action) this.drawAction(ctx, p, r);
    // body
    ctx.beginPath();
    ctx.arc(p.pos.x, p.pos.y, r, 0, Math.PI * 2);
    ctx.fillStyle = p.color;
    ctx.fill();
    ctx.lineWidth = 0.12;
    ctx.strokeStyle = 'rgba(0,0,0,0.55)';
    ctx.stroke();
    // direction notch
    ctx.beginPath();
    ctx.moveTo(p.pos.x + Math.cos(p.rotation) * r, p.pos.y + Math.sin(p.rotation) * r);
    ctx.lineTo(p.pos.x + Math.cos(p.rotation) * r * 1.9, p.pos.y + Math.sin(p.rotation) * r * 1.9);
    ctx.lineWidth = 0.18;
    ctx.strokeStyle = 'rgba(0,0,0,0.55)';
    ctx.stroke();
    // label
    if (p.label) {
      ctx.font = `bold ${1.3 * p.scale * k}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const ty = p.pos.y - r - 0.9 * p.scale * k;
      const w = ctx.measureText(p.label).width;
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillRect(p.pos.x - w / 2 - 0.25, ty - 0.75 * p.scale * k, w + 0.5, 1.5 * p.scale * k);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(p.label, p.pos.x, ty);
    }
  }

  private drawAction(ctx: CanvasRenderingContext2D, p: PlayerObject, r: number): void {
    const k = this.dims.playerScale;
    const act = parseAction(p.action, p.rotation);
    if (!act) return;
    const s = p.scale * k;
    const start = 1.4 * r;
    const len = 3.4 * r * act.len;
    const dx = Math.cos(act.angle);
    const dy = Math.sin(act.angle);
    const sx = p.pos.x + dx * start;
    const sy = p.pos.y + dy * start;
    const ex = sx + dx * len;
    const ey = sy + dy * len;
    ctx.save();
    ctx.strokeStyle = p.color;
    ctx.fillStyle = p.color;
    ctx.lineWidth = 0.35 * s;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const arrowHead = (ax: number, ay: number, size: number, angle = act.angle): void => {
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(ax - size * Math.cos(angle - Math.PI / 6), ay - size * Math.sin(angle - Math.PI / 6));
      ctx.lineTo(ax - size * Math.cos(angle + Math.PI / 6), ay - size * Math.sin(angle + Math.PI / 6));
      ctx.closePath();
      ctx.fill();
    };
    const path = (pts: Array<[number, number]>): void => {
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.stroke();
    };
    const chevron = (f: number, size: number): void => {
      const tx = sx + dx * len * f;
      const ty = sy + dy * len * f;
      const bx = tx - dx * size;
      const by = ty - dy * size;
      ctx.beginPath();
      ctx.moveTo(bx - dy * size * 0.7, by + dx * size * 0.7);
      ctx.lineTo(tx, ty);
      ctx.lineTo(bx + dy * size * 0.7, by - dx * size * 0.7);
      ctx.stroke();
    };
    const bar = (f: number, size: number): void => {
      const bx = sx + dx * len * f;
      const by = sy + dy * len * f;
      ctx.beginPath();
      ctx.moveTo(bx - dy * size, by + dx * size);
      ctx.lineTo(bx + dy * size, by - dx * size);
      ctx.stroke();
    };
    const quad = (cx: number, cy: number): Array<[number, number]> => {
      const pts: Array<[number, number]> = [];
      for (let i = 0; i <= 24; i++) {
        const t = i / 24;
        const u = 1 - t;
        pts.push([u * u * sx + 2 * u * t * cx + t * t * ex, u * u * sy + 2 * u * t * cy + t * t * ey]);
      }
      return pts;
    };

    switch (act.type) {
      case 'run':
        path([
          [sx, sy],
          [ex, ey]
        ]);
        arrowHead(ex, ey, 0.9 * s);
        break;
      case 'sprint':
        ctx.lineWidth = 0.5 * s;
        path([
          [sx, sy],
          [ex, ey]
        ]);
        chevron(0.55, 0.8 * s);
        chevron(0.8, 0.8 * s);
        arrowHead(ex, ey, 1.0 * s);
        break;
      case 'dribble': {
        const pts: Array<[number, number]> = [];
        const steps = 6;
        const amp = 0.7 * s;
        for (let i = 0; i <= steps; i++) {
          const f = i / steps;
          const perp = i === 0 || i === steps ? 0 : i % 2 === 0 ? amp : -amp;
          pts.push([sx + dx * len * f - dy * perp, sy + dy * len * f + dx * perp]);
        }
        path(pts);
        arrowHead(ex, ey, 0.9 * s);
        break;
      }
      case 'pass':
        ctx.setLineDash([0.9 * s, 0.6 * s]);
        path([
          [sx, sy],
          [ex, ey]
        ]);
        ctx.setLineDash([]);
        arrowHead(ex, ey, 0.9 * s);
        break;
      case 'lob': {
        const cx = (sx + ex) / 2 - dy * len * 0.45;
        const cy = (sy + ey) / 2 + dx * len * 0.45;
        ctx.setLineDash([0.9 * s, 0.6 * s]);
        path(quad(cx, cy));
        ctx.setLineDash([]);
        arrowHead(ex, ey, 0.9 * s, Math.atan2(ey - cy, ex - cx));
        break;
      }
      case 'shot':
        ctx.lineWidth = 0.6 * s;
        path([
          [sx, sy],
          [ex, ey]
        ]);
        arrowHead(ex, ey, 1.3 * s);
        break;
      case 'cross': {
        const cx = (sx + ex) / 2 + dy * len * 0.55;
        const cy = (sy + ey) / 2 - dx * len * 0.55;
        path(quad(cx, cy));
        arrowHead(ex, ey, 1.0 * s, Math.atan2(ey - cy, ex - cx));
        break;
      }
      case 'cut': {
        const mx = sx + dx * len * 0.55;
        const my = sy + dy * len * 0.55;
        const pdx = -dy;
        const pdy = dx;
        path([
          [sx, sy],
          [mx, my],
          [mx + pdx * len * 0.45, my + pdy * len * 0.45]
        ]);
        arrowHead(mx + pdx * len * 0.45, my + pdy * len * 0.45, 0.9 * s, act.angle + Math.PI / 2);
        break;
      }
      case 'support':
        ctx.lineWidth = 0.5 * s;
        path([
          [sx, sy],
          [sx + dx * len * 0.6, sy + dy * len * 0.6]
        ]);
        arrowHead(sx + dx * len * 0.6, sy + dy * len * 0.6, 1.0 * s);
        break;
      case 'pressing':
        chevron(0.45, 0.9 * s);
        chevron(0.8, 0.9 * s);
        break;
      case 'cover':
        path([
          [sx, sy],
          [ex, ey]
        ]);
        bar(1, 0.8 * s);
        break;
      case 'block':
        path([
          [sx, sy],
          [ex, ey]
        ]);
        bar(0.85, 0.8 * s);
        arrowHead(ex, ey, 0.9 * s);
        break;
    }
    ctx.restore();
  }

  private drawEquipment(ctx: CanvasRenderingContext2D, e: EquipmentObject): void {
    const s = e.scale * this.dims.playerScale;
    ctx.save();
    ctx.translate(e.pos.x, e.pos.y);
    ctx.rotate(e.rotation);
    switch (e.equipment) {
      case 'cone': {
        ctx.beginPath();
        ctx.moveTo(0, -0.8 * s);
        ctx.lineTo(0.55 * s, 0.5 * s);
        ctx.lineTo(-0.55 * s, 0.5 * s);
        ctx.closePath();
        ctx.fillStyle = e.color;
        ctx.fill();
        ctx.lineWidth = 0.06;
        ctx.strokeStyle = 'rgba(0,0,0,0.5)';
        ctx.stroke();
        break;
      }
      case 'ball': {
        ctx.beginPath();
        ctx.arc(0, 0, 0.55 * s, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.lineWidth = 0.08;
        ctx.strokeStyle = '#222222';
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, 0, 0.22 * s, 0, Math.PI * 2);
        ctx.stroke();
        break;
      }
      case 'goal': {
        const w = GOAL_WIDTH;
        ctx.fillStyle = 'rgba(255,255,255,0.85)';
        ctx.strokeStyle = '#dddddd';
        ctx.lineWidth = 0.15 * s;
        ctx.fillRect(-w / 2, -GOAL_DEPTH * s, w, GOAL_DEPTH * s);
        ctx.strokeRect(-w / 2, -GOAL_DEPTH * s, w, GOAL_DEPTH * s);
        break;
      }
      case 'mannequin': {
        ctx.fillStyle = e.color;
        ctx.fillRect(-0.35 * s, -0.3 * s, 0.7 * s, 1.8 * s);
        ctx.beginPath();
        ctx.arc(0, -0.6 * s, 0.35 * s, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 0.05;
        ctx.strokeStyle = 'rgba(0,0,0,0.4)';
        ctx.stroke();
        break;
      }
      case 'pole': {
        ctx.fillStyle = e.color;
        ctx.fillRect(-0.12 * s, -1.6 * s, 0.24 * s, 3.2 * s);
        break;
      }
      case 'bench': {
        ctx.fillStyle = e.color;
        ctx.fillRect(-2.2 * s, -0.5 * s, 4.4 * s, 1 * s);
        ctx.strokeStyle = 'rgba(0,0,0,0.4)';
        ctx.lineWidth = 0.06;
        ctx.strokeRect(-2.2 * s, -0.5 * s, 4.4 * s, 1 * s);
        break;
      }
    }
    ctx.restore();
    if (e.label) {
      ctx.font = `bold ${1.1 * s}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(e.label, e.pos.x, e.pos.y - 1.4 * s);
    }
  }

  private drawDrawing(ctx: CanvasRenderingContext2D, d: DrawingObject): void {
    if (d.tool === 'text') {
      ctx.save();
      ctx.translate(d.pos.x, d.pos.y);
      ctx.font = `bold ${1.6 * d.scale}px system-ui, sans-serif`;
      ctx.fillStyle = d.color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(d.text, 0, 0);
      ctx.restore();
      return;
    }
    if (d.tool === 'rect' || d.tool === 'ellipse') {
      const [a, b] = d.points;
      if (!a || !b) return;
      const x = Math.min(a.x, b.x);
      const y = Math.min(a.y, b.y);
      const w = Math.abs(b.x - a.x);
      const h = Math.abs(b.y - a.y);
      ctx.save();
      ctx.strokeStyle = d.color;
      ctx.fillStyle = d.color + '33';
      ctx.lineWidth = d.lineWidth;
      if (d.tool === 'rect') {
        if (d.fill) ctx.fillRect(x, y, w, h);
        ctx.strokeRect(x, y, w, h);
      } else {
        ctx.beginPath();
        ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
        if (d.fill) ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
      return;
    }
    // line / curved line
    if (d.points.length < 2) return;
    ctx.save();
    ctx.strokeStyle = d.color;
    ctx.fillStyle = d.color;
    ctx.lineWidth = d.lineWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (d.dashed) ctx.setLineDash([1.2, 0.8]);

    const head = (ex: number, ey: number, size: number, angle: number): void => {
      ctx.beginPath();
      ctx.moveTo(ex, ey);
      ctx.lineTo(ex - size * Math.cos(angle - Math.PI / 7), ey - size * Math.sin(angle - Math.PI / 7));
      ctx.lineTo(ex - size * Math.cos(angle + Math.PI / 7), ey - size * Math.sin(angle + Math.PI / 7));
      ctx.closePath();
      ctx.fill();
    };

    const pts = d.points;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    if (d.curved && pts.length > 2) {
      // Catmull-Rom style smoothing through midpoints
      for (let i = 1; i < pts.length - 1; i++) {
        const mx = (pts[i].x + pts[i + 1].x) / 2;
        const my = (pts[i].y + pts[i + 1].y) / 2;
        ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
      }
      ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
    } else {
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    }
    ctx.stroke();
    ctx.setLineDash([]);

    const last = pts[pts.length - 1];
    const prev = pts[pts.length - 2];
    const size = 0.8 + d.lineWidth * 0.6;
    if (d.arrowEnd) head(last.x, last.y, size, Math.atan2(last.y - prev.y, last.x - prev.x));
    if (d.arrowStart) head(pts[0].x, pts[0].y, size, Math.atan2(pts[0].y - pts[1].y, pts[0].x - pts[1].x));
    ctx.restore();
  }

  // -------------------------------------------------------------- hit testing

  hitTest(state: AppState, world: Vec2): SceneObject | undefined {
    // topmost first
    for (let i = state.objects.length - 1; i >= 0; i--) {
      const o = state.objects[i];
      if (o.locked) continue;
      if (this.hitObject(o, world)) return o;
    }
    return undefined;
  }

  private hitObject(o: SceneObject, w: Vec2): boolean {
    const d = (p: Vec2): number => Math.hypot(p.x - w.x, p.y - w.y);
    const k = this.dims.playerScale;
    if (o.kind === 'player') return d(o.pos) < 1.3 * o.scale * k + 0.4;
    if (o.kind === 'equipment') {
      const sizes: Record<string, number> = { cone: 1, ball: 0.8, goal: 4.5, mannequin: 1.2, pole: 1, bench: 2.6 };
      return d(o.pos) < (sizes[o.equipment] ?? 1) * o.scale * k + 0.5;
    }
    if (o.kind === 'drawing') {
      if (o.tool === 'text') return d(o.pos) < Math.max(1.5, o.text.length * 0.5) * Math.max(0.6, k);
      if (o.tool === 'rect' || o.tool === 'ellipse') {
        const [a, b] = o.points;
        if (!a || !b) return false;
        return w.x >= Math.min(a.x, b.x) - 0.3 && w.x <= Math.max(a.x, b.x) + 0.3 && w.y >= Math.min(a.y, b.y) - 0.3 && w.y <= Math.max(a.y, b.y) + 0.3;
      }
      let best = Infinity;
      for (let i = 0; i < o.points.length - 1; i++) {
        best = Math.min(best, segDist(w, o.points[i], o.points[i + 1]));
      }
      return best < 0.5 + o.lineWidth / 2;
    }
    return false;
  }

  watermarkedText(): string {
    return `LibreTactics \u00b7 ${new Date().toLocaleDateString(getLang() === 'it' ? 'it-IT' : 'en-GB')}`;
  }

  label(): string {
    return t('view2d');
  }
}
