/**
 * Persistent Meta-Progression / Research Lab system.
 *
 * Players earn Neon Shards from runs (waves cleared, sector victories, roguelite phases)
 * and spend them on permanent upgrades persisted in `localStorage` across sessions.
 *
 * At level 0 for all upgrades, every modifier evaluates to 0 so baseline game balance
 * and existing unit tests remain 100% unchanged.
 */

export const META_STORAGE_KEY_V1 = 'nd3d.meta.v1';
export const META_SCHEMA_VERSION = 1 as const;

export const MetaUpgradeId = {
  STARTING_CREDITS: 'STARTING_CREDITS',
  BASE_INTEGRITY: 'BASE_INTEGRITY',
  TOWER_DAMAGE: 'TOWER_DAMAGE',
  TOWER_RANGE: 'TOWER_RANGE',
  ECONOMY_EFFICIENCY: 'ECONOMY_EFFICIENCY',
} as const;

export type MetaUpgradeId = (typeof MetaUpgradeId)[keyof typeof MetaUpgradeId];

export type MetaUpgradeLevels = Partial<Record<MetaUpgradeId, number>>;

export interface MetaUpgradeDefinition {
  id: MetaUpgradeId;
  name: string;
  description: string;
  icon: string;
  accentColor: string;
  maxLevel: number;
  baseCost: number;
  costStep: number;
  /** Bonus per level (e.g. 15 for credits, 2 for lives, 0.03 for 3% damage). */
  bonusPerLevel: number;
  /** Formats cumulative bonus for UI display (e.g. "+30 Credits", "+6%"). */
  formatBonus: (level: number) => string;
}

export interface MetaProgressionState {
  schemaVersion: typeof META_SCHEMA_VERSION;
  shards: number;
  totalShardsEarned: number;
  runsCompleted: number;
  highestWave: number;
  upgrades: MetaUpgradeLevels;
}

export interface RunRewardInput {
  wavesCleared: number;
  isVictory: boolean;
  gameMode: 'CLASSIC' | 'ROGUELITE';
  roguePhasesCleared?: number;
}

export interface MetaBonuses {
  startingCredits: number;
  maxLives: number;
  damageMultiplierBonus: number;
  rangeMultiplierBonus: number;
  economyMultiplierBonus: number;
}
