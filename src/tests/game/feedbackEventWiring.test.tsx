import { act, render } from '@testing-library/react';
import { useLayoutEffect } from 'react';
import { expect, it, vi } from 'vitest';

import { useGameUi, useRenderState } from '../../game/gameContexts';
import { GameProvider } from '../../game/GameState';

vi.mock('../../game/audio/useAudio', () => ({
  useAudio: () => ({ playSFX: vi.fn() }),
}));

it('enqueues a waveWarning cue from engine WaveStarted events', () => {
  let controls!: ReturnType<typeof useGameUi>;
  let renderState!: ReturnType<typeof useRenderState>;

  function Harness() {
    const ui = useGameUi();
    const state = useRenderState();
    useLayoutEffect(() => {
      controls = ui;
      renderState = state;
    }, [ui, state]);
    return null;
  }

  render(
    <GameProvider>
      <Harness />
    </GameProvider>,
  );

  act(() => controls.startGame());
  act(() => controls.step(1 / 60, 0));
  act(() => controls.skipWave());
  for (let tick = 0; tick < 20 && renderState.current.pendingFeedback.length === 0; tick += 1) {
    act(() => controls.step(1 / 60, (tick + 1) / 60));
  }

  expect(renderState.current.pendingFeedback).toContainEqual({ kind: 'waveWarning' });
});
