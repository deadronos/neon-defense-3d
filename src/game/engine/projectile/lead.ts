import { lerp } from '../../../utils/math';
import { DASH_SPEED_MULTIPLIER, FROZEN_SPEED_MULTIPLIER } from '../enemy';
import { resolveEnemyRoute } from '../selectors';
import type { EngineEnemy, EngineVector2, EngineVector3 } from '../types';

const MAX_LEAD_SEGMENTS = 32;
const LEAD_ITERATIONS = 2;

/**
 * Returns the enemy's current effective speed in world units per second,
 * accounting for active freeze and dash modifiers at launch time.
 */
export const getEnemyEffectiveSpeed = (enemy: EngineEnemy): number => {
  const baseSpeed = enemy.speed ?? 0;
  if (!Number.isFinite(baseSpeed) || baseSpeed <= 0) return 0;
  let effective = baseSpeed;
  if ((enemy.frozen ?? 0) > 0) {
    effective *= FROZEN_SPEED_MULTIPLIER;
  }
  if ((enemy.abilityActiveTimer ?? 0) > 0) {
    effective *= DASH_SPEED_MULTIPLIER;
  }
  return effective;
};

/**
 * Advances a `(pathIndex, progress)` position forward along `pathWaypoints` by `leadDistance`
 * world units, clamping at the final waypoint instead of overshooting off the path.
 */
export const advancePositionAlongPath = (
  pathWaypoints: readonly EngineVector2[],
  tileSize: number,
  startPathIndex: number,
  startProgress: number,
  leadDistance: number,
  outY: number,
): EngineVector3 => {
  if (pathWaypoints.length === 0) {
    return [0, outY, 0];
  }
  if (pathWaypoints.length === 1 || leadDistance <= 0) {
    const p1 = pathWaypoints[startPathIndex] ?? pathWaypoints[pathWaypoints.length - 1];
    const p2 = pathWaypoints[startPathIndex + 1] ?? p1;
    return [
      lerp(p1[0], p2[0], startProgress) * tileSize,
      outY,
      lerp(p1[1], p2[1], startProgress) * tileSize,
    ];
  }

  let segIndex = startPathIndex;
  let segProgress = startProgress;
  let remaining = leadDistance;
  const maxSegIndex = pathWaypoints.length - 2;

  let steps = 0;
  while (remaining > 0 && segIndex <= maxSegIndex && steps < MAX_LEAD_SEGMENTS) {
    steps += 1;
    const p1 = pathWaypoints[segIndex];
    const p2 = pathWaypoints[segIndex + 1];
    const segLen = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) * tileSize;

    if (segLen <= 1e-4) {
      if (segIndex >= maxSegIndex) {
        return [p2[0] * tileSize, outY, p2[1] * tileSize];
      }
      segIndex += 1;
      segProgress = 0;
      continue;
    }

    const distToEnd = (1 - segProgress) * segLen;
    if (remaining >= distToEnd) {
      if (segIndex >= maxSegIndex) {
        return [p2[0] * tileSize, outY, p2[1] * tileSize];
      }
      remaining -= distToEnd;
      segIndex += 1;
      segProgress = 0;
      continue;
    }

    segProgress += remaining / segLen;
    remaining = 0;
  }

  const finalIndex = Math.min(segIndex, maxSegIndex);
  const p1 = pathWaypoints[finalIndex];
  const p2 = pathWaypoints[finalIndex + 1] ?? p1;
  return [
    lerp(p1[0], p2[0], segProgress) * tileSize,
    outY,
    lerp(p1[1], p2[1], segProgress) * tileSize,
  ];
};

/**
 * Computes a deterministic predictive impact point along the path for ballistic shots
 * using the projectile travel time (`dist / projectileSpeed`) and the target's current speed.
 */
export const computeBallisticImpactPosition = (params: {
  origin: EngineVector3;
  enemy: EngineEnemy;
  enemyPos: EngineVector3;
  projectileSpeed: number;
  pathWaypoints: readonly EngineVector2[];
  routes?: readonly (readonly EngineVector2[])[];
  tileSize: number;
}): EngineVector3 => {
  const { origin, enemy, enemyPos, projectileSpeed, pathWaypoints, routes, tileSize } = params;
  const activePath = resolveEnemyRoute(enemy, pathWaypoints, routes);
  const enemySpeed = getEnemyEffectiveSpeed(enemy);
  if (enemySpeed <= 0 || projectileSpeed <= 0 || activePath.length < 2) {
    return [enemyPos[0], enemyPos[1], enemyPos[2]];
  }

  let predicted: EngineVector3 = enemyPos;
  for (let i = 0; i < LEAD_ITERATIONS; i += 1) {
    const dist = Math.hypot(
      predicted[0] - origin[0],
      predicted[1] - origin[1],
      predicted[2] - origin[2],
    );
    const travelTime = dist / projectileSpeed;
    predicted = advancePositionAlongPath(
      activePath,
      tileSize,
      enemy.pathIndex,
      enemy.progress,
      enemySpeed * travelTime,
      enemyPos[1],
    );
  }
  return predicted;
};
