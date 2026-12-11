import { useCallback, useRef } from 'react';
import type { StoreApi } from 'zustand';
import { useStore } from 'zustand';
import { useShallow } from 'zustand/react/shallow';

import { createBattleStore } from '../stores/battleStore';
import type { BattleStoreState } from '../stores/battleStore';
import { createGameSpeedStore } from '../stores/gameSpeedStore';
import type { GameSpeedStoreState } from '../stores/gameSpeedStore';
import { createRenderStateStore } from '../stores/renderStateStore';
import type { RenderStateStoreState } from '../stores/renderStateStore';
import { runtimeReducer } from '../stores/runtimeReducer';
import type { RuntimeAction, RuntimeState } from '../stores/runtimeReducer';
import { createUiStore } from '../stores/uiStore';
import type { UiStoreState } from '../stores/uiStore';
import { toWaveState } from '../transforms';

const ensureStoreRef = <T>(factory: () => StoreApi<T>, ref: { current: StoreApi<T> | null }) => {
  ref.current ??= factory();
  return ref.current;
};

export const useGameStores = () => {
  const battleStoreRef = useRef<StoreApi<BattleStoreState> | null>(null);
  const uiStoreRef = useRef<StoreApi<UiStoreState> | null>(null);
  const renderStateStoreRef = useRef<StoreApi<RenderStateStoreState> | null>(null);
  const gameSpeedStoreRef = useRef<StoreApi<GameSpeedStoreState> | null>(null);

  const battleStore = ensureStoreRef(createBattleStore, battleStoreRef);
  const uiStore = ensureStoreRef(createUiStore, uiStoreRef);
  const renderStateStore = ensureStoreRef(createRenderStateStore, renderStateStoreRef);
  const gameSpeedStore = ensureStoreRef(createGameSpeedStore, gameSpeedStoreRef);

  const ui = useStore(uiStore, (state) => state.ui);
  const hudTowers = useStore(battleStore, (state) => state.hudTowers);
  const waveState = useStore(
    battleStore,
    useShallow((state: BattleStoreState) => {
      const wave = toWaveState(state.engine.wave);
      if (!wave) return null;
      // The HUD displays tenths of a second during preparation only.
      wave.timer =
        wave.phase === 'preparing' && wave.timer > 0
          ? Math.max(0.001, Number(wave.timer.toFixed(1)))
          : 0;
      return wave;
    }),
  );
  const renderStateRef = useStore(renderStateStore, (state) => state.renderStateRef);
  const gameSpeed = useStore(gameSpeedStore, (state) => state.gameSpeed);
  const setGameSpeed = useStore(gameSpeedStore, (state) => state.setGameSpeed);

  const getRuntime = useCallback<() => RuntimeState>(
    () => ({
      engine: battleStore.getState().engine,
      ui: uiStore.getState().ui,
    }),
    [battleStore, uiStore],
  );

  const dispatch = useCallback<(action: RuntimeAction) => void>(
    (action) => {
      switch (action.type) {
        case 'uiAction':
          uiStore.getState().dispatch(action.action);
          return;
        case 'resetEngine':
          battleStore.getState().resetEngine();
          return;
        case 'engineSetState':
          battleStore.getState().setEngine(action.engine);
          return;
        case 'removeEffect':
          battleStore.getState().removeEffect(action.effectId);
          return;
        case 'skipWave':
          battleStore.getState().skipWave();
          return;
        default: {
          const prev = getRuntime();
          const next = runtimeReducer(prev, action);
          if (next.engine !== prev.engine) {
            battleStore.getState().setEngine(next.engine, action.type !== 'applyTickResult');
          }
          if (next.ui !== prev.ui) {
            uiStore.getState().setUi(next.ui);
          }
        }
      }
    },
    [battleStore, uiStore, getRuntime],
  );

  return {
    ui,
    hudTowers,
    waveState,
    getRuntime,
    dispatch,
    battleStore,
    uiStore,
    gameSpeedStore,
    renderStateRef,
    gameSpeed,
    setGameSpeed,
  };
};
