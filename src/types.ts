// LibreTactics core types
// Pitch coordinates are in meters. Origin is the center of the pitch.
// x runs along the touchline length (-52.5 .. 52.5), y across the width (-34 .. 34).

export interface Vec2 {
  x: number;
  y: number;
}

export type TeamId = 'home' | 'away' | 'gk' | 'neutral';

export interface BaseObject {
  id: string;
  pos: Vec2;
  rotation: number; // radians, direction the object faces
  color: string;
  scale: number;
  locked: boolean;
}

export interface PlayerObject extends BaseObject {
  kind: 'player';
  team: TeamId;
  label: string;
  action: string; // '' | run | dribble | pass | shot | etc.
}

export type EquipmentKind = 'cone' | 'ball' | 'goal' | 'mannequin' | 'pole' | 'bench';

export interface EquipmentObject extends BaseObject {
  kind: 'equipment';
  equipment: EquipmentKind;
  label: string;
}

export type ToolKind = 'line' | 'dashed' | 'curved' | 'rect' | 'ellipse' | 'text';

export interface DrawingObject extends BaseObject {
  kind: 'drawing';
  tool: ToolKind;
  points: Vec2[]; // line path (polyline / curve) or rect/ellipse corners
  text: string;
  dashed: boolean;
  arrowStart: boolean;
  arrowEnd: boolean;
  curved: boolean;
  lineWidth: number;
  fill: boolean;
}

export type SceneObject = PlayerObject | EquipmentObject | DrawingObject;

export type PitchVariant = 'full' | 'half' | 'third';
export type Sport = 'football' | 'volleyball' | 'basketball';
export type PitchZones =
  | 'none'
  | 'three'
  | 'four'
  | 'halfspaces'
  | 'positional'
  | 'attack'
  | 'positions'
  | 'halves'
  | 'keys';
export type PitchStyle = 'grass' | 'grass-stripes' | 'white';

export interface PitchOptions {
  sport: Sport;
  variant: PitchVariant;
  zones: PitchZones;
  style: PitchStyle;
  showLines: boolean;
  showGoals: boolean;
}

export interface PitchDims {
  length: number;
  width: number;
  playerScale: number;
  camScale: number;
}

export function pitchDims(sport: Sport): PitchDims {
  switch (sport) {
    case 'volleyball':
      return { length: 18, width: 9, playerScale: 0.5, camScale: 0.17 };
    case 'basketball':
      return { length: 28, width: 15, playerScale: 0.62, camScale: 0.25 };
    default:
      return { length: PITCH_LENGTH, width: PITCH_WIDTH, playerScale: 1, camScale: 1 };
  }
}

export function zonesForSport(sport: Sport): PitchZones[] {
  switch (sport) {
    case 'volleyball':
      return ['none', 'attack', 'positions'];
    case 'basketball':
      return ['none', 'halves', 'keys'];
    default:
      return ['none', 'three', 'four', 'halfspaces', 'positional'];
  }
}

export interface Keyframe {
  id: string;
  durationMs: number; // duration of transition to reach this frame
  positions: Record<string, Vec2>; // object id -> position
  rotations: Record<string, number>;
}

export interface AppState {
  objects: SceneObject[];
  pitch: PitchOptions;
  camera: string; // camera preset id
  keyframes: Keyframe[];
}

export function uid(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

export const PITCH_LENGTH = 105;
export const PITCH_WIDTH = 68;
export const GOAL_WIDTH = 7.32;
export const GOAL_DEPTH = 2;
export const GOAL_HEIGHT = 2.44;

export const DEFAULT_TEAM_COLORS: Record<TeamId, string> = {
  home: '#e02020',
  away: '#2064e0',
  gk: '#f0a020',
  neutral: '#40b060'
};

export function makeObject(partial: Partial<PlayerObject> & { kind: 'player' }): PlayerObject;
export function makeObject(partial: Partial<EquipmentObject> & { kind: 'equipment'; equipment: EquipmentKind }): EquipmentObject;
export function makeObject(partial: Partial<DrawingObject> & { kind: 'drawing'; tool: ToolKind }): DrawingObject;
export function makeObject(partial: Record<string, unknown>): SceneObject {
  return {
    id: uid(),
    pos: { x: 0, y: 0 },
    rotation: 0,
    color: '#e02020',
    scale: 1,
    locked: false,
    ...partial
  } as unknown as SceneObject;
}
