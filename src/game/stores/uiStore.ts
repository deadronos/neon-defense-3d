import type { StoreApi } from 'zustand';
import { createStore } from 'zustand/vanilla';

import type { EngineEvent } from '../engine/events';
import { createInitialUiState, uiReducer } from '../engine/uiReducer';
import type { UiAction, UiState } from '../engine/uiReducer';

export interface UiStoreState {
  ui: UiState;
  dispatch: (action: UiAction) => void;
  setUi: (ui: UiState) => void;
  applyEngineEvents: (events: EngineEvent[]) => void;
}

export const createUiStore = (): StoreApi<UiStoreState> =>
  createStore<UiStoreState>((set) => ({
    ui: createInitialUiState(),
    dispatch: (action) =>
      set((state) => {
        const nextUi = uiReducer(state.ui, action);
        return nextUi === state.ui ? state : { ui: nextUi };
      }),
    setUi: (ui) => set((state) => (ui === state.ui ? state : { ui })),
    applyEngineEvents: (events) =>
      set((state) => {
        if (events.length === 0) return state;
        const nextUi = uiReducer(state.ui, { type: 'applyEngineEvents', events });
        return nextUi === state.ui ? state : { ui: nextUi };
      }),
  }));
