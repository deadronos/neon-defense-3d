import { TileModifierType, TileType } from '../../types';
import type { TileModifier } from '../../types';
import { gridKey } from '../../utils/gridKey';

import type { TileModifierEntry } from './mapDefinition';

export interface TileModifierConfig {
  label: string;
  description: string;
  color: string;
  damageMultiplier: number;
  rangeMultiplier: number;
  cooldownMultiplier: number;
  enemySpeedMultiplier: number;
  enemyDamagePerSec: number;
  buildable: boolean;
}

export const TILE_MODIFIER_CONFIGS: Readonly<Record<TileModifierType, TileModifierConfig>> = {
  [TileModifierType.Energized]: {
    label: 'Energized',
    description: '+25% damage, -10% cooldown',
    color: '#facc15',
    damageMultiplier: 1.25,
    rangeMultiplier: 1,
    cooldownMultiplier: 0.9,
    enemySpeedMultiplier: 1,
    enemyDamagePerSec: 0,
    buildable: true,
  },
  [TileModifierType.HighGround]: {
    label: 'High Ground',
    description: '+25% range',
    color: '#38bdf8',
    damageMultiplier: 1,
    rangeMultiplier: 1.25,
    cooldownMultiplier: 1,
    enemySpeedMultiplier: 1,
    enemyDamagePerSec: 0,
    buildable: true,
  },
  [TileModifierType.Hazard]: {
    label: 'Hazard',
    description: '-25% enemy speed, 6 DPS (non-lethal)',
    color: '#f97316',
    damageMultiplier: 1,
    rangeMultiplier: 1,
    cooldownMultiplier: 1,
    enemySpeedMultiplier: 0.75,
    enemyDamagePerSec: 6,
    buildable: false,
  },
  [TileModifierType.PowerNode]: {
    label: 'Power Node',
    description: '+15% damage, +15% range',
    color: '#a855f7',
    damageMultiplier: 1.15,
    rangeMultiplier: 1.15,
    cooldownMultiplier: 1,
    enemySpeedMultiplier: 1,
    enemyDamagePerSec: 0,
    buildable: true,
  },
};

export interface TowerModifierBonuses {
  damageMultiplier: number;
  rangeMultiplier: number;
  cooldownMultiplier: number;
  modifier: TileModifier | undefined;
}

export interface EnemyTileModifierEffects {
  speedMultiplier: number;
  damagePerSec: number;
  modifier: TileModifier | undefined;
}

export interface TileModifierValidationResult {
  ok: boolean;
  errors: string[];
}

const VALID_MODIFIER_TYPES = new Set<string>(Object.values(TileModifierType));

export const isTileModifierType = (value: string): value is TileModifierType =>
  VALID_MODIFIER_TYPES.has(value);

/**
 * Returns the first valid {@link TileModifier} matching `(x, z)`, if any.
 */
export const getTileModifierAt = (
  modifiers: readonly TileModifierEntry[] | undefined,
  x: number,
  z: number,
): TileModifier | undefined => {
  if (!modifiers || modifiers.length === 0) return undefined;
  for (let i = 0; i < modifiers.length; i += 1) {
    const entry = modifiers[i];
    if (entry.x === x && entry.z === z && isTileModifierType(entry.type)) {
      return entry.value !== undefined
        ? { x: entry.x, z: entry.z, type: entry.type, value: entry.value }
        : { x: entry.x, z: entry.z, type: entry.type };
    }
  }
  return undefined;
};

/**
 * Resolves the tower stat multipliers contributed by a tile modifier at `(gridX, gridZ)`.
 */
export const getTowerModifierBonuses = (
  modifiers: readonly TileModifierEntry[] | undefined,
  gridX: number,
  gridZ: number,
): TowerModifierBonuses => {
  const modifier = getTileModifierAt(modifiers, gridX, gridZ);
  if (!modifier) {
    return {
      damageMultiplier: 1,
      rangeMultiplier: 1,
      cooldownMultiplier: 1,
      modifier: undefined,
    };
  }
  const config = TILE_MODIFIER_CONFIGS[modifier.type];
  return {
    damageMultiplier: config.damageMultiplier,
    rangeMultiplier: config.rangeMultiplier,
    cooldownMultiplier: config.cooldownMultiplier,
    modifier,
  };
};

/**
 * Resolves the enemy speed multiplier and DPS effects for a tile at `(tileX, tileZ)`.
 */
export const getEnemyTileModifierEffects = (
  modifiers: readonly TileModifierEntry[] | undefined,
  tileX: number,
  tileZ: number,
): EnemyTileModifierEffects => {
  const modifier = getTileModifierAt(modifiers, tileX, tileZ);
  if (!modifier) {
    return {
      speedMultiplier: 1,
      damagePerSec: 0,
      modifier: undefined,
    };
  }
  const config = TILE_MODIFIER_CONFIGS[modifier.type];
  return {
    speedMultiplier: config.enemySpeedMultiplier,
    damagePerSec: config.enemyDamagePerSec,
    modifier,
  };
};

/**
 * Validates tile modifiers against map bounds, modifier types, duplicates, and tile compatibility.
 */
export const validateTileModifiers = (
  modifiers: readonly TileModifierEntry[] | undefined,
  layout: readonly (readonly number[])[],
): TileModifierValidationResult => {
  const errors: string[] = [];
  if (!modifiers || modifiers.length === 0) {
    return { ok: true, errors };
  }

  const height = layout.length;
  const width = layout[0]?.length ?? 0;
  const seen = new Set<string>();

  for (let i = 0; i < modifiers.length; i += 1) {
    const entry = modifiers[i];
    if (!Number.isInteger(entry.x) || !Number.isInteger(entry.z)) {
      errors.push(`Modifier #${i} has non-integer coordinates (${entry.x}, ${entry.z}).`);
      continue;
    }
    if (entry.x < 0 || entry.x >= width || entry.z < 0 || entry.z >= height) {
      errors.push(
        `Modifier #${i} at (${entry.x}, ${entry.z}) is outside map bounds (${width}x${height}).`,
      );
      continue;
    }
    if (!isTileModifierType(entry.type)) {
      errors.push(`Modifier #${i} has unknown type "${entry.type}".`);
      continue;
    }
    if (entry.value !== undefined && (!Number.isFinite(entry.value) || entry.value <= 0)) {
      errors.push(`Modifier #${i} has invalid value (${String(entry.value)}).`);
      continue;
    }

    const key = gridKey(entry.x, entry.z);
    if (seen.has(key)) {
      errors.push(`Duplicate modifier at (${entry.x}, ${entry.z}).`);
      continue;
    }
    seen.add(key);

    const tile = layout[entry.z]?.[entry.x];
    const config = TILE_MODIFIER_CONFIGS[entry.type];
    if (config.buildable && tile !== TileType.Grass) {
      errors.push(
        `Buildable modifier "${entry.type}" at (${entry.x}, ${entry.z}) must be placed on a Grass tile.`,
      );
    } else if (!config.buildable && tile !== TileType.Path) {
      errors.push(
        `Hazard modifier "${entry.type}" at (${entry.x}, ${entry.z}) must be placed on a Path tile.`,
      );
    }
  }

  return { ok: errors.length === 0, errors };
};

/**
 * Returns only tile modifiers that are in-bounds, valid, non-duplicate, and compatible
 * with the underlying tile type (buildable modifiers on Grass, hazards on Path).
 */
export const filterCompatibleTileModifiers = (
  modifiers: readonly TileModifierEntry[] | undefined,
  layout: readonly (readonly number[])[],
): TileModifierEntry[] => {
  if (!modifiers || modifiers.length === 0) return [];

  const height = layout.length;
  const width = layout[0]?.length ?? 0;
  const seen = new Set<string>();
  const compatible: TileModifierEntry[] = [];

  for (let i = 0; i < modifiers.length; i += 1) {
    const entry = modifiers[i];
    if (!Number.isInteger(entry.x) || !Number.isInteger(entry.z)) continue;
    if (entry.x < 0 || entry.x >= width || entry.z < 0 || entry.z >= height) continue;
    if (!isTileModifierType(entry.type)) continue;
    if (entry.value !== undefined && (!Number.isFinite(entry.value) || entry.value <= 0)) continue;

    const key = gridKey(entry.x, entry.z);
    if (seen.has(key)) continue;

    const tile = layout[entry.z]?.[entry.x];
    const config = TILE_MODIFIER_CONFIGS[entry.type];
    const isCompatible = config.buildable ? tile === TileType.Grass : tile === TileType.Path;
    if (!isCompatible) continue;

    seen.add(key);
    compatible.push(entry);
  }

  return compatible;
};
