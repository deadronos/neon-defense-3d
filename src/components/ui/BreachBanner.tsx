import React, { useEffect, useState } from 'react';

import { useGameUi } from '../../game/gameContexts';

export const BREACH_BANNER_DURATION_MS = 2500;

export const BreachBanner: React.FC = () => {
  const { gameState, clearBreachAlert } = useGameUi();
  const breachAlert = gameState.breachAlert ?? null;
  const [visible, setVisible] = useState(false);
  const [current, setCurrent] = useState(breachAlert);

  useEffect(() => {
    if (!breachAlert) {
      setVisible(false);
      return;
    }
    setCurrent(breachAlert);
    setVisible(true);
    const timer = setTimeout(() => {
      setVisible(false);
      clearBreachAlert?.();
    }, BREACH_BANNER_DURATION_MS);
    return () => clearTimeout(timer);
  }, [breachAlert, clearBreachAlert]);

  if (!visible || !current) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="absolute top-24 left-1/2 -translate-x-1/2 pointer-events-none z-40 flex flex-col items-center px-5 py-2 rounded border border-red-500/80 bg-black/80 shadow-[0_0_24px_rgba(239,68,68,0.55)]"
    >
      <span className="font-mono text-sm sm:text-base font-extrabold tracking-widest text-red-400">
        {current.label}
      </span>
      {current.sublabel ? (
        <span className="font-mono text-[11px] sm:text-xs text-red-200/90 mt-0.5">
          {current.sublabel}
        </span>
      ) : null}
    </div>
  );
};
