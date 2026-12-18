import type { EffectKind } from '../../../types';
import type { EngineEffectIntent, EngineVector3 } from '../types';

export const createEffectIntent = (
  kind: EffectKind,
  effectCounter: number,
  position: EngineVector3,
  color: string | undefined,
  scale: number,
  createdAt: number,
  duration: number,
): { effect: EngineEffectIntent; newCounter: number } => {
  const newCounter = effectCounter + 1;
  const effect: EngineEffectIntent = {
    id: `effect-${newCounter}`,
    type: kind,
    position,
    color,
    scale,
    createdAt,
    duration,
  };
  return { effect, newCounter };
};
