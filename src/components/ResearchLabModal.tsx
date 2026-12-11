import React from 'react';

import { useGameUi } from '../game/gameContexts';
import {
  META_UPGRADES,
  createInitialMetaProgression,
  getMetaUpgradeCost,
} from '../game/metaProgression';

import { ModalFrame } from './ui/ModalFrame';

interface ResearchLabModalProps {
  restoreFocusTo?: Element | null;
  onClose: () => void;
}

export const ResearchLabModal: React.FC<ResearchLabModalProps> = ({ onClose, restoreFocusTo }) => {
  const { gameState, purchaseMetaUpgrade, refundMetaUpgrades } = useGameUi();
  const meta = gameState.metaProgression ?? createInitialMetaProgression();
  const hasAnyUpgrade = Object.values(meta.upgrades).some((lvl) => (lvl ?? 0) > 0);

  return (
    <ModalFrame
      label="Research Lab"
      restoreFocusTo={restoreFocusTo}
      onClose={onClose}
      className="w-11/12 max-w-5xl max-h-[88vh] flex flex-col"
    >
      {/* Header */}
      <div className="p-6 border-b border-cyan-500/25 flex flex-wrap justify-between items-center gap-4 bg-cyan-950/30">
        <div>
          <h2 className="text-2xl sm:text-3xl font-bold text-cyan-300 font-orbitron tracking-wider">
            RESEARCH LAB
          </h2>
          <p className="text-gray-400 text-sm">
            Permanent system upgrades persisted across all runs
          </p>
        </div>

        <div className="flex items-center gap-6">
          <div className="hidden sm:flex flex-col text-right text-xs font-mono text-gray-400">
            <span>Runs: {meta.runsCompleted}</span>
            <span>Best Wave: {meta.highestWave}</span>
          </div>
          <div className="text-right">
            <div className="text-xs uppercase tracking-wider text-purple-300">Neon Shards</div>
            <div
              className="text-3xl font-bold font-mono text-purple-300"
              data-testid="meta-shards-balance"
            >
              {meta.shards}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-gray-400 hover:text-white transition-colors"
            aria-label="Close"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              className="h-7 w-7"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
          </button>
        </div>
      </div>

      {/* Upgrade Grid */}
      <div className="flex-1 p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 overflow-y-auto">
        {META_UPGRADES.map((upgrade) => {
          const level = meta.upgrades[upgrade.id] ?? 0;
          const maxed = level >= upgrade.maxLevel;
          const cost = getMetaUpgradeCost(upgrade.id, level);
          const canAfford = !maxed && meta.shards >= cost;

          return (
            <div
              key={upgrade.id}
              className="bg-cyan-950/25 border border-cyan-500/25 hover:border-cyan-400/60 p-5 rounded-lg transition-all flex flex-col justify-between gap-4"
            >
              <div>
                <div className="flex items-center justify-between mb-3">
                  <span className="text-3xl" aria-hidden="true">
                    {upgrade.icon}
                  </span>
                  <span className="text-xs font-mono px-2 py-0.5 rounded bg-zinc-900 border border-cyan-500/30 text-cyan-300">
                    Tier {level}/{upgrade.maxLevel}
                  </span>
                </div>

                <h3 className="text-lg font-bold text-white mb-1">{upgrade.name}</h3>
                <p className="text-gray-400 text-xs leading-relaxed mb-3">{upgrade.description}</p>

                {/* Tier Progress Pips */}
                <div className="flex gap-1.5 mb-3" aria-hidden="true">
                  {Array.from({ length: upgrade.maxLevel }, (_, idx) => (
                    <div
                      key={idx}
                      className={`h-1.5 flex-1 rounded-full transition-colors ${
                        idx < level
                          ? 'bg-cyan-400 shadow-[0_0_6px_rgba(34,211,238,0.6)]'
                          : 'bg-zinc-800'
                      }`}
                    />
                  ))}
                </div>

                <div className="text-xs font-mono bg-zinc-950/80 border border-zinc-800 rounded px-2.5 py-1.5 flex justify-between items-center">
                  <span className="text-cyan-300">Active: {upgrade.formatBonus(level)}</span>
                  {!maxed ? (
                    <span className="text-purple-300">Next: {upgrade.formatBonus(level + 1)}</span>
                  ) : (
                    <span className="text-emerald-400">MAX</span>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={() => purchaseMetaUpgrade(upgrade.id)}
                disabled={!canAfford}
                className={`w-full py-2.5 px-4 rounded font-bold text-sm transition-colors ${
                  canAfford
                    ? 'bg-cyan-400 hover:bg-cyan-300 text-black shadow-[0_0_12px_rgba(34,211,238,0.35)]'
                    : 'bg-zinc-800 text-zinc-500 cursor-not-allowed'
                }`}
              >
                {maxed ? 'Maxed' : `Upgrade (${cost} Shards)`}
              </button>
            </div>
          );
        })}
      </div>

      {/* Footer */}
      <div className="p-5 border-t border-cyan-500/25 flex flex-wrap justify-between items-center gap-4 bg-cyan-950/30">
        <button
          type="button"
          onClick={refundMetaUpgrades}
          disabled={!hasAnyUpgrade}
          className={`px-4 py-2 rounded text-xs font-bold uppercase tracking-wider border transition-colors ${
            hasAnyUpgrade
              ? 'border-amber-500/50 text-amber-300 hover:bg-amber-500/15'
              : 'border-zinc-800 text-zinc-600 cursor-not-allowed'
          }`}
        >
          Refund Upgrades
        </button>
        <button
          type="button"
          onClick={onClose}
          className="px-6 py-2.5 text-cyan-300 hover:text-white hover:bg-cyan-300/10 rounded transition-colors font-bold"
        >
          CLOSE
        </button>
      </div>
    </ModalFrame>
  );
};
