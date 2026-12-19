import { TileModifierType, TileType } from '../../types';
import { gridKey } from '../../utils/gridKey';
import { createMapDefinitionFromLayout } from '../maps/mapDefinition';
import type { MapDefinition, TileModifierEntry } from '../maps/mapDefinition';
import { buildWalkableRoutes } from '../maps/pathfinding';
import { MAP_THEMES } from '../render/mapThemes';

import { createRNG } from './rng';
import type { RNG } from './rng';

export const MAP_TOPOLOGIES = ['corridor', 'multi_spawn', 'split_merge', 'mirrored'] as const;
export type MapTopology = (typeof MAP_TOPOLOGIES)[number];

export interface GenerateMapOptions {
  seed: string;
  width: number;
  height: number;
  topology?: MapTopology;
  includeModifiers?: boolean;
  themeId?: string;
}

export interface MapInvariantsOptions {
  minSpawns?: number;
  maxSpawns?: number;
  minPathLength?: number;
  minGrassRatio?: number;
  allowClumps?: boolean;
}

export interface MapInvariantsResult {
  valid: boolean;
  errors: string[];
  spawnCount: number;
  baseCount: number;
  minRouteLength: number;
  maxRouteLength: number;
  grassRatio: number;
  hasClump: boolean;
}

interface Waypoint {
  x: number;
  y: number;
}

const createEmptyMap = (width: number, height: number): number[][] =>
  Array.from({ length: height }, () => Array<number>(width).fill(TileType.Grass));

const assertValidDimensions = (width: number, height: number): void => {
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width < 1 ||
    height < 1 ||
    width * height < 2
  ) {
    throw new RangeError('Map dimensions must fit distinct spawn and base tiles.');
  }
};

const defaultMinPathLength = (width: number, height: number): number =>
  Math.min(18, width + height - 1);

const randInt = (rng: RNG, minInclusive: number, maxInclusive: number): number => {
  if (maxInclusive <= minInclusive) return minInclusive;
  return minInclusive + Math.floor(rng.next() * (maxInclusive - minInclusive + 1));
};

const markPath = (map: number[][], x: number, y: number): void => {
  if (y < 0 || y >= map.length || x < 0 || x >= map[y].length) return;
  if (map[y][x] === TileType.Grass) {
    map[y][x] = TileType.Path;
  }
};

const carveManhattanPath = (
  map: number[][],
  from: Waypoint,
  to: Waypoint,
  goXFirst: boolean,
): void => {
  let currentX = from.x;
  let currentY = from.y;

  const moveX = () => {
    while (currentX !== to.x) {
      currentX += Math.sign(to.x - currentX);
      markPath(map, currentX, currentY);
    }
  };

  const moveY = () => {
    while (currentY !== to.y) {
      currentY += Math.sign(to.y - currentY);
      markPath(map, currentX, currentY);
    }
  };

  if (goXFirst) {
    moveX();
    moveY();
    return;
  }

  moveY();
  moveX();
};

const carvePolyline = (map: number[][], waypoints: readonly Waypoint[], rng: RNG): void => {
  for (let index = 0; index < waypoints.length - 1; index += 1) {
    carveManhattanPath(map, waypoints[index], waypoints[index + 1], rng.next() > 0.5);
  }
};

const carveZigZagBand = (
  map: number[][],
  startX: number,
  endX: number,
  yA: number,
  yB: number,
  stepX: number,
): void => {
  let x = startX;
  let currentY = yA;
  let targetY = yB;
  markPath(map, x, currentY);

  while (x < endX) {
    const nextX = Math.min(endX, x + stepX);
    while (x < nextX) {
      x += 1;
      markPath(map, x, currentY);
    }
    if (x >= endX) break;
    while (currentY !== targetY) {
      currentY += Math.sign(targetY - currentY);
      markPath(map, x, currentY);
    }
    targetY = targetY === yA ? yB : yA;
  }
};

const hasPathClump = (map: readonly (readonly number[])[]): boolean =>
  map.some((row, y) =>
    row.some(
      (tile, x) =>
        tile !== TileType.Grass &&
        x + 1 < row.length &&
        y + 1 < map.length &&
        row[x + 1] !== TileType.Grass &&
        map[y + 1][x] !== TileType.Grass &&
        map[y + 1][x + 1] !== TileType.Grass,
    ),
  );

/**
 * Validates structural and playability invariants on a generated or custom map layout.
 */
export const checkMapInvariants = (
  layout: readonly (readonly number[])[],
  options: MapInvariantsOptions = {},
): MapInvariantsResult => {
  const errors: string[] = [];
  const height = layout.length;
  const width = layout[0]?.length ?? 0;

  if (height === 0 || width === 0) {
    return {
      valid: false,
      errors: ['Map layout must be non-empty.'],
      spawnCount: 0,
      baseCount: 0,
      minRouteLength: 0,
      maxRouteLength: 0,
      grassRatio: 0,
      hasClump: false,
    };
  }

  let isRectangular = true;
  let spawnCount = 0;
  let baseCount = 0;
  let grassCount = 0;
  let totalTiles = 0;

  for (let y = 0; y < height; y += 1) {
    const row = layout[y];
    if (!row || row.length !== width) {
      isRectangular = false;
      continue;
    }
    for (let x = 0; x < width; x += 1) {
      totalTiles += 1;
      const tile = row[x];
      if (tile === TileType.Spawn) spawnCount += 1;
      else if (tile === TileType.Base) baseCount += 1;
      else if (tile === TileType.Grass) grassCount += 1;
    }
  }

  if (!isRectangular) errors.push('Map layout rows must all have the same width.');

  const minSpawns = options.minSpawns ?? 1;
  const maxSpawns = options.maxSpawns ?? 4;
  if (spawnCount < minSpawns || spawnCount > maxSpawns) {
    errors.push(`Expected ${minSpawns}..${maxSpawns} spawn tiles, found ${spawnCount}.`);
  }
  if (baseCount !== 1) {
    errors.push(`Expected exactly 1 base tile, found ${baseCount}.`);
  }

  const routes = buildWalkableRoutes(layout);
  if (spawnCount > 0 && baseCount === 1 && routes.length < spawnCount) {
    errors.push(
      `Only ${routes.length} of ${spawnCount} spawn tiles have a valid path to the base.`,
    );
  }

  const routeLengths = routes.map((route) => route.waypoints.length);
  const minRouteLength = routeLengths.length > 0 ? Math.min(...routeLengths) : 0;
  const maxRouteLength = routeLengths.length > 0 ? Math.max(...routeLengths) : 0;
  const requiredPathLength = options.minPathLength ?? defaultMinPathLength(width, height);
  if (routes.length > 0 && minRouteLength < requiredPathLength) {
    errors.push(`Shortest route length ${minRouteLength} is below minimum ${requiredPathLength}.`);
  }

  const hasClump = hasPathClump(layout);
  if (!options.allowClumps && hasClump) {
    errors.push('Map contains a 2x2 non-grass clump.');
  }

  const grassRatio = totalTiles > 0 ? grassCount / totalTiles : 0;
  const requiredGrassRatio = options.minGrassRatio ?? (totalTiles >= 20 ? 0.35 : 0);
  if (grassRatio < requiredGrassRatio) {
    errors.push(
      `Buildable grass ratio ${grassRatio.toFixed(2)} is below minimum ${requiredGrassRatio.toFixed(2)}.`,
    );
  }

  return {
    valid: errors.length === 0,
    errors,
    spawnCount,
    baseCount,
    minRouteLength,
    maxRouteLength,
    grassRatio,
    hasClump,
  };
};

const pickEdgeRow = (height: number, rng: RNG): number =>
  height > 2 ? Math.floor(rng.next() * (height - 2)) + 1 : 0;

const buildCorridorCandidate = (seed: string, width: number, height: number): number[][] => {
  const rng = createRNG(seed);
  const map = createEmptyMap(width, height);
  const startY = pickEdgeRow(height, rng);
  const endY = pickEdgeRow(height, rng);
  const numWaypoints = width >= 14 ? randInt(rng, 3, 5) : randInt(rng, 2, 4);
  const waypoints: Waypoint[] = [{ x: 0, y: startY }];

  let prevY = startY;
  for (let index = 0; index < numWaypoints; index += 1) {
    const x = Math.max(
      1,
      Math.min(width - 2, Math.floor((width / (numWaypoints + 1)) * (index + 1))),
    );
    const shouldSwingHigh = prevY > Math.floor(height / 2);
    const y =
      height > 4
        ? shouldSwingHigh
          ? randInt(rng, 0, Math.max(0, Math.floor(height / 2) - 1))
          : randInt(rng, Math.min(height - 1, Math.floor(height / 2) + 1), height - 1)
        : pickEdgeRow(height, rng);
    waypoints.push({ x, y });
    prevY = y;
  }

  waypoints.push({ x: width - 1, y: endY });
  map[startY][0] = TileType.Spawn;
  map[endY][width - 1] = TileType.Base;
  carvePolyline(map, waypoints, rng);
  map[startY][0] = TileType.Spawn;
  map[endY][width - 1] = TileType.Base;
  return map;
};

const buildCorridorFallback = (seed: string, width: number, height: number): number[][] => {
  const map = createEmptyMap(width, height);
  const start = { x: 0, y: 0 };
  const end = { x: width - 1, y: height - 1 };
  map[start.y][start.x] = TileType.Spawn;
  carveManhattanPath(map, start, end, createRNG(seed).next() > 0.5);
  map[end.y][end.x] = TileType.Base;
  return map;
};

const buildUpperLane = (
  map: number[][],
  startX: number,
  endX: number,
  minY: number,
  maxY: number,
  startY: number,
  endY: number,
  rng: RNG,
): void => {
  if (maxY - minY >= 1) {
    const step = randInt(rng, 2, 3);
    const altY = startY === minY ? maxY : minY;
    carveZigZagBand(map, startX, endX, startY, altY, step);
    carveManhattanPath(map, { x: endX, y: maxY }, { x: endX, y: endY }, false);
    for (let y = Math.min(minY, maxY); y <= Math.max(minY, maxY); y += 1) {
      if (map[y][endX] === TileType.Path) {
        carveManhattanPath(map, { x: endX, y }, { x: endX, y: endY }, false);
        break;
      }
    }
    return;
  }

  carveManhattanPath(map, { x: startX, y: startY }, { x: endX, y: endY }, true);
};

const buildMultiSpawnCandidate = (seed: string, width: number, height: number): number[][] => {
  if (width < 6 || height < 5) {
    return buildCorridorCandidate(seed, width, height);
  }
  const rng = createRNG(seed);
  const map = createEmptyMap(width, height);
  const baseY = Math.floor(height / 2);
  const mergeX = width - 2;
  const upperMaxY = baseY - 2;
  const lowerMinY = baseY + 2;

  const topSpawnY = upperMaxY >= 1 ? randInt(rng, 0, Math.min(1, upperMaxY)) : 0;
  const bottomSpawnY =
    lowerMinY <= height - 1
      ? randInt(rng, Math.max(lowerMinY, height - 2), height - 1)
      : height - 1;

  // Carve upper branch inside [0, upperMaxY] and drop vertically into mergeX
  const upperBandMax = Math.max(0, upperMaxY);
  if (upperBandMax >= 1) {
    const step = width <= 11 ? 2 : randInt(rng, 2, 3);
    const altY = topSpawnY === 0 ? upperBandMax : 0;
    carveZigZagBand(map, 0, mergeX, topSpawnY, altY, step);
    let lastUpperY = topSpawnY;
    for (let y = 0; y <= upperBandMax; y += 1) {
      if (map[y][mergeX] !== TileType.Grass) lastUpperY = y;
    }
    carveManhattanPath(map, { x: mergeX, y: lastUpperY }, { x: mergeX, y: baseY }, false);
  } else {
    carveManhattanPath(map, { x: 0, y: 0 }, { x: mergeX, y: baseY }, true);
  }

  // Carve lower branch inside [lowerMinY, height - 1] and climb vertically into mergeX
  const lowerBandMin = Math.min(height - 1, lowerMinY);
  if (height - 1 - lowerBandMin >= 1) {
    const step = width <= 11 ? 2 : randInt(rng, 2, 3);
    const altY = bottomSpawnY === height - 1 ? lowerBandMin : height - 1;
    carveZigZagBand(map, 0, mergeX, bottomSpawnY, altY, step);
    let firstLowerY = bottomSpawnY;
    for (let y = height - 1; y >= lowerBandMin; y -= 1) {
      if (map[y][mergeX] !== TileType.Grass) firstLowerY = y;
    }
    carveManhattanPath(map, { x: mergeX, y: firstLowerY }, { x: mergeX, y: baseY }, false);
  } else {
    carveManhattanPath(map, { x: 0, y: height - 1 }, { x: mergeX, y: baseY }, true);
  }

  map[baseY][width - 1] = TileType.Base;
  map[topSpawnY][0] = TileType.Spawn;
  map[bottomSpawnY][0] = TileType.Spawn;
  return map;
};

const buildMultiSpawnFallback = (width: number, height: number): number[][] => {
  if (width < 6 || height < 5) {
    return buildCorridorFallback('multi-fallback', width, height);
  }
  const map = createEmptyMap(width, height);
  const baseY = Math.floor(height / 2);
  const mergeX = width - 2;
  const upperBandMax = Math.max(0, baseY - 2);
  const lowerBandMin = Math.min(height - 1, baseY + 2);

  if (upperBandMax >= 1) {
    carveZigZagBand(map, 0, mergeX, 0, upperBandMax, 2);
  } else {
    carveManhattanPath(map, { x: 0, y: 0 }, { x: mergeX, y: 0 }, true);
  }
  carveManhattanPath(map, { x: mergeX, y: 0 }, { x: mergeX, y: baseY }, false);

  if (height - 1 - lowerBandMin >= 1) {
    carveZigZagBand(map, 0, mergeX, height - 1, lowerBandMin, 2);
  } else {
    carveManhattanPath(map, { x: 0, y: height - 1 }, { x: mergeX, y: height - 1 }, true);
  }
  carveManhattanPath(map, { x: mergeX, y: height - 1 }, { x: mergeX, y: baseY }, false);

  map[0][0] = TileType.Spawn;
  map[height - 1][0] = TileType.Spawn;
  map[baseY][width - 1] = TileType.Base;
  return map;
};

const buildSplitMergeCandidate = (seed: string, width: number, height: number): number[][] => {
  if (width < 6 || height < 5) {
    return buildCorridorCandidate(seed, width, height);
  }
  const rng = createRNG(seed);
  const map = createEmptyMap(width, height);
  const midY = Math.floor(height / 2);
  const splitX = randInt(rng, 1, Math.min(2, width - 5));
  const mergeX = randInt(rng, Math.max(splitX + 3, width - 3), width - 2);
  const upperY = randInt(rng, 0, Math.max(0, midY - 2));
  const lowerY = randInt(rng, Math.min(height - 1, midY + 2), height - 1);

  map[midY][0] = TileType.Spawn;
  carveManhattanPath(map, { x: 0, y: midY }, { x: splitX, y: midY }, true);

  // Upper lane
  carveManhattanPath(map, { x: splitX, y: midY }, { x: splitX, y: upperY }, false);
  carveManhattanPath(map, { x: splitX, y: upperY }, { x: mergeX, y: upperY }, true);
  carveManhattanPath(map, { x: mergeX, y: upperY }, { x: mergeX, y: midY }, false);

  // Lower lane
  carveManhattanPath(map, { x: splitX, y: midY }, { x: splitX, y: lowerY }, false);
  carveManhattanPath(map, { x: splitX, y: lowerY }, { x: mergeX, y: lowerY }, true);
  carveManhattanPath(map, { x: mergeX, y: lowerY }, { x: mergeX, y: midY }, false);

  carveManhattanPath(map, { x: mergeX, y: midY }, { x: width - 1, y: midY }, true);
  map[midY][0] = TileType.Spawn;
  map[midY][width - 1] = TileType.Base;
  return map;
};

const buildSplitMergeFallback = (width: number, height: number): number[][] => {
  if (width < 6 || height < 5) {
    return buildCorridorFallback('split-fallback', width, height);
  }
  const map = createEmptyMap(width, height);
  const midY = Math.floor(height / 2);
  const splitX = 1;
  const mergeX = width - 2;

  carveManhattanPath(map, { x: 0, y: midY }, { x: splitX, y: midY }, true);
  carveManhattanPath(map, { x: splitX, y: midY }, { x: splitX, y: 0 }, false);
  carveManhattanPath(map, { x: splitX, y: 0 }, { x: mergeX, y: 0 }, true);
  carveManhattanPath(map, { x: mergeX, y: 0 }, { x: mergeX, y: midY }, false);

  carveManhattanPath(map, { x: splitX, y: midY }, { x: splitX, y: height - 1 }, false);
  carveManhattanPath(map, { x: splitX, y: height - 1 }, { x: mergeX, y: height - 1 }, true);
  carveManhattanPath(map, { x: mergeX, y: height - 1 }, { x: mergeX, y: midY }, false);

  carveManhattanPath(map, { x: mergeX, y: midY }, { x: width - 1, y: midY }, true);
  map[midY][0] = TileType.Spawn;
  map[midY][width - 1] = TileType.Base;
  return map;
};

const buildMirroredCandidate = (seed: string, width: number, height: number): number[][] => {
  if (width < 6 || height < 5) {
    return buildCorridorCandidate(seed, width, height);
  }
  const rng = createRNG(seed);
  const map = createEmptyMap(width, height);
  const mergeX = width - 2;
  const baseY = Math.floor(height / 2);
  const upperLimitY = Math.max(0, baseY - 2);
  const spawnOffset = upperLimitY >= 1 ? randInt(rng, 0, Math.min(1, upperLimitY)) : 0;
  const topSpawnY = spawnOffset;
  const bottomSpawnY = height - 1 - spawnOffset;

  // Build upper lane deterministically and mirror vertically across height - 1 - y
  const upperOnly = createEmptyMap(width, height);
  buildUpperLane(upperOnly, 0, mergeX, 0, upperLimitY, topSpawnY, upperLimitY, rng);

  for (let y = 0; y <= upperLimitY; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (upperOnly[y][x] !== TileType.Grass) {
        map[y][x] = TileType.Path;
        const mirrorY = height - 1 - y;
        if (mirrorY > baseY + 1 || (mirrorY >= 0 && mirrorY < height)) {
          map[mirrorY][x] = TileType.Path;
        }
      }
    }
  }

  // Ensure both mirrored lanes connect cleanly into (mergeX, baseY)
  let topExitY = topSpawnY;
  for (let y = 0; y <= upperLimitY; y += 1) {
    if (map[y][mergeX] !== TileType.Grass) topExitY = y;
  }
  carveManhattanPath(map, { x: mergeX, y: topExitY }, { x: mergeX, y: baseY }, false);

  let bottomExitY = bottomSpawnY;
  for (let y = height - 1; y >= height - 1 - upperLimitY; y -= 1) {
    if (map[y][mergeX] !== TileType.Grass) bottomExitY = y;
  }
  carveManhattanPath(map, { x: mergeX, y: bottomExitY }, { x: mergeX, y: baseY }, false);

  map[topSpawnY][0] = TileType.Spawn;
  map[bottomSpawnY][0] = TileType.Spawn;
  map[baseY][width - 1] = TileType.Base;
  return map;
};

const buildMirroredFallback = (width: number, height: number): number[][] => {
  if (width < 6 || height < 5) {
    return buildCorridorFallback('mirrored-fallback', width, height);
  }
  return buildMultiSpawnFallback(width, height);
};

const generateCandidateForTopology = (
  topology: MapTopology,
  seed: string,
  width: number,
  height: number,
): number[][] => {
  switch (topology) {
    case 'multi_spawn':
      return buildMultiSpawnCandidate(seed, width, height);
    case 'split_merge':
      return buildSplitMergeCandidate(seed, width, height);
    case 'mirrored':
      return buildMirroredCandidate(seed, width, height);
    case 'corridor':
    default:
      return buildCorridorCandidate(seed, width, height);
  }
};

const generateFallbackForTopology = (
  topology: MapTopology,
  seed: string,
  width: number,
  height: number,
): number[][] => {
  switch (topology) {
    case 'multi_spawn':
      return buildMultiSpawnFallback(width, height);
    case 'split_merge':
      return buildSplitMergeFallback(width, height);
    case 'mirrored':
      return buildMirroredFallback(width, height);
    case 'corridor':
    default:
      return buildCorridorFallback(seed, width, height);
  }
};

const pickTopology = (seed: string, width: number, height: number): MapTopology => {
  if (width < 6 || height < 5) return 'corridor';
  const rng = createRNG(`topology:${seed}`);
  return MAP_TOPOLOGIES[Math.floor(rng.next() * MAP_TOPOLOGIES.length)];
};

const isAdjacentToPath = (
  layout: readonly (readonly number[])[],
  x: number,
  y: number,
): boolean => {
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const;
  for (const [dx, dy] of dirs) {
    const nx = x + dx;
    const ny = y + dy;
    const tile = layout[ny]?.[nx];
    if (tile === TileType.Path || tile === TileType.Spawn || tile === TileType.Base) {
      return true;
    }
  }
  return false;
};

const generateModifiersForLayout = (
  layout: readonly (readonly number[])[],
  seed: string,
): TileModifierEntry[] => {
  const rng = createRNG(`modifiers:${seed}`);
  const height = layout.length;
  const width = layout[0]?.length ?? 0;
  const grassCandidates: Array<[number, number]> = [];
  const pathCandidates: Array<[number, number]> = [];

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const tile = layout[y][x];
      if (tile === TileType.Grass && isAdjacentToPath(layout, x, y)) {
        grassCandidates.push([x, y]);
      } else if (tile === TileType.Path) {
        pathCandidates.push([x, y]);
      }
    }
  }

  const shuffle = <T>(items: T[]): void => {
    for (let i = items.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng.next() * (i + 1));
      const tmp = items[i];
      items[i] = items[j];
      items[j] = tmp;
    }
  };

  shuffle(grassCandidates);
  shuffle(pathCandidates);

  const used = new Set<string>();
  const modifiers: TileModifierEntry[] = [];
  const grassCount = Math.min(
    grassCandidates.length,
    Math.max(2, Math.floor((width * height) / 28)),
  );
  const hazardCount = Math.min(
    pathCandidates.length,
    Math.max(1, Math.floor(pathCandidates.length / 10)),
  );

  for (let i = 0; i < grassCount; i += 1) {
    const [x, z] = grassCandidates[i];
    const key = gridKey(x, z);
    if (used.has(key)) continue;
    used.add(key);
    const type = i % 2 === 0 ? TileModifierType.Energized : TileModifierType.HighGround;
    modifiers.push({ x, z, type });
  }

  for (let i = 0; i < hazardCount; i += 1) {
    const [x, z] = pathCandidates[i];
    const key = gridKey(x, z);
    if (used.has(key)) continue;
    used.add(key);
    modifiers.push({ x, z, type: TileModifierType.Hazard });
  }

  return modifiers;
};

const generateLayoutWithTopology = (
  seed: string,
  width: number,
  height: number,
  requestedTopology?: MapTopology,
): { layout: number[][]; topology: MapTopology } => {
  assertValidDimensions(width, height);
  const topology = requestedTopology ?? pickTopology(seed, width, height);
  const minPathLength = defaultMinPathLength(width, height);
  const invariantOptions: MapInvariantsOptions = {
    minSpawns: 1,
    maxSpawns: 2,
    minPathLength,
    minGrassRatio: width * height >= 20 ? 0.35 : 0,
  };

  for (let attempt = 0; attempt < 24; attempt += 1) {
    const candidate = generateCandidateForTopology(topology, `${seed}:${attempt}`, width, height);
    if (checkMapInvariants(candidate, invariantOptions).valid) {
      return { layout: candidate, topology };
    }
  }

  const fallback = generateFallbackForTopology(topology, seed, width, height);
  if (checkMapInvariants(fallback, invariantOptions).valid) {
    return { layout: fallback, topology };
  }

  return {
    layout: buildCorridorFallback(seed, width, height),
    topology: 'corridor',
  };
};

/**
 * Generates a deterministic procedural map layout.
 * Backward-compatible with `(seed, width, height)` or `GenerateMapOptions`.
 */
export function generateProceduralMap(seed: string, width: number, height: number): number[][];
export function generateProceduralMap(options: GenerateMapOptions): number[][];
export function generateProceduralMap(
  seedOrOptions: string | GenerateMapOptions,
  widthArg?: number,
  heightArg?: number,
): number[][] {
  if (typeof seedOrOptions === 'string') {
    return generateLayoutWithTopology(seedOrOptions, widthArg ?? 0, heightArg ?? 0).layout;
  }
  return generateLayoutWithTopology(
    seedOrOptions.seed,
    seedOrOptions.width,
    seedOrOptions.height,
    seedOrOptions.topology,
  ).layout;
}

/**
 * Generates a full {@link MapDefinition} with deterministic theme and optional tile modifiers.
 */
export const generateProceduralMapDefinition = (options: GenerateMapOptions): MapDefinition => {
  const { seed, width, height, topology: requestedTopology, includeModifiers, themeId } = options;
  const { layout, topology } = generateLayoutWithTopology(seed, width, height, requestedTopology);
  const themeRng = createRNG(`theme:${seed}`);
  const resolvedThemeId =
    themeId ?? MAP_THEMES[Math.floor(themeRng.next() * MAP_THEMES.length)]?.id;
  const modifiers = includeModifiers ? generateModifiersForLayout(layout, seed) : [];

  return createMapDefinitionFromLayout({
    id: `proc-${seed}-${width}x${height}-${topology}`,
    name: `Sector ${seed.toUpperCase()}`,
    layout,
    themeId: resolvedThemeId,
    modifiers,
    minPathLength: defaultMinPathLength(width, height),
  });
};
