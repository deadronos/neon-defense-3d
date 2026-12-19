import { ProjectileBehavior } from '../../types';
import type { TargetingMode, TowerType } from '../../types';
import { TOWER_CONFIGS } from '../config/towerConfigs';
import { DEFAULT_MAP_HEIGHT, DEFAULT_MAP_WIDTH } from '../maps/mapDefinition';
import type { TileModifierEntry } from '../maps/mapDefinition';
import { getTileModifierAt } from '../maps/modifiers';
import { getTowerStats } from '../utils';

import { resetEnemyPositionsCache } from './cacheUtils';
import { distanceSquaredXZ } from './math';
import { computeBallisticImpactPosition } from './projectile/lead';
import { writeEnemyWorldPosition } from './selectors';
import { buildSpatialGrid, forEachNearbyEnemy } from './spatial';
import type { SpatialGrid } from './spatial';
import type { EngineCache } from './step';
import type {
  EngineEnemy,
  EngineEvents,
  EngineMutableVector3,
  EnginePatch,
  EngineProjectile,
  EngineState,
  EngineTickContext,
  EngineTickResult,
  EngineTower,
  EngineVector2,
  EngineVector3,
} from './types';

export interface StepTowersOptions {
  tileSize?: number;
  mapWidth?: number;
  mapHeight?: number;
  routes?: readonly (readonly EngineVector2[])[];
  tileModifiers?: readonly TileModifierEntry[];
}

interface TargetSelection {
  targetId: string | undefined;
  targetEnemy: EngineEnemy | undefined;
  x: number;
  y: number;
  z: number;
}

const DEFAULT_TILE_SIZE = 2;
const TOWER_HEIGHT_Y = 0.5;
const PROJECTILE_SPAWN_OFFSET_Y = 1.5;

/** Tolerance for IEEE-754 fixed-step subtraction (e.g. 60Hz ticks summing to cooldownMs). */
const COOLDOWN_EPSILON_MS = 1e-6;

const allocTargetPosition = (
  pool: EngineMutableVector3[] | undefined,
  x: number,
  y: number,
  z: number,
): [number, number, number] => {
  const pooled = pool && pool.length > 0 ? pool.pop() : undefined;
  if (pooled) {
    pooled[0] = x;
    pooled[1] = y;
    pooled[2] = z;
    return pooled;
  }
  return [x, y, z];
};

const selectTowerWorldPosition = (tower: EngineTower, tileSize: number): EngineVector3 => [
  tower.gridPosition[0] * tileSize,
  TOWER_HEIGHT_Y,
  tower.gridPosition[1] * tileSize,
];

const sanitizeNonNegative = (value: number | undefined, fallback: number): number =>
  value !== undefined && Number.isFinite(value) ? Math.max(0, value) : fallback;

/**
 * Computes a normalized `strongest` targeting score for an enemy.
 *
 * Formula:
 *   hp = finite max(0, enemy.hp)
 *   shield = finite max(0, enemy.shield ?? 0)
 *   effectiveHp = hp + shield
 *   maxHp = finite max(0, enemy.maxHp ?? hp)
 *   maxShield = finite max(0, enemy.maxShield ?? shield)
 *   maxEffectiveHp = max(1, effectiveHp, maxHp + maxShield)
 *   healthRatio = effectiveHp / maxEffectiveHp  // bounded in [0, 1]
 *   score = effectiveHp * (0.5 + 0.5 * healthRatio)
 *
 * Properties:
 * - Preserves effective remaining health dominance: a 90%-HP Boss (900/1000 => 855)
 *   still outscores a 100%-HP Drone (100/100 => 100).
 * - Differentiates equal-HP targets by remaining health ratio: a 100/100 target (100)
 *   scores higher than a wounded 100/400 target (62.5).
 * - Handles omitted `maxHp`/`maxShield` gracefully (`healthRatio = 1`, `score = effectiveHp`).
 * - Guards against negative or non-finite values so scores are always finite and >= 0.
 *
 * Tie-breaking in `strongest` mode:
 *   1. Higher `strongest` score
 *   2. Further path progress (`pathIndex + progress`)
 *   3. Closer XZ squared distance (`-distanceSquaredXZ`)
 */
export const computeStrongestScore = (enemy: EngineEnemy): number => {
  const hp = sanitizeNonNegative(enemy.hp, 0);
  const shield = sanitizeNonNegative(enemy.shield, 0);
  const effectiveHp = hp + shield;
  if (effectiveHp <= 0) return 0;

  const maxHp = sanitizeNonNegative(enemy.maxHp, hp);
  const maxShield = sanitizeNonNegative(enemy.maxShield, shield);
  const maxEffectiveHp = Math.max(1, effectiveHp, maxHp + maxShield);
  const healthRatio = effectiveHp / maxEffectiveHp;
  return effectiveHp * (0.5 + 0.5 * healthRatio);
};

const getPrimaryScore = (
  mode: TargetingMode,
  enemy: EngineEnemy,
  distanceSqXZ: number,
  progress: number,
): number => {
  switch (mode) {
    case 'closest':
      return -distanceSqXZ;
    case 'strongest':
      return computeStrongestScore(enemy);
    case 'last':
      return -progress;
    case 'first':
      return progress;
  }
};

const getPrimaryTie = (mode: TargetingMode, distanceSqXZ: number, progress: number): number =>
  mode === 'strongest' || mode === 'closest' ? progress : -distanceSqXZ;

const selectTowerTarget = (params: {
  out: TargetSelection;
  spatialGrid: SpatialGrid;
  towerPos: EngineVector3;
  range: number;
  mode: TargetingMode;
  stickyTargetId: string | undefined;
  pathWaypoints: readonly EngineVector2[];
  routes?: readonly (readonly EngineVector2[])[];
  tileSize: number;
  mapWidth: number;
  mapHeight: number;
  enemyPositions: Map<string, EngineMutableVector3> | undefined;
  scratchEnemyPos: EngineMutableVector3;
}): boolean => {
  const {
    out,
    spatialGrid,
    towerPos,
    range,
    mode,
    stickyTargetId,
    pathWaypoints,
    routes,
    tileSize,
    mapWidth,
    mapHeight,
    enemyPositions,
    scratchEnemyPos,
  } = params;
  const rangeSquared = range * range;
  let foundSticky = false;
  let bestScore = -Infinity;
  let bestTie = -Infinity;
  let bestSecondaryTie = -Infinity;
  let selectedTargetId: string | undefined;
  let selectedTargetEnemy: EngineEnemy | undefined;

  forEachNearbyEnemy(spatialGrid, towerPos, range, tileSize, mapWidth, mapHeight, (enemy) => {
    if (foundSticky) return;

    const position =
      enemyPositions?.get(enemy.id) ??
      writeEnemyWorldPosition(scratchEnemyPos, enemy, pathWaypoints, tileSize, routes);
    const distance = distanceSquaredXZ(towerPos, position);
    if (distance > rangeSquared) return;

    if (stickyTargetId !== undefined && enemy.id === stickyTargetId) {
      foundSticky = true;
      selectedTargetId = enemy.id;
      selectedTargetEnemy = enemy;
      out.x = position[0];
      out.y = position[1];
      out.z = position[2];
      return;
    }

    const progress = enemy.pathIndex + enemy.progress;
    const score = getPrimaryScore(mode, enemy, distance, progress);
    const tie = getPrimaryTie(mode, distance, progress);
    const secondaryTie = mode === 'strongest' ? -distance : 0;

    if (score < bestScore) return;
    if (score === bestScore) {
      if (tie < bestTie) return;
      if (tie === bestTie && secondaryTie <= bestSecondaryTie) return;
    }

    bestScore = score;
    bestTie = tie;
    bestSecondaryTie = secondaryTie;
    selectedTargetId = enemy.id;
    selectedTargetEnemy = enemy;
    out.x = position[0];
    out.y = position[1];
    out.z = position[2];
  });

  out.targetId = selectedTargetId;
  out.targetEnemy = selectedTargetEnemy;
  return selectedTargetId !== undefined;
};

const prepareSpatialGrid = (
  enemies: EngineEnemy[],
  pathWaypoints: readonly EngineVector2[],
  tileSize: number,
  mapWidth: number,
  mapHeight: number,
  scratchEnemyPos: EngineMutableVector3,
  cache?: EngineCache,
  routes?: readonly (readonly EngineVector2[])[],
): SpatialGrid | undefined => {
  const enemyPositions = cache?.enemyPositions;
  const enemyPositionPool = cache?.enemyPositionPool;

  if (cache && enemyPositions && enemyPositionPool) {
    resetEnemyPositionsCache(cache);
  }

  const spatialGrid =
    enemies.length > 0
      ? buildSpatialGrid(
          enemies,
          pathWaypoints,
          tileSize,
          mapWidth,
          mapHeight,
          cache?.spatialGrid,
          scratchEnemyPos,
          enemyPositions,
          enemyPositionPool,
          routes,
        )
      : undefined;

  if (cache) {
    cache.spatialGrid = spatialGrid;
    if (enemyPositions) cache.enemyPositionsSource = enemies;
  }

  return spatialGrid;
};

const updateTowerOnCooldown = (
  tower: EngineTower,
  remaining: number,
  rawCooldown: number | undefined,
  mode: TargetingMode,
  modeChanged: boolean,
): EngineTower | undefined => {
  if (rawCooldown === remaining && !(modeChanged && tower.targetId !== undefined)) {
    return undefined;
  }
  return {
    ...tower,
    cooldownRemainingMs: remaining,
    ...(modeChanged && { targetId: undefined, lastTargetingMode: mode }),
  };
};

const clearIdleTowerTarget = (
  tower: EngineTower,
  rawCooldown: number | undefined,
  mode: TargetingMode,
  modeChanged: boolean,
): EngineTower | undefined => {
  if (
    tower.targetId === undefined &&
    (rawCooldown === undefined || rawCooldown === 0) &&
    !modeChanged
  ) {
    return undefined;
  }
  return {
    ...tower,
    targetId: undefined,
    ...(modeChanged && { lastTargetingMode: mode }),
    ...(rawCooldown !== undefined && { cooldownRemainingMs: 0 }),
  };
};

const createFiredProjectile = (params: {
  projectileId: string;
  targetId: string;
  targetEnemy: EngineEnemy;
  towerPos: EngineVector3;
  towerType: TowerType;
  stats: ReturnType<typeof getTowerStats>;
  selection: TargetSelection;
  pathWaypoints: readonly EngineVector2[];
  routes?: readonly (readonly EngineVector2[])[];
  tileSize: number;
  targetPositionPool: EngineMutableVector3[] | undefined;
}): EngineProjectile => {
  const {
    projectileId,
    targetId,
    targetEnemy,
    towerPos,
    towerType,
    stats,
    selection,
    pathWaypoints,
    routes,
    tileSize,
    targetPositionPool,
  } = params;
  const config = TOWER_CONFIGS[towerType];
  const origin: EngineVector3 = [towerPos[0], towerPos[1] + PROJECTILE_SPAWN_OFFSET_Y, towerPos[2]];
  const lastTargetPosition = allocTargetPosition(
    targetPositionPool,
    selection.x,
    selection.y,
    selection.z,
  );
  const impactPosition =
    config.projectileBehavior === ProjectileBehavior.Ballistic
      ? computeBallisticImpactPosition({
          origin,
          enemy: targetEnemy,
          enemyPos: lastTargetPosition,
          projectileSpeed: config.projectileSpeed,
          pathWaypoints,
          routes,
          tileSize,
        })
      : undefined;

  return {
    id: projectileId,
    origin,
    targetId,
    speed: config.projectileSpeed,
    progress: 0,
    damage: stats.damage,
    color: config.color,
    weaponType: towerType,
    behavior: config.projectileBehavior,
    ...(impactPosition !== undefined && { impactPosition }),
    ...(config.hitRadius !== undefined && { hitRadius: config.hitRadius }),
    ...(config.splashFalloffMin !== undefined && { splashFalloffMin: config.splashFalloffMin }),
    freezeDuration: stats.freezeDuration,
    splashRadius: stats.splashRadius,
    lastTargetPosition,
  };
};

interface SingleTowerStepContext {
  deltaMs: number;
  nowMs: number;
  tileSize: number;
  mapWidth: number;
  mapHeight: number;
  spatialGrid: SpatialGrid | undefined;
  pathWaypoints: readonly EngineVector2[];
  routes?: readonly (readonly EngineVector2[])[];
  upgrades: EngineTickContext['upgrades'];
  metaUpgrades: EngineTickContext['metaUpgrades'];
  tileModifiers?: readonly TileModifierEntry[];
  enemyPositions: Map<string, EngineMutableVector3> | undefined;
  scratchEnemyPos: EngineMutableVector3;
  targetPositionPool: EngineMutableVector3[] | undefined;
  selection: TargetSelection;
  nextProjectileCounter: number;
}

interface SingleTowerStepResult {
  tower?: EngineTower;
  projectile?: EngineProjectile;
  nextProjectileCounter: number;
}

const stepSingleTower = (
  tower: EngineTower,
  params: SingleTowerStepContext,
): SingleTowerStepResult => {
  const { deltaMs, tileSize, spatialGrid, nextProjectileCounter } = params;
  const mode = tower.targetingMode ?? 'first';
  const modeChanged = tower.lastTargetingMode !== undefined && tower.lastTargetingMode !== mode;
  const tileModifier = getTileModifierAt(
    params.tileModifiers,
    tower.gridPosition[0],
    tower.gridPosition[1],
  );
  const stats = getTowerStats(tower.type, tower.level, {
    activeSynergies: tower.activeSynergies,
    upgrades: params.upgrades,
    metaUpgrades: params.metaUpgrades,
    tileModifier,
  });
  const cooldownMs = stats.cooldown * 1000;
  const rawCooldown = tower.cooldownRemainingMs;
  const prevCooldown = rawCooldown !== undefined && Number.isFinite(rawCooldown) ? rawCooldown : 0;
  const remaining = prevCooldown > 0 ? prevCooldown - deltaMs : 0;

  if (remaining > COOLDOWN_EPSILON_MS) {
    return {
      tower: updateTowerOnCooldown(tower, remaining, rawCooldown, mode, modeChanged),
      nextProjectileCounter,
    };
  }

  const towerPos = selectTowerWorldPosition(tower, tileSize);
  const hasTarget =
    spatialGrid !== undefined &&
    selectTowerTarget({
      out: params.selection,
      spatialGrid,
      towerPos,
      range: stats.range,
      mode,
      stickyTargetId: modeChanged ? undefined : tower.targetId,
      pathWaypoints: params.pathWaypoints,
      routes: params.routes,
      tileSize,
      mapWidth: params.mapWidth,
      mapHeight: params.mapHeight,
      enemyPositions: params.enemyPositions,
      scratchEnemyPos: params.scratchEnemyPos,
    });

  if (!hasTarget || params.selection.targetId === undefined || !params.selection.targetEnemy) {
    return {
      tower: clearIdleTowerTarget(tower, rawCooldown, mode, modeChanged),
      nextProjectileCounter,
    };
  }

  const updatedCounter = nextProjectileCounter + 1;
  const projectileId = `projectile-${updatedCounter}`;
  const carry = remaining < -COOLDOWN_EPSILON_MS ? remaining : 0;

  return {
    nextProjectileCounter: updatedCounter,
    projectile: createFiredProjectile({
      projectileId,
      targetId: params.selection.targetId,
      targetEnemy: params.selection.targetEnemy,
      towerPos,
      towerType: tower.type,
      stats,
      selection: params.selection,
      pathWaypoints: params.pathWaypoints,
      routes: params.routes,
      tileSize,
      targetPositionPool: params.targetPositionPool,
    }),
    tower: {
      ...tower,
      lastFired: params.nowMs,
      cooldownRemainingMs: Math.max(0, cooldownMs + carry),
      targetId: params.selection.targetId,
      lastTargetingMode: mode,
    },
  };
};

export const stepTowers = (
  state: EngineState,
  pathWaypoints: readonly EngineVector2[],
  context: EngineTickContext,
  options: StepTowersOptions = {},
  cache?: EngineCache,
): EngineTickResult => {
  const tileSize = options.tileSize ?? DEFAULT_TILE_SIZE;
  const mapWidth = options.mapWidth ?? DEFAULT_MAP_WIDTH;
  const mapHeight = options.mapHeight ?? DEFAULT_MAP_HEIGHT;
  const events: EngineEvents = { immediate: [], deferred: [] };

  let nextProjectileCounter = state.idCounters.projectile;
  const newProjectiles: EngineProjectile[] = [];
  let nextTowers: EngineTower[] | undefined;
  const scratchEnemyPos = cache?.scratchEnemyPos ?? [0, 0, 0];
  const enemyPositions = cache?.enemyPositions;
  const targetPositionPool = cache?.targetPositionPool;
  const selection: TargetSelection = {
    targetId: undefined,
    targetEnemy: undefined,
    x: 0,
    y: 0,
    z: 0,
  };

  const spatialGrid = prepareSpatialGrid(
    state.enemies,
    pathWaypoints,
    tileSize,
    mapWidth,
    mapHeight,
    scratchEnemyPos,
    cache,
    options.routes,
  );
  const deltaMs = Math.max(0, context.deltaMs);

  const stepContext: SingleTowerStepContext = {
    deltaMs,
    nowMs: context.nowMs,
    tileSize,
    mapWidth,
    mapHeight,
    spatialGrid,
    pathWaypoints,
    routes: options.routes,
    upgrades: context.upgrades,
    metaUpgrades: context.metaUpgrades,
    tileModifiers: options.tileModifiers,
    enemyPositions,
    scratchEnemyPos,
    targetPositionPool,
    selection,
    nextProjectileCounter,
  };

  for (let index = 0; index < state.towers.length; index += 1) {
    const tower = state.towers.at(index);
    if (tower === undefined) continue;

    stepContext.nextProjectileCounter = nextProjectileCounter;
    const outcome = stepSingleTower(tower, stepContext);
    nextProjectileCounter = outcome.nextProjectileCounter;

    if (outcome.tower) {
      nextTowers ??= state.towers.slice();
      nextTowers[index] = outcome.tower;
    }
    if (outcome.projectile) {
      newProjectiles.push(outcome.projectile);
      events.immediate.push({
        type: 'ProjectileFired',
        projectileId: outcome.projectile.id,
        towerId: tower.id,
        origin: outcome.projectile.origin,
      });
    }
  }

  const patch: EnginePatch = {
    towers: nextTowers,
    projectiles: newProjectiles.length > 0 ? [...state.projectiles, ...newProjectiles] : undefined,
    idCounters:
      nextProjectileCounter !== state.idCounters.projectile
        ? { projectile: nextProjectileCounter }
        : undefined,
  };

  return { patch, events };
};
