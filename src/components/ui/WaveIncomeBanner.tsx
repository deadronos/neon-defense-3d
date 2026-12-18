import React, { useEffect, useState } from 'react';

import { formatWaveIncomeDetails } from '../../game/engine/economy';
import { useGameUi } from '../../game/gameContexts';

export const WAVE_INCOME_BANNER_DURATION_MS = 4500;

export const WaveIncomeBanner: React.FC = () => {
  const { gameState, clearWaveIncomeBanner } = useGameUi();
  const waveIncomeBanner = gameState.waveIncomeBanner ?? null;
  const [visible, setVisible] = useState(false);
  const [current, setCurrent] = useState(waveIncomeBanner);

  useEffect(() => {
    if (!waveIncomeBanner) {
      setVisible(false);
      return;
    }
    setCurrent(waveIncomeBanner);
    setVisible(true);
    const timer = setTimeout(() => {
      setVisible(false);
      clearWaveIncomeBanner?.();
    }, WAVE_INCOME_BANNER_DURATION_MS);
    return () => clearTimeout(timer);
  }, [waveIncomeBanner, clearWaveIncomeBanner]);

  const handleDismiss = () => {
    setVisible(false);
    clearWaveIncomeBanner?.();
  };

  if (!visible || !current) return null;

  const details = formatWaveIncomeDetails(current);

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="wave-income-banner"
      className="absolute top-24 right-3 sm:right-6 pointer-events-none z-40 flex items-start gap-3 rounded border border-emerald-400/60 bg-black/80 px-3.5 py-2 shadow-[0_0_20px_rgba(16,185,129,0.3)] backdrop-blur-xs max-w-[calc(100vw-1.5rem)]"
    >
      <div className="flex flex-col font-mono">
        <span className="text-xs sm:text-sm font-bold tracking-wide text-emerald-300">
          Wave {current.wave} Cleared: +${current.totalIncome}
        </span>
        <span className="text-[10px] sm:text-xs text-cyan-100/90 mt-0.5">({details})</span>
      </div>
      <button
        type="button"
        onClick={handleDismiss}
        aria-label="Dismiss wave income summary"
        className="pointer-events-auto text-cyan-300/70 hover:text-white text-xs font-mono px-1 leading-none"
      >
        ✕
      </button>
    </div>
  );
};
