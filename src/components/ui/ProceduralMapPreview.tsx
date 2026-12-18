import React, { useMemo } from 'react';

import { MAP_HEIGHT, MAP_WIDTH } from '../../game/maps/mapLayouts';
import { TILE_MODIFIER_CONFIGS, isTileModifierType } from '../../game/maps/modifiers';
import { buildWalkableRoutes } from '../../game/maps/pathfinding';
import { generateProceduralMapDefinition } from '../../game/wfc/generateMap';
import type { MapTopology } from '../../game/wfc/generateMap';
import { TileType } from '../../types';
import { gridKey } from '../../utils/gridKey';

export interface ProceduralMapPreviewProps {
  seed: string;
  width?: number;
  height?: number;
  topology?: MapTopology;
  includeModifiers?: boolean;
  onReroll?: () => void;
  className?: string;
}

const TOPOLOGY_LABELS: Readonly<Record<MapTopology, string>> = {
  corridor: 'Corridor',
  multi_spawn: 'Multi-Spawn',
  split_merge: 'Split / Merge',
  mirrored: 'Mirrored',
};

const getTileColor = (tile: number): string => {
  switch (tile) {
    case TileType.Spawn:
      return '#f43f5e';
    case TileType.Base:
      return '#a855f7';
    case TileType.Path:
      return '#0ea5e9';
    case TileType.Grass:
    default:
      return '#0f172a';
  }
};

export const ProceduralMapPreview: React.FC<ProceduralMapPreviewProps> = ({
  seed,
  width = MAP_WIDTH,
  height = MAP_HEIGHT,
  topology,
  includeModifiers = true,
  onReroll,
  className = '',
}) => {
  const effectiveSeed = seed.trim() || 'preview';

  const previewData = useMemo(() => {
    const def = generateProceduralMapDefinition({
      seed: effectiveSeed,
      width,
      height,
      topology,
      includeModifiers,
    });
    const routes = buildWalkableRoutes(def.layout);
    const minRouteLen =
      routes.length > 0 ? Math.min(...routes.map((route) => route.waypoints.length)) : 0;
    const modifierByTile = new Map<string, string>();
    for (const entry of def.modifiers ?? []) {
      if (isTileModifierType(entry.type)) {
        modifierByTile.set(gridKey(entry.x, entry.z), TILE_MODIFIER_CONFIGS[entry.type].color);
      }
    }
    const idParts = def.id.split('-');
    const inferredTopology = idParts[idParts.length - 1] as MapTopology;
    const topologyLabel =
      topology !== undefined
        ? TOPOLOGY_LABELS[topology]
        : (TOPOLOGY_LABELS[inferredTopology] ?? 'Auto');

    return {
      def,
      minRouteLen,
      modifierByTile,
      topologyLabel,
    };
  }, [effectiveSeed, width, height, topology, includeModifiers]);

  const { def, minRouteLen, modifierByTile, topologyLabel } = previewData;

  return (
    <div
      className={`flex flex-col gap-1.5 p-2 rounded border border-cyan-500/30 bg-black/50 w-56 ${className}`}
      data-testid="procedural-map-preview"
    >
      <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-cyan-300/80">
        <span>{topologyLabel}</span>
        <span>
          {def.spawns.length}G · {minRouteLen}T
        </span>
      </div>

      <div
        className="grid gap-[1px] bg-cyan-950/50 p-[2px] rounded-sm"
        style={{
          gridTemplateColumns: `repeat(${def.width}, minmax(0, 1fr))`,
        }}
        role="img"
        aria-label={`Preview of procedural map ${def.name} (${topologyLabel})`}
      >
        {def.layout.flatMap((row, z) =>
          row.map((tile, x) => {
            const modColor = modifierByTile.get(gridKey(x, z));
            return (
              <div
                key={`${x}-${z}`}
                className="aspect-square relative rounded-[1px]"
                style={{ backgroundColor: getTileColor(tile) }}
              >
                {modColor ? (
                  <span
                    className="absolute inset-[25%] rounded-full"
                    style={{ backgroundColor: modColor }}
                  />
                ) : null}
              </div>
            );
          }),
        )}
      </div>

      {onReroll ? (
        <button
          type="button"
          onClick={onReroll}
          className="w-full py-1 text-[10px] uppercase tracking-widest border border-cyan-700/60 text-cyan-300 hover:text-white hover:border-cyan-400 transition-colors"
        >
          Reroll Preview
        </button>
      ) : null}
    </div>
  );
};
