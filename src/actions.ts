// Player action catalog: 12 action types x 8 directions x 3 lengths = 288 actions,
// available for every sport. The action id has the form "type:dir:len" where dir is
// 0..7 (45-degree steps, 0 = +x) and len indexes ACTION_LENS.
// Legacy ids without ":" (e.g. "run") fall back to the player rotation.

export interface ActionType {
  id: string;
  labelKey: string;
}

export const ACTION_TYPES: ActionType[] = [
  { id: 'run', labelKey: 'actRun' },
  { id: 'sprint', labelKey: 'actSprint' },
  { id: 'dribble', labelKey: 'actDribble' },
  { id: 'pass', labelKey: 'actPass' },
  { id: 'lob', labelKey: 'actLob' },
  { id: 'shot', labelKey: 'actShot' },
  { id: 'cross', labelKey: 'actCross' },
  { id: 'cut', labelKey: 'actCut' },
  { id: 'support', labelKey: 'actSupport' },
  { id: 'pressing', labelKey: 'actPressing' },
  { id: 'cover', labelKey: 'actCover' },
  { id: 'block', labelKey: 'actBlock' }
];

export const ACTION_DIR_COUNT = 8;
export const ACTION_LENS = [1, 1.6, 2.4];

export const TOTAL_ACTIONS = ACTION_TYPES.length * ACTION_DIR_COUNT * ACTION_LENS.length; // 288

export interface ParsedAction {
  type: string;
  angle: number; // radians, absolute on the court
  len: number; // multiplier
}

export function parseAction(id: string, fallbackRotation = 0): ParsedAction | undefined {
  if (!id) return undefined;
  const parts = id.split(':');
  if (parts.length < 3) {
    return { type: parts[0], angle: fallbackRotation, len: 1 };
  }
  const type = parts[0];
  if (!ACTION_TYPES.some((t) => t.id === type)) return undefined;
  return {
    type,
    angle: (Number(parts[1]) % ACTION_DIR_COUNT) * (Math.PI / 4),
    len: ACTION_LENS[Number(parts[2])] ?? 1
  };
}

export function makeActionId(type: string, dir: number, len: number): string {
  return `${type}:${dir}:${len}`;
}

export function actionTypeById(id: string): ActionType | undefined {
  return ACTION_TYPES.find((a) => a.id === id);
}
