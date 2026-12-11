import { createContext, useContext, useMemo } from 'react';
import { useStore } from 'zustand';
import type { StoreApi } from 'zustand';

import type {
  GameContextProps,
  GameUiContextProps,
  RenderStateContextProps,
  WorldContextProps,
} from './contextTypes';
import { useDerivedEntities } from './hooks/useDerivedEntities';
import type { BattleStoreState } from './stores/battleStore';
import type { GameSpeedStoreState } from './stores/gameSpeedStore';
import type { UiStoreState } from './stores/uiStore';
import type { buildEnemyTypeMap } from './transforms';

export interface GameStoresContextValue {
  battleStore: StoreApi<BattleStoreState>;
  uiStore: StoreApi<UiStoreState>;
  gameSpeedStore: StoreApi<GameSpeedStoreState>;
}

export interface GameCallbacksContextValue {
  step: GameUiContextProps['step'];
  removeEffect: GameUiContextProps['removeEffect'];
  nextRoguePhase: GameUiContextProps['nextRoguePhase'];
  setCustomMapLayout: GameUiContextProps['setCustomMapLayout'];
}

interface GameContextSource extends Pick<
  GameContextProps,
  'pathWaypoints' | 'mapGrid' | 'isValidPlacement' | 'renderStateRef'
> {
  battleStore: StoreApi<BattleStoreState>;
  enemyTypeMap: ReturnType<typeof buildEnemyTypeMap>;
  ui: GameUiContextProps;
}

export const GameStoresContext = createContext<GameStoresContextValue | undefined>(undefined);
export const GameCallbacksContext = createContext<GameCallbacksContextValue | undefined>(undefined);
export const GameContext = createContext<GameContextSource | undefined>(undefined);
export const GameUiContext = createContext<GameUiContextProps | undefined>(undefined);
export const RenderStateContext = createContext<RenderStateContextProps | undefined>(undefined);
export const WorldContext = createContext<WorldContextProps | undefined>(undefined);

const useGameStoresContext = () => {
  const context = useContext(GameStoresContext);
  if (!context) throw new Error('useGameStoresContext must be used within GameProvider');
  return context;
};

export const useBattleSelector = <T>(selector: (state: BattleStoreState) => T): T => {
  const { battleStore } = useGameStoresContext();
  return useStore(battleStore, selector);
};

export const useUiSelector = <T>(selector: (state: UiStoreState) => T): T => {
  const { uiStore } = useGameStoresContext();
  return useStore(uiStore, selector);
};

export const useGameSpeed = (): number => {
  const { gameSpeedStore } = useGameStoresContext();
  return useStore(gameSpeedStore, (state) => state.gameSpeed);
};

export const useGameCallbacks = (): GameCallbacksContextValue => {
  const context = useContext(GameCallbacksContext);
  if (!context) throw new Error('useGameCallbacks must be used within GameProvider');
  return context;
};

const useGameSource = () => {
  const context = useContext(GameContext);
  if (!context) throw new Error('useGame must be used within GameProvider');
  return context;
};

export const useGame = (): GameContextProps => {
  const {
    battleStore,
    enemyTypeMap,
    pathWaypoints,
    mapGrid,
    isValidPlacement,
    renderStateRef,
    ui,
  } = useGameSource();
  const engine = useStore(battleStore, (state) => state.engine);
  const { enemies, towers, projectiles, effects, waveState } = useDerivedEntities(
    engine,
    enemyTypeMap,
    pathWaypoints,
  );
  return useMemo(
    () => ({
      ...ui,
      enemies,
      towers,
      projectiles,
      effects,
      waveState,
      pathWaypoints,
      mapGrid,
      isValidPlacement,
      renderStateRef,
    }),
    [
      ui,
      enemies,
      towers,
      projectiles,
      effects,
      waveState,
      pathWaypoints,
      mapGrid,
      isValidPlacement,
      renderStateRef,
    ],
  );
};

export const useGameUi = () => {
  const context = useContext(GameUiContext);
  if (!context) throw new Error('useGameUi must be used within GameProvider');
  return context;
};

export const useRenderState = () => {
  const context = useContext(RenderStateContext);
  if (!context) throw new Error('useRenderState must be used within GameProvider');
  return context.renderStateRef;
};

export const useWorld = () => {
  const context = useContext(WorldContext);
  if (!context) throw new Error('useWorld must be used within GameProvider');
  return context;
};
