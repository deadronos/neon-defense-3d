import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  WAVE_INCOME_BANNER_DURATION_MS,
  WaveIncomeBanner,
} from '../../components/ui/WaveIncomeBanner';
import type { GameUiContextProps } from '../../game/contextTypes';
import { createInitialUiState } from '../../game/engine/uiReducer';
import * as GameContextsModule from '../../game/gameContexts';
import type { GameState, WaveIncomeBanner as WaveIncomeBannerPayload } from '../../types';

describe('WaveIncomeBanner', () => {
  const useGameUiMock = vi.spyOn(GameContextsModule, 'useGameUi');
  const baseUi = createInitialUiState();
  const baseGameState: GameState = {
    ...baseUi,
    isPlaying: baseUi.gameStatus === 'playing',
  };

  const buildContext = (
    waveIncomeBanner: WaveIncomeBannerPayload | null,
    clearWaveIncomeBanner = vi.fn(),
  ): GameUiContextProps =>
    ({
      gameState: { ...baseGameState, waveIncomeBanner },
      clearWaveIncomeBanner,
    }) as unknown as GameUiContextProps;

  beforeEach(() => {
    vi.useFakeTimers();
    useGameUiMock.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('renders nothing when no waveIncomeBanner is active', () => {
    useGameUiMock.mockReturnValue(buildContext(null));

    render(<WaveIncomeBanner />);
    expect(screen.queryByTestId('wave-income-banner')).not.toBeInTheDocument();
  });

  it('renders wave income breakdown with non-blocking container styling', () => {
    useGameUiMock.mockReturnValue(
      buildContext({
        id: 1,
        wave: 3,
        killIncome: 64,
        clearBonus: 30,
        noLeakBonus: 19,
        interestBonus: 8,
        totalIncome: 121,
      }),
    );

    render(<WaveIncomeBanner />);

    const banner = screen.getByTestId('wave-income-banner');
    expect(banner).toHaveAttribute('role', 'status');
    expect(banner).toHaveClass('pointer-events-none');
    expect(banner).toHaveTextContent('Wave 3 Cleared: +$121');
    expect(banner).toHaveTextContent('(Kills +$64 · Clear +$30 · Perfect +$19 · Interest +$8)');
  });

  it('auto-dismisses after duration and invokes clearWaveIncomeBanner', () => {
    const clearWaveIncomeBanner = vi.fn();
    useGameUiMock.mockReturnValue(
      buildContext(
        {
          id: 1,
          wave: 2,
          killIncome: 40,
          clearBonus: 25,
          noLeakBonus: 0,
          interestBonus: 0,
          totalIncome: 65,
        },
        clearWaveIncomeBanner,
      ),
    );

    render(<WaveIncomeBanner />);
    expect(screen.getByText('Wave 2 Cleared: +$65')).toBeInTheDocument();
    expect(screen.getByText('(Kills +$40 · Clear +$25)')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(WAVE_INCOME_BANNER_DURATION_MS);
    });

    expect(screen.queryByTestId('wave-income-banner')).not.toBeInTheDocument();
    expect(clearWaveIncomeBanner).toHaveBeenCalledTimes(1);
  });

  it('allows manual dismissal via the close button', async () => {
    vi.useRealTimers();
    const user = userEvent.setup();
    const clearWaveIncomeBanner = vi.fn();
    useGameUiMock.mockReturnValue(
      buildContext(
        {
          id: 1,
          wave: 1,
          killIncome: 24,
          clearBonus: 20,
          noLeakBonus: 13,
          interestBonus: 0,
          totalIncome: 57,
        },
        clearWaveIncomeBanner,
      ),
    );

    render(<WaveIncomeBanner />);
    const closeButton = screen.getByRole('button', { name: /dismiss wave income summary/i });
    await user.click(closeButton);

    expect(screen.queryByTestId('wave-income-banner')).not.toBeInTheDocument();
    expect(clearWaveIncomeBanner).toHaveBeenCalledTimes(1);
  });

  it('resets the auto-dismiss timer when a newer wave summary arrives', () => {
    const clearWaveIncomeBanner = vi.fn();
    useGameUiMock.mockReturnValue(
      buildContext(
        {
          id: 1,
          wave: 1,
          killIncome: 20,
          clearBonus: 20,
          noLeakBonus: 13,
          interestBonus: 0,
          totalIncome: 53,
        },
        clearWaveIncomeBanner,
      ),
    );
    const { rerender } = render(<WaveIncomeBanner />);

    act(() => {
      vi.advanceTimersByTime(3000);
    });

    useGameUiMock.mockReturnValue(
      buildContext(
        {
          id: 2,
          wave: 2,
          killIncome: 45,
          clearBonus: 25,
          noLeakBonus: 16,
          interestBonus: 5,
          totalIncome: 91,
        },
        clearWaveIncomeBanner,
      ),
    );
    rerender(<WaveIncomeBanner />);
    expect(screen.getByText('Wave 2 Cleared: +$91')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(screen.getByText('Wave 2 Cleared: +$91')).toBeInTheDocument();
    expect(clearWaveIncomeBanner).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(1500);
    });
    expect(screen.queryByTestId('wave-income-banner')).not.toBeInTheDocument();
    expect(clearWaveIncomeBanner).toHaveBeenCalledTimes(1);
  });
});
