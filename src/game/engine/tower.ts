import type { TowerType } from '../../types';
import { TOWER_CONFIGS } from '../config/towerConfigs';
import { MAP_HEIGHT, MAP_WIDTH } from '../maps/mapLayouts';
import { getTowerStats } from '../utils';

import { resetEnemyPositionsCache } from './cacheUtils';
import { distanceSquared } from './math';
import { writeEnemyWorldPosition } from './selectors';
import { buildSpatialGrid, forEachNearbyEnemy } from './spatial';
import type { EngineCache } from './step';
import type {
  EngineEvents,
  EnginePatch,
  EngineProjectile,
  EngineState,
  EngineTickContext,
  EngineTickResult,
  EngineVector2,
  EngineVector3,
  EngineTower,
  EngineMutableVector3,
} from './types';

export interface StepTowersOptions {
  tileSize?: number;
}

const DEFAULT_TILE_SIZE = 2;
const TOWER_HEIGHT_Y = 0.5;
const PROJECTILE_SPAWN_OFFSET_Y = 1.5;

/** Default projectile speed in world units per second. */
const PROJECTILE_SPEED = 20;

/** Tolerance for IEEE-754 fixed-step subtraction (e.g. 60Hz ticks summing to cooldownMs). */
const COOLDOWN_EPSILON_MS = 1e-6;

const getTowerColor = (type: TowerType): string => TOWER_CONFIGS[type].color;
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

/* eslint-disable complexity */
export const stepTowers = (
  state: EngineState,
  pathWaypoints: readonly EngineVector2[],
  context: EngineTickContext,
  options: StepTowersOptions = {},
  cache?: EngineCache,
): EngineTickResult => {
  const tileSize = options.tileSize ?? DEFAULT_TILE_SIZE;
  const events: EngineEvents = { immediate: [], deferred: [] };

  let nextProjectileCounter = state.idCounters.projectile;
  const newProjectiles: EngineProjectile[] = [];
  let nextTowers: EngineTower[] | undefined;
  const scratchEnemyPos = cache?.scratchEnemyPos ?? [0, 0, 0];
  const enemyPositions = cache?.enemyPositions;
  const enemyPositionPool = cache?.enemyPositionPool;
  const targetPositionPool = cache?.targetPositionPool;

  if (cache && enemyPositions && enemyPositionPool) {
    resetEnemyPositionsCache(cache);
  }

  // Build spatial grid once per tick
  const spatialGrid =
    state.enemies.length > 0
      ? buildSpatialGrid(
          state.enemies,
          pathWaypoints,
          tileSize,
          undefined,
          undefined,
          cache?.spatialGrid,
          scratchEnemyPos,
          enemyPositions,
          enemyPositionPool,
        )
      : undefined;
  if (cache) {
    cache.spatialGrid = spatialGrid;
    if (enemyPositions) cache.enemyPositionsSource = state.enemies;
  }

  for (let index = 0; index < state.towers.length; index += 1) {
    const tower = state.towers.at(index);
    if (tower === undefined) continue;

    const stats = getTowerStats(tower.type, tower.level, {
      activeSynergies: tower.activeSynergies,
      upgrades: context.upgrades,
      metaUpgrades: context.metaUpgrades,
    });
    const cooldownMs = stats.cooldown * 1000;
    const rawCooldown = tower.cooldownRemainingMs;
    const prevCooldown =
      rawCooldown !== undefined && Number.isFinite(rawCooldown) ? rawCooldown : 0;
    const deltaMs = Math.max(0, context.deltaMs);
    const remaining = prevCooldown > 0 ? prevCooldown - deltaMs : 0;

    if (remaining > COOLDOWN_EPSILON_MS) {
      if (rawCooldown !== remaining) {
        nextTowers ??= state.towers.slice();
        nextTowers[index] = { ...tower, cooldownRemainingMs: remaining };
      }
      continue;
    }

    const towerPos = selectTowerWorldPosition(tower, tileSize);
    const rangeSquared = stats.range * stats.range;

    let targetId: string | undefined;
    let bestScore = -Infinity;
    let bestTie = -Infinity;
    let targetX = 0;
    let targetY = 0;
    let targetZ = 0;

    if (spatialGrid) {
      const mode = tower.targetingMode ?? 'first';
      forEachNearbyEnemy(
        spatialGrid,
        towerPos,
        stats.range,
        tileSize,
        MAP_WIDTH,
        MAP_HEIGHT,
        (enemy) => {
          const position =
            enemyPositions?.get(enemy.id) ??
            writeEnemyWorldPosition(scratchEnemyPos, enemy, pathWaypoints, tileSize);
          const distance = distanceSquared(towerPos, position);
          if (distance > rangeSquared) return;
          const progress = enemy.pathIndex + enemy.progress;
          const score =
            mode === 'closest'
              ? -distance
              : mode === 'strongest'
                ? enemy.hp + (enemy.shield ?? 0)
                : mode === 'last'
                  ? -progress
                  : progress;
          const tie = mode === 'strongest' ? progress : -distance;
          if (score < bestScore || (score === bestScore && tie <= bestTie)) return;
          bestScore = score;
          bestTie = tie;
          targetId = enemy.id;
          targetX = position[0];
          targetY = position[1];
          targetZ = position[2];
        },
      );
    }

    if (!targetId) {
      if (tower.targetId !== undefined || (rawCooldown !== undefined && rawCooldown !== 0)) {
        nextTowers ??= state.towers.slice();
        nextTowers[index] = {
          ...tower,
          targetId: undefined,
          ...(rawCooldown !== undefined && { cooldownRemainingMs: 0 }),
        };
      }
      continue;
    }

    nextProjectileCounter += 1;
    const projectileId = `projectile-${nextProjectileCounter}`;

    const origin: EngineVector3 = [
      towerPos[0],
      towerPos[1] + PROJECTILE_SPAWN_OFFSET_Y,
      towerPos[2],
    ];

    const color = getTowerColor(tower.type);

    newProjectiles.push({
      id: projectileId,
      origin,
      targetId,
      speed: PROJECTILE_SPEED,
      progress: 0,
      damage: stats.damage,
      color,
      weaponType: tower.type,
      freezeDuration: stats.freezeDuration,
      splashRadius: stats.splashRadius,
      lastTargetPosition: allocTargetPosition(targetPositionPool, targetX, targetY, targetZ),
    });

    events.immediate.push({ type: 'ProjectileFired', projectileId, towerId: tower.id });

    const carry = remaining < -COOLDOWN_EPSILON_MS ? remaining : 0;
    const nextCooldownRemainingMs = Math.max(0, cooldownMs + carry);
    const nextTower: EngineTower = {
      ...tower,
      lastFired: context.nowMs,
      cooldownRemainingMs: nextCooldownRemainingMs,
      targetId,
    };
    nextTowers ??= state.towers.slice();
    nextTowers[index] = nextTower;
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
/* eslint-enable complexity */
