import { act, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BREACH_BANNER_DURATION_MS, BreachBanner } from '../../components/ui/BreachBanner';
import type { GameUiContextProps } from '../../game/contextTypes';
import { createInitialUiState } from '../../game/engine/uiReducer';
import * as GameContextsModule from '../../game/gameContexts';
import type { BreachAlert, GameState } from '../../types';
import { EnemyTypeName } from '../../types';

describe('BreachBanner', () => {
  const useGameUiMock = vi.spyOn(GameContextsModule, 'useGameUi');
  const baseUi = createInitialUiState();
  const baseGameState: GameState = {
    ...baseUi,
    isPlaying: baseUi.gameStatus === 'playing',
  };

  const buildContext = (
    breachAlert: BreachAlert | null,
    clearBreachAlert = vi.fn(),
  ): GameUiContextProps =>
    ({
      gameState: { ...baseGameState, breachAlert },
      clearBreachAlert,
    }) as unknown as GameUiContextProps;

  beforeEach(() => {
    vi.useFakeTimers();
    useGameUiMock.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('renders nothing when no breachAlert is active', () => {
    useGameUiMock.mockReturnValue(buildContext(null));

    render(<BreachBanner />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('renders boss breach banner with lives lost and sublabel', () => {
    useGameUiMock.mockReturnValue(
      buildContext({
        id: 1,
        livesLost: 5,
        enemyTypes: [EnemyTypeName.Titan],
        label: 'BOSS BREACH -5 LIVES',
        sublabel: 'Titan breached the core',
      }),
    );

    render(<BreachBanner />);
    expect(screen.getByText('BOSS BREACH -5 LIVES')).toBeInTheDocument();
    expect(screen.getByText('Titan breached the core')).toBeInTheDocument();
  });

  it('auto-dismisses after duration and invokes clearBreachAlert', () => {
    const clearBreachAlert = vi.fn();
    useGameUiMock.mockReturnValue(
      buildContext(
        {
          id: 1,
          livesLost: 2,
          enemyTypes: [EnemyTypeName.Heavy],
          label: 'HEAVY BREACH -2 LIVES',
        },
        clearBreachAlert,
      ),
    );

    render(<BreachBanner />);
    expect(screen.getByText('HEAVY BREACH -2 LIVES')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(BREACH_BANNER_DURATION_MS);
    });

    expect(screen.queryByText('HEAVY BREACH -2 LIVES')).not.toBeInTheDocument();
    expect(clearBreachAlert).toHaveBeenCalledTimes(1);
  });

  it('resets the dismiss timer when a new breach arrives', () => {
    const clearBreachAlert = vi.fn();
    useGameUiMock.mockReturnValue(
      buildContext(
        {
          id: 1,
          livesLost: 2,
          enemyTypes: [EnemyTypeName.Heavy],
          label: 'HEAVY BREACH -2 LIVES',
        },
        clearBreachAlert,
      ),
    );
    const { rerender } = render(<BreachBanner />);

    act(() => {
      vi.advanceTimersByTime(1500);
    });

    useGameUiMock.mockReturnValue(
      buildContext(
        {
          id: 2,
          livesLost: 5,
          enemyTypes: [EnemyTypeName.Titan],
          label: 'BOSS BREACH -5 LIVES',
        },
        clearBreachAlert,
      ),
    );
    rerender(<BreachBanner />);
    expect(screen.getByText('BOSS BREACH -5 LIVES')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(1500);
    });
    expect(screen.getByText('BOSS BREACH -5 LIVES')).toBeInTheDocument();
    expect(clearBreachAlert).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.queryByText('BOSS BREACH -5 LIVES')).not.toBeInTheDocument();
    expect(clearBreachAlert).toHaveBeenCalledTimes(1);
  });
});
