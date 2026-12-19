import { describe, expect, it } from 'vitest';

import { ENEMY_TYPES } from '../../../game/config/enemyConfigs';
import { rerouteEnemiesOnTileBlocked, stepEnemies } from '../../../game/engine/enemy';
import { selectEnemyWorldPosition } from '../../../game/engine/selectors';
import { createInitialEngineState } from '../../../game/engine/state';
import { stepEngine } from '../../../game/engine/step';
import type { EngineEnemy, EngineTickContext, EngineVector2 } from '../../../game/engine/types';
import { stepWave } from '../../../game/engine/wave';
import {
  buildWalkableRoutes,
  canBlockTileWithoutBlockingRoutes,
  findDisconnectedSpawns,
  generatePath,
  generatePaths,
} from '../../../game/maps/pathfinding';
import { createInitialRenderState, syncRenderState } from '../../../game/renderStateUtils';
import { TileType } from '../../../types';
import type { EnemyConfig, EnemyTypeName } from '../../../types';
import { gridKey } from '../../../utils/gridKey';

const makeContext = (deltaMs = 1000, nowMs = 1000): EngineTickContext => ({
  deltaMs,
  nowMs,
  rng: () => 0,
});

const makeEnemyTypeMap = (): Map<EnemyTypeName, EnemyConfig> => {
  const map = new Map<EnemyTypeName, EnemyConfig>();
  for (const cfg of Object.values(ENEMY_TYPES)) {
    map.set(cfg.name, {
      speed: cfg.speed,
      hp: cfg.hpBase,
      shield: cfg.shield,
      reward: cfg.reward,
      color: cfg.color,
      scale: cfg.scale,
      abilities: cfg.abilities,
    });
  }
  return map;
};

const makeEnemy = (overrides: Partial<EngineEnemy> = {}): EngineEnemy => ({
  id: 'enemy-1',
  type: 'Drone',
  routeIndex: 0,
  pathIndex: 0,
  progress: 0,
  hp: 100,
  maxHp: 100,
  shield: 0,
  maxShield: 0,
  speed: 2,
  reward: 10,
  ...overrides,
});

describe('multi-route pathfinding', () => {
  it('discovers deterministic shortest routes from multiple spawns to nearest base', () => {
    const layout = [
      [2, 1, 1, 1, 1, 3],
      [0, 0, 0, 0, 0, 1],
      [2, 1, 1, 1, 1, 1],
    ];

    const routes = generatePaths(layout);
    expect(routes).toHaveLength(2);
    expect(routes[0].id).toBe('route-0');
    expect(routes[0].spawn).toEqual([0, 0]);
    expect(routes[0].base).toEqual([5, 0]);
    expect(routes[0].waypoints).toEqual([
      [0, 0],
      [1, 0],
      [2, 0],
      [3, 0],
      [4, 0],
      [5, 0],
    ]);

    expect(routes[1].id).toBe('route-1');
    expect(routes[1].spawn).toEqual([0, 2]);
    expect(routes[1].base).toEqual([5, 0]);
    expect(routes[1].waypoints).toEqual([
      [0, 2],
      [1, 2],
      [2, 2],
      [3, 2],
      [4, 2],
      [5, 2],
      [5, 1],
      [5, 0],
    ]);

    expect(generatePath(layout)).toEqual(routes[0].waypoints);
    expect(findDisconnectedSpawns(layout)).toEqual([]);
  });

  it('prevents blocking a tile that disconnects a spawn or strands an active enemy', () => {
    const layout = [
      [0, 0, 0, 0, 0],
      [2, 0, 0, 0, 3],
      [0, 0, 0, 0, 0],
    ];

    const blocked = new Set<string>([gridKey(2, 0), gridKey(2, 2)]);
    expect(
      canBlockTileWithoutBlockingRoutes(layout, blocked, [2, 1], { allowBuildableTiles: true }),
    ).toBe(false);

    const partialBlocked = new Set<string>([gridKey(2, 0)]);
    expect(
      canBlockTileWithoutBlockingRoutes(layout, partialBlocked, [2, 1], {
        allowBuildableTiles: true,
      }),
    ).toBe(true);

    expect(
      canBlockTileWithoutBlockingRoutes(layout, new Set(), [0, 1], { allowBuildableTiles: true }),
    ).toBe(false);
    expect(
      canBlockTileWithoutBlockingRoutes(layout, new Set(), [4, 1], { allowBuildableTiles: true }),
    ).toBe(false);

    const detoured = buildWalkableRoutes(layout, {
      blockedTiles: new Set([gridKey(2, 1)]),
      allowBuildableTiles: true,
    });
    expect(detoured).toHaveLength(1);
    expect(detoured[0].waypoints.some(([x, z]) => x === 2 && z === 1)).toBe(false);

    // Spawn (0, 1) can still reach Base (4, 1) along the bottom row,
    // but blocking (0, 0) seals an active enemy standing at (1, 0).
    const pocketBlocked = new Set<string>([gridKey(2, 0), gridKey(1, 1)]);
    expect(
      canBlockTileWithoutBlockingRoutes(layout, pocketBlocked, [0, 0], {
        allowBuildableTiles: true,
      }),
    ).toBe(true);
    expect(
      canBlockTileWithoutBlockingRoutes(layout, pocketBlocked, [0, 0], {
        allowBuildableTiles: true,
        activeEnemyTiles: [[1, 0]],
      }),
    ).toBe(false);
  });

  it('reports disconnected spawns when paths are broken', () => {
    const layout = [
      [TileType.Spawn, TileType.Path, TileType.Base],
      [TileType.Grass, TileType.Grass, TileType.Grass],
      [TileType.Spawn, TileType.Path, TileType.Grass],
    ];
    expect(findDisconnectedSpawns(layout)).toEqual([[0, 2]]);
  });
});

describe('multi-route engine simulation and maze rerouting', () => {
  it('splits wave spawns deterministically across multiple routes in stepWave', () => {
    const routeA: readonly EngineVector2[] = [
      [0, 0],
      [1, 0],
      [2, 0],
    ];
    const routeB: readonly EngineVector2[] = [
      [0, 2],
      [1, 2],
      [2, 2],
    ];
    const routes = [routeA, routeB];

    const initialState = createInitialEngineState();
    initialState.wave = {
      wave: 1,
      phase: 'spawning',
      enemiesRemainingToSpawn: 4,
      enemiesAlive: 0,
      timerMs: 0,
      spawnIntervalMs: 100,
      spawnCursor: 0,
      spawnQueue: [
        { enemyType: 'Drone', delayMs: 0, isBoss: false },
        { enemyType: 'Drone', delayMs: 0, isBoss: false },
        { enemyType: 'Drone', delayMs: 0, isBoss: false },
        { enemyType: 'Drone', delayMs: 0, isBoss: false },
      ],
    };

    const result = stepWave(initialState, routeA, makeContext(500, 500), { routes });
    expect(result.patch.enemies).toHaveLength(4);
    expect(result.patch.enemies?.map((e) => e.routeIndex)).toEqual([0, 1, 0, 1]);
  });

  it('advances enemies along independent routes in stepEnemies, stepEngine, and syncRenderState', () => {
    const routeA: readonly EngineVector2[] = [
      [0, 0],
      [2, 0],
      [4, 0],
    ];
    const routeB: readonly EngineVector2[] = [
      [0, 4],
      [2, 4],
      [4, 4],
    ];
    const routes = [routeA, routeB];
    const tileSize = 2;

    const state = {
      ...createInitialEngineState(),
      enemies: [
        makeEnemy({ id: 'e-a', routeIndex: 0, speed: 2 }),
        makeEnemy({ id: 'e-b', routeIndex: 1, speed: 2 }),
      ],
    };

    const stepped = stepEnemies(state, routeA, makeContext(1000, 1000), { tileSize, routes });
    const [enemyA, enemyB] = stepped.patch.enemies ?? [];
    expect(enemyA).toBeDefined();
    expect(enemyB).toBeDefined();
    expect(selectEnemyWorldPosition(enemyA, routeA, tileSize, routes)).toEqual([2, 1, 0]);
    expect(selectEnemyWorldPosition(enemyB, routeA, tileSize, routes)).toEqual([2, 1, 8]);

    const engineRes = stepEngine(
      { ...state, enemies: [enemyA, enemyB] },
      routeA,
      makeContext(500, 1500),
      { tileSize, routes },
    );
    const [afterA, afterB] = engineRes.state.enemies;
    expect(selectEnemyWorldPosition(afterA, routeA, tileSize, routes)).toEqual([3, 1, 0]);
    expect(selectEnemyWorldPosition(afterB, routeA, tileSize, routes)).toEqual([3, 1, 8]);

    const renderState = createInitialRenderState();
    syncRenderState(engineRes.state, renderState, {
      enemyTypeMap: makeEnemyTypeMap(),
      pathWaypoints: routeA,
      tileSize,
      routes,
    });
    expect(renderState.enemiesById.get('e-a')?.position).toEqual([3, 1, 0]);
    expect(renderState.enemiesById.get('e-b')?.position).toEqual([3, 1, 8]);
  });

  it('reroutes active enemies when blocking a tile in maze mode and rejects complete blocks', () => {
    const layout = [
      [0, 0, 0, 0, 0],
      [2, 0, 0, 0, 3],
      [0, 0, 0, 0, 0],
    ];
    const initialRoutes = buildWalkableRoutes(layout, { allowBuildableTiles: true });
    const enemy = makeEnemy({ id: 'maze-e1', routeIndex: 0, pathIndex: 1, progress: 0.25 });

    const rerouted = rerouteEnemiesOnTileBlocked({
      enemies: [enemy],
      mapLayout: layout,
      blockedTiles: new Set(),
      candidateTile: [2, 1],
      currentRoutes: initialRoutes.map((r) => r.waypoints),
      allowBuildableTiles: true,
    });
    expect(rerouted.ok).toBe(true);
    expect(rerouted.routes[0].waypoints.some(([x, z]) => x === 2 && z === 1)).toBe(false);
    const activeRoute = rerouted.routes[rerouted.enemies[0].routeIndex ?? 0];
    expect(activeRoute.waypoints[rerouted.enemies[0].pathIndex]).toEqual([1, 1]);

    const rejected = rerouteEnemiesOnTileBlocked({
      enemies: [enemy],
      mapLayout: layout,
      blockedTiles: new Set([gridKey(2, 0), gridKey(2, 2)]),
      candidateTile: [2, 1],
      currentRoutes: initialRoutes.map((r) => r.waypoints),
      allowBuildableTiles: true,
    });
    expect(rejected.ok).toBe(false);
    expect(rejected.error).toContain('disconnect');
  });
});
