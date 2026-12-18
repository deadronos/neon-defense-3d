// @vitest-environment node

import { afterEach, describe, expect, it, vi } from 'vitest';

import { MAP_HEIGHT, MAP_WIDTH } from '../../../game/maps/mapLayouts';
import { validateTileModifiers } from '../../../game/maps/modifiers';
import { buildWalkableRoutes, generatePath } from '../../../game/maps/pathfinding';
import { MAP_THEMES } from '../../../game/render/mapThemes';
import {
  MAP_TOPOLOGIES,
  checkMapInvariants,
  generateProceduralMap,
  generateProceduralMapDefinition,
} from '../../../game/wfc/generateMap';
import type { GenerateMapMessage, MapGeneratedMessage } from '../../../game/wfc/wfc.worker';
import { WFCClient, buildMapCacheKey } from '../../../game/wfc/WFCClient';
import { TileModifierType, TileType } from '../../../types';

it('generates deterministic maps with a long BFS path and no 2×2 walkable blocks', () => {
  for (let index = 0; index < 100; index++) {
    const seed = String(index);
    const map = generateProceduralMap(seed, MAP_WIDTH, MAP_HEIGHT);
    expect(map).toEqual(generateProceduralMap(seed, MAP_WIDTH, MAP_HEIGHT));
    expect(generatePath(map).length).toBeGreaterThanOrEqual(18);
    for (let y = 0; y < MAP_HEIGHT - 1; y++) {
      for (let x = 0; x < MAP_WIDTH - 1; x++) {
        expect([map[y][x], map[y][x + 1], map[y + 1][x], map[y + 1][x + 1]]).toContain(0);
      }
    }
  }
});

describe('enriched procedural map generator (#181)', () => {
  const dimensions: readonly (readonly [number, number])[] = [
    [10, 6],
    [12, 8],
    [16, 10],
  ];

  it('satisfies checkMapInvariants across 25 seeds, 3 dimensions, and all topologies', () => {
    for (const [width, height] of dimensions) {
      for (const topology of MAP_TOPOLOGIES) {
        for (let seedIndex = 0; seedIndex < 25; seedIndex += 1) {
          const seed = `prop-${topology}-${width}x${height}-${seedIndex}`;
          const map = generateProceduralMap({ seed, width, height, topology });
          const result = checkMapInvariants(map);
          expect(result.valid, `Invariant failed for ${seed}: ${result.errors.join('; ')}`).toBe(
            true,
          );
          expect(map).toEqual(generateProceduralMap({ seed, width, height, topology }));
        }
      }
    }
  });

  it('produces multiple distinct topologies automatically across seeds', () => {
    const seen = new Set<string>();
    for (let seedIndex = 0; seedIndex < 40; seedIndex += 1) {
      const def = generateProceduralMapDefinition({
        seed: `auto-topo-${seedIndex}`,
        width: MAP_WIDTH,
        height: MAP_HEIGHT,
      });
      const topology = def.id.split('-').pop() ?? '';
      seen.add(topology);
      const invariants = checkMapInvariants(def.layout);
      expect(invariants.valid, invariants.errors.join('; ')).toBe(true);
    }
    expect(seen.size).toBe(MAP_TOPOLOGIES.length);
  });

  it('builds distinct multi_spawn, split_merge, and mirrored layouts', () => {
    const multi = generateProceduralMap({
      seed: 'multi-test-1',
      width: 12,
      height: 8,
      topology: 'multi_spawn',
    });
    expect(buildWalkableRoutes(multi).length).toBe(2);

    const split = generateProceduralMap({
      seed: 'split-test-1',
      width: 12,
      height: 8,
      topology: 'split_merge',
    });
    const splitInvariants = checkMapInvariants(split);
    expect(splitInvariants.spawnCount).toBe(1);
    expect(splitInvariants.baseCount).toBe(1);
    expect(splitInvariants.valid).toBe(true);

    const mirrored = generateProceduralMap({
      seed: 'mirrored-test-1',
      width: 12,
      height: 8,
      topology: 'mirrored',
    });
    expect(buildWalkableRoutes(mirrored).length).toBe(2);
    // Verify spawn rows are symmetric across height - 1 - y
    const spawnRows: number[] = [];
    for (let y = 0; y < mirrored.length; y += 1) {
      if (mirrored[y][0] === TileType.Spawn) spawnRows.push(y);
    }
    expect(spawnRows).toHaveLength(2);
    expect(spawnRows[0] + spawnRows[1]).toBe(mirrored.length - 1);
  });

  it('generates MapDefinition with deterministic valid theme and tile modifiers', () => {
    const validThemeIds = new Set(MAP_THEMES.map((theme) => theme.id));
    const defA = generateProceduralMapDefinition({
      seed: 'def-seed-42',
      width: 12,
      height: 8,
      includeModifiers: true,
    });
    const defB = generateProceduralMapDefinition({
      seed: 'def-seed-42',
      width: 12,
      height: 8,
      includeModifiers: true,
    });

    expect(defA).toEqual(defB);
    expect(defA.themeId).toBeDefined();
    expect(validThemeIds.has(defA.themeId ?? '')).toBe(true);
    expect(defA.modifiers?.length ?? 0).toBeGreaterThan(0);

    const modifierTypes = new Set((defA.modifiers ?? []).map((entry) => entry.type));
    expect(modifierTypes.has(TileModifierType.Hazard)).toBe(true);
    expect(
      modifierTypes.has(TileModifierType.Energized) ||
        modifierTypes.has(TileModifierType.HighGround),
    ).toBe(true);

    const validation = validateTileModifiers(defA.modifiers, defA.layout);
    expect(validation.ok, validation.errors.join('; ')).toBe(true);
  });

  it('rejects invalid layouts in checkMapInvariants', () => {
    const noSpawn = [
      [TileType.Grass, TileType.Path, TileType.Base],
      [TileType.Grass, TileType.Grass, TileType.Grass],
    ];
    expect(checkMapInvariants(noSpawn).valid).toBe(false);

    const twoBases = [
      [TileType.Spawn, TileType.Path, TileType.Base],
      [TileType.Grass, TileType.Path, TileType.Base],
    ];
    expect(checkMapInvariants(twoBases).valid).toBe(false);

    const clump = [
      [TileType.Spawn, TileType.Path, TileType.Path, TileType.Grass, TileType.Grass],
      [TileType.Grass, TileType.Path, TileType.Path, TileType.Path, TileType.Base],
      [TileType.Grass, TileType.Grass, TileType.Grass, TileType.Grass, TileType.Grass],
      [TileType.Grass, TileType.Grass, TileType.Grass, TileType.Grass, TileType.Grass],
    ];
    const clumpResult = checkMapInvariants(clump, { minPathLength: 4, minGrassRatio: 0.2 });
    expect(clumpResult.hasClump).toBe(true);
    expect(clumpResult.valid).toBe(false);

    const disconnected = [
      [TileType.Spawn, TileType.Grass, TileType.Grass, TileType.Base],
      [TileType.Grass, TileType.Grass, TileType.Grass, TileType.Grass],
    ];
    expect(checkMapInvariants(disconnected, { minPathLength: 2, minGrassRatio: 0 }).valid).toBe(
      false,
    );
  });
});

class MockWorker {
  static instances: MockWorker[] = [];
  onmessage?: (event: { data: MapGeneratedMessage }) => void;
  onerror?: () => void;
  postMessage = vi.fn<(request: GenerateMapMessage) => void>();
  terminate = vi.fn();
  constructor() {
    MockWorker.instances.push(this);
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
  MockWorker.instances = [];
});

it('lazily starts a worker and routes concurrent same-seed replies by request ID', async () => {
  vi.stubGlobal('Worker', MockWorker);
  const client = new WFCClient();
  expect(MockWorker.instances).toHaveLength(0);
  const first = client.generateMap('same', 12, 8);
  const second = client.generateMap('same', 12, 8);
  const [worker] = MockWorker.instances;

  for (const [index, [request]] of worker.postMessage.mock.calls.entries()) {
    worker.onmessage?.({
      data: { type: 'MAP_GENERATED', requestId: request.requestId, success: true, map: [[index]] },
    });
  }
  await expect(Promise.all([first, second])).resolves.toEqual([[[0]], [[1]]]);
});

it('caches completed maps by deterministic key and forwards options to the worker', async () => {
  vi.stubGlobal('Worker', MockWorker);
  const client = new WFCClient();
  const options = { topology: 'split_merge' as const, includeModifiers: true };
  expect(buildMapCacheKey('abc', 12, 8, options)).toBe('abc:12:8:split_merge:1');

  const firstPromise = client.generateMap('abc', 12, 8, options);
  const [worker] = MockWorker.instances;
  expect(worker.postMessage).toHaveBeenCalledTimes(1);
  expect(worker.postMessage.mock.calls[0][0].options).toEqual(options);

  worker.onmessage?.({
    data: {
      type: 'MAP_GENERATED',
      requestId: worker.postMessage.mock.calls[0][0].requestId,
      success: true,
      map: [[2, 1, 3]],
    },
  });

  await expect(firstPromise).resolves.toEqual([[2, 1, 3]]);
  expect(client.getCacheSize()).toBe(1);

  const cached = await client.generateMap('abc', 12, 8, options);
  expect(cached).toEqual([[2, 1, 3]]);
  expect(worker.postMessage).toHaveBeenCalledTimes(1);

  // Different options produce a different cache key and miss cache
  const differentPromise = client.generateMap('abc', 12, 8, {
    topology: 'mirrored',
    includeModifiers: false,
  });
  expect(worker.postMessage).toHaveBeenCalledTimes(2);
  client.clearCache();
  expect(client.getCacheSize()).toBe(0);
  client.terminate();
  await expect(differentPromise).resolves.toEqual([]);
});

it('settles outstanding requests on worker error and creates a replacement on demand', async () => {
  vi.stubGlobal('Worker', MockWorker);
  const client = new WFCClient();
  const first = client.generateMap('one', 12, 8);
  const second = client.generateMap('two', 12, 8);
  const [worker] = MockWorker.instances;
  worker.onerror?.();
  await expect(Promise.all([first, second])).resolves.toEqual([[], []]);
  expect(worker.terminate).toHaveBeenCalledOnce();

  const next = client.generateMap('next', 12, 8);
  expect(MockWorker.instances).toHaveLength(2);
  client.terminate();
  await expect(next).resolves.toEqual([]);
});
