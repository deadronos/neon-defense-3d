import { TileType } from '../../types';
import { isRecord } from '../persistence/utils';

import { MAP_HEIGHT, MAP_WIDTH } from './mapLayouts';
import { buildWalkableRoutes, findDisconnectedSpawns } from './pathfinding';

export const CUSTOM_MAP_SCHEMA_VERSION = 1;
export const CUSTOM_MAPS_STORAGE_KEY = 'neon_defense_custom_maps_v1';
export const MAX_CUSTOM_MAP_NAME_LENGTH = 64;
export const MAX_CUSTOM_MAP_SPAWNS = 4;

export const MIN_CUSTOM_MAP_WIDTH = 6;
export const MIN_CUSTOM_MAP_HEIGHT = 4;
export const MAX_CUSTOM_MAP_WIDTH = 24;
export const MAX_CUSTOM_MAP_HEIGHT = 16;

export interface ValidateMapLayoutOptions {
  /** Require an exact column count. Defaults to MAP_WIDTH unless `allowDynamicDimensions` is true. */
  expectedWidth?: number;
  /** Require an exact row count. Defaults to MAP_HEIGHT unless `allowDynamicDimensions` is true. */
  expectedHeight?: number;
  /** Allow rectangular maps within MIN_CUSTOM_MAP_*..MAX_CUSTOM_MAP_* bounds. */
  allowDynamicDimensions?: boolean;
}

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

export const createEmptyMapLayout = (
  width: number = MAP_WIDTH,
  height: number = MAP_HEIGHT,
): number[][] => Array.from({ length: height }, () => Array<number>(width).fill(TileType.Grass));

const resolveTargetDimensions = (
  layout: unknown[],
  options: ValidateMapLayoutOptions,
): { ok: true; width: number; height: number } | { ok: false; error: string } => {
  const allowDynamic = options.allowDynamicDimensions === true;
  const expectedHeight = options.expectedHeight ?? (allowDynamic ? undefined : MAP_HEIGHT);
  const expectedWidth = options.expectedWidth ?? (allowDynamic ? undefined : MAP_WIDTH);

  if (expectedHeight !== undefined && layout.length !== expectedHeight) {
    return {
      ok: false,
      error: `Map must have exactly ${expectedHeight} rows (found ${layout.length}).`,
    };
  }
  if (layout.length < MIN_CUSTOM_MAP_HEIGHT || layout.length > MAX_CUSTOM_MAP_HEIGHT) {
    return {
      ok: false,
      error: `Map height must be between ${MIN_CUSTOM_MAP_HEIGHT} and ${MAX_CUSTOM_MAP_HEIGHT} rows (found ${layout.length}).`,
    };
  }

  const firstRow: unknown = layout[0];
  const derivedWidth = Array.isArray(firstRow) ? firstRow.length : -1;
  if (expectedWidth !== undefined) {
    return { ok: true, width: expectedWidth, height: layout.length };
  }
  if (derivedWidth < MIN_CUSTOM_MAP_WIDTH || derivedWidth > MAX_CUSTOM_MAP_WIDTH) {
    return {
      ok: false,
      error: `Map width must be between ${MIN_CUSTOM_MAP_WIDTH} and ${MAX_CUSTOM_MAP_WIDTH} columns (found ${String(derivedWidth)}).`,
    };
  }
  return { ok: true, width: derivedWidth, height: layout.length };
};

export const validateMapLayout = (
  layout: unknown,
  options: ValidateMapLayoutOptions = {},
): MapValidationResult => {
  const errors: string[] = [];

  if (!Array.isArray(layout)) {
    const fallbackHeight = options.expectedHeight ?? MAP_HEIGHT;
    return {
      ok: false,
      errors: [`Map must have exactly ${fallbackHeight} rows (found ${typeof layout}).`],
      pathLength: 0,
    };
  }

  const dims = resolveTargetDimensions(layout, options);
  if (!dims.ok) {
    return { ok: false, errors: [dims.error], pathLength: 0 };
  }

  const targetWidth = dims.width;
  const targetHeight = dims.height;

  let hasDimensionOrTileError = false;
  let spawnCount = 0;
  let baseCount = 0;

  for (let z = 0; z < targetHeight; z++) {
    const row: unknown = layout[z];
    if (!Array.isArray(row) || row.length !== targetWidth) {
      const found = Array.isArray(row) ? row.length : typeof row;
      errors.push(
        `Row ${z + 1} must have exactly ${targetWidth} columns (found ${String(found)}).`,
      );
      hasDimensionOrTileError = true;
      continue;
    }

    for (let x = 0; x < targetWidth; x++) {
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

  if (spawnCount === 0) {
    errors.push('Map must contain at least 1 Spawn tile (found 0).');
  } else if (spawnCount > MAX_CUSTOM_MAP_SPAWNS) {
    errors.push(
      `Map must contain at most ${MAX_CUSTOM_MAP_SPAWNS} Spawn tiles (found ${spawnCount}).`,
    );
  }
  if (baseCount !== 1) {
    errors.push(`Map must contain exactly 1 Base tile (found ${baseCount}).`);
  }

  let pathLength = 0;
  if (spawnCount >= 1 && spawnCount <= MAX_CUSTOM_MAP_SPAWNS && baseCount === 1) {
    const typedLayout = layout as number[][];
    const disconnectedSpawns = findDisconnectedSpawns(typedLayout);
    if (disconnectedSpawns.length > 0) {
      if (spawnCount === 1) {
        errors.push('No valid connected path from Spawn to Base.');
      } else {
        for (const [sx, sz] of disconnectedSpawns) {
          errors.push(`Spawn at (${sx}, ${sz}) has no valid connected path to Base.`);
        }
      }
    } else {
      const routes = buildWalkableRoutes(typedLayout);
      pathLength = routes[0]?.waypoints.length ?? 0;
      if (pathLength === 0) {
        errors.push('No valid connected path from Spawn to Base.');
      }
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
    width: layout[0]?.length ?? MAP_WIDTH,
    height: layout.length || MAP_HEIGHT,
    layout: cloneMapLayout(layout),
  };
  return JSON.stringify(payload, null, 2);
};

export const parseCustomMapJson = (
  rawJson: string,
  options: ValidateMapLayoutOptions = {},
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

  const allowDynamic = options.allowDynamicDimensions === true;
  const expectedWidth = options.expectedWidth ?? (allowDynamic ? undefined : MAP_WIDTH);
  const expectedHeight = options.expectedHeight ?? (allowDynamic ? undefined : MAP_HEIGHT);

  if (expectedWidth !== undefined && expectedHeight !== undefined) {
    if (parsed.width !== expectedWidth || parsed.height !== expectedHeight) {
      errors.push(`Invalid map dimensions: expected ${expectedWidth}x${expectedHeight}.`);
    }
  } else {
    const w = parsed.width;
    const h = parsed.height;
    if (
      typeof w !== 'number' ||
      !Number.isInteger(w) ||
      w < MIN_CUSTOM_MAP_WIDTH ||
      w > MAX_CUSTOM_MAP_WIDTH ||
      typeof h !== 'number' ||
      !Number.isInteger(h) ||
      h < MIN_CUSTOM_MAP_HEIGHT ||
      h > MAX_CUSTOM_MAP_HEIGHT
    ) {
      errors.push(
        `Invalid map dimensions: expected between ${MIN_CUSTOM_MAP_WIDTH}x${MIN_CUSTOM_MAP_HEIGHT} and ${MAX_CUSTOM_MAP_WIDTH}x${MAX_CUSTOM_MAP_HEIGHT}.`,
      );
    }
  }

  const layoutValidation = validateMapLayout(parsed.layout, options);
  if (!layoutValidation.ok) {
    errors.push(...layoutValidation.errors);
  } else if (Array.isArray(parsed.layout) && allowDynamic) {
    const actualHeight = parsed.layout.length;
    const firstRow: unknown = parsed.layout[0];
    const actualWidth = Array.isArray(firstRow) ? firstRow.length : -1;
    if (parsed.width !== actualWidth || parsed.height !== actualHeight) {
      errors.push(
        `Declared dimensions (${String(parsed.width)}x${String(parsed.height)}) do not match layout (${actualWidth}x${actualHeight}).`,
      );
    }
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
