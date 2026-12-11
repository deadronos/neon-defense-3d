import { clampMin, coerceInt, isRecord } from '../persistence/utils';

import { META_SCHEMA_VERSION, META_STORAGE_KEY_V1 } from './types';
import type { MetaProgressionState, MetaUpgradeId, MetaUpgradeLevels } from './types';
import { KNOWN_META_UPGRADE_IDS, META_UPGRADE_MAP, createInitialMetaProgression } from './upgrades';

export interface MetaMigrateResult {
  ok: boolean;
  state: MetaProgressionState;
  warnings: string[];
}

export const validateMetaProgression = (raw: unknown): { ok: boolean; errors: string[] } => {
  const errors: string[] = [];
  if (!isRecord(raw)) return { ok: false, errors: ['Meta-progression must be an object.'] };

  if (raw.schemaVersion !== META_SCHEMA_VERSION) {
    errors.push('Unsupported meta-progression schemaVersion.');
  }

  for (const field of ['shards', 'totalShardsEarned', 'runsCompleted', 'highestWave'] as const) {
    const value = raw[field];
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
      errors.push(`${field} must be a non-negative integer.`);
    }
  }

  if (!isRecord(raw.upgrades)) {
    errors.push('upgrades must be an object.');
  } else {
    for (const [key, value] of Object.entries(raw.upgrades)) {
      if (!KNOWN_META_UPGRADE_IDS.has(key)) {
        errors.push(`Unknown meta-upgrade key: ${key}`);
        continue;
      }
      const maxLevel = META_UPGRADE_MAP[key as MetaUpgradeId].maxLevel;
      if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > maxLevel) {
        errors.push(`upgrades.${key} must be an integer between 0 and ${maxLevel}.`);
      }
    }
  }

  return { ok: errors.length === 0, errors };
};

export const migrateMetaProgression = (raw: unknown): MetaMigrateResult => {
  const warnings: string[] = [];
  if (!isRecord(raw)) {
    return {
      ok: false,
      state: createInitialMetaProgression(),
      warnings: ['Invalid meta-progression payload; reset to defaults.'],
    };
  }

  if (raw.schemaVersion !== META_SCHEMA_VERSION) {
    warnings.push(
      `Migrated meta-progression from schemaVersion ${String(raw.schemaVersion)} to ${META_SCHEMA_VERSION}.`,
    );
  }

  const shards = clampMin(coerceInt(raw.shards, 0), 0);
  const totalShardsEarned = Math.max(shards, clampMin(coerceInt(raw.totalShardsEarned, 0), 0));
  const runsCompleted = clampMin(coerceInt(raw.runsCompleted, 0), 0);
  const highestWave = clampMin(coerceInt(raw.highestWave, 0), 0);

  const upgrades: MetaUpgradeLevels = {};
  if (isRecord(raw.upgrades)) {
    for (const [key, value] of Object.entries(raw.upgrades)) {
      if (!KNOWN_META_UPGRADE_IDS.has(key)) {
        warnings.push(`Ignored unknown meta-upgrade "${key}".`);
        continue;
      }
      const id = key as MetaUpgradeId;
      const maxLevel = META_UPGRADE_MAP[id].maxLevel;
      const parsed = coerceInt(value, 0);
      const clamped = Math.min(maxLevel, clampMin(parsed, 0));
      if (clamped !== parsed) {
        warnings.push(`Clamped meta-upgrade "${key}" level to ${clamped}.`);
      }
      if (clamped > 0) {
        upgrades[id] = clamped;
      }
    }
  } else if (raw.upgrades !== undefined) {
    warnings.push('Invalid upgrades field; reset upgrades to empty.');
  }

  return {
    ok: true,
    state: {
      schemaVersion: META_SCHEMA_VERSION,
      shards,
      totalShardsEarned,
      runsCompleted,
      highestWave,
      upgrades,
    },
    warnings,
  };
};

const getStorage = (): Storage | null => {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
};

export const saveMetaProgression = (
  state: MetaProgressionState,
): { ok: boolean; error?: string } => {
  const storage = getStorage();
  if (!storage) return { ok: false, error: 'localStorage is unavailable.' };
  try {
    storage.setItem(META_STORAGE_KEY_V1, JSON.stringify(state));
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
};

export const loadMetaProgression = (): MetaProgressionState => {
  const storage = getStorage();
  if (!storage) return createInitialMetaProgression();
  try {
    const raw = storage.getItem(META_STORAGE_KEY_V1);
    if (!raw) return createInitialMetaProgression();
    const parsed = JSON.parse(raw) as unknown;
    const migrated = migrateMetaProgression(parsed);
    return migrated.state;
  } catch (err) {
    console.warn('[META] Failed to load meta-progression, using defaults:', err);
    return createInitialMetaProgression();
  }
};

export const clearMetaProgression = (): void => {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.removeItem(META_STORAGE_KEY_V1);
  } catch (err) {
    console.warn('[META] Failed to clear meta-progression:', err);
  }
};
