import type { StoreApi } from 'zustand';
import { createStore } from 'zustand/vanilla';

import type { EngineEvent } from '../engine/events';
import { createInitialUiState, uiReducer } from '../engine/uiReducer';
import type { UiAction, UiState } from '../engine/uiReducer';
import { loadMetaProgression, saveMetaProgression } from '../metaProgression';

export interface UiStoreState {
  ui: UiState;
  dispatch: (action: UiAction) => void;
  setUi: (ui: UiState) => void;
  applyEngineEvents: (events: EngineEvent[]) => void;
}

const commitUi = (state: { ui: UiState }, nextUi: UiState) => {
  if (nextUi === state.ui) return state;
  if (nextUi.metaProgression !== state.ui.metaProgression) {
    saveMetaProgression(nextUi.metaProgression);
  }
  return { ui: nextUi };
};

export const createUiStore = (): StoreApi<UiStoreState> =>
  createStore<UiStoreState>((set) => ({
    ui: {
      ...createInitialUiState(),
      metaProgression: loadMetaProgression(),
    },
    dispatch: (action) => set((state) => commitUi(state, uiReducer(state.ui, action))),
    setUi: (ui) => set((state) => commitUi(state, ui)),
    applyEngineEvents: (events) =>
      set((state) =>
        events.length === 0
          ? state
          : commitUi(state, uiReducer(state.ui, { type: 'applyEngineEvents', events })),
      ),
  }));
