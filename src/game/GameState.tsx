import { useMemo } from 'react';
import type { ReactNode } from 'react';

import type { GameState } from '../types';

import { useAudio } from './audio/useAudio';
import { buildGameUiValue, buildRenderStateValue, buildWorldValue } from './contextValueBuilders';
import {
  GameCallbacksContext,
  GameContext,
  GameStoresContext,
  GameUiContext,
  RenderStateContext,
  WorldContext,
} from './gameContexts';
import { useAutosaveCheckpoint } from './hooks/useAutosaveCheckpoint';
import { useGameMap } from './hooks/useDerivedEntities';
import { useGameActions } from './hooks/useGameActions';
import { useGameStep } from './hooks/useGameStep';
import { useGameStores } from './hooks/useGameStores';
import { resolveActiveMap } from './runtimeSync';
import { toTowerEntity } from './transforms';

// eslint-disable-next-line max-lines-per-function
export const GameProvider = ({ children }: { children: ReactNode }) => {
  const { playSFX } = useAudio();
  const {
    ui,
    hudTowers,
    waveState,
    battleStore,
    uiStore,
    gameSpeedStore,
    getRuntime,
    dispatch,
    renderStateRef,
    gameSpeed,
    setGameSpeed,
  } = useGameStores();

  useAutosaveCheckpoint(ui, getRuntime);

  const { enemyTypeMap, mapGrid, pathWaypoints, enginePathWaypoints } = useGameMap(ui);
  const towers = useMemo(() => hudTowers.map(toTowerEntity), [hudTowers]);

  const {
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
  } = useGameActions({
    getRuntime,
    dispatch,
    renderStateRef,
    mapGrid,
    enemyTypeMap,
    playSFX,
  });

  const { step } = useGameStep({
    getRuntime,
    renderStateRef,
    dispatch,
    enginePathWaypoints,
    enemyTypeMap,
    playSFX,
  });

  const gameState = useMemo<GameState>(
    () => ({
      ...ui,
      isPlaying: ui.gameStatus === 'playing',
    }),
    [ui],
  );

  const gameStoresValue = useMemo(
    () => ({
      battleStore,
      uiStore,
      gameSpeedStore,
    }),
    [battleStore, uiStore, gameSpeedStore],
  );

  const gameCallbacksValue = useMemo(
    () => ({
      step,
      removeEffect,
      nextRoguePhase,
      setCustomMapLayout,
    }),
    [step, removeEffect, nextRoguePhase, setCustomMapLayout],
  );

  const gameUiValue = useMemo(
    () =>
      buildGameUiValue({
        gameState,
        towers,
        waveState,
        step,
        removeEffect,
        placeTower,
        startGame,
        resetGame,
        selectedTower: ui.selectedTower,
        setSelectedTower,
        selectedEntityId: ui.selectedEntityId,
        setSelectedEntityId,
        upgradeTower,
        setTowerTargetingMode,
        sellTower,
        startNextSector,
        purchaseUpgrade,
        purchaseMetaUpgrade,
        refundMetaUpgrades,
        setGraphicsQuality,
        resetCheckpoint,
        factoryReset,
        applyCheckpointSave,
        exportCheckpointJson,
        skipWave,
        gameSpeed,
        setGameSpeed,
        clearAnnouncement,
        clearBreachAlert,
        clearWaveIncomeBanner,
        startRogueliteRun,
        nextRoguePhase,
        setCustomMapLayout,
        startCustomMap,
        startChallenge,
      }),
    [
      gameState,
      towers,
      waveState,
      step,
      removeEffect,
      placeTower,
      startGame,
      resetGame,
      ui.selectedTower,
      setSelectedTower,
      ui.selectedEntityId,
      setSelectedEntityId,
      upgradeTower,
      setTowerTargetingMode,
      sellTower,
      startNextSector,
      purchaseUpgrade,
      purchaseMetaUpgrade,
      refundMetaUpgrades,
      setGraphicsQuality,
      resetCheckpoint,
      factoryReset,
      applyCheckpointSave,
      exportCheckpointJson,
      skipWave,
      gameSpeed,
      setGameSpeed,
      clearAnnouncement,
      clearBreachAlert,
      clearWaveIncomeBanner,
      startRogueliteRun,
      nextRoguePhase,
      setCustomMapLayout,
      startCustomMap,
      startChallenge,
    ],
  );

  const renderStateValue = useMemo(() => buildRenderStateValue(renderStateRef), [renderStateRef]);

  const activeMap = useMemo(
    () =>
      resolveActiveMap({
        currentMapIndex: ui.currentMapIndex,
        customMapLayout: ui.customMapLayout,
        customMapModifiers: ui.customMapModifiers,
        customMapThemeId: ui.customMapThemeId,
      }),
    [ui.currentMapIndex, ui.customMapLayout, ui.customMapModifiers, ui.customMapThemeId],
  );

  const worldValue = useMemo(
    () =>
      buildWorldValue({
        mapGrid,
        currentMapIndex: ui.currentMapIndex,
        tileModifiers: activeMap.modifiers,
        placeTower,
        isValidPlacement,
        upgrades: ui.upgrades,
        metaUpgrades: ui.metaProgression.upgrades,
        selectedTower: ui.selectedTower,
        gameStatus: ui.gameStatus,
        setSelectedEntityId,
        renderStateRef,
      }),
    [
      mapGrid,
      ui.currentMapIndex,
      activeMap.modifiers,
      placeTower,
      isValidPlacement,
      ui.upgrades,
      ui.metaProgression.upgrades,
      ui.selectedTower,
      ui.gameStatus,
      setSelectedEntityId,
      renderStateRef,
    ],
  );

  const gameContextValue = useMemo(
    () => ({
      battleStore,
      enemyTypeMap,
      pathWaypoints,
      mapGrid,
      isValidPlacement,
      renderStateRef,
      ui: gameUiValue,
    }),
    [
      battleStore,
      enemyTypeMap,
      pathWaypoints,
      mapGrid,
      isValidPlacement,
      renderStateRef,
      gameUiValue,
    ],
  );

  return (
    <GameStoresContext.Provider value={gameStoresValue}>
      <GameCallbacksContext.Provider value={gameCallbacksValue}>
        <GameContext.Provider value={gameContextValue}>
          <GameUiContext.Provider value={gameUiValue}>
            <RenderStateContext.Provider value={renderStateValue}>
              <WorldContext.Provider value={worldValue}>{children}</WorldContext.Provider>
            </RenderStateContext.Provider>
          </GameUiContext.Provider>
        </GameContext.Provider>
      </GameCallbacksContext.Provider>
    </GameStoresContext.Provider>
  );
};
