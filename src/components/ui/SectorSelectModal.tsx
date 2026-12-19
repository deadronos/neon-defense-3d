import React, { useMemo } from 'react';

import {
  getDailyChallenge,
  getSectorOptions,
  type DailyChallenge,
  type SectorModifier,
  type SectorOption,
} from '../../game/maps/challenges';
import { MAP_THEMES } from '../../game/render/mapThemes';

import { ModalFrame } from './ModalFrame';

export interface SectorSelectModalProps {
  sectorIndex: number;
  seed?: string;
  date?: Date | string;
  restoreFocusTo?: Element | null;
  onClose: () => void;
  onSelectDaily: (challenge: DailyChallenge) => void;
  onSelectSector: (option: SectorOption) => void;
}

const getThemeLabel = (themeId: string): string =>
  MAP_THEMES.find((theme) => theme.id === themeId)?.label ?? themeId;

const formatMultiplier = (label: string, value: number): string =>
  `${label} ${Math.round(value * 100)}%`;

const ModifierBadges = ({ modifiers }: { modifiers: readonly SectorModifier[] }) => (
  <div className="flex flex-wrap gap-1.5">
    {modifiers.map((mod) => (
      <span
        key={mod.id}
        title={mod.description}
        className="rounded border border-amber-500/40 bg-amber-950/40 px-2 py-0.5 text-[11px] font-medium text-amber-200"
      >
        {mod.name}
      </span>
    ))}
  </div>
);

export const SectorSelectModal: React.FC<SectorSelectModalProps> = ({
  sectorIndex,
  seed = 'campaign-default',
  date,
  restoreFocusTo,
  onClose,
  onSelectDaily,
  onSelectSector,
}) => {
  const daily = useMemo(() => getDailyChallenge(date), [date]);
  const options = useMemo(() => getSectorOptions(sectorIndex, seed), [sectorIndex, seed]);

  return (
    <ModalFrame
      label="Sector Select"
      restoreFocusTo={restoreFocusTo}
      onClose={onClose}
      className="w-full max-w-3xl max-h-[90vh] flex flex-col"
    >
      <div className="flex items-center justify-between border-b border-cyan-500/30 px-6 py-4">
        <div>
          <h2 className="text-xl font-black tracking-widest text-cyan-300 uppercase">
            Sector Dispatch
          </h2>
          <p className="text-xs tracking-wider text-cyan-200/70">
            Select a tactical sector or launch today&apos;s seeded Daily Challenge.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded border border-zinc-700 px-3 py-1 text-xs font-bold tracking-widest text-zinc-300 hover:border-cyan-400 hover:text-white"
        >
          CLOSE
        </button>
      </div>

      <div className="flex flex-col gap-5 overflow-y-auto p-6">
        {/* Daily Challenge Card */}
        <section
          aria-label="Daily Challenge"
          className="rounded-lg border border-purple-500/50 bg-purple-950/20 p-4"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded bg-purple-500/20 px-2 py-0.5 text-[11px] font-bold tracking-widest text-purple-200 uppercase">
                  Daily Challenge
                </span>
                <span className="font-mono text-xs text-cyan-300">{daily.dateKey}</span>
                <span className="text-xs text-zinc-400">
                  {daily.width}x{daily.height}
                </span>
                <span className="text-xs text-zinc-400">{daily.topology.replace('_', ' ')}</span>
                <span className="text-xs text-purple-200/80">{getThemeLabel(daily.themeId)}</span>
              </div>
              <h3 className="text-lg font-bold tracking-wider text-white">{daily.map.name}</h3>
              <ModifierBadges modifiers={daily.modifiers} />
              <div className="flex flex-wrap gap-3 text-[11px] font-mono text-zinc-300">
                <span>{formatMultiplier('SPD', daily.multipliers.enemySpeedMultiplier)}</span>
                <span>{formatMultiplier('HP', daily.multipliers.enemyHpMultiplier)}</span>
                <span>{formatMultiplier('BOUNTY', daily.multipliers.bountyMultiplier)}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onSelectDaily(daily)}
              className="shrink-0 rounded border border-purple-400 bg-purple-600/30 px-5 py-2.5 text-sm font-bold tracking-widest text-white hover:bg-purple-500/40 transition-colors"
            >
              LAUNCH DAILY
            </button>
          </div>
        </section>

        {/* Sector Options */}
        <section aria-label="Sector Options" className="space-y-3">
          <h3 className="text-xs font-bold tracking-widest text-cyan-400 uppercase">
            Available Sectors
          </h3>
          <div className="grid gap-3 md:grid-cols-3">
            {options.map((option) => (
              <div
                key={option.id}
                className="flex flex-col justify-between gap-3 rounded-lg border border-cyan-500/30 bg-zinc-900/70 p-4"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold tracking-wider text-white">{option.map.name}</span>
                    <span className="font-mono text-cyan-300">
                      {option.width}x{option.height}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2 text-[11px] text-zinc-400">
                    <span>{option.topology.replace('_', ' ')}</span>
                    <span>•</span>
                    <span>{getThemeLabel(option.themeId)}</span>
                  </div>
                  <ModifierBadges modifiers={option.modifiers} />
                  <div className="flex flex-wrap gap-2 text-[11px] font-mono text-zinc-300">
                    <span>RP x{option.bonusRpMultiplier.toFixed(2)}</span>
                    <span>Bounty x{option.bonusBountyMultiplier.toFixed(2)}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectSector(option)}
                  className="w-full rounded border border-cyan-500/50 bg-cyan-950/40 py-2 text-xs font-bold tracking-widest text-cyan-100 hover:bg-cyan-500/25 transition-colors"
                >
                  DEPLOY
                </button>
              </div>
            ))}
          </div>
        </section>
      </div>
    </ModalFrame>
  );
};
