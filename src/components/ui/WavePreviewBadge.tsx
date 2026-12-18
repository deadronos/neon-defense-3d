import React from 'react';

import { ENEMY_CONFIG_BY_TYPE } from '../../game/config/enemyConfigs';
import type { WavePreview } from '../../game/engine/waveDirector';
import { EnemyTypeName } from '../../types';

const ENEMY_DISPLAY_ORDER: readonly EnemyTypeName[] = [
  EnemyTypeName.Drone,
  EnemyTypeName.Scout,
  EnemyTypeName.Heavy,
  EnemyTypeName.Titan,
];

interface WavePreviewBadgeProps {
  preview: WavePreview;
  className?: string;
}

export const WavePreviewBadge: React.FC<WavePreviewBadgeProps> = ({ preview, className = '' }) => {
  const composition = ENEMY_DISPLAY_ORDER.flatMap((type) => {
    const count = preview.countsByType[type] ?? 0;
    return count > 0 ? [{ type, count, color: ENEMY_CONFIG_BY_TYPE[type].color }] : [];
  });

  const summaryLabel = composition.map((item) => `${item.count} ${item.type}`).join(', ');

  return (
    <div
      data-testid="wave-preview"
      aria-label={`Next wave ${preview.wave}: ${preview.archetypeName}${preview.hasBoss ? ', Boss wave' : ''}. ${summaryLabel}`}
      className={`flex flex-wrap items-center gap-x-2 gap-y-1 rounded border border-cyan-500/35 bg-black/55 px-2.5 py-1 font-mono text-[10px] sm:text-xs text-cyan-100 backdrop-blur-xs max-w-full ${className}`}
    >
      <span className="text-cyan-400 font-semibold tracking-wide uppercase">
        Next W{preview.wave}
      </span>
      <span className="text-white/90">{preview.archetypeName}</span>
      {preview.hasBoss && (
        <span className="rounded border border-red-500/70 bg-red-950/70 px-1.5 py-0.5 text-[9px] sm:text-[10px] font-bold tracking-wider text-red-300 uppercase">
          Boss
        </span>
      )}
      <span aria-hidden="true" className="text-cyan-500/50">
        |
      </span>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
        {composition.map(({ type, count, color }) => (
          <span key={type} className="inline-flex items-center gap-1 text-slate-200">
            <span
              aria-hidden="true"
              className="inline-block h-2 w-2 rounded-full shrink-0"
              style={{ backgroundColor: color }}
            />
            <span>
              {count}× {type}
            </span>
          </span>
        ))}
      </div>
    </div>
  );
};
