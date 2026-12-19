// @vitest-environment node

import { describe, expect, it } from 'vitest';

import type { EngineCache, EngineTickContext } from '../../../game/engine/step';
import { stepEngine } from '../../../game/engine/step';
import { stepTowers } from '../../../game/engine/tower';
import type { EngineState, EngineVector2 } from '../../../game/engine/types';
import {
  createEmptyMapLayout,
  exportCustomMapJson,
  parseCustomMapJson,
  validateMapLayout,
} from '../../../game/maps/customMap';
import {
  CLASSIC_MAPS,
  DEFAULT_MAP_HEIGHT,
  DEFAULT_MAP_WIDTH,
  computeMapOriginOffset,
  createMapDefinitionFromLayout,
  getLayoutDimensions,
} from '../../../game/maps/mapDefinition';
import { MAP_LAYOUTS, TILE_SIZE } from '../../../game/maps/mapLayouts';
import { generatePath } from '../../../game/maps/pathfinding';
import { resolveActiveMap } from '../../../game/runtimeSync';
import { TileType, TowerType } from '../../../types';

const makeStraightCorridorLayout = (width: number, height: number, row: number): number[][] => {
  const layout = createEmptyMapLayout(width, height);
  layout[row][0] = TileType.Spawn;
  for (let x = 1; x < width - 1; x += 1) {
    layout[row][x] = TileType.Path;
  }
  layout[row][width - 1] = TileType.Base;
  return layout;
};

const makeCache = (): EngineCache => ({
  projectileHits: new Map(),
  projectileFreeze: new Map(),
  activeProjectiles: [],
  enemiesById: new Map(),
  enemyPositions: new Map(),
  enemyPositionPool: [],
  nextEnemies: [],
  pathSegmentLengths: [],
  scratchEnemyPos: [0, 0, 0],
  targetPositionPool: [],
});

const makeContext = (): EngineTickContext => ({
  deltaMs: 16,
  nowMs: 10_000,
  rng: () => 0.5,
});

describe('MapDefinition and CLASSIC_MAPS', () => {
  it('derives width, height, spawns, and bases from layout', () => {
    const layout = makeStraightCorridorLayout(16, 10, 4);
    const def = createMapDefinitionFromLayout({
      id: 'wide-16x10',
      name: 'Wide Sector',
      layout,
      themeId: 'ion-reef',
      minPathLength: 10,
    });

    expect(def.id).toBe('wide-16x10');
    expect(def.name).toBe('Wide Sector');
    expect(def.width).toBe(16);
    expect(def.height).toBe(10);
    expect(def.spawns).toEqual([[0, 4]]);
    expect(def.bases).toEqual([[15, 4]]);
    expect(def.themeId).toBe('ion-reef');
    expect(def.modifiers).toEqual([]);
    expect(def.minPathLength).toBe(10);
    expect(def.layout).toBe(layout);
  });

  it('collects multiple spawns and bases when present', () => {
    const layout = createEmptyMapLayout(8, 6);
    layout[0][0] = TileType.Spawn;
    layout[5][0] = TileType.Spawn;
    layout[2][7] = TileType.Base;
    layout[3][7] = TileType.Base;

    const def = createMapDefinitionFromLayout({
      id: 'multi',
      name: 'Multi Lane',
      layout,
      modifiers: [{ x: 3, z: 2, type: 'energized', value: 1.2 }],
    });

    expect(def.spawns).toEqual([
      [0, 0],
      [0, 5],
    ]);
    expect(def.bases).toEqual([
      [7, 2],
      [7, 3],
    ]);
    expect(def.modifiers).toEqual([{ x: 3, z: 2, type: 'energized', value: 1.2 }]);
  });

  it('builds CLASSIC_MAPS from MAP_LAYOUTS with consistent metadata', () => {
    expect(CLASSIC_MAPS).toHaveLength(MAP_LAYOUTS.length);
    for (let i = 0; i < MAP_LAYOUTS.length; i += 1) {
      const def = CLASSIC_MAPS[i];
      expect(def.layout).toBe(MAP_LAYOUTS[i]);
      expect(def.width).toBe(DEFAULT_MAP_WIDTH);
      expect(def.height).toBe(DEFAULT_MAP_HEIGHT);
      expect(def.spawns).toHaveLength(1);
      expect(def.bases).toHaveLength(1);
      expect(Array.isArray(def.modifiers)).toBe(true);
      expect(def.id.length).toBeGreaterThan(0);
      expect(def.name.length).toBeGreaterThan(0);
    }
    expect((CLASSIC_MAPS[0].modifiers ?? []).length).toBeGreaterThan(0);
  });

  it('computes layout dimensions and centering offsets for arbitrary sizes', () => {
    expect(getLayoutDimensions([])).toEqual({ width: 0, height: 0 });
    expect(getLayoutDimensions(makeStraightCorridorLayout(16, 10, 0))).toEqual({
      width: 16,
      height: 10,
    });

    expect(computeMapOriginOffset(12, 8, TILE_SIZE)).toEqual([-11, -7]);
    expect(computeMapOriginOffset(16, 10, TILE_SIZE)).toEqual([-15, -9]);
    expect(computeMapOriginOffset(8, 6, TILE_SIZE)).toEqual([-7, -5]);
  });

  it('resolves active MapDefinition for classic, fallback, and custom non-12x8 maps', () => {
    expect(resolveActiveMap({ currentMapIndex: 0, customMapLayout: null })).toBe(CLASSIC_MAPS[0]);
    expect(resolveActiveMap({ currentMapIndex: 1, customMapLayout: null })).toBe(CLASSIC_MAPS[1]);
    expect(resolveActiveMap({ currentMapIndex: CLASSIC_MAPS.length, customMapLayout: null })).toBe(
      CLASSIC_MAPS[0],
    );
    expect(resolveActiveMap({ currentMapIndex: -1, customMapLayout: null })).toBe(CLASSIC_MAPS[0]);

    const custom16x10 = makeStraightCorridorLayout(16, 10, 8);
    const active = resolveActiveMap({ currentMapIndex: -1, customMapLayout: custom16x10 });
    expect(active.id).toBe('custom');
    expect(active.width).toBe(16);
    expect(active.height).toBe(10);
    expect(active.spawns).toEqual([[0, 8]]);
    expect(active.bases).toEqual([[15, 8]]);
  });
});

describe('dynamic dimensions validation and JSON round-trip', () => {
  it('validates 16x10 and 8x6 layouts with allowDynamicDimensions and expected bounds', () => {
    const wide = makeStraightCorridorLayout(16, 10, 5);
    const compact = makeStraightCorridorLayout(8, 6, 2);

    expect(validateMapLayout(wide).ok).toBe(false);
    expect(validateMapLayout(wide, { allowDynamicDimensions: true })).toMatchObject({
      ok: true,
      pathLength: 16,
    });
    expect(validateMapLayout(wide, { expectedWidth: 16, expectedHeight: 10 }).ok).toBe(true);

    expect(validateMapLayout(compact, { allowDynamicDimensions: true })).toMatchObject({
      ok: true,
      pathLength: 8,
    });
    expect(validateMapLayout(compact, { expectedWidth: 8, expectedHeight: 6 }).ok).toBe(true);
  });

  it('rejects out-of-bounds dimensions and ragged rows when dynamic mode is enabled', () => {
    const tooSmall = makeStraightCorridorLayout(5, 4, 0);
    expect(validateMapLayout(tooSmall, { allowDynamicDimensions: true }).ok).toBe(false);

    const tooWide = makeStraightCorridorLayout(25, 10, 0);
    expect(validateMapLayout(tooWide, { allowDynamicDimensions: true }).ok).toBe(false);

    const ragged = makeStraightCorridorLayout(16, 10, 0);
    ragged[3] = [0, 0, 0];
    expect(validateMapLayout(ragged, { allowDynamicDimensions: true }).ok).toBe(false);
  });

  it('round-trips non-12x8 maps via exportCustomMapJson/parseCustomMapJson', () => {
    const wide = makeStraightCorridorLayout(16, 10, 9);
    const json = exportCustomMapJson('Long Hallway', wide);
    const parsed = parseCustomMapJson(json, { allowDynamicDimensions: true });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.map.layout).toEqual(wide);
      expect(parsed.map.layout).toHaveLength(10);
      expect(parsed.map.layout[0]).toHaveLength(16);
    }

    const mismatched = JSON.stringify({
      schemaVersion: 1,
      name: 'Mismatch',
      width: 12,
      height: 8,
      layout: wide,
    });
    expect(parseCustomMapJson(mismatched, { allowDynamicDimensions: true }).ok).toBe(false);
  });
});

describe('non-12x8 engine spatial queries', () => {
  it('targets enemies beyond 12x8 bounds on a 16x10 map', () => {
    const layout = makeStraightCorridorLayout(16, 10, 9);
    const path: readonly EngineVector2[] = generatePath(layout);
    const state: EngineState = {
      enemies: [{ id: 'far-east', type: 'Drone', pathIndex: 14, progress: 0, hp: 100 }],
      towers: [
        { id: 't-edge', type: TowerType.Basic, level: 1, gridPosition: [14, 8], lastFired: 0 },
      ],
      projectiles: [],
      effects: [],
      wave: null,
      idCounters: { enemy: 1, tower: 1, projectile: 0, effect: 0 },
      pendingEvents: [],
    };
    const cache = makeCache();

    const result = stepTowers(
      state,
      path,
      makeContext(),
      { tileSize: TILE_SIZE, mapWidth: 16, mapHeight: 10 },
      cache,
    );

    expect(cache.spatialGrid).toHaveLength(16 * 10);
    expect(result.patch.projectiles).toHaveLength(1);
    expect(result.patch.projectiles?.[0]?.targetId).toBe('far-east');
  });

  it('sizes the spatial grid accurately for compact 8x6 maps through stepEngine', () => {
    const layout = makeStraightCorridorLayout(8, 6, 3);
    const path: readonly EngineVector2[] = generatePath(layout);
    const state: EngineState = {
      enemies: [{ id: 'e-compact', type: 'Drone', pathIndex: 4, progress: 0, hp: 100 }],
      towers: [
        { id: 't-compact', type: TowerType.Sniper, level: 1, gridPosition: [4, 2], lastFired: 0 },
      ],
      projectiles: [],
      effects: [],
      wave: null,
      idCounters: { enemy: 1, tower: 1, projectile: 0, effect: 0 },
      pendingEvents: [],
    };
    const cache = makeCache();

    const result = stepEngine(
      state,
      path,
      makeContext(),
      { tileSize: TILE_SIZE, mapWidth: 8, mapHeight: 6 },
      cache,
    );

    expect(cache.spatialGrid).toHaveLength(8 * 6);
    expect(result.events.immediate.some((event) => event.type === 'ProjectileFired')).toBe(true);
  });
});
