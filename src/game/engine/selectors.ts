import { ProjectileBehavior } from '../../types';
import { lerp } from '../../utils/math';

import type {
  EngineEnemy,
  EngineMutableVector3,
  EngineProjectile,
  EngineVector2,
  EngineVector3,
} from './types';

export const resolveEnemyRoute = (
  enemy: EngineEnemy,
  pathWaypoints: readonly EngineVector2[],
  routes?: readonly (readonly EngineVector2[])[],
): readonly EngineVector2[] => {
  if (!routes || routes.length === 0) return pathWaypoints;
  const idx = enemy.routeIndex ?? 0;
  if (idx >= 0 && idx < routes.length && routes[idx].length > 0) {
    return routes[idx];
  }
  return routes[0].length > 0 ? routes[0] : pathWaypoints;
};

export const writeEnemyWorldPosition = (
  out: EngineMutableVector3,
  enemy: EngineEnemy,
  pathWaypoints: readonly EngineVector2[],
  tileSize: number,
  routes?: readonly (readonly EngineVector2[])[],
): EngineMutableVector3 => {
  const activePath = resolveEnemyRoute(enemy, pathWaypoints, routes);
  const p1 = activePath[enemy.pathIndex] ?? [0, 0];
  const p2 = activePath[enemy.pathIndex + 1] ?? p1;
  out[0] = lerp(p1[0], p2[0], enemy.progress) * tileSize;
  out[1] = 1;
  out[2] = lerp(p1[1], p2[1], enemy.progress) * tileSize;
  return out;
};

export const selectEnemyWorldPosition = (
  enemy: EngineEnemy,
  pathWaypoints: readonly EngineVector2[],
  tileSize: number,
  routes?: readonly (readonly EngineVector2[])[],
): EngineVector3 => {
  return writeEnemyWorldPosition([0, 0, 0], enemy, pathWaypoints, tileSize, routes);
};

export const selectProjectileWorldPosition = (
  projectile: EngineProjectile,
  target: EngineEnemy | undefined,
  pathWaypoints: readonly EngineVector2[],
  tileSize: number,
  routes?: readonly (readonly EngineVector2[])[],
): EngineVector3 => {
  if (projectile.behavior === ProjectileBehavior.Ballistic && projectile.impactPosition) {
    return [
      lerp(projectile.origin[0], projectile.impactPosition[0], projectile.progress),
      lerp(projectile.origin[1], projectile.impactPosition[1], projectile.progress),
      lerp(projectile.origin[2], projectile.impactPosition[2], projectile.progress),
    ];
  }
  if (!target) {
    if (!projectile.lastTargetPosition) return projectile.origin;
    return [
      lerp(projectile.origin[0], projectile.lastTargetPosition[0], projectile.progress),
      lerp(projectile.origin[1], projectile.lastTargetPosition[1], projectile.progress),
      lerp(projectile.origin[2], projectile.lastTargetPosition[2], projectile.progress),
    ];
  }
  const targetPos = selectEnemyWorldPosition(target, pathWaypoints, tileSize, routes);
  const x = lerp(projectile.origin[0], targetPos[0], projectile.progress);
  const y = lerp(projectile.origin[1], targetPos[1], projectile.progress);
  const z = lerp(projectile.origin[2], targetPos[2], projectile.progress);
  return [x, y, z];
};
