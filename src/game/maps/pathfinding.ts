import type { Vector2 } from '../../types';
import { gridKey } from '../../utils/gridKey';
import type { EngineVector2 } from '../engine/types';

export interface MapRoute {
  id: string;
  spawn: [number, number];
  base: [number, number];
  waypoints: readonly EngineVector2[];
}

export interface BuildWalkableRoutesOptions {
  /** Tile keys (`gridKey(x, z)`) blocked by towers or obstacles. */
  blockedTiles?: ReadonlySet<string>;
  /** When true, grass/buildable tiles (0) are walkable for maze-building mode. */
  allowBuildableTiles?: boolean;
}

export interface CanBlockTileOptions {
  /** When true, grass/buildable tiles (0) are walkable for maze-building mode. */
  allowBuildableTiles?: boolean;
  /** Current grid positions of active enemies that must retain a route to a base. */
  activeEnemyTiles?: readonly EngineVector2[];
}

const NEIGHBOR_OFFSETS: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

const normalizeRouteOptions = (
  blockedTilesOrOptions?: ReadonlySet<string> | BuildWalkableRoutesOptions,
): { blockedTiles: ReadonlySet<string> | undefined; allowBuildableTiles: boolean } => {
  if (!blockedTilesOrOptions) {
    return { blockedTiles: undefined, allowBuildableTiles: false };
  }
  if (blockedTilesOrOptions instanceof Set) {
    return { blockedTiles: blockedTilesOrOptions, allowBuildableTiles: false };
  }
  const opts = blockedTilesOrOptions as BuildWalkableRoutesOptions;
  return {
    blockedTiles: opts.blockedTiles,
    allowBuildableTiles: opts.allowBuildableTiles === true,
  };
};

const collectSpecialTiles = (
  mapLayout: readonly (readonly number[])[],
): { spawns: [number, number][]; bases: [number, number][]; baseKeys: Set<string> } => {
  const spawns: [number, number][] = [];
  const bases: [number, number][] = [];
  const baseKeys = new Set<string>();

  for (let z = 0; z < mapLayout.length; z += 1) {
    const row = mapLayout[z];
    for (let x = 0; x < row.length; x += 1) {
      const tile = row[x];
      if (tile === 2) {
        spawns.push([x, z]);
      } else if (tile === 3) {
        bases.push([x, z]);
        baseKeys.add(gridKey(x, z));
      }
    }
  }

  return { spawns, bases, baseKeys };
};

const isTileWalkable = (tileType: number, allowBuildableTiles: boolean): boolean => {
  if (tileType === 1 || tileType === 3) return true;
  if (allowBuildableTiles && (tileType === 0 || tileType === 2)) return true;
  return false;
};

/**
 * Finds the shortest deterministic BFS path from `start` to the nearest reachable base tile.
 */
export const findShortestPathToBase = (
  mapLayout: readonly (readonly number[])[],
  start: EngineVector2,
  baseKeys: ReadonlySet<string>,
  blockedTiles?: ReadonlySet<string>,
  allowBuildableTiles = false,
): Vector2[] => {
  const [sx, sz] = start;
  if (sz < 0 || sz >= mapLayout.length || sx < 0 || sx >= mapLayout[sz].length) {
    return [];
  }
  const startKey = gridKey(sx, sz);
  if (blockedTiles?.has(startKey)) {
    return [];
  }

  const queue: { pos: Vector2; path: Vector2[] }[] = [{ pos: [sx, sz], path: [[sx, sz]] }];
  const visited = new Set<string>([startKey]);
  let head = 0;

  while (head < queue.length) {
    const current = queue[head];
    head += 1;
    const [cx, cz] = current.pos;

    if (baseKeys.has(gridKey(cx, cz))) {
      return current.path;
    }

    for (const [dx, dz] of NEIGHBOR_OFFSETS) {
      const nx = cx + dx;
      const nz = cz + dz;
      if (nz < 0 || nz >= mapLayout.length || nx < 0 || nx >= mapLayout[nz].length) {
        continue;
      }
      const key = gridKey(nx, nz);
      if (visited.has(key) || blockedTiles?.has(key)) {
        continue;
      }
      const tileType = mapLayout[nz][nx];
      if (!isTileWalkable(tileType, allowBuildableTiles)) {
        continue;
      }
      visited.add(key);
      queue.push({ pos: [nx, nz], path: [...current.path, [nx, nz]] });
    }
  }

  return [];
};

/**
 * Builds deterministic shortest BFS routes from every Spawn tile to the nearest reachable Base tile.
 */
export const buildWalkableRoutes = (
  mapLayout: readonly (readonly number[])[],
  blockedTilesOrOptions?: ReadonlySet<string> | BuildWalkableRoutesOptions,
): MapRoute[] => {
  const { blockedTiles, allowBuildableTiles } = normalizeRouteOptions(blockedTilesOrOptions);
  const { spawns, baseKeys } = collectSpecialTiles(mapLayout);

  if (spawns.length === 0 || baseKeys.size === 0) {
    return [];
  }

  const routes: MapRoute[] = [];
  for (let i = 0; i < spawns.length; i += 1) {
    const spawn = spawns[i];
    const path = findShortestPathToBase(
      mapLayout,
      spawn,
      baseKeys,
      blockedTiles,
      allowBuildableTiles,
    );
    if (path.length === 0) continue;
    const end = path[path.length - 1];
    routes.push({
      id: `route-${routes.length}`,
      spawn: [spawn[0], spawn[1]],
      base: [end[0], end[1]],
      waypoints: path,
    });
  }

  return routes;
};

/**
 * Alias for `buildWalkableRoutes` for discovering all spawn-to-base routes on a layout.
 */
export const generatePaths = (
  mapLayout: readonly (readonly number[])[],
  blockedTilesOrOptions?: ReadonlySet<string> | BuildWalkableRoutesOptions,
): MapRoute[] => buildWalkableRoutes(mapLayout, blockedTilesOrOptions);

/**
 * Generates a single path from the spawn point to the base using Breadth-First Search (BFS).
 * Preserved for backward compatibility with single-route callers.
 */
export const generatePath = (mapLayout: readonly (readonly number[])[]): Vector2[] => {
  const routes = buildWalkableRoutes(mapLayout);
  if (routes.length === 0) return [];
  return routes[0].waypoints.map(([x, z]) => [x, z]);
};

/**
 * Returns `false` if blocking `candidateTile` would disconnect any Spawn tile (or any
 * supplied active enemy tile) from all reachable Base tiles.
 */
export const canBlockTileWithoutBlockingRoutes = (
  mapLayout: readonly (readonly number[])[],
  blockedTiles: ReadonlySet<string>,
  candidateTile: EngineVector2,
  options: CanBlockTileOptions = {},
): boolean => {
  const [cx, cz] = candidateTile;
  if (cz < 0 || cz >= mapLayout.length || cx < 0 || cx >= mapLayout[cz].length) {
    return false;
  }

  const candidateType = mapLayout[cz][cx];
  if (candidateType === 2 || candidateType === 3) {
    return false;
  }

  const { spawns, baseKeys } = collectSpecialTiles(mapLayout);
  if (spawns.length === 0 || baseKeys.size === 0) {
    return false;
  }

  const nextBlocked = new Set<string>(blockedTiles);
  nextBlocked.add(gridKey(cx, cz));
  const allowBuildableTiles = options.allowBuildableTiles === true;

  for (const spawn of spawns) {
    if (
      findShortestPathToBase(mapLayout, spawn, baseKeys, nextBlocked, allowBuildableTiles)
        .length === 0
    ) {
      return false;
    }
  }

  if (options.activeEnemyTiles) {
    for (const enemyTile of options.activeEnemyTiles) {
      if (
        findShortestPathToBase(mapLayout, enemyTile, baseKeys, nextBlocked, allowBuildableTiles)
          .length === 0
      ) {
        return false;
      }
    }
  }

  return true;
};

/**
 * Returns any Spawn tiles that cannot reach a Base tile under the given layout/options.
 */
export const findDisconnectedSpawns = (
  mapLayout: readonly (readonly number[])[],
  blockedTilesOrOptions?: ReadonlySet<string> | BuildWalkableRoutesOptions,
): [number, number][] => {
  const { blockedTiles, allowBuildableTiles } = normalizeRouteOptions(blockedTilesOrOptions);
  const { spawns, baseKeys } = collectSpecialTiles(mapLayout);
  if (baseKeys.size === 0) {
    return spawns;
  }

  const disconnected: [number, number][] = [];
  for (const spawn of spawns) {
    if (
      findShortestPathToBase(mapLayout, spawn, baseKeys, blockedTiles, allowBuildableTiles)
        .length === 0
    ) {
      disconnected.push(spawn);
    }
  }
  return disconnected;
};
