import {
  computeCombatIntensity,
  resolveSpatialSfxOptions,
  type SfxPlayOptions,
} from '../audio/spatialAudio';

import type { EngineEvent } from './events';
import type { EngineMutableVector3, EngineState } from './types';

export type TickEventSfxId = 'impact' | 'shoot' | 'kill' | 'wave' | 'lifeLost';

export interface TickEventSfx {
  id: TickEventSfxId;
  options: SfxPlayOptions;
}

export interface TickEventsResult {
  sfx: TickEventSfx[];
  kills: number;
}

/**
 * Translates engine tick events into ordered sound-effect cues and kill counts.
 * Pure: reads engine state and cached enemy positions without mutating either.
 */
export const processTickEvents = (
  state: EngineState,
  events: readonly EngineEvent[],
  enemyPositions: ReadonlyMap<string, EngineMutableVector3>,
): TickEventsResult => {
  if (events.length === 0) return { sfx: [], kills: 0 };

  const combatIntensity = computeCombatIntensity(
    state.enemies.length,
    state.projectiles.length,
    events.length,
  );
  const sfx: TickEventSfx[] = [];
  let kills = 0;

  for (const event of events) {
    switch (event.type) {
      case 'EffectSpawned': {
        const effect = state.effects.find((item) => item.id === event.effectId);
        sfx.push({
          id: 'impact',
          options: resolveSpatialSfxOptions(effect?.position, combatIntensity),
        });
        break;
      }
      case 'ProjectileFired': {
        const origin =
          event.origin ?? state.projectiles.find((item) => item.id === event.projectileId)?.origin;
        sfx.push({
          id: 'shoot',
          options: resolveSpatialSfxOptions(origin, combatIntensity),
        });
        break;
      }
      case 'EnemyKilled': {
        const position = enemyPositions.get(event.enemyId);
        sfx.push({
          id: 'kill',
          options: resolveSpatialSfxOptions(position, combatIntensity),
        });
        kills += 1;
        break;
      }
      case 'WaveStarted':
        sfx.push({ id: 'wave', options: { intensity: combatIntensity } });
        break;
      case 'LivesLost':
        sfx.push({ id: 'lifeLost', options: { intensity: combatIntensity } });
        break;
      default:
        break;
    }
  }

  return { sfx, kills };
};
