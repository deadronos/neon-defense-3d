import type { UpgradeLevels } from '../../types';
import type { TileModifierEntry } from '../maps/mapDefinition';
import type { MetaUpgradeLevels } from '../metaProgression';

import { stepEnemies } from './enemy';
import { mergeEvents } from './events';
import { stepProjectiles } from './projectile';
import type { SpatialGrid } from './spatial';
import { applyEnginePatch, mergePatch } from './state';
import { stepTowers } from './tower';
import type {
  EngineEvents,
  EngineImpactAccumulator,
  EnginePatch,
  EngineState,
  EngineTickContext,
  EngineTickResult,
  EngineVector2,
  EngineEnemy,
  EngineProjectile,
  EngineMutableVector3,
  EngineVector3,
} from './types';
import { stepWave } from './wave';

export interface EngineCache {
  // Reusable structures for projectiles
  projectileHits: Map<string, number>;
  projectileFreeze: Map<string, number>;
  projectileImpactAccumulators?: Map<string, EngineImpactAccumulator>;
  projectileImpactPool?: EngineImpactAccumulator[];
  activeProjectiles: EngineProjectile[];
  enemiesById: Map<string, EngineEnemy>;
  enemyPositions: Map<string, EngineMutableVector3>;
  enemyPositionPool: EngineMutableVector3[];
  enemyPositionsSource?: EngineEnemy[];

  // Reusable structures for enemies
  nextEnemies: EngineEnemy[];

  // Cached path info
  pathSegmentLengths: number[];
  pathWaypointsRef?: readonly EngineVector2[];
  pathTileSize?: number;

  // Reusable spatial grid + scratch vectors
  spatialGrid?: SpatialGrid;
  scratchEnemyPos: EngineMutableVector3;
  projectileTargetPositions?: Map<string, EngineVector3>;
  /** Reusable Vector3 tuples for the per-tower target position. */
  targetPositionPool: EngineMutableVector3[];
}

export interface StepEngineOptions {
  greedMultiplier?: number;
  enemySpeedMultiplier?: number;
  enemyHpMultiplier?: number;
  bountyMultiplier?: number;
  currentMoney?: number;
  prepTimeMs?: number;
  roguePhase?: number;
  runSeed?: string;
  tileSize?: number;
  mapWidth?: number;
  mapHeight?: number;
  upgrades?: UpgradeLevels;
  metaUpgrades?: MetaUpgradeLevels;
  routes?: readonly (readonly EngineVector2[])[];
  tileModifiers?: readonly TileModifierEntry[];
}

export const stepEngine = (
  state: EngineState,
  pathWaypoints: readonly EngineVector2[],
  context: EngineTickContext,
  options: StepEngineOptions = {},
  cache?: EngineCache,
): EngineTickResult & { state: EngineState } => {
  if (options.upgrades) {
    context.upgrades = options.upgrades;
  }
  if (options.metaUpgrades) {
    context.metaUpgrades = options.metaUpgrades;
  }
  const tileSize = options.tileSize;
  const routes = options.routes;
  const waveResult = stepWave(state, pathWaypoints, context, {
    prepTimeMs: options.prepTimeMs,
    roguePhase: options.roguePhase,
    runSeed: options.runSeed,
    currentMoney: options.currentMoney,
    greedMultiplier: options.greedMultiplier,
    enemySpeedMultiplier: options.enemySpeedMultiplier,
    enemyHpMultiplier: options.enemyHpMultiplier,
    bountyMultiplier: options.bountyMultiplier,
    routes,
  });
  let workingState = applyEnginePatch(state, waveResult.patch);
  let patch: EnginePatch = mergePatch({}, waveResult.patch);

  const tileModifiers = options.tileModifiers;
  const enemyResult = stepEnemies(
    workingState,
    pathWaypoints,
    context,
    { tileSize, routes, tileModifiers },
    cache,
  );
  workingState = applyEnginePatch(workingState, enemyResult.patch);
  patch = mergePatch(patch, enemyResult.patch);

  const towerResult = stepTowers(
    workingState,
    pathWaypoints,
    context,
    {
      tileSize,
      mapWidth: options.mapWidth,
      mapHeight: options.mapHeight,
      routes,
      tileModifiers,
    },
    cache,
  );
  workingState = applyEnginePatch(workingState, towerResult.patch);
  patch = mergePatch(patch, towerResult.patch);

  const projectileResult = stepProjectiles(
    workingState,
    pathWaypoints,
    context,
    {
      tileSize,
      greedMultiplier: options.greedMultiplier,
      mapWidth: options.mapWidth,
      mapHeight: options.mapHeight,
      routes,
    },
    cache,
  );
  workingState = applyEnginePatch(workingState, projectileResult.patch);
  patch = mergePatch(patch, projectileResult.patch);

  const events: EngineEvents = {
    immediate: mergeEvents(
      waveResult.events.immediate,
      enemyResult.events.immediate,
      towerResult.events.immediate,
      projectileResult.events.immediate,
    ),
    deferred: mergeEvents(
      waveResult.events.deferred,
      enemyResult.events.deferred,
      towerResult.events.deferred,
      projectileResult.events.deferred,
    ),
  };

  let leakedThisTick = 0;
  for (const event of enemyResult.events.immediate) {
    if (event.type === 'LivesLost') {
      leakedThisTick += event.breaches ? event.breaches.length : Math.max(1, event.amount);
    }
  }

  if (workingState.wave !== null) {
    const nextWave = {
      ...workingState.wave,
      enemiesAlive: workingState.enemies.length,
      ...(leakedThisTick > 0 && {
        leaksThisWave: (workingState.wave.leaksThisWave ?? 0) + leakedThisTick,
      }),
    };
    workingState = applyEnginePatch(workingState, { wave: nextWave });
    patch = mergePatch(patch, { wave: nextWave });
  }

  return { patch, events, state: workingState };
};

// Explicit re-exports to aid test readability without widening public API surface elsewhere.
export type { EngineTickContext, EngineVector2 };
