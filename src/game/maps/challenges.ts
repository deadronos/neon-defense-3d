import { MAP_THEMES } from '../render/mapThemes';
import { MAP_TOPOLOGIES, generateProceduralMapDefinition } from '../wfc/generateMap';
import type { MapTopology } from '../wfc/generateMap';
import { createRNG } from '../wfc/rng';
import type { RNG } from '../wfc/rng';

import { DEFAULT_MAP_HEIGHT, DEFAULT_MAP_WIDTH } from './mapDefinition';
import type { MapDefinition, MapSize } from './mapDefinition';

export interface SectorModifier {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly enemySpeedMultiplier: number;
  readonly bountyMultiplier: number;
  readonly enemyHpMultiplier: number;
}

export interface SectorModifierMultipliers {
  readonly enemySpeedMultiplier: number;
  readonly bountyMultiplier: number;
  readonly enemyHpMultiplier: number;
}

export const DEFAULT_SECTOR_MULTIPLIERS: SectorModifierMultipliers = {
  enemySpeedMultiplier: 1,
  bountyMultiplier: 1,
  enemyHpMultiplier: 1,
};

/**
 * Curated pool of sector-wide combat and economy modifiers applied to
 * campaign sector choices and seeded daily challenges.
 */
export const SECTOR_MODIFIERS: readonly SectorModifier[] = [
  {
    id: 'overclocked',
    name: 'Overclocked',
    description: '+20% enemy speed, +15% bounty',
    enemySpeedMultiplier: 1.2,
    bountyMultiplier: 1.15,
    enemyHpMultiplier: 1,
  },
  {
    id: 'armored-plating',
    name: 'Armored Plating',
    description: '+25% enemy HP, +20% bounty',
    enemySpeedMultiplier: 1,
    bountyMultiplier: 1.2,
    enemyHpMultiplier: 1.25,
  },
  {
    id: 'high-value',
    name: 'High Value',
    description: '+30% bounty, +10% enemy HP',
    enemySpeedMultiplier: 1,
    bountyMultiplier: 1.3,
    enemyHpMultiplier: 1.1,
  },
  {
    id: 'swarm-surge',
    name: 'Swarm Surge',
    description: '+10% enemy speed, +15% HP, +25% bounty',
    enemySpeedMultiplier: 1.1,
    bountyMultiplier: 1.25,
    enemyHpMultiplier: 1.15,
  },
  {
    id: 'cryo-drag',
    name: 'Cryo Drag',
    description: '-15% enemy speed, -10% bounty',
    enemySpeedMultiplier: 0.85,
    bountyMultiplier: 0.9,
    enemyHpMultiplier: 1,
  },
  {
    id: 'glass-cannon',
    name: 'Glass Cannon',
    description: '-15% enemy HP, +25% speed, +15% bounty',
    enemySpeedMultiplier: 1.25,
    bountyMultiplier: 1.15,
    enemyHpMultiplier: 0.85,
  },
  {
    id: 'ironclad',
    name: 'Ironclad',
    description: '+40% enemy HP, -10% speed, +25% bounty',
    enemySpeedMultiplier: 0.9,
    bountyMultiplier: 1.25,
    enemyHpMultiplier: 1.4,
  },
  {
    id: 'black-market',
    name: 'Black Market',
    description: '+40% bounty, +20% speed, +20% HP',
    enemySpeedMultiplier: 1.2,
    bountyMultiplier: 1.4,
    enemyHpMultiplier: 1.2,
  },
];

const CHALLENGE_DIMENSIONS: readonly MapSize[] = [
  { width: DEFAULT_MAP_WIDTH, height: DEFAULT_MAP_HEIGHT },
  { width: DEFAULT_MAP_WIDTH + 2, height: DEFAULT_MAP_HEIGHT },
  { width: DEFAULT_MAP_WIDTH, height: DEFAULT_MAP_HEIGHT + 2 },
];

const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const SECTOR_OPTION_COUNT = 3;

const formatUtcDateKey = (date: Date): string => {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

/**
 * Normalizes a Date or date string into a canonical UTC `YYYY-MM-DD` key.
 */
export const toUtcDateKey = (date?: Date | string): string => {
  if (date === undefined) return formatUtcDateKey(new Date());
  if (typeof date === 'string') {
    const trimmed = date.trim();
    if (DATE_KEY_PATTERN.test(trimmed)) return trimmed;
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) return formatUtcDateKey(parsed);
    return formatUtcDateKey(new Date(0));
  }
  if (Number.isNaN(date.getTime())) return formatUtcDateKey(new Date(0));
  return formatUtcDateKey(date);
};

const roundMultiplier = (value: number): number => Math.round(value * 1000) / 1000;

/**
 * Combines a list of sector modifiers multiplicatively. Returns neutral `1.0`
 * multipliers when no modifiers are active.
 */
export const aggregateSectorModifiers = (
  modifiers?: readonly SectorModifier[],
): SectorModifierMultipliers => {
  if (!modifiers || modifiers.length === 0) return DEFAULT_SECTOR_MULTIPLIERS;
  let enemySpeedMultiplier = 1;
  let bountyMultiplier = 1;
  let enemyHpMultiplier = 1;

  for (let i = 0; i < modifiers.length; i += 1) {
    const mod = modifiers[i];
    if (Number.isFinite(mod.enemySpeedMultiplier) && mod.enemySpeedMultiplier > 0) {
      enemySpeedMultiplier *= mod.enemySpeedMultiplier;
    }
    if (Number.isFinite(mod.bountyMultiplier) && mod.bountyMultiplier > 0) {
      bountyMultiplier *= mod.bountyMultiplier;
    }
    if (Number.isFinite(mod.enemyHpMultiplier) && mod.enemyHpMultiplier > 0) {
      enemyHpMultiplier *= mod.enemyHpMultiplier;
    }
  }

  return {
    enemySpeedMultiplier: roundMultiplier(enemySpeedMultiplier),
    bountyMultiplier: roundMultiplier(bountyMultiplier),
    enemyHpMultiplier: roundMultiplier(enemyHpMultiplier),
  };
};

const pickUniqueModifiers = (rng: RNG, count: number): SectorModifier[] => {
  const pool = [...SECTOR_MODIFIERS];
  const selected: SectorModifier[] = [];
  const limit = Math.min(Math.max(0, count), pool.length);

  for (let i = 0; i < limit; i += 1) {
    const idx = Math.floor(rng.next() * pool.length);
    const [picked] = pool.splice(idx, 1);
    if (picked) selected.push(picked);
  }
  return selected;
};

const pickFrom = <T>(rng: RNG, items: readonly T[]): T =>
  items[Math.floor(rng.next() * items.length) % items.length];

const computeDifficultyRpMultiplier = (multipliers: SectorModifierMultipliers): number => {
  const threat = multipliers.enemySpeedMultiplier * multipliers.enemyHpMultiplier;
  if (threat <= 1) return 1;
  return roundMultiplier(1 + (threat - 1) * 0.6);
};

export interface DailyChallenge {
  readonly id: string;
  readonly dateKey: string;
  readonly seed: string;
  readonly map: MapDefinition;
  readonly topology: MapTopology;
  readonly themeId: string;
  readonly width: number;
  readonly height: number;
  readonly modifiers: readonly SectorModifier[];
  readonly multipliers: SectorModifierMultipliers;
}

/**
 * Deterministically builds the Daily Challenge for a given UTC date so every
 * client receives the exact same seed, map topology, theme, dimensions, and
 * sector modifiers.
 */
export const getDailyChallenge = (date?: Date | string): DailyChallenge => {
  const dateKey = toUtcDateKey(date);
  const seed = `daily-${dateKey}`;
  const rng = createRNG(`challenge:${seed}`);

  const topology = pickFrom(rng, MAP_TOPOLOGIES);
  const theme = pickFrom(rng, MAP_THEMES);
  const size = pickFrom(rng, CHALLENGE_DIMENSIONS);
  const modifierCount = rng.next() < 0.5 ? 1 : 2;
  const modifiers = pickUniqueModifiers(rng, modifierCount);
  const multipliers = aggregateSectorModifiers(modifiers);

  const generated = generateProceduralMapDefinition({
    seed,
    width: size.width,
    height: size.height,
    topology,
    includeModifiers: true,
    themeId: theme.id,
  });

  const map: MapDefinition = {
    ...generated,
    id: seed,
    name: `Daily ${dateKey}`,
    themeId: theme.id,
  };

  return {
    id: seed,
    dateKey,
    seed,
    map,
    topology,
    themeId: theme.id,
    width: size.width,
    height: size.height,
    modifiers,
    multipliers,
  };
};

export interface SectorOption {
  readonly id: string;
  readonly index: number;
  readonly seed: string;
  readonly map: MapDefinition;
  readonly topology: MapTopology;
  readonly themeId: string;
  readonly width: number;
  readonly height: number;
  readonly modifiers: readonly SectorModifier[];
  readonly multipliers: SectorModifierMultipliers;
  readonly bonusRpMultiplier: number;
  readonly bonusBountyMultiplier: number;
}

/**
 * Generates 3 distinct, deterministic sector choices for campaign / roguelite
 * progression given the current `sectorIndex` and run `seed`.
 */
export const getSectorOptions = (sectorIndex: number, seed: string): SectorOption[] => {
  const safeIndex = Math.max(0, Math.floor(sectorIndex));
  const safeSeed = seed.trim() || 'sector-default';
  const rng = createRNG(`sector-options:${safeSeed}:${safeIndex}`);

  const topologyPool = [...MAP_TOPOLOGIES];
  const themePool = [...MAP_THEMES];
  const options: SectorOption[] = [];

  for (let i = 0; i < SECTOR_OPTION_COUNT; i += 1) {
    const topoIdx = Math.floor(rng.next() * topologyPool.length);
    const [topology] = topologyPool.splice(topoIdx, 1);
    const themeIdx = Math.floor(rng.next() * themePool.length);
    const [theme] = themePool.splice(themeIdx, 1);
    const resolvedTopology = topology ?? MAP_TOPOLOGIES[i % MAP_TOPOLOGIES.length];
    const resolvedTheme = theme ?? MAP_THEMES[i % MAP_THEMES.length];
    const size = pickFrom(rng, CHALLENGE_DIMENSIONS);
    const modifierCount = i === 0 ? 1 : rng.next() < 0.45 ? 1 : 2;
    const modifiers = pickUniqueModifiers(rng, modifierCount);
    const multipliers = aggregateSectorModifiers(modifiers);
    const optionSeed = `${safeSeed}-s${safeIndex + 1}-o${i + 1}`;
    const generated = generateProceduralMapDefinition({
      seed: optionSeed,
      width: size.width,
      height: size.height,
      topology: resolvedTopology,
      includeModifiers: true,
      themeId: resolvedTheme.id,
    });

    const map: MapDefinition = {
      ...generated,
      id: optionSeed,
      name: `Sector ${String(safeIndex + 1).padStart(2, '0')}-${String.fromCharCode(65 + i)}`,
      themeId: resolvedTheme.id,
    };

    options.push({
      id: optionSeed,
      index: safeIndex + i,
      seed: optionSeed,
      map,
      topology: resolvedTopology,
      themeId: resolvedTheme.id,
      width: size.width,
      height: size.height,
      modifiers,
      multipliers,
      bonusRpMultiplier: computeDifficultyRpMultiplier(multipliers),
      bonusBountyMultiplier: multipliers.bountyMultiplier,
    });
  }

  return options;
};

export type ChallengeGrade = 'S' | 'A' | 'B' | 'C' | 'D';

export interface ChallengeScoreInput {
  readonly wavesCleared: number;
  readonly livesRemaining: number;
  readonly totalCurrencyEarned: number;
  readonly totalDamageDealt: number;
  readonly modifiers?: readonly SectorModifier[];
  readonly isVictory?: boolean;
}

export interface ChallengeScoreSummary {
  readonly totalScore: number;
  readonly waveScore: number;
  readonly livesBonus: number;
  readonly economyBonus: number;
  readonly modifierMultiplier: number;
  readonly grade: ChallengeGrade;
}

const resolveChallengeGrade = (score: number, isVictory: boolean): ChallengeGrade => {
  if (isVictory && score >= 4500) return 'S';
  if (score >= 3000) return 'A';
  if (score >= 1800) return 'B';
  if (score >= 800) return 'C';
  return 'D';
};

/**
 * Computes a deterministic, leaderboard-ready score summary for a run or daily
 * challenge attempt.
 */
export const calculateChallengeScore = (input: ChallengeScoreInput): ChallengeScoreSummary => {
  const wavesCleared = Math.max(0, Math.floor(input.wavesCleared));
  const livesRemaining = Math.max(0, Math.floor(input.livesRemaining));
  const totalCurrencyEarned = Math.max(0, Math.floor(input.totalCurrencyEarned));
  const totalDamageDealt = Math.max(0, Math.floor(input.totalDamageDealt));
  const isVictory = input.isVictory === true;

  const multipliers = aggregateSectorModifiers(input.modifiers);
  const modifierMultiplier = roundMultiplier(
    Math.max(0.5, multipliers.enemySpeedMultiplier * multipliers.enemyHpMultiplier),
  );

  const waveScore = wavesCleared * 250;
  const livesBonus = livesRemaining * 50;
  const economyBonus = Math.floor(totalCurrencyEarned * 0.4 + totalDamageDealt * 0.05);
  const victoryBonus = isVictory ? 1000 : 0;
  const totalScore = Math.floor(
    (waveScore + livesBonus + economyBonus + victoryBonus) * modifierMultiplier,
  );

  return {
    totalScore,
    waveScore,
    livesBonus,
    economyBonus,
    modifierMultiplier,
    grade: resolveChallengeGrade(totalScore, isVictory),
  };
};
