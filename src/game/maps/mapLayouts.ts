import type { TileType } from '../../types';

/**
 * Raw map definition as a 2D array of integers.
 * 0: Grass, 1: Path, 2: Spawn, 3: Base
 * Represents a 12x8 Grid.
 */
const MAP_1 = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [2, 1, 1, 1, 0, 0, 1, 1, 1, 1, 1, 0],
  [0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 1, 0],
  [0, 0, 0, 1, 1, 1, 1, 0, 0, 0, 1, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0],
  [0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0],
  [0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
];

const MAP_2 = [
  [2, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0],
  [0, 0, 1, 1, 1, 1, 0, 0, 1, 1, 1, 0],
  [0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 1, 0],
  [0, 0, 1, 1, 1, 1, 1, 1, 1, 0, 1, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 0],
];

const MAP_3 = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0],
  [0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0],
  [0, 1, 0, 1, 1, 1, 1, 0, 0, 1, 0, 0],
  [0, 1, 0, 3, 0, 0, 1, 0, 0, 1, 0, 0],
  [0, 1, 0, 0, 0, 0, 1, 1, 1, 1, 0, 0],
  [2, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
];

export const MAP_LAYOUTS = [MAP_1, MAP_2, MAP_3];

/** The width of the map grid. */
// Assuming all maps have same dimensions
export const MAP_WIDTH = MAP_LAYOUTS[0][0].length;
/** The height of the map grid. */
export const MAP_HEIGHT = MAP_LAYOUTS[0].length;
/** The size of each tile in world units. */
export const TILE_SIZE = 2; // World units per tile

/**
 * Helper to convert raw map to TileType grid.
 */
export const getMapGrid = (mapLayout: number[][]): TileType[][] =>
  mapLayout.map((row) => row.map((cell) => cell as TileType));

/**
 * INITIAL MAP DATA (For default initialization)
 */
export const INITIAL_MAP_LAYOUT = MAP_LAYOUTS[0];
export const INITIAL_MAP_GRID = getMapGrid(INITIAL_MAP_LAYOUT);
