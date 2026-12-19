import { TileModifierType, TileType } from '../../types';
import type { TileModifier } from '../../types';

import { MAP_LAYOUTS, TILE_SIZE } from './mapLayouts';
import { filterCompatibleTileModifiers } from './modifiers';

export interface TileModifierEntry {
  x: number;
  z: number;
  type: string;
  value?: number;
}

export interface MapSize {
  width: number;
  height: number;
}

export interface MapDefinition {
  id: string;
  name: string;
  width: number;
  height: number;
  layout: number[][];
  spawns: Array<[number, number]>;
  bases: Array<[number, number]>;
  themeId?: string;
  modifiers?: TileModifierEntry[];
  minPathLength?: number;
}

export const DEFAULT_MAP_WIDTH = 12;
export const DEFAULT_MAP_HEIGHT = 8;

/**
 * Computes the tile dimensions of a 2D map layout.
 */
export const getLayoutDimensions = (layout: readonly (readonly number[])[]): MapSize => ({
  width: layout[0]?.length ?? 0,
  height: layout.length,
});

/**
 * Computes the world-space XZ origin offset that centers a map grid of the given
 * tile dimensions around world origin (0, 0).
 */
export const computeMapOriginOffset = (
  width: number,
  height: number,
  tileSize: number = TILE_SIZE,
): [number, number] => [
  (-width * tileSize) / 2 + tileSize / 2,
  (-height * tileSize) / 2 + tileSize / 2,
];

export interface CreateMapDefinitionParams {
  id: string;
  name: string;
  layout: number[][];
  themeId?: string;
  modifiers?: TileModifierEntry[];
  minPathLength?: number;
}

/**
 * Builds a first-class {@link MapDefinition} by deriving `width`, `height`,
 * `spawns`, and `bases` directly from the provided 2D tile layout.
 */
export const createMapDefinitionFromLayout = (params: CreateMapDefinitionParams): MapDefinition => {
  const { id, name, layout, themeId, modifiers, minPathLength } = params;
  const { width, height } = getLayoutDimensions(layout);
  const spawns: Array<[number, number]> = [];
  const bases: Array<[number, number]> = [];

  for (let z = 0; z < height; z += 1) {
    const row = layout[z];
    if (!row) continue;
    for (let x = 0; x < row.length; x += 1) {
      const cell = row[x];
      if (cell === TileType.Spawn) {
        spawns.push([x, z]);
      } else if (cell === TileType.Base) {
        bases.push([x, z]);
      }
    }
  }

  return {
    id,
    name,
    width,
    height,
    layout,
    spawns,
    bases,
    ...(themeId !== undefined ? { themeId } : {}),
    modifiers: filterCompatibleTileModifiers(modifiers, layout),
    ...(minPathLength !== undefined ? { minPathLength } : {}),
  };
};

const CLASSIC_MAP_META = [
  {
    id: 'classic-1',
    name: 'Sector 01',
    themeId: 'synthwave-sunset',
    modifiers: [
      { x: 2, z: 2, type: TileModifierType.Energized },
      { x: 4, z: 2, type: TileModifierType.HighGround },
      { x: 5, z: 4, type: TileModifierType.PowerNode },
      { x: 5, z: 3, type: TileModifierType.Hazard },
      { x: 7, z: 5, type: TileModifierType.Hazard },
    ] satisfies TileModifier[],
  },
  { id: 'classic-2', name: 'Sector 02', themeId: 'ion-reef' },
  { id: 'classic-3', name: 'Sector 03', themeId: 'crimson-grid' },
] as const;

/**
 * Built-in campaign maps derived from {@link MAP_LAYOUTS}.
 */
export const CLASSIC_MAPS: MapDefinition[] = MAP_LAYOUTS.map((layout, index) => {
  const meta = CLASSIC_MAP_META[index] ?? {
    id: `classic-${index + 1}`,
    name: `Sector ${String(index + 1).padStart(2, '0')}`,
    themeId: undefined,
  };
  return createMapDefinitionFromLayout({
    id: meta.id,
    name: meta.name,
    layout,
    themeId: meta.themeId,
    modifiers: 'modifiers' in meta ? meta.modifiers : undefined,
  });
});
