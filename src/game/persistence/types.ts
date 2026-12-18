import type { GraphicsQuality, TargetingMode, TowerType } from '../../types';
import type { SectorModifier } from '../maps/challenges';

export type Quality = GraphicsQuality;

export const CHECKPOINT_STORAGE_KEY_V1 = 'nd3d.checkpoint.v1';

export interface SaveV1 {
  schemaVersion: 1;
  timestamp: string; // ISO
  settings?: { quality?: Quality };
  ui: {
    currentMapIndex: number;
    gameMode?: 'CLASSIC' | 'ROGUELITE';
    roguePhase?: number;
    customMapSeed?: string | null;
    customMapLayout?: number[][] | null;
    /** Seed for the deterministic run-scoped engine RNG. */
    runSeed?: string | null;
    /** Active daily challenge or selected sector ID. */
    activeChallengeId?: string | null;
    /** Active sector-wide modifiers for the current run. */
    activeSectorModifiers?: SectorModifier[];
    money: number;
    lives: number;
    totalEarned: number;
    totalSpent: number;
    totalDamageDealt?: number;
    totalCurrencyEarned?: number;
    researchPoints: number;
    upgrades: Record<string, number>;
  };
  checkpoint: {
    waveToStart: number;
    towers: Array<{
      type: TowerType;
      targetingMode?: TargetingMode;
      level: number;
      x: number;
      z: number;
    }>;
  };
}

export interface MigrateResult {
  ok: boolean;
  save?: SaveV1;
  warnings: string[];
  errors?: string[];
}
