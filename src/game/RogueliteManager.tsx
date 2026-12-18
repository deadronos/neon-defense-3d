import { useEffect } from 'react';
import { useShallow } from 'zustand/react/shallow';

import { useGameCallbacks, useUiSelector } from './gameContexts';
import { MAP_HEIGHT, MAP_WIDTH } from './maps/mapLayouts';
import { generateProceduralMap } from './wfc/generateMap';
import { wfcClient } from './wfc/WFCClient';

export const RogueliteManager = () => {
  const { nextRoguePhase, setCustomMapLayout } = useGameCallbacks();
  const {
    gameMode,
    gameStatus,
    roguePhase,
    roguePhaseCompleted,
    customMapSeed,
    customMapLayout,
    sessionNonce,
  } = useUiSelector(
    useShallow((state) => ({
      gameMode: state.ui.gameMode,
      gameStatus: state.ui.gameStatus,
      roguePhase: state.ui.roguePhase,
      roguePhaseCompleted: state.ui.roguePhaseCompleted,
      customMapSeed: state.ui.customMapSeed,
      customMapLayout: state.ui.customMapLayout,
      sessionNonce: state.ui.sessionNonce,
    })),
  );

  useEffect(() => {
    if (gameMode !== 'ROGUELITE' || gameStatus !== 'playing') return;
    const seed = roguePhaseCompleted
      ? `${customMapSeed ?? 'rogue'}-${roguePhase + 1}`
      : customMapLayout
        ? null
        : customMapSeed;
    if (seed === null) return;

    let cancelled = false;
    void wfcClient.generateMap(seed, MAP_WIDTH, MAP_HEIGHT).then((result) => {
      if (cancelled) return;
      const layout =
        result.length > 0 ? result : generateProceduralMap(seed, MAP_WIDTH, MAP_HEIGHT);
      if (roguePhaseCompleted) nextRoguePhase(seed, layout);
      else setCustomMapLayout(layout);
    });

    return () => {
      cancelled = true;
    };
  }, [
    gameMode,
    gameStatus,
    roguePhase,
    roguePhaseCompleted,
    customMapSeed,
    customMapLayout,
    sessionNonce,
    nextRoguePhase,
    setCustomMapLayout,
  ]);

  return null;
};
