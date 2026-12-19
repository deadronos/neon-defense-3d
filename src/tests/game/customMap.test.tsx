import { act, renderHook } from '@testing-library/react';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../game/audio/useAudio', () => ({
  useAudio: () => ({
    playSFX: vi.fn(),
  }),
}));

import { createInitialEngineState } from '../../game/engine/state';
import { createInitialUiState, uiReducer } from '../../game/engine/uiReducer';
import { useGame } from '../../game/gameContexts';
import { GameProvider } from '../../game/GameState';
import {
  CUSTOM_MAPS_STORAGE_KEY,
  CUSTOM_MAP_SCHEMA_VERSION,
  cloneMapLayout,
  createEmptyMapLayout,
  deleteCustomMap,
  exportCustomMapJson,
  loadSavedCustomMaps,
  parseCustomMapJson,
  saveCustomMap,
  validateMapLayout,
} from '../../game/maps/customMap';
import { INITIAL_MAP_LAYOUT, MAP_HEIGHT, MAP_LAYOUTS, MAP_WIDTH } from '../../game/maps/mapLayouts';
import { migrateSave, serializeCheckpoint, validateSave } from '../../game/persistence';
import { TileModifierType, TileType } from '../../types';

const createSimpleValidLayout = (): number[][] => {
  const layout = createEmptyMapLayout();
  layout[0][0] = TileType.Spawn;
  layout[0][1] = TileType.Path;
  layout[0][2] = TileType.Path;
  layout[0][3] = TileType.Base;
  return layout;
};

describe('customMap validation, persistence, and launch', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  describe('validateMapLayout', () => {
    it('accepts all built-in MAP_LAYOUTS', () => {
      for (const layout of MAP_LAYOUTS) {
        const result = validateMapLayout(layout);
        expect(result.ok).toBe(true);
        expect(result.errors).toEqual([]);
        expect(result.pathLength).toBeGreaterThan(1);
      }
    });

    it('rejects non-array or wrong row count', () => {
      expect(validateMapLayout(null).ok).toBe(false);
      const short = createSimpleValidLayout().slice(0, MAP_HEIGHT - 1);
      const res = validateMapLayout(short);
      expect(res.ok).toBe(false);
      expect(res.errors[0]).toContain(`${MAP_HEIGHT} rows`);
    });

    it('rejects wrong column count and invalid tile values', () => {
      const badCols = createSimpleValidLayout();
      badCols[2] = [0, 0, 0];
      expect(validateMapLayout(badCols).ok).toBe(false);
      expect(validateMapLayout(badCols).errors[0]).toContain(`${MAP_WIDTH} columns`);

      const badTile = createSimpleValidLayout();
      badTile[4][4] = 99;
      const tileRes = validateMapLayout(badTile);
      expect(tileRes.ok).toBe(false);
      expect(tileRes.errors[0]).toContain('Invalid tile value');
    });

    it('rejects missing spawn/base, duplicate bases, and excessive spawns', () => {
      const empty = createEmptyMapLayout();
      const resEmpty = validateMapLayout(empty);
      expect(resEmpty.ok).toBe(false);
      expect(resEmpty.errors).toContain('Map must contain at least 1 Spawn tile (found 0).');
      expect(resEmpty.errors).toContain('Map must contain exactly 1 Base tile (found 0).');

      const dupBase = createSimpleValidLayout();
      dupBase[6][6] = TileType.Base;
      const resDupBase = validateMapLayout(dupBase);
      expect(resDupBase.ok).toBe(false);
      expect(resDupBase.errors).toContain('Map must contain exactly 1 Base tile (found 2).');

      const tooManySpawns = createSimpleValidLayout();
      tooManySpawns[1][0] = TileType.Spawn;
      tooManySpawns[2][0] = TileType.Spawn;
      tooManySpawns[3][0] = TileType.Spawn;
      tooManySpawns[4][0] = TileType.Spawn;
      const resTooMany = validateMapLayout(tooManySpawns);
      expect(resTooMany.ok).toBe(false);
      expect(resTooMany.errors).toContain('Map must contain at most 4 Spawn tiles (found 5).');
    });

    it('accepts valid multi-spawn maps and rejects disconnected secondary spawns', () => {
      const layout = createEmptyMapLayout();
      // Spawn 0 -> Base along top row
      layout[0][0] = TileType.Spawn;
      layout[0][1] = TileType.Path;
      layout[0][2] = TileType.Path;
      layout[0][3] = TileType.Base;
      // Spawn 1 -> Base along right side of row 1
      layout[2][3] = TileType.Spawn;
      layout[1][3] = TileType.Path;

      const validRes = validateMapLayout(layout);
      expect(validRes.ok).toBe(true);
      expect(validRes.errors).toEqual([]);
      expect(validRes.pathLength).toBe(4);

      // Add a disconnected 3rd spawn
      layout[7][11] = TileType.Spawn;
      const disconnectedRes = validateMapLayout(layout);
      expect(disconnectedRes.ok).toBe(false);
      expect(disconnectedRes.errors).toContain(
        'Spawn at (11, 7) has no valid connected path to Base.',
      );
    });

    it('rejects disconnected spawn and base', () => {
      const layout = createEmptyMapLayout();
      layout[0][0] = TileType.Spawn;
      layout[7][11] = TileType.Base;
      const res = validateMapLayout(layout);
      expect(res.ok).toBe(false);
      expect(res.errors).toContain('No valid connected path from Spawn to Base.');
    });
  });

  describe('JSON export and import', () => {
    it('round-trips a valid custom map via JSON', () => {
      const layout = createSimpleValidLayout();
      const json = exportCustomMapJson('Neon Corridor', layout, {
        themeId: 'ion-reef',
        modifiers: [{ x: 1, z: 0, type: TileModifierType.Hazard }],
      });
      const parsed = parseCustomMapJson(json);
      expect(parsed.ok).toBe(true);
      if (parsed.ok) {
        expect(parsed.map.name).toBe('Neon Corridor');
        expect(parsed.map.width).toBe(MAP_WIDTH);
        expect(parsed.map.height).toBe(MAP_HEIGHT);
        expect(parsed.map.themeId).toBe('ion-reef');
        expect(parsed.map.modifiers).toEqual([{ x: 1, z: 0, type: TileModifierType.Hazard }]);
        expect(parsed.map.layout).toEqual(layout);
      }
    });

    it('migrates schema v1 JSON payloads to schema v2 cleanly', () => {
      const layout = createSimpleValidLayout();
      const legacyJson = JSON.stringify({
        schemaVersion: 1,
        name: 'Legacy Map',
        width: MAP_WIDTH,
        height: MAP_HEIGHT,
        layout,
      });
      const parsed = parseCustomMapJson(legacyJson);
      expect(parsed.ok).toBe(true);
      if (parsed.ok) {
        expect(parsed.map.name).toBe('Legacy Map');
        expect(parsed.map.migratedFromVersion).toBe(1);
        expect(parsed.map.width).toBe(MAP_WIDTH);
        expect(parsed.map.height).toBe(MAP_HEIGHT);
        expect(parsed.map.layout).toEqual(layout);
      }
    });

    it('emits non-blocking warnings for short paths, 2x2 clumps, and low buildable ratio', () => {
      const shortLayout = createSimpleValidLayout();
      const shortRes = validateMapLayout(shortLayout);
      expect(shortRes.ok).toBe(true);
      expect(shortRes.warnings.some((w) => /short path/i.test(w))).toBe(true);

      const clumpLayout = createSimpleValidLayout();
      clumpLayout[2][2] = TileType.Path;
      clumpLayout[2][3] = TileType.Path;
      clumpLayout[3][2] = TileType.Path;
      clumpLayout[3][3] = TileType.Path;
      const clumpRes = validateMapLayout(clumpLayout);
      expect(clumpRes.warnings.some((w) => /2×2 path clump/i.test(w))).toBe(true);

      const lowBuild = Array.from({ length: MAP_HEIGHT }, () =>
        Array<number>(MAP_WIDTH).fill(TileType.Path),
      );
      lowBuild[0][0] = TileType.Spawn;
      lowBuild[0][MAP_WIDTH - 1] = TileType.Base;
      const lowRes = validateMapLayout(lowBuild);
      expect(lowRes.ok).toBe(true);
      expect(lowRes.warnings.some((w) => /low buildable/i.test(w))).toBe(true);
    });

    it('rejects malformed JSON and invalid schema fields', () => {
      expect(parseCustomMapJson('{not-json').ok).toBe(false);
      expect(parseCustomMapJson('[]').ok).toBe(false);

      const badVersion = parseCustomMapJson(
        JSON.stringify({
          schemaVersion: 99,
          name: 'Bad',
          width: MAP_WIDTH,
          height: MAP_HEIGHT,
          layout: INITIAL_MAP_LAYOUT,
        }),
      );
      expect(badVersion.ok).toBe(false);
      if (!badVersion.ok) {
        expect(badVersion.errors[0]).toContain(`expected ${CUSTOM_MAP_SCHEMA_VERSION}`);
      }

      const badDims = parseCustomMapJson(
        JSON.stringify({
          schemaVersion: CUSTOM_MAP_SCHEMA_VERSION,
          name: 'Bad Dims',
          width: 10,
          height: 8,
          layout: INITIAL_MAP_LAYOUT,
        }),
      );
      expect(badDims.ok).toBe(false);

      const disconnected = createEmptyMapLayout();
      disconnected[0][0] = TileType.Spawn;
      disconnected[7][11] = TileType.Base;
      const badLayout = parseCustomMapJson(
        JSON.stringify({
          schemaVersion: CUSTOM_MAP_SCHEMA_VERSION,
          name: 'Disconnected',
          width: MAP_WIDTH,
          height: MAP_HEIGHT,
          layout: disconnected,
        }),
      );
      expect(badLayout.ok).toBe(false);
    });
  });

  describe('localStorage persistence', () => {
    it('saves, loads, updates, and deletes custom maps', () => {
      const layout = createSimpleValidLayout();
      const created = saveCustomMap({ name: 'Sector Alpha', layout });
      expect(created.ok).toBe(true);
      expect(created.saved).toBeDefined();
      expect(loadSavedCustomMaps()).toHaveLength(1);

      const updatedLayout = cloneMapLayout(layout);
      updatedLayout[1][1] = TileType.Path;
      const updated = saveCustomMap({
        id: created.saved?.id,
        name: 'Sector Alpha v2',
        layout: updatedLayout,
      });
      expect(updated.ok).toBe(true);
      const loaded = loadSavedCustomMaps();
      expect(loaded).toHaveLength(1);
      expect(loaded[0].name).toBe('Sector Alpha v2');
      expect(loaded[0].layout).toEqual(updatedLayout);

      const afterDelete = deleteCustomMap(loaded[0].id);
      expect(afterDelete).toHaveLength(0);
      expect(loadSavedCustomMaps()).toHaveLength(0);
    });

    it('rejects saving invalid layouts and ignores corrupted storage entries', () => {
      const invalidSave = saveCustomMap({ name: 'Broken', layout: createEmptyMapLayout() });
      expect(invalidSave.ok).toBe(false);

      localStorage.setItem(CUSTOM_MAPS_STORAGE_KEY, 'not-valid-json');
      expect(loadSavedCustomMaps()).toEqual([]);

      localStorage.setItem(
        CUSTOM_MAPS_STORAGE_KEY,
        JSON.stringify([{ id: 'bad', name: 'Bad', layout: [[0]], updatedAt: 'now' }]),
      );
      expect(loadSavedCustomMaps()).toEqual([]);
    });
  });

  describe('launching custom maps in GameState and save serialization', () => {
    it('starts playing a custom map in CLASSIC mode with customMapLayout', () => {
      const layout = createSimpleValidLayout();
      const next = uiReducer(createInitialUiState(), { type: 'startCustomMap', layout });
      expect(next.gameStatus).toBe('playing');
      expect(next.gameMode).toBe('CLASSIC');
      expect(next.currentMapIndex).toBe(-1);
      expect(next.customMapLayout).toEqual(layout);

      const save = serializeCheckpoint(next, createInitialEngineState());
      expect(validateSave(save).ok).toBe(true);
      const migrated = migrateSave(save);
      expect(migrated.ok).toBe(true);
      expect(migrated.save?.ui.currentMapIndex).toBe(-1);
      expect(migrated.save?.ui.customMapLayout).toEqual(layout);
    });

    it('exposes custom mapGrid and pathWaypoints via GameProvider', () => {
      const wrapper = ({ children }: { children: React.ReactNode }) => (
        <GameProvider>{children}</GameProvider>
      );
      const { result } = renderHook(() => useGame(), { wrapper });
      const layout = createSimpleValidLayout();

      act(() => {
        result.current.startCustomMap(layout);
      });

      expect(result.current.gameState.gameStatus).toBe('playing');
      expect(result.current.gameState.currentMapIndex).toBe(-1);
      expect(result.current.mapGrid).toEqual(layout);
      expect(result.current.pathWaypoints).toEqual([
        [0, 0],
        [1, 0],
        [2, 0],
        [3, 0],
      ]);
    });
  });
});
