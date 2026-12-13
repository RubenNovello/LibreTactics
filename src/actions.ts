// Player action catalog. The player's rotation (radians) gives the direction,
// so every action is available in all directions.
export interface ActionDef {
  id: string;
  labelKey: string;
}

export const ACTIONS: ActionDef[] = [
  { id: '', labelKey: 'noAction' },
  { id: 'run', labelKey: 'run' },
  { id: 'dribble', labelKey: 'dribble' },
  { id: 'pass', labelKey: 'pass' },
  { id: 'shot', labelKey: 'shot' }
];

export function actionById(id: string): ActionDef | undefined {
  return ACTIONS.find((a) => a.id === id);
}
