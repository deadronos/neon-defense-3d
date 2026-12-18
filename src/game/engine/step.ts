import type { UpgradeLevels } from '../../types';
import type { MetaUpgradeLevels } from '../metaProgression';

import { stepEnemies } from './enemy';
import { mergeEvents } from './events';
import { stepProjectiles } from './projectile';
import type { SpatialGrid } from './spatial';
import { applyEnginePatch } from './state';
import { stepTowers } from './tower';
import type {
  EngineEvents,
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
  prepTimeMs?: number;
  roguePhase?: number;
  tileSize?: number;
  upgrades?: UpgradeLevels;
  metaUpgrades?: MetaUpgradeLevels;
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
  const waveResult = stepWave(state, pathWaypoints, context, {
    prepTimeMs: options.prepTimeMs,
    roguePhase: options.roguePhase,
  });
  let workingState = applyEnginePatch(state, waveResult.patch);
  const patch: EnginePatch = { ...waveResult.patch };

  const enemyResult = stepEnemies(workingState, pathWaypoints, context, { tileSize }, cache);
  if (enemyResult.patch.enemies !== undefined) patch.enemies = enemyResult.patch.enemies;
  workingState = applyEnginePatch(workingState, enemyResult.patch);

  const towerResult = stepTowers(workingState, pathWaypoints, context, { tileSize }, cache);
  patch.towers = towerResult.patch.towers ?? patch.towers;
  patch.projectiles = towerResult.patch.projectiles ?? patch.projectiles;
  if (towerResult.patch.idCounters) {
    patch.idCounters = { ...patch.idCounters, ...towerResult.patch.idCounters };
  }
  workingState = applyEnginePatch(workingState, towerResult.patch);

  const projectileResult = stepProjectiles(
    workingState,
    pathWaypoints,
    context,
    {
      tileSize,
      greedMultiplier: options.greedMultiplier,
    },
    cache,
  );
  if (projectileResult.patch.enemies !== undefined) patch.enemies = projectileResult.patch.enemies;
  patch.projectiles = projectileResult.patch.projectiles ?? patch.projectiles;
  patch.effects = projectileResult.patch.effects ?? patch.effects;
  if (projectileResult.patch.idCounters) {
    patch.idCounters = { ...patch.idCounters, ...projectileResult.patch.idCounters };
  }
  workingState = applyEnginePatch(workingState, projectileResult.patch);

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

  if (workingState.wave !== null) {
    patch.wave = { ...workingState.wave, enemiesAlive: workingState.enemies.length };
  }

  return { patch, events, state: workingState };
};

// Explicit re-exports to aid test readability without widening public API surface elsewhere.
export type { EngineTickContext, EngineVector2 };
