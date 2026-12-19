import type { EnemyConfig, EnemyTypeName } from '../types';

import { createInitialEngineState } from './engine/state';
import type { EngineState } from './engine/types';
import { uiReducer } from './engine/uiReducer';
import type { UiState } from './engine/uiReducer';
import { CLASSIC_MAPS, createMapDefinitionFromLayout } from './maps/mapDefinition';
import type { MapDefinition } from './maps/mapDefinition';
import { MAP_LAYOUTS, TILE_SIZE } from './maps/mapLayouts';
import { generatePath } from './maps/pathfinding';
import { syncRenderState } from './renderStateUtils';
import type { RenderState } from './renderStateUtils';
import { calculateTowerRefundValue } from './utils';

type MapViewState = Pick<
  UiState,
  'currentMapIndex' | 'customMapLayout' | 'customMapModifiers' | 'customMapThemeId'
>;

export const resolveMapLayout = (ui: MapViewState): number[][] =>
  ui.currentMapIndex < 0
    ? (ui.customMapLayout ?? MAP_LAYOUTS[0])
    : MAP_LAYOUTS[ui.currentMapIndex % MAP_LAYOUTS.length];

export const resolveActiveMap = (ui: MapViewState): MapDefinition => {
  if (ui.currentMapIndex < 0) {
    if (ui.customMapLayout) {
      return createMapDefinitionFromLayout({
        id: 'custom',
        name: 'Custom Sector',
        layout: ui.customMapLayout,
        modifiers: ui.customMapModifiers ?? undefined,
        themeId: ui.customMapThemeId ?? undefined,
      });
    }
    return CLASSIC_MAPS[0];
  }
  return CLASSIC_MAPS[ui.currentMapIndex % CLASSIC_MAPS.length];
};

export const syncRenderStateFromLayout = (
  engine: EngineState,
  mapLayout: number[][],
  renderState: RenderState,
  enemyTypeMap: Map<EnemyTypeName, EnemyConfig>,
): void => {
  syncRenderState(engine, renderState, {
    enemyTypeMap,
    pathWaypoints: generatePath(mapLayout),
    tileSize: TILE_SIZE,
  });
};

export const syncRenderStateFromUi = (
  engine: EngineState,
  ui: MapViewState,
  renderState: RenderState,
  enemyTypeMap: Map<EnemyTypeName, EnemyConfig>,
): void => {
  syncRenderStateFromLayout(engine, resolveMapLayout(ui), renderState, enemyTypeMap);
};

export const removeRenderEffect = (renderState: RenderState, effectId: string): void => {
  renderState.effects = renderState.effects.filter((effect) => effect.id !== effectId);
};

export const buildNextRoguePhaseRuntime = (
  snapshot: { engine: EngineState; ui: UiState },
  seed: string,
  layout?: number[][],
): { engine: EngineState; ui: UiState } => {
  let refund = 0;
  for (const tower of snapshot.engine.towers) {
    refund += calculateTowerRefundValue(tower.type, tower.level);
  }
  return {
    engine: createInitialEngineState(),
    ui: uiReducer(
      { ...snapshot.ui, money: snapshot.ui.money + refund },
      { type: 'nextRoguePhase', seed, layout: layout ?? null },
    ),
  };
};
