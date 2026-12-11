import { META_SCHEMA_VERSION, MetaUpgradeId } from './types';
import type {
  MetaBonuses,
  MetaProgressionState,
  MetaUpgradeDefinition,
  MetaUpgradeLevels,
  RunRewardInput,
} from './types';

export const META_UPGRADES: readonly MetaUpgradeDefinition[] = [
  {
    id: MetaUpgradeId.STARTING_CREDITS,
    name: 'Reserve Capacitor',
    description: 'Increases starting credits at the beginning of each run and sector.',
    icon: '⚡',
    accentColor: '#facc15',
    maxLevel: 5,
    baseCost: 10,
    costStep: 10,
    bonusPerLevel: 15,
    formatBonus: (level) => `+${level * 15} Credits`,
  },
  {
    id: MetaUpgradeId.BASE_INTEGRITY,
    name: 'Core Shielding',
    description: 'Reinforces base integrity with additional starting and maximum lives.',
    icon: '🛡️',
    accentColor: '#f43f5e',
    maxLevel: 5,
    baseCost: 12,
    costStep: 12,
    bonusPerLevel: 2,
    formatBonus: (level) => `+${level * 2} Lives`,
  },
  {
    id: MetaUpgradeId.TOWER_DAMAGE,
    name: 'Weapon Calibration',
    description: 'Permanently boosts damage output for all deployed towers.',
    icon: '⚔️',
    accentColor: '#ff0055',
    maxLevel: 5,
    baseCost: 15,
    costStep: 15,
    bonusPerLevel: 0.03,
    formatBonus: (level) => `+${level * 3}% Damage`,
  },
  {
    id: MetaUpgradeId.TOWER_RANGE,
    name: 'Optic Telemetry',
    description: 'Permanently extends targeting range for all deployed towers.',
    icon: '📡',
    accentColor: '#00f2ff',
    maxLevel: 5,
    baseCost: 12,
    costStep: 12,
    bonusPerLevel: 0.03,
    formatBonus: (level) => `+${level * 3}% Range`,
  },
  {
    id: MetaUpgradeId.ECONOMY_EFFICIENCY,
    name: 'Matter Reclaimer',
    description: 'Increases credits salvaged from defeated enemies.',
    icon: '💎',
    accentColor: '#a855f7',
    maxLevel: 5,
    baseCost: 12,
    costStep: 12,
    bonusPerLevel: 0.04,
    formatBonus: (level) => `+${level * 4}% Bounty`,
  },
] as const;

export const META_UPGRADE_MAP: Readonly<Record<MetaUpgradeId, MetaUpgradeDefinition>> = {
  [MetaUpgradeId.STARTING_CREDITS]: META_UPGRADES[0],
  [MetaUpgradeId.BASE_INTEGRITY]: META_UPGRADES[1],
  [MetaUpgradeId.TOWER_DAMAGE]: META_UPGRADES[2],
  [MetaUpgradeId.TOWER_RANGE]: META_UPGRADES[3],
  [MetaUpgradeId.ECONOMY_EFFICIENCY]: META_UPGRADES[4],
};

export const KNOWN_META_UPGRADE_IDS = new Set<string>(Object.values(MetaUpgradeId));

export const createInitialMetaProgression = (): MetaProgressionState => ({
  schemaVersion: META_SCHEMA_VERSION,
  shards: 0,
  totalShardsEarned: 0,
  runsCompleted: 0,
  highestWave: 0,
  upgrades: {},
});

/**
 * Returns the shard cost to purchase the next level of a meta-upgrade.
 * Returns `Infinity` if already at max level.
 */
export const getMetaUpgradeCost = (id: MetaUpgradeId, currentLevel: number): number => {
  const def = META_UPGRADE_MAP[id];
  const clamped = Math.max(0, Math.floor(currentLevel));
  if (clamped >= def.maxLevel) return Infinity;
  return def.baseCost + clamped * def.costStep;
};

/**
 * Computes the total shards spent to reach `level` for a given upgrade.
 */
export const getMetaUpgradeTotalSpent = (id: MetaUpgradeId, level: number): number => {
  const def = META_UPGRADE_MAP[id];
  const clamped = Math.min(def.maxLevel, Math.max(0, Math.floor(level)));
  let total = 0;
  for (let lvl = 0; lvl < clamped; lvl += 1) {
    total += def.baseCost + lvl * def.costStep;
  }
  return total;
};

/**
 * Computes all cumulative gameplay bonuses from the current meta-upgrade levels.
 */
export const getMetaBonuses = (upgrades: MetaUpgradeLevels = {}): MetaBonuses => {
  const clampLevel = (id: MetaUpgradeId) =>
    Math.min(META_UPGRADE_MAP[id].maxLevel, Math.max(0, Math.floor(upgrades[id] ?? 0)));

  return {
    startingCredits:
      clampLevel(MetaUpgradeId.STARTING_CREDITS) *
      META_UPGRADE_MAP[MetaUpgradeId.STARTING_CREDITS].bonusPerLevel,
    maxLives:
      clampLevel(MetaUpgradeId.BASE_INTEGRITY) *
      META_UPGRADE_MAP[MetaUpgradeId.BASE_INTEGRITY].bonusPerLevel,
    damageMultiplierBonus:
      clampLevel(MetaUpgradeId.TOWER_DAMAGE) *
      META_UPGRADE_MAP[MetaUpgradeId.TOWER_DAMAGE].bonusPerLevel,
    rangeMultiplierBonus:
      clampLevel(MetaUpgradeId.TOWER_RANGE) *
      META_UPGRADE_MAP[MetaUpgradeId.TOWER_RANGE].bonusPerLevel,
    economyMultiplierBonus:
      clampLevel(MetaUpgradeId.ECONOMY_EFFICIENCY) *
      META_UPGRADE_MAP[MetaUpgradeId.ECONOMY_EFFICIENCY].bonusPerLevel,
  };
};

/**
 * Calculates Neon Shards earned from a run or sector/phase completion.
 *
 * - 2 shards per wave cleared
 * - +15 bonus shards on Classic sector victory
 * - +10 bonus shards per Roguelite phase cleared
 */
export const calculateRunShardReward = (input: RunRewardInput): number => {
  const wavesCleared = Math.max(0, Math.floor(input.wavesCleared));
  const waveShards = wavesCleared * 2;
  const victoryBonus = input.isVictory && input.gameMode === 'CLASSIC' ? 15 : 0;
  const rogueBonus =
    input.gameMode === 'ROGUELITE'
      ? Math.max(0, Math.floor(input.roguePhasesCleared ?? 0)) * 10
      : 0;
  return waveShards + victoryBonus + rogueBonus;
};

/**
 * Attempts to purchase the next level of a meta-upgrade.
 * Returns the updated state, or the original state if maxed or unaffordable.
 */
export const purchaseMetaUpgrade = (
  state: MetaProgressionState,
  id: MetaUpgradeId,
): MetaProgressionState => {
  const def = META_UPGRADE_MAP[id];
  const currentLevel = Math.max(0, Math.floor(state.upgrades[id] ?? 0));
  if (currentLevel >= def.maxLevel) return state;

  const cost = getMetaUpgradeCost(id, currentLevel);
  if (state.shards < cost) return state;

  return {
    ...state,
    shards: state.shards - cost,
    upgrades: {
      ...state.upgrades,
      [id]: currentLevel + 1,
    },
  };
};

/**
 * Refunds all purchased meta-upgrades back into available Neon Shards.
 */
export const refundAllMetaUpgrades = (state: MetaProgressionState): MetaProgressionState => {
  let refunded = 0;
  for (const def of META_UPGRADES) {
    const level = state.upgrades[def.id] ?? 0;
    refunded += getMetaUpgradeTotalSpent(def.id, level);
  }
  if (refunded === 0 && Object.keys(state.upgrades).length === 0) return state;

  return {
    ...state,
    shards: state.shards + refunded,
    upgrades: {},
  };
};

/**
 * Records a completed run / wave milestone and awards Neon Shards.
 */
export const recordMetaRunReward = (
  state: MetaProgressionState,
  shardsEarned: number,
  highestWaveReached: number,
  incrementRuns = true,
): MetaProgressionState => {
  const safeEarned = Math.max(0, Math.floor(shardsEarned));
  const safeWave = Math.max(0, Math.floor(highestWaveReached));
  return {
    ...state,
    shards: state.shards + safeEarned,
    totalShardsEarned: state.totalShardsEarned + safeEarned,
    runsCompleted: state.runsCompleted + (incrementRuns ? 1 : 0),
    highestWave: Math.max(state.highestWave, safeWave),
  };
};
