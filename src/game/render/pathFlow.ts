import { gridKey } from '../../utils/gridKey';
import { generatePath } from '../maps/pathfinding';

/**
 * Maps each tile on the authoritative spawn-to-base route to a normalized
 * progress value in [0, 1] (spawn = 0, base = 1, strictly increasing along the
 * BFS path). Returns an empty map when no route exists.
 */
export const computePathProgressByTile = (
  mapGrid: readonly (readonly number[])[],
): Map<string, number> => {
  const progressByTile = new Map<string, number>();
  const path = generatePath(mapGrid);
  if (path.length === 0) return progressByTile;

  const span = Math.max(1, path.length - 1);
  for (let index = 0; index < path.length; index += 1) {
    const [x, z] = path[index];
    progressByTile.set(gridKey(x, z), index / span);
  }
  return progressByTile;
};
