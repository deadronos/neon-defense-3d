import { TileType } from '../../types';
import type { TileModifier } from '../../types';
import { isRecord } from '../persistence/utils';

import type { TileModifierEntry } from './mapDefinition';
import { MAP_HEIGHT, MAP_WIDTH } from './mapLayouts';
import { isTileModifierType, validateTileModifiers } from './modifiers';
import { buildWalkableRoutes, findDisconnectedSpawns } from './pathfinding';

export const CUSTOM_MAP_SCHEMA_VERSION = 2;
export const LEGACY_CUSTOM_MAP_SCHEMA_VERSION = 1;
export const CUSTOM_MAPS_STORAGE_KEY = 'neon_defense_custom_maps_v1';
export const MAX_CUSTOM_MAP_NAME_LENGTH = 64;
export const MAX_CUSTOM_MAP_THEME_ID_LENGTH = 64;
export const MAX_CUSTOM_MAP_SPAWNS = 4;

export const MIN_CUSTOM_MAP_WIDTH = 6;
export const MIN_CUSTOM_MAP_HEIGHT = 4;
export const MAX_CUSTOM_MAP_WIDTH = 24;
export const MAX_CUSTOM_MAP_HEIGHT = 16;

const LOW_BUILDABLE_RATIO_THRESHOLD = 0.35;

export interface ValidateMapLayoutOptions {
  /** Require an exact column count. Defaults to MAP_WIDTH unless `allowDynamicDimensions` is true. */
  expectedWidth?: number;
  /** Require an exact row count. Defaults to MAP_HEIGHT unless `allowDynamicDimensions` is true. */
  expectedHeight?: number;
  /** Allow rectangular maps within MIN_CUSTOM_MAP_*..MAX_CUSTOM_MAP_* bounds. */
  allowDynamicDimensions?: boolean;
  /** Optional tile modifiers to validate against layout bounds and tile types. */
  modifiers?: readonly TileModifierEntry[];
}

export interface CustomMapDefinition {
  id: string;
  name: string;
  width: number;
  height: number;
  layout: number[][];
  themeId?: string;
  modifiers?: TileModifier[];
  schemaVersion: typeof CUSTOM_MAP_SCHEMA_VERSION;
  updatedAt: string;
}

export interface CustomMapExportPayload {
  schemaVersion: typeof CUSTOM_MAP_SCHEMA_VERSION;
  name: string;
  width: number;
  height: number;
  layout: number[][];
  themeId?: string;
  modifiers?: TileModifier[];
}

export interface CustomMapMetadata {
  themeId?: string;
  modifiers?: TileModifier[];
}

export interface MapValidationResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
  pathLength: number;
}

const VALID_TILE_VALUES = new Set<number>(Object.values(TileType));

export const cloneMapLayout = (layout: readonly (readonly number[])[]): number[][] =>
  layout.map((row) => [...row]);

export const cloneTileModifiers = (
  modifiers: readonly TileModifier[] | undefined,
): TileModifier[] =>
  modifiers
    ? modifiers.map((mod) =>
        mod.value !== undefined
          ? { x: mod.x, z: mod.z, type: mod.type, value: mod.value }
          : { x: mod.x, z: mod.z, type: mod.type },
      )
    : [];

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

const computeLayoutWarnings = (
  layout: readonly (readonly number[])[],
  width: number,
  height: number,
  pathLength: number,
  buildableCount: number,
): string[] => {
  const warnings: string[] = [];
  const totalTiles = width * height;

  if (pathLength > 0) {
    const minRecommendedPath = Math.max(6, Math.floor((width + height) * 0.5));
    if (pathLength < minRecommendedPath) {
      warnings.push(
        `Short path (${pathLength} tiles; ${minRecommendedPath}+ recommended for tactical defense).`,
      );
    }
  }

  let clumpCount = 0;
  let firstClumpX = -1;
  let firstClumpZ = -1;
  for (let z = 0; z < height - 1; z += 1) {
    for (let x = 0; x < width - 1; x += 1) {
      if (
        layout[z][x] === TileType.Path &&
        layout[z][x + 1] === TileType.Path &&
        layout[z + 1][x] === TileType.Path &&
        layout[z + 1][x + 1] === TileType.Path
      ) {
        if (clumpCount === 0) {
          firstClumpX = x;
          firstClumpZ = z;
        }
        clumpCount += 1;
      }
    }
  }
  if (clumpCount > 0) {
    warnings.push(
      `Contains ${clumpCount} 2×2 path clump${clumpCount === 1 ? '' : 's'} (first at ${firstClumpX}, ${firstClumpZ}); narrower corridors improve lane clarity.`,
    );
  }

  if (totalTiles > 0) {
    const ratio = buildableCount / totalTiles;
    if (ratio < LOW_BUILDABLE_RATIO_THRESHOLD) {
      warnings.push(
        `Low buildable tile ratio (${Math.round(ratio * 100)}%); leave more buildable tiles for towers.`,
      );
    }
  }

  return warnings;
};

export const validateMapLayout = (
  layout: unknown,
  options: ValidateMapLayoutOptions = {},
): MapValidationResult => {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!Array.isArray(layout)) {
    const fallbackHeight = options.expectedHeight ?? MAP_HEIGHT;
    return {
      ok: false,
      errors: [`Map must have exactly ${fallbackHeight} rows (found ${typeof layout}).`],
      warnings,
      pathLength: 0,
    };
  }

  const dims = resolveTargetDimensions(layout, options);
  if (!dims.ok) {
    return { ok: false, errors: [dims.error], warnings, pathLength: 0 };
  }

  const targetWidth = dims.width;
  const targetHeight = dims.height;

  let hasDimensionOrTileError = false;
  let spawnCount = 0;
  let baseCount = 0;
  let buildableCount = 0;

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
      else if (cell === TileType.Base) baseCount += 1;
      else if (cell === TileType.Grass) buildableCount += 1;
    }
  }

  if (hasDimensionOrTileError) {
    return { ok: false, errors, warnings, pathLength: 0 };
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

  const typedLayout = layout as number[][];
  let pathLength = 0;
  if (spawnCount >= 1 && spawnCount <= MAX_CUSTOM_MAP_SPAWNS && baseCount === 1) {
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

  if (options.modifiers && options.modifiers.length > 0) {
    const modifierValidation = validateTileModifiers(options.modifiers, typedLayout);
    if (!modifierValidation.ok) {
      errors.push(...modifierValidation.errors);
    }
  }

  warnings.push(
    ...computeLayoutWarnings(typedLayout, targetWidth, targetHeight, pathLength, buildableCount),
  );

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    pathLength,
  };
};

const parseOptionalThemeId = (value: unknown, errors: string[]): string | undefined => {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') {
    errors.push('themeId must be a string.');
    return undefined;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    errors.push('themeId must be a non-empty string.');
    return undefined;
  }
  if (trimmed.length > MAX_CUSTOM_MAP_THEME_ID_LENGTH) {
    errors.push(`themeId must be ${MAX_CUSTOM_MAP_THEME_ID_LENGTH} characters or fewer.`);
    return undefined;
  }
  return trimmed;
};

const parseOptionalModifiers = (value: unknown, errors: string[]): TileModifier[] | undefined => {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) {
    errors.push('modifiers must be an array.');
    return undefined;
  }
  const parsed: TileModifier[] = [];
  for (let i = 0; i < value.length; i += 1) {
    const item: unknown = value[i];
    if (!isRecord(item)) {
      errors.push(`Modifier #${i} must be an object.`);
      continue;
    }
    if (typeof item.x !== 'number' || typeof item.z !== 'number') {
      errors.push(`Modifier #${i} must have numeric x and z coordinates.`);
      continue;
    }
    if (typeof item.type !== 'string' || !isTileModifierType(item.type)) {
      errors.push(`Modifier #${i} has unknown type "${String(item.type)}".`);
      continue;
    }
    if (
      item.value !== undefined &&
      (typeof item.value !== 'number' || !Number.isFinite(item.value) || item.value <= 0)
    ) {
      errors.push(`Modifier #${i} has invalid value (${String(item.value)}).`);
      continue;
    }
    parsed.push(
      item.value !== undefined
        ? { x: item.x, z: item.z, type: item.type, value: item.value }
        : { x: item.x, z: item.z, type: item.type },
    );
  }
  return parsed;
};

export const exportCustomMapJson = (
  name: string,
  layout: number[][],
  metadata: CustomMapMetadata = {},
): string => {
  const payload: CustomMapExportPayload = {
    schemaVersion: CUSTOM_MAP_SCHEMA_VERSION,
    name: name.trim() || 'Custom Sector',
    width: layout[0]?.length ?? MAP_WIDTH,
    height: layout.length || MAP_HEIGHT,
    layout: cloneMapLayout(layout),
    ...(metadata.themeId ? { themeId: metadata.themeId } : {}),
    ...(metadata.modifiers && metadata.modifiers.length > 0
      ? { modifiers: cloneTileModifiers(metadata.modifiers) }
      : {}),
  };
  return JSON.stringify(payload, null, 2);
};

export const parseCustomMapJson = (
  rawJson: string,
  options: ValidateMapLayoutOptions = {},
):
  | {
      ok: true;
      map: {
        name: string;
        width: number;
        height: number;
        layout: number[][];
        themeId?: string;
        modifiers?: TileModifier[];
        migratedFromVersion?: number;
      };
    }
  | { ok: false; errors: string[] } => {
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
  const rawVersion = parsed.schemaVersion;
  let migratedFromVersion: number | undefined;

  if (rawVersion === LEGACY_CUSTOM_MAP_SCHEMA_VERSION) {
    migratedFromVersion = LEGACY_CUSTOM_MAP_SCHEMA_VERSION;
  } else if (rawVersion !== CUSTOM_MAP_SCHEMA_VERSION) {
    errors.push(
      `Unsupported or missing schemaVersion (expected ${CUSTOM_MAP_SCHEMA_VERSION} or legacy ${LEGACY_CUSTOM_MAP_SCHEMA_VERSION}).`,
    );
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

  const themeId = parseOptionalThemeId(parsed.themeId, errors);
  const modifiers = parseOptionalModifiers(parsed.modifiers, errors);

  const layoutValidation = validateMapLayout(parsed.layout, {
    ...options,
    modifiers,
  });
  let actualWidth = MAP_WIDTH;
  let actualHeight = MAP_HEIGHT;
  if (!layoutValidation.ok) {
    errors.push(...layoutValidation.errors);
  } else if (Array.isArray(parsed.layout)) {
    actualHeight = parsed.layout.length;
    const firstRow: unknown = parsed.layout[0];
    actualWidth = Array.isArray(firstRow) ? firstRow.length : -1;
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
      width: actualWidth,
      height: actualHeight,
      layout: cloneMapLayout(parsed.layout as number[][]),
      ...(themeId !== undefined ? { themeId } : {}),
      ...(modifiers !== undefined && modifiers.length > 0 ? { modifiers } : {}),
      ...(migratedFromVersion !== undefined ? { migratedFromVersion } : {}),
    },
  };
};

const migrateStoredCustomMap = (value: unknown): CustomMapDefinition | null => {
  if (!isRecord(value)) return null;
  if (typeof value.id !== 'string' || !value.id.trim()) return null;
  if (typeof value.name !== 'string' || !value.name.trim()) return null;
  if (typeof value.updatedAt !== 'string') return null;

  const rawVersion = value.schemaVersion;
  if (
    rawVersion !== undefined &&
    rawVersion !== LEGACY_CUSTOM_MAP_SCHEMA_VERSION &&
    rawVersion !== CUSTOM_MAP_SCHEMA_VERSION
  ) {
    return null;
  }

  const metaErrors: string[] = [];
  const themeId = parseOptionalThemeId(value.themeId, metaErrors);
  const modifiers = parseOptionalModifiers(value.modifiers, metaErrors);
  if (metaErrors.length > 0) return null;

  const validation = validateMapLayout(value.layout, {
    allowDynamicDimensions: true,
    modifiers,
  });
  if (!validation.ok || !Array.isArray(value.layout)) return null;

  const typedLayout = value.layout as number[][];
  const height = typedLayout.length;
  const width = typedLayout[0]?.length ?? MAP_WIDTH;

  return {
    id: value.id,
    name: value.name.trim(),
    width,
    height,
    layout: cloneMapLayout(typedLayout),
    ...(themeId !== undefined ? { themeId } : {}),
    ...(modifiers !== undefined && modifiers.length > 0 ? { modifiers } : {}),
    schemaVersion: CUSTOM_MAP_SCHEMA_VERSION,
    updatedAt: value.updatedAt,
  };
};

export const loadSavedCustomMaps = (): CustomMapDefinition[] => {
  try {
    const raw = localStorage.getItem(CUSTOM_MAPS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const results: CustomMapDefinition[] = [];
    for (const entry of parsed) {
      const migrated = migrateStoredCustomMap(entry);
      if (migrated) results.push(migrated);
    }
    return results;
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
  themeId?: string;
  modifiers?: TileModifier[];
}): {
  ok: boolean;
  maps: CustomMapDefinition[];
  saved?: CustomMapDefinition;
  errors?: string[];
} => {
  const trimmedName = entry.name.trim();
  const validation = validateMapLayout(entry.layout, {
    allowDynamicDimensions: true,
    modifiers: entry.modifiers,
  });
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

  const width = entry.layout[0]?.length ?? MAP_WIDTH;
  const height = entry.layout.length;
  const saved: CustomMapDefinition = {
    id,
    name: trimmedName,
    width,
    height,
    layout: cloneMapLayout(entry.layout),
    ...(entry.themeId ? { themeId: entry.themeId } : {}),
    ...(entry.modifiers && entry.modifiers.length > 0
      ? { modifiers: cloneTileModifiers(entry.modifiers) }
      : {}),
    schemaVersion: CUSTOM_MAP_SCHEMA_VERSION,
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
