import type { StoreApi } from 'zustand';
import { createStore } from 'zustand/vanilla';

import { createInitialEngineState, engineReducer } from '../engine/state';
import type { EngineState, EngineTickResult } from '../engine/types';

export interface BattleStoreState {
  engine: EngineState;
  hudTowers: EngineState['towers'];
  setEngine: (engine: EngineState, syncHudTowers?: boolean) => void;
  resetEngine: () => void;
  applyTickResult: (result: EngineTickResult) => void;
  removeEffect: (effectId: string) => void;
  skipWave: () => void;
}

export const createBattleStore = (): StoreApi<BattleStoreState> =>
  createStore<BattleStoreState>((set) => {
    const initialEngine = createInitialEngineState();
    return {
      engine: initialEngine,
      hudTowers: initialEngine.towers,
      setEngine: (engine, syncHudTowers = true) =>
        set((state) => {
          const nextHudTowers =
            !syncHudTowers || engine.towers === state.engine.towers
              ? state.hudTowers
              : engine.towers;
          if (engine === state.engine && nextHudTowers === state.hudTowers) {
            return state;
          }
          return {
            engine,
            hudTowers: nextHudTowers,
          };
        }),
      resetEngine: () => {
        const engine = createInitialEngineState();
        set({ engine, hudTowers: engine.towers });
      },
      applyTickResult: (result) =>
        set((state) => {
          const { state: nextEngine } = engineReducer(state.engine, {
            type: 'applyTickResult',
            result,
          });
          if (nextEngine === state.engine) return state;
          return {
            engine: nextEngine,
            // Ticks update targeting and cooldown. Tower layout changes through actions.
            hudTowers: state.hudTowers,
          };
        }),
      removeEffect: (effectId) =>
        set((state) => {
          const { state: nextEngine } = engineReducer(state.engine, {
            type: 'removeEffect',
            effectId,
          });
          return nextEngine === state.engine ? state : { engine: nextEngine };
        }),
      skipWave: () =>
        set((state) => {
          if (state.engine.wave?.phase !== 'preparing') return state;
          return {
            engine: {
              ...state.engine,
              wave: { ...state.engine.wave, timerMs: 0 },
            },
          };
        }),
    };
  });
