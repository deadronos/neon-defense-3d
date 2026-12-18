import { useCallback } from 'react';

import type {
  GraphicsQuality,
  TargetingMode,
  TileModifierEntry,
  TowerType,
  UpgradeType,
} from '../../types';
import { TileType } from '../../types';
import { gridKey } from '../../utils/gridKey';
import { TOWER_CONFIGS } from '../config/towerConfigs';
import { generateRunSeed } from '../engine/rng';
import type { UiAction } from '../engine/uiReducer';
import type { SectorModifier } from '../maps/challenges';
import { MAP_LAYOUTS } from '../maps/mapLayouts';
import { clearMetaProgression } from '../metaProgression';
import type { MetaUpgradeId } from '../metaProgression';
import {
  buildRuntimeFromCheckpoint,
  clearCheckpoint,
  loadCheckpoint,
  serializeCheckpoint,
} from '../persistence';
import type { SaveV1 } from '../persistence';
import {
  buildNextRoguePhaseRuntime,
  removeRenderEffect,
  syncRenderStateFromLayout,
  syncRenderStateFromUi,
} from '../runtimeSync';
import type { RenderStateStoreState } from '../stores/renderStateStore';
import type { RuntimeAction, RuntimeState } from '../stores/runtimeReducer';
import type { buildEnemyTypeMap } from '../transforms';
import { getTowerStats } from '../utils';

type PlaySfx = (id: string) => void;

interface UseGameActionsParams {
  getRuntime: () => RuntimeState;
  dispatch: (action: RuntimeAction) => void;
  renderStateRef: RenderStateStoreState['renderStateRef'];
  mapGrid: TileType[][];
  enemyTypeMap: ReturnType<typeof buildEnemyTypeMap>;
  playSFX: PlaySfx;
}

// eslint-disable-next-line max-lines-per-function
export const useGameActions = ({
  getRuntime,
  dispatch,
  renderStateRef,
  mapGrid,
  enemyTypeMap,
  playSFX,
}: UseGameActionsParams) => {
  const isValidPlacement = useCallback(
    (x: number, z: number) => {
      if (x < 0 || x >= mapGrid[0].length || z < 0 || z >= mapGrid.length) return false;
      if (mapGrid[z][x] !== TileType.Grass) return false;

      // Use the cached O(1) grid occupancy map from renderState
      const key = gridKey(x, z);
      if (renderStateRef.current.gridOccupancy.has(key)) return false;

      return true;
    },
    [mapGrid, renderStateRef],
  );

  const placeTower = useCallback(
    (x: number, z: number, type: TowerType) => {
      const { ui } = getRuntime();
      if (ui.gameStatus !== 'playing') return;
      if (ui.currentMapIndex < 0 && !ui.customMapLayout) return;
      if (!isValidPlacement(x, z) || ui.money < TOWER_CONFIGS[type].cost) {
        playSFX('error');
        return;
      }
      playSFX('build');
      dispatch({ type: 'placeTower', x, z, towerType: type });
      dispatch({ type: 'uiAction', action: { type: 'setSelectedTower', tower: null } });
    },
    [dispatch, isValidPlacement, playSFX, getRuntime],
  );

  const setTowerTargetingMode = useCallback(
    (id: string, mode: TargetingMode) => dispatch({ type: 'setTowerTargetingMode', id, mode }),
    [dispatch],
  );

  const upgradeTower = useCallback(
    (id: string) => {
      // Check if affordable? Logic is in reducer.
      // We'll optimistically play sound or check state here.
      const state = getRuntime();
      const tower = state.engine.towers.find((t) => t.id === id);
      if (tower) {
        const stats = getTowerStats(tower.type, tower.level, {
          upgrades: state.ui.upgrades,
          metaUpgrades: state.ui.metaProgression.upgrades,
          activeSynergies: tower.activeSynergies,
        });
        if (state.ui.money >= stats.upgradeCost) {
          playSFX('build'); // Reuse build sound for upgrade
        } else {
          playSFX('error');
        }
      }
      dispatch({ type: 'upgradeTower', id });
    },
    [dispatch, playSFX, getRuntime],
  );

  const sellTower = useCallback(
    (id: string) => {
      playSFX('sell');
      dispatch({ type: 'sellTower', id });
    },
    [dispatch, playSFX],
  );

  const skipWave = useCallback(() => dispatch({ type: 'skipWave' }), [dispatch]);

  const dispatchUiActionAndResetEngine = useCallback(
    (action: UiAction) => {
      dispatch({ type: 'uiAction', action });
      dispatch({ type: 'resetEngine' });
    },
    [dispatch],
  );

  const startGame = useCallback(() => {
    playSFX('click');
    dispatchUiActionAndResetEngine({ type: 'startGame', seed: generateRunSeed() });
  }, [dispatchUiActionAndResetEngine, playSFX]);

  const resetGame = useCallback(() => {
    dispatchUiActionAndResetEngine({ type: 'resetGame' });
  }, [dispatchUiActionAndResetEngine]);

  const applyCheckpointSave = useCallback(
    (save: SaveV1) => {
      const snapshot = getRuntime();
      const next = buildRuntimeFromCheckpoint(save, snapshot.ui);
      dispatch({ type: 'setRuntimeState', engine: next.engine, ui: next.ui });

      // Immediately sync render state so gridOccupancy is up-to-date for placement checks.
      // Without this, tower hover/placement would be broken until the first game tick.
      syncRenderStateFromUi(next.engine, next.ui, renderStateRef.current, enemyTypeMap);
    },
    [dispatch, enemyTypeMap, renderStateRef, getRuntime],
  );

  const resetCheckpoint = useCallback((): { ok: boolean; error?: string } => {
    const checkpoint = loadCheckpoint();
    if (!checkpoint) return { ok: false, error: 'No checkpoint found.' };
    applyCheckpointSave(checkpoint);
    return { ok: true };
  }, [applyCheckpointSave]);

  const factoryReset = useCallback(() => {
    clearCheckpoint();
    clearMetaProgression();
    dispatch({ type: 'factoryReset' });
  }, [dispatch]);

  const exportCheckpointJson = useCallback((): { json: string; hasCheckpoint: boolean } => {
    const checkpoint = loadCheckpoint();
    if (checkpoint) return { json: JSON.stringify(checkpoint, null, 2), hasCheckpoint: true };
    const snapshot = getRuntime();
    const live = serializeCheckpoint(snapshot.ui, snapshot.engine);
    return { json: JSON.stringify(live, null, 2), hasCheckpoint: false };
  }, [getRuntime]);

  const startNextSector = useCallback(() => {
    dispatchUiActionAndResetEngine({ type: 'startNextSector', seed: generateRunSeed() });
  }, [dispatchUiActionAndResetEngine]);

  const purchaseUpgrade = useCallback(
    (type: UpgradeType, cost: number) => {
      dispatch({ type: 'uiAction', action: { type: 'purchaseUpgrade', upgrade: type, cost } });
    },
    [dispatch],
  );

  const purchaseMetaUpgrade = useCallback(
    (type: MetaUpgradeId) => {
      playSFX('click');
      dispatch({ type: 'uiAction', action: { type: 'purchaseMetaUpgrade', upgrade: type } });
    },
    [dispatch, playSFX],
  );

  const refundMetaUpgrades = useCallback(() => {
    playSFX('sell');
    dispatch({ type: 'uiAction', action: { type: 'refundMetaUpgrades' } });
  }, [dispatch, playSFX]);

  const setGraphicsQuality = useCallback(
    (quality: GraphicsQuality) => {
      dispatch({ type: 'uiAction', action: { type: 'setGraphicsQuality', quality } });
    },
    [dispatch],
  );

  const setSelectedTower = useCallback(
    (tower: TowerType | null) => {
      if (tower !== null) playSFX('click');
      dispatch({ type: 'uiAction', action: { type: 'setSelectedTower', tower } });
    },
    [dispatch, playSFX],
  );

  const setSelectedEntityId = useCallback(
    (id: string | null) => {
      dispatch({ type: 'uiAction', action: { type: 'setSelectedEntity', id } });
    },
    [dispatch],
  );

  const setCustomMapLayout = useCallback(
    (layout: number[][]) => {
      dispatch({ type: 'uiAction', action: { type: 'setCustomMapLayout', layout } });
    },
    [dispatch],
  );

  const startCustomMap = useCallback(
    (layout: number[][], options?: { modifiers?: TileModifierEntry[]; themeId?: string }) => {
      playSFX('click');
      dispatchUiActionAndResetEngine({
        type: 'startCustomMap',
        layout,
        seed: generateRunSeed(),
        modifiers: options?.modifiers,
        themeId: options?.themeId,
      });
    },
    [dispatchUiActionAndResetEngine, playSFX],
  );

  const startChallenge = useCallback(
    (params: {
      challengeId: string;
      seed: string;
      layout: number[][];
      modifiers: readonly SectorModifier[];
      tileModifiers?: readonly TileModifierEntry[];
      themeId?: string;
      mapIndex?: number;
    }) => {
      playSFX('click');
      dispatchUiActionAndResetEngine({
        type: 'startChallenge',
        challengeId: params.challengeId,
        seed: params.seed,
        layout: params.layout,
        modifiers: params.modifiers,
        tileModifiers: params.tileModifiers ? [...params.tileModifiers] : undefined,
        themeId: params.themeId,
        mapIndex: params.mapIndex,
      });
    },
    [dispatchUiActionAndResetEngine, playSFX],
  );

  const removeEffect = useCallback(
    (id: string) => {
      dispatch({ type: 'removeEffect', effectId: id });
      removeRenderEffect(renderStateRef.current, id);
    },
    [dispatch, renderStateRef],
  );

  const startRogueliteRun = useCallback(
    (seed: string) => {
      dispatchUiActionAndResetEngine({ type: 'startRogueliteRun', seed });
    },
    [dispatchUiActionAndResetEngine],
  );

  const nextRoguePhase = useCallback(
    (seed: string, layout?: number[][]) => {
      const snapshot = getRuntime();
      const next = buildNextRoguePhaseRuntime(snapshot, seed, layout);
      dispatch({ type: 'setRuntimeState', engine: next.engine, ui: next.ui });
      syncRenderStateFromLayout(
        next.engine,
        layout ?? MAP_LAYOUTS[0],
        renderStateRef.current,
        enemyTypeMap,
      );
    },
    [dispatch, enemyTypeMap, getRuntime, renderStateRef],
  );

  const clearAnnouncement = useCallback(() => {
    dispatch({ type: 'uiAction', action: { type: 'setAnnouncement', announcement: null } });
  }, [dispatch]);

  const clearBreachAlert = useCallback(() => {
    dispatch({ type: 'uiAction', action: { type: 'clearBreachAlert' } });
  }, [dispatch]);

  const clearWaveIncomeBanner = useCallback(() => {
    dispatch({ type: 'uiAction', action: { type: 'clearWaveIncomeBanner' } });
  }, [dispatch]);

  return {
    isValidPlacement,
    placeTower,
    upgradeTower,
    setTowerTargetingMode,
    sellTower,
    skipWave,
    startGame,
    resetGame,
    applyCheckpointSave,
    resetCheckpoint,
    factoryReset,
    exportCheckpointJson,
    startNextSector,
    purchaseUpgrade,
    purchaseMetaUpgrade,
    refundMetaUpgrades,
    setGraphicsQuality,
    setSelectedTower,
    setSelectedEntityId,
    removeEffect,
    clearAnnouncement,
    clearBreachAlert,
    clearWaveIncomeBanner,
    startRogueliteRun,
    nextRoguePhase,
    setCustomMapLayout,
    startCustomMap,
    startChallenge,
  };
};
