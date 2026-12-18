import type { EnemyTypeName } from '../../types';

import type { EngineVector3 } from './types';

export interface EnemyBreach {
  enemyId: string;
  enemyType: EnemyTypeName;
  leakCost: number;
}

export interface WaveBonusBreakdown {
  clearBonus: number;
  noLeakBonus: number;
  interestBonus: number;
  totalBonus: number;
}

export type EngineEvent =
  | { type: 'MoneyAwarded'; amount: number; reason?: string }
  | { type: 'LivesLost'; amount: number; source?: string; breaches?: EnemyBreach[] }
  | { type: 'DamageDealt'; amount: number }
  | { type: 'EnemyKilled'; enemyId: string; reward: number }
  | { type: 'WaveStarted'; wave: number }
  | ({ type: 'WaveCompleted'; wave: number } & Partial<WaveBonusBreakdown>)
  | ({ type: 'WaveBonusAwarded'; wave: number } & WaveBonusBreakdown)
  | { type: 'EffectSpawned'; effectId: string }
  | { type: 'ProjectileFired'; projectileId: string; towerId: string; origin?: EngineVector3 }
  | { type: 'BossSpawned'; enemyId: string; wave: number };

export const mergeEvents = (...sets: EngineEvent[][]): EngineEvent[] => sets.flat();
