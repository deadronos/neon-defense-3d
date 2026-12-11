import type { StoreApi } from 'zustand';
import { createStore } from 'zustand/vanilla';

import { loadMetaProgression, saveMetaProgression } from '../metaProgression';

import { createInitialRuntimeState, runtimeReducer } from './runtimeReducer';
import type { RuntimeAction, RuntimeState } from './runtimeReducer';

export interface RuntimeStoreState {
  runtime: RuntimeState;
  hudTowers: RuntimeState['engine']['towers'];
  dispatch: (action: RuntimeAction) => void;
}

export const createRuntimeStore = (): StoreApi<RuntimeStoreState> =>
  createStore<RuntimeStoreState>((set) => {
    const base = createInitialRuntimeState();
    const initial: RuntimeState = {
      ...base,
      ui: {
        ...base.ui,
        metaProgression: loadMetaProgression(),
      },
    };
    return {
      runtime: initial,
      hudTowers: initial.engine.towers,
      dispatch: (action) =>
        set((state) => {
          const runtime = runtimeReducer(state.runtime, action);
          if (runtime.ui.metaProgression !== state.runtime.ui.metaProgression) {
            saveMetaProgression(runtime.ui.metaProgression);
          }
          return {
            runtime,
            // Ticks update targeting and cooldown. Tower layout changes through actions.
            hudTowers:
              action.type === 'applyTickResult' ||
              runtime.engine.towers === state.runtime.engine.towers
                ? state.hudTowers
                : runtime.engine.towers,
          };
        }),
    };
  });
