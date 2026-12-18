// @vitest-environment node

import { describe, expect, it } from 'vitest';

import { createEmptyMapLayout } from '../../../game/maps/customMap';
import { MAP_HEIGHT, MAP_LAYOUTS, MAP_WIDTH, getMapGrid } from '../../../game/maps/mapLayouts';
import { generatePath } from '../../../game/maps/pathfinding';
import { computePathProgressByTile } from '../../../game/render/pathFlow';
import { generateProceduralMap } from '../../../game/wfc/generateMap';
import { TileType } from '../../../types';
import { gridKey } from '../../../utils/gridKey';

const expectMonotonicRoute = (map: readonly (readonly number[])[]) => {
  const path = generatePath(map);
  const progress = computePathProgressByTile(map);

  expect(path.length).toBeGreaterThan(1);
  expect(progress.size).toBe(path.length);

  const start = path[0];
  const end = path[path.length - 1];
  expect(progress.get(gridKey(start[0], start[1]))).toBe(0);
  expect(progress.get(gridKey(end[0], end[1]))).toBe(1);

  let previous = -Infinity;
  for (const [x, z] of path) {
    const value = progress.get(gridKey(x, z));
    if (value === undefined) {
      throw new Error(`Missing progress for route tile (${x}, ${z})`);
    }
    expect(value).toBeGreaterThan(previous);
    expect(value).toBeGreaterThanOrEqual(0);
    expect(value).toBeLessThanOrEqual(1);
    previous = value;
  }

  return progress;
};

const buildCustomLayout = (): number[][] => {
  const layout = createEmptyMapLayout();
  layout[2][1] = TileType.Spawn;
  layout[2][2] = TileType.Path;
  layout[2][3] = TileType.Path;
  layout[3][3] = TileType.Path;
  layout[4][3] = TileType.Base;
  // Unrelated branch tile should not be assigned route progress.
  layout[0][0] = TileType.Path;
  return layout;
};

describe('computePathProgressByTile', () => {
  it('is monotonic from spawn to base for every classic map', () => {
    for (const layout of MAP_LAYOUTS) {
      expectMonotonicRoute(layout);
    }
  });

  it('works with typed TileType grids and custom layouts', () => {
    const classicProgress = expectMonotonicRoute(getMapGrid(MAP_LAYOUTS[0]));
    const customProgress = expectMonotonicRoute(buildCustomLayout());

    expect(classicProgress.size).toBe(generatePath(MAP_LAYOUTS[0]).length);
    expect(customProgress.get(gridKey(1, 2))).toBe(0);
    expect(customProgress.get(gridKey(3, 4))).toBe(1);
    expect(customProgress.has(gridKey(0, 0))).toBe(false);
  });

  it('is monotonic for procedural WFC maps', () => {
    for (let seed = 0; seed < 25; seed += 1) {
      const map = generateProceduralMap(`flow-seed-${seed}`, MAP_WIDTH, MAP_HEIGHT);
      expectMonotonicRoute(map);
    }
  });

  it('returns an empty map for empty, disconnected, or missing-endpoint grids', () => {
    expect(computePathProgressByTile([]).size).toBe(0);
    expect(
      computePathProgressByTile([
        [TileType.Spawn, TileType.Grass],
        [TileType.Grass, TileType.Grass],
      ]).size,
    ).toBe(0);

    const disconnected = createEmptyMapLayout();
    disconnected[0][0] = TileType.Spawn;
    disconnected[MAP_HEIGHT - 1][MAP_WIDTH - 1] = TileType.Base;
    disconnected[0][1] = TileType.Path;
    expect(computePathProgressByTile(disconnected).size).toBe(0);
  });
});
