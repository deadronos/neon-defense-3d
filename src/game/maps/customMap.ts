import { TileType } from '../../types';
import { isRecord } from '../persistence/utils';

import { MAP_HEIGHT, MAP_WIDTH } from './mapLayouts';
import { generatePath } from './pathfinding';

export const CUSTOM_MAP_SCHEMA_VERSION = 1;
export const CUSTOM_MAPS_STORAGE_KEY = 'neon_defense_custom_maps_v1';
export const MAX_CUSTOM_MAP_NAME_LENGTH = 64;

export interface CustomMapDefinition {
  id: string;
  name: string;
  layout: number[][];
  updatedAt: string;
}

export interface CustomMapExportPayload {
  schemaVersion: 1;
  name: string;
  width: number;
  height: number;
  layout: number[][];
}

export interface MapValidationResult {
  ok: boolean;
  errors: string[];
  pathLength: number;
}

const VALID_TILE_VALUES = new Set<number>(Object.values(TileType));

export const cloneMapLayout = (layout: number[][]): number[][] => layout.map((row) => [...row]);

export const createEmptyMapLayout = (): number[][] =>
  Array.from({ length: MAP_HEIGHT }, () => Array<number>(MAP_WIDTH).fill(TileType.Grass));

export const validateMapLayout = (layout: unknown): MapValidationResult => {
  const errors: string[] = [];

  if (!Array.isArray(layout) || layout.length !== MAP_HEIGHT) {
    const found = Array.isArray(layout) ? layout.length : typeof layout;
    return {
      ok: false,
      errors: [`Map must have exactly ${MAP_HEIGHT} rows (found ${String(found)}).`],
      pathLength: 0,
    };
  }

  let hasDimensionOrTileError = false;
  let spawnCount = 0;
  let baseCount = 0;

  for (let z = 0; z < MAP_HEIGHT; z++) {
    const row: unknown = layout[z];
    if (!Array.isArray(row) || row.length !== MAP_WIDTH) {
      const found = Array.isArray(row) ? row.length : typeof row;
      errors.push(`Row ${z + 1} must have exactly ${MAP_WIDTH} columns (found ${String(found)}).`);
      hasDimensionOrTileError = true;
      continue;
    }

    for (let x = 0; x < MAP_WIDTH; x++) {
      const cell: unknown = row[x];
      if (typeof cell !== 'number' || !Number.isInteger(cell) || !VALID_TILE_VALUES.has(cell)) {
        errors.push(`Invalid tile value at (${x}, ${z}): ${String(cell)}.`);
        hasDimensionOrTileError = true;
        continue;
      }
      if (cell === TileType.Spawn) spawnCount += 1;
      if (cell === TileType.Base) baseCount += 1;
    }
  }

  if (hasDimensionOrTileError) {
    return { ok: false, errors, pathLength: 0 };
  }

  if (spawnCount !== 1) {
    errors.push(`Map must contain exactly 1 Spawn tile (found ${spawnCount}).`);
  }
  if (baseCount !== 1) {
    errors.push(`Map must contain exactly 1 Base tile (found ${baseCount}).`);
  }

  let pathLength = 0;
  if (spawnCount === 1 && baseCount === 1) {
    const path = generatePath(layout as number[][]);
    pathLength = path.length;
    if (pathLength === 0) {
      errors.push('No valid connected path from Spawn to Base.');
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    pathLength,
  };
};

export const exportCustomMapJson = (name: string, layout: number[][]): string => {
  const payload: CustomMapExportPayload = {
    schemaVersion: CUSTOM_MAP_SCHEMA_VERSION,
    name: name.trim() || 'Custom Sector',
    width: MAP_WIDTH,
    height: MAP_HEIGHT,
    layout: cloneMapLayout(layout),
  };
  return JSON.stringify(payload, null, 2);
};

export const parseCustomMapJson = (
  rawJson: string,
): { ok: true; map: { name: string; layout: number[][] } } | { ok: false; errors: string[] } => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, errors: ['Invalid JSON syntax.'] };
  }

  if (!isRecord(parsed)) {
    return { ok: false, errors: ['Map JSON must be an object.'] };
  }

  const errors: string[] = [];

  if (parsed.schemaVersion !== CUSTOM_MAP_SCHEMA_VERSION) {
    errors.push(`Unsupported or missing schemaVersion (expected ${CUSTOM_MAP_SCHEMA_VERSION}).`);
  }

  const rawName = parsed.name;
  const trimmedName = typeof rawName === 'string' ? rawName.trim() : '';
  if (!trimmedName) {
    errors.push('Map name must be a non-empty string.');
  } else if (trimmedName.length > MAX_CUSTOM_MAP_NAME_LENGTH) {
    errors.push(`Map name must be ${MAX_CUSTOM_MAP_NAME_LENGTH} characters or fewer.`);
  }

  if (parsed.width !== MAP_WIDTH || parsed.height !== MAP_HEIGHT) {
    errors.push(`Invalid map dimensions: expected ${MAP_WIDTH}x${MAP_HEIGHT}.`);
  }

  const layoutValidation = validateMapLayout(parsed.layout);
  if (!layoutValidation.ok) {
    errors.push(...layoutValidation.errors);
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    map: {
      name: trimmedName,
      layout: cloneMapLayout(parsed.layout as number[][]),
    },
  };
};

const isValidStoredCustomMap = (value: unknown): value is CustomMapDefinition => {
  if (!isRecord(value)) return false;
  if (typeof value.id !== 'string' || !value.id.trim()) return false;
  if (typeof value.name !== 'string' || !value.name.trim()) return false;
  if (typeof value.updatedAt !== 'string') return false;
  return validateMapLayout(value.layout).ok;
};

export const loadSavedCustomMaps = (): CustomMapDefinition[] => {
  try {
    const raw = localStorage.getItem(CUSTOM_MAPS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(isValidStoredCustomMap)
      .map((entry) => ({ ...entry, layout: cloneMapLayout(entry.layout) }));
  } catch {
    return [];
  }
};

const persistSavedCustomMaps = (maps: CustomMapDefinition[]): { ok: boolean; error?: string } => {
  try {
    localStorage.setItem(CUSTOM_MAPS_STORAGE_KEY, JSON.stringify(maps));
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
};

export const saveCustomMap = (entry: {
  id?: string;
  name: string;
  layout: number[][];
}): {
  ok: boolean;
  maps: CustomMapDefinition[];
  saved?: CustomMapDefinition;
  errors?: string[];
} => {
  const trimmedName = entry.name.trim();
  const validation = validateMapLayout(entry.layout);
  const errors: string[] = [];

  if (!trimmedName) {
    errors.push('Map name must not be empty.');
  } else if (trimmedName.length > MAX_CUSTOM_MAP_NAME_LENGTH) {
    errors.push(`Map name must be ${MAX_CUSTOM_MAP_NAME_LENGTH} characters or fewer.`);
  }
  if (!validation.ok) {
    errors.push(...validation.errors);
  }

  const existing = loadSavedCustomMaps();
  if (errors.length > 0) {
    return { ok: false, maps: existing, errors };
  }

  const now = new Date().toISOString();
  const id =
    entry.id && existing.some((item) => item.id === entry.id)
      ? entry.id
      : `custom-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  const saved: CustomMapDefinition = {
    id,
    name: trimmedName,
    layout: cloneMapLayout(entry.layout),
    updatedAt: now,
  };

  const nextMaps = existing.some((item) => item.id === id)
    ? existing.map((item) => (item.id === id ? saved : item))
    : [saved, ...existing];

  const persisted = persistSavedCustomMaps(nextMaps);
  if (!persisted.ok) {
    return {
      ok: false,
      maps: existing,
      errors: [persisted.error ?? 'Failed to save map to localStorage.'],
    };
  }

  return { ok: true, maps: nextMaps, saved };
};

export const deleteCustomMap = (id: string): CustomMapDefinition[] => {
  const existing = loadSavedCustomMaps();
  const nextMaps = existing.filter((item) => item.id !== id);
  persistSavedCustomMaps(nextMaps);
  return nextMaps;
};
