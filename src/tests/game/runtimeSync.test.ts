// @vitest-environment node

import { describe, expect, it } from 'vitest';

import { selectEnemyWorldPosition } from '../../game/engine/selectors';
import { createInitialEngineState } from '../../game/engine/state';
import type { EngineState } from '../../game/engine/types';
import { createInitialUiState } from '../../game/engine/uiReducer';
import { MAP_LAYOUTS, TILE_SIZE } from '../../game/maps/mapLayouts';
import { generatePath } from '../../game/maps/pathfinding';
import { createInitialRenderState } from '../../game/renderStateUtils';
import {
  buildNextRoguePhaseRuntime,
  removeRenderEffect,
  resolveMapLayout,
  syncRenderStateFromLayout,
  syncRenderStateFromUi,
} from '../../game/runtimeSync';
import { buildEnemyTypeMap } from '../../game/transforms';
import { calculateTowerRefundValue } from '../../game/utils';
import { TowerType } from '../../types';

const mapUi = (
  overrides: Partial<{ currentMapIndex: number; customMapLayout: number[][] | null }> = {},
) => ({
  currentMapIndex: 0,
  customMapLayout: null,
  ...overrides,
});

describe('runtimeSync', () => {
  it('resolves classic, wrapped, and procedural map layouts', () => {
    expect(resolveMapLayout(mapUi({ currentMapIndex: 0 }))).toBe(MAP_LAYOUTS[0]);
    expect(resolveMapLayout(mapUi({ currentMapIndex: 1 }))).toBe(MAP_LAYOUTS[1]);
    expect(resolveMapLayout(mapUi({ currentMapIndex: MAP_LAYOUTS.length + 1 }))).toBe(
      MAP_LAYOUTS[1],
    );
    expect(resolveMapLayout(mapUi({ currentMapIndex: -1 }))).toBe(MAP_LAYOUTS[0]);

    const customLayout = [
      [2, 1, 3],
      [0, 0, 0],
    ];
    expect(resolveMapLayout(mapUi({ currentMapIndex: -1, customMapLayout: customLayout }))).toBe(
      customLayout,
    );
  });

  it('syncs engine entities to render state using the selected UI layout', () => {
    const enemyTypeMap = buildEnemyTypeMap();
    const engine: EngineState = {
      ...createInitialEngineState(),
      enemies: [{ id: 'e1', type: 'Drone', pathIndex: 0, progress: 0.5, hp: 50 }],
      towers: [{ id: 't1', type: TowerType.Basic, level: 1, gridPosition: [1, 2], lastFired: 0 }],
    };
    const renderState = createInitialRenderState();

    syncRenderStateFromUi(engine, mapUi({ currentMapIndex: 0 }), renderState, enemyTypeMap);

    expect(renderState.towers).toHaveLength(1);
    expect(renderState.gridOccupancy.get('1,2')?.id).toBe('t1');
    expect(renderState.enemies).toHaveLength(1);
    const expectedPosition = selectEnemyWorldPosition(
      engine.enemies[0],
      generatePath(MAP_LAYOUTS[0]),
      TILE_SIZE,
    );
    expect(renderState.enemies[0].position).toEqual(expectedPosition);
  });

  it('syncs render state from an explicit layout and removes render effects', () => {
    const enemyTypeMap = buildEnemyTypeMap();
    const engine: EngineState = {
      ...createInitialEngineState(),
      towers: [{ id: 't1', type: TowerType.Sniper, level: 1, gridPosition: [0, 0], lastFired: 0 }],
    };
    const renderState = createInitialRenderState();

    syncRenderStateFromLayout(engine, MAP_LAYOUTS[1], renderState, enemyTypeMap);
    expect(renderState.gridOccupancy.has('0,0')).toBe(true);

    renderState.effects = [
      { id: 'fx1', position: [0, 0, 0] },
      { id: 'fx2', position: [1, 0, 1] },
    ];
    removeRenderEffect(renderState, 'fx1');
    expect(renderState.effects.map((effect) => effect.id)).toEqual(['fx2']);
  });

  it('builds the next roguelite phase runtime with tower refunds', () => {
    const layout = MAP_LAYOUTS[1];
    const ui = {
      ...createInitialUiState(),
      gameStatus: 'playing' as const,
      gameMode: 'ROGUELITE' as const,
      currentMapIndex: -1,
      roguePhase: 1,
      money: 100,
      totalDamageDealt: 50,
      totalCurrencyEarned: 25,
    };
    const engine: EngineState = {
      ...createInitialEngineState(),
      towers: [
        { id: 't1', type: TowerType.Basic, level: 2, gridPosition: [0, 0], lastFired: 0 },
        { id: 't2', type: TowerType.Sniper, level: 1, gridPosition: [1, 0], lastFired: 0 },
      ],
      enemies: [{ id: 'e1', type: 'Drone', pathIndex: 0, progress: 0, hp: 10 }],
    };
    const snapshot = { engine, ui };

    const next = buildNextRoguePhaseRuntime(snapshot, 'seed-2', layout);
    const expectedMoney =
      100 +
      calculateTowerRefundValue(TowerType.Basic, 2) +
      calculateTowerRefundValue(TowerType.Sniper, 1);

    expect(next.engine).toEqual(createInitialEngineState());
    expect(snapshot.ui.money).toBe(100);
    expect(next.ui).toMatchObject({
      gameStatus: 'playing',
      roguePhase: 2,
      wave: 1,
      money: expectedMoney,
      customMapSeed: 'seed-2',
      customMapLayout: layout,
      runSeed: 'seed-2',
      totalDamageDealt: 0,
      totalCurrencyEarned: 0,
      roguePhaseCompleted: false,
    });

    const nextWithoutLayout = buildNextRoguePhaseRuntime(snapshot, 'seed-3');
    expect(nextWithoutLayout.ui.roguePhase).toBe(2);
    expect(nextWithoutLayout.ui.customMapLayout).toBeNull();
  });
});
