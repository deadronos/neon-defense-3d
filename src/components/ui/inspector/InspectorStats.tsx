import React from 'react';

import type { MetaUpgradeLevels } from '../../../game/metaProgression';
import { getTowerStats } from '../../../game/utils';
import type { TileModifier, TowerEntity, UpgradeLevels } from '../../../types';

interface InspectorStatsProps {
  selectedTowerEntity: TowerEntity;
  upgrades: UpgradeLevels;
  metaUpgrades?: MetaUpgradeLevels;
  tileModifier?: TileModifier;
}

export const InspectorStats: React.FC<InspectorStatsProps> = ({
  selectedTowerEntity,
  upgrades,
  metaUpgrades,
  tileModifier,
}) => {
  const activeSynergies = selectedTowerEntity.activeSynergies ?? [];
  const current = getTowerStats(selectedTowerEntity.type, selectedTowerEntity.level, {
    upgrades,
    metaUpgrades,
    activeSynergies,
    tileModifier,
  });
  const next = getTowerStats(selectedTowerEntity.type, selectedTowerEntity.level + 1, {
    upgrades,
    metaUpgrades,
    activeSynergies,
    tileModifier,
  });

  const fireRateDelta = 1 / next.cooldown - 1 / current.cooldown;
  const fireRatePrecision = fireRateDelta > 0 && fireRateDelta < 0.1 ? 2 : 1;

  return (
    <div className="grid grid-cols-3 gap-2 py-2">
      <div className="flex flex-col">
        <span className="text-[10px] uppercase tracking-wider text-zinc-500 font-bold">Damage</span>
        <div className="flex items-baseline gap-1.5">
          <span className="text-xl font-mono text-white">{current.damage.toFixed(0)}</span>
          <span className="text-xs font-mono text-emerald-400">
            +{(next.damage - current.damage).toFixed(0)}
          </span>
        </div>
      </div>

      <div className="flex flex-col border-l border-zinc-800 pl-4">
        <span className="text-[10px] uppercase tracking-wider text-zinc-500 font-bold">Range</span>
        <div className="flex items-baseline gap-1.5">
          <span className="text-xl font-mono text-white">{current.range.toFixed(1)}</span>
          <span className="text-xs font-mono text-emerald-400">
            +{(next.range - current.range).toFixed(1)}
          </span>
        </div>
      </div>

      <div className="flex flex-col border-l border-zinc-800 pl-4">
        <span className="text-[10px] uppercase tracking-wider text-zinc-500 font-bold">Rate</span>
        <div className="flex items-baseline gap-1.5">
          <span className="text-xl font-mono text-white">{(1 / current.cooldown).toFixed(1)}</span>
          <span className="text-xs font-mono text-emerald-400">
            {next.cooldown === current.cooldown
              ? 'MAX'
              : `+${fireRateDelta.toFixed(fireRatePrecision)}/s`}
          </span>
        </div>
      </div>
    </div>
  );
};
