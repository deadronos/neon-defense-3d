import React from 'react';

import type { TileModifierEntry } from '../../game/maps/mapDefinition';
import { TILE_MODIFIER_CONFIGS, getTileModifierAt } from '../../game/maps/modifiers';
import type { MetaUpgradeLevels } from '../../game/metaProgression';
import { TargetingMode } from '../../types';
import type { TowerEntity, UpgradeLevels } from '../../types';
import { Card } from '../ui/card';

import { InspectorActions } from './inspector/InspectorActions';
import { InspectorHeader } from './inspector/InspectorHeader';
import { InspectorStats } from './inspector/InspectorStats';
import { InspectorSynergies } from './inspector/InspectorSynergies';

interface UpgradeInspectorProps {
  selectedTowerEntity: TowerEntity;
  upgrades: UpgradeLevels;
  metaUpgrades?: MetaUpgradeLevels;
  tileModifiers?: readonly TileModifierEntry[];
  money: number;
  shortcutsEnabled?: boolean;
  onClose: () => void;
  onTargetingMode?: (id: string, mode: TargetingMode) => void;
  onUpgrade: (id: string) => void;
  onSell: (id: string) => void;
}

export const UpgradeInspector: React.FC<UpgradeInspectorProps> = ({
  selectedTowerEntity,
  upgrades,
  metaUpgrades,
  tileModifiers,
  money,
  shortcutsEnabled,
  onClose,
  onUpgrade,
  onTargetingMode,
  onSell,
}) => {
  const tileModifier = getTileModifierAt(
    tileModifiers,
    selectedTowerEntity.gridPos[0],
    selectedTowerEntity.gridPos[1],
  );
  const modifierConfig = tileModifier ? TILE_MODIFIER_CONFIGS[tileModifier.type] : undefined;

  return (
    <div className="absolute bottom-36 left-1/2 -translate-x-1/2 w-full max-w-4xl px-4 pointer-events-auto z-20">
      <Card className="bg-black/90 backdrop-blur-md border-cyan-500/30 p-4 sm:p-6 flex flex-col sm:flex-row gap-4 sm:gap-8 shadow-[0_0_30px_rgba(0,0,0,0.6)] animate-fade-in-up">
        {/* Info */}
        <div className="flex flex-col gap-2 flex-grow min-w-0">
          <InspectorHeader selectedTowerEntity={selectedTowerEntity} />
          {modifierConfig && (
            <div
              className="inline-flex items-center gap-2 self-start rounded border px-2 py-0.5 text-xs font-medium"
              style={{
                borderColor: `${modifierConfig.color}80`,
                color: modifierConfig.color,
                backgroundColor: `${modifierConfig.color}18`,
              }}
            >
              <span>{modifierConfig.label}</span>
              <span className="text-zinc-300">{modifierConfig.description}</span>
            </div>
          )}
          <InspectorStats
            selectedTowerEntity={selectedTowerEntity}
            upgrades={upgrades}
            metaUpgrades={metaUpgrades}
            tileModifier={tileModifier}
          />
          {onTargetingMode && (
            <label className="flex gap-2 items-center text-sm text-cyan-200">
              Targeting priority
              <select
                className="bg-black border border-cyan-500/40 rounded px-2 py-1"
                value={selectedTowerEntity.targetingMode ?? TargetingMode.First}
                onChange={(event) =>
                  onTargetingMode(
                    selectedTowerEntity.id,
                    event.currentTarget.value as TargetingMode,
                  )
                }
              >
                {Object.entries(TargetingMode).map(([label, mode]) => (
                  <option key={mode} value={mode}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          )}
          <InspectorSynergies selectedTowerEntity={selectedTowerEntity} />
        </div>

        {/* Actions */}
        <InspectorActions
          selectedTowerEntity={selectedTowerEntity}
          upgrades={upgrades}
          metaUpgrades={metaUpgrades}
          money={money}
          onClose={onClose}
          onUpgrade={onUpgrade}
          onSell={onSell}
          shortcutsEnabled={shortcutsEnabled}
        />
      </Card>
    </div>
  );
};
