import type { Vector2 } from '../../types';
import { gridKey } from '../../utils/gridKey';

/**
 * Generates a path from the spawn point to the base using Breadth-First Search (BFS).
 *
 * @param mapLayout The 2D array map definition.
 * @returns An array of Vector2 coordinates representing the path. Returns an empty array if no path is found.
 */
// eslint-disable-next-line complexity
export const generatePath = (mapLayout: readonly (readonly number[])[]): Vector2[] => {
  let start: Vector2 | null = null;
  let end: Vector2 | null = null;

  // Find start and end points
  for (let z = 0; z < mapLayout.length; z++) {
    for (let x = 0; x < mapLayout[z].length; x++) {
      if (mapLayout[z][x] === 2) start = [x, z];
      if (mapLayout[z][x] === 3) end = [x, z];
    }
  }

  if (!start || !end) return [];

  // Queue stores { position, path_so_far }
  const queue: { pos: Vector2; path: Vector2[] }[] = [{ pos: start, path: [start] }];
  const visited = new Set<string>();
  visited.add(gridKey(start[0], start[1]));

  while (queue.length > 0) {
    const { pos, path } = queue.shift()!;
    const [cx, cz] = pos;

    // Check if reached end
    if (cx === end[0] && cz === end[1]) {
      return path;
    }

    const neighbors = [
      [cx + 1, cz],
      [cx - 1, cz],
      [cx, cz + 1],
      [cx, cz - 1],
    ];

    for (const [nx, nz] of neighbors) {
      if (nz >= 0 && nz < mapLayout.length && nx >= 0 && nx < mapLayout[nz].length) {
        const type = mapLayout[nz][nx];
        const key = gridKey(nx, nz);

        // Walkable tiles: Path (1) or Base (3)
        if ((type === 1 || type === 3) && !visited.has(key)) {
          visited.add(key);
          queue.push({ pos: [nx, nz], path: [...path, [nx, nz]] });
        }
      }
    }
  }

  return []; // No path found
};
