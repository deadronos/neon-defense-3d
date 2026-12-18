import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { TopBar } from '../../components/ui/TopBar';
import { WaveArchetypeId } from '../../game/engine/waveDirector';
import type { WavePreview } from '../../game/engine/waveDirector';
import { EnemyTypeName } from '../../types';
import type { WaveState } from '../../types';

vi.mock('../../game/audio/useAudio', () => ({
  useAudio: () => ({
    toggleMusic: vi.fn(),
    isMusicPlaying: false,
  }),
}));

describe('TopBar', () => {
  it('highlights low integrity (lives < 10) with pulse styling', () => {
    render(
      <TopBar
        lives={9}
        money={0}
        wave={1}
        waveState={null}
        onOpenSettings={() => {}}
        onSkipWave={() => {}}
        gameSpeed={1}
        onSetGameSpeed={() => {}}
      />,
    );

    expect(screen.getByText('45%')).toHaveClass('motion-safe:animate-pulse');
  });

  it('renders lives, money, wave and opens settings', async () => {
    const user = userEvent.setup();
    const onOpenSettings = vi.fn();

    render(
      <TopBar
        lives={20}
        money={123.5}
        wave={3}
        waveState={null}
        onOpenSettings={onOpenSettings}
        onSkipWave={() => {}}
        gameSpeed={1}
        onSetGameSpeed={() => {}}
      />,
    );

    expect(screen.getByText('100%')).toBeInTheDocument();
    expect(screen.getByText('$123')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();

    const settings = screen.getByRole('button', { name: /open settings/i });
    expect(settings).toBeInTheDocument();

    await user.click(settings);
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
  });

  it('shows NEXT WAVE label and countdown timer when preparing with time remaining', () => {
    const waveState: WaveState = {
      wave: 5,
      phase: 'preparing',
      nextWaveTime: 0,
      enemiesAlive: 0,
      enemiesRemainingToSpawn: 0,
      timer: 1.234,
    };

    render(
      <TopBar
        lives={20}
        money={0}
        wave={5}
        waveState={waveState}
        onOpenSettings={() => {}}
        onSkipWave={() => {}}
        gameSpeed={1}
        onSetGameSpeed={() => {}}
      />,
    );

    expect(screen.getByText(/next wave/i)).toBeInTheDocument();
    expect(screen.getByText('1.2s')).toBeInTheDocument();
  });

  it('shows skip button when preparing and calls onSkipWave when clicked', async () => {
    const user = userEvent.setup();
    const onSkipWave = vi.fn();
    const waveState: WaveState = {
      wave: 5,
      phase: 'preparing',
      nextWaveTime: 0,
      enemiesAlive: 0,
      enemiesRemainingToSpawn: 0,
      timer: 5,
    };

    render(
      <TopBar
        lives={20}
        money={0}
        wave={5}
        waveState={waveState}
        onOpenSettings={() => {}}
        onSkipWave={onSkipWave}
        gameSpeed={1}
        onSetGameSpeed={() => {}}
      />,
    );

    const skipButton = screen.getByRole('button', { name: /skip to next wave/i });
    expect(skipButton).toBeInTheDocument();

    await user.click(skipButton);
    expect(onSkipWave).toHaveBeenCalledTimes(1);
  });

  it('does not show countdown timer when not preparing', () => {
    const waveState: WaveState = {
      wave: 5,
      phase: 'active',
      nextWaveTime: 0,
      enemiesAlive: 1,
      enemiesRemainingToSpawn: 1,
      timer: 99,
    };

    render(
      <TopBar
        lives={20}
        money={0}
        wave={5}
        waveState={waveState}
        onOpenSettings={() => {}}
        onSkipWave={() => {}}
        gameSpeed={1}
        onSetGameSpeed={() => {}}
      />,
    );

    expect(screen.getByText(/wave index/i)).toBeInTheDocument();
    // Only preparing renders a "Xs" countdown (e.g. 1.2s)
    expect(screen.queryByText(/\d+\.\ds$/)).not.toBeInTheDocument();
  });

  it('renders speed controls and handles clicks', async () => {
    const user = userEvent.setup();
    const onSetGameSpeed = vi.fn();

    render(
      <TopBar
        lives={20}
        money={0}
        wave={1}
        waveState={null}
        onOpenSettings={() => {}}
        onSkipWave={() => {}}
        gameSpeed={1}
        onSetGameSpeed={onSetGameSpeed}
      />,
    );

    const speed1x = screen.getByRole('button', { name: /1x/i });
    const speed2x = screen.getByRole('button', { name: /2x/i });
    const speed4x = screen.getByRole('button', { name: /4x/i });

    expect(speed1x).toBeInTheDocument();
    expect(speed2x).toBeInTheDocument();
    expect(speed4x).toBeInTheDocument();

    await user.click(speed2x);
    expect(onSetGameSpeed).toHaveBeenCalledWith(2);

    await user.click(speed4x);
    expect(onSetGameSpeed).toHaveBeenCalledWith(4);
  });
});

describe('TopBar wave preview and income badge', () => {
  it('displays last-wave income badge with breakdown tooltip when lastWaveIncome is provided', () => {
    render(
      <TopBar
        lives={20}
        money={250}
        lastWaveIncome={{
          wave: 3,
          killIncome: 50,
          clearBonus: 30,
          noLeakBonus: 19,
          interestBonus: 6,
          totalIncome: 105,
        }}
        wave={4}
        waveState={null}
        onOpenSettings={() => {}}
        onSkipWave={() => {}}
        gameSpeed={1}
        onSetGameSpeed={() => {}}
      />,
    );

    const badge = screen.getByTestId('last-wave-income-badge');
    expect(badge).toHaveTextContent('W3 +$105');
    expect(badge).toHaveAttribute(
      'title',
      'Wave 3 Cleared: +$105 (Kills +$50 · Clear +$30 · Perfect +$19 · Interest +$6)',
    );
  });
});

describe('TopBar wave preview', () => {
  it('renders upcoming wave archetype, enemy counts, and boss indicator from nextWavePreview', () => {
    const bossPreview: WavePreview = {
      wave: 5,
      archetypeId: WaveArchetypeId.BossAssault,
      archetypeName: 'Boss Assault',
      threatBudget: 43,
      totalEnemies: 9,
      countsByType: {
        [EnemyTypeName.Drone]: 4,
        [EnemyTypeName.Scout]: 2,
        [EnemyTypeName.Heavy]: 2,
        [EnemyTypeName.Titan]: 1,
      },
      hasBoss: true,
    };

    const waveState: WaveState = {
      wave: 4,
      phase: 'preparing',
      nextWaveTime: 0,
      enemiesAlive: 0,
      enemiesRemainingToSpawn: 0,
      timer: 4.5,
      nextWavePreview: bossPreview,
    };

    const { rerender } = render(
      <TopBar
        lives={20}
        money={150}
        wave={4}
        waveState={waveState}
        onOpenSettings={() => {}}
        onSkipWave={() => {}}
        gameSpeed={1}
        onSetGameSpeed={() => {}}
      />,
    );

    const badge = screen.getByTestId('wave-preview');
    expect(badge).toBeInTheDocument();
    expect(badge).toHaveTextContent('Next W5');
    expect(badge).toHaveTextContent('Boss Assault');
    expect(badge).toHaveTextContent('Boss');
    expect(badge).toHaveTextContent('4× Drone');
    expect(badge).toHaveTextContent('2× Scout');
    expect(badge).toHaveTextContent('2× Heavy');
    expect(badge).toHaveTextContent('1× Titan');

    const nonBossPreview: WavePreview = {
      wave: 2,
      archetypeId: WaveArchetypeId.Rush,
      archetypeName: 'Scout Rush',
      threatBudget: 21,
      totalEnemies: 7,
      countsByType: {
        [EnemyTypeName.Scout]: 7,
      },
      hasBoss: false,
    };

    rerender(
      <TopBar
        lives={20}
        money={150}
        wave={1}
        waveState={{
          ...waveState,
          wave: 1,
          phase: 'active',
          archetypeId: WaveArchetypeId.Vanguard,
          archetypeName: 'Vanguard',
          nextWavePreview: nonBossPreview,
        }}
        onOpenSettings={() => {}}
        onSkipWave={() => {}}
        gameSpeed={1}
        onSetGameSpeed={() => {}}
      />,
    );

    expect(screen.getByText('Vanguard')).toBeInTheDocument();
    const updatedBadge = screen.getByTestId('wave-preview');
    expect(updatedBadge).toHaveTextContent('Next W2');
    expect(updatedBadge).toHaveTextContent('Scout Rush');
    expect(updatedBadge).toHaveTextContent('7× Scout');
    expect(updatedBadge).not.toHaveTextContent('Boss');
  });
});
