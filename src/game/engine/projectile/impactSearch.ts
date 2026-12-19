import { DEFAULT_MAP_HEIGHT, DEFAULT_MAP_WIDTH } from '../../maps/mapDefinition';
import { distanceSquaredXZ } from '../math';
import { writeEnemyWorldPosition } from '../selectors';
import { forEachNearbyEnemy } from '../spatial';
import type { SpatialGrid } from '../spatial';
import type { EngineEnemy, EngineVector3, EngineMutableVector3, EngineVector2 } from '../types';

export interface ImpactContext {
  enemyPositions: Map<string, EngineMutableVector3>;
  enemyPositionPool: EngineMutableVector3[];
  spatialGrid?: SpatialGrid;
  pathWaypoints: readonly EngineVector2[];
  routes?: readonly (readonly EngineVector2[])[];
  tileSize: number;
  mapWidth?: number;
  mapHeight?: number;
}

export const ensureEnemyPosition = (enemy: EngineEnemy, context: ImpactContext): EngineVector3 => {
  const { enemyPositions, enemyPositionPool, pathWaypoints, routes, tileSize } = context;
  const existing = enemyPositions.get(enemy.id);
  if (existing !== undefined) {
    writeEnemyWorldPosition(existing, enemy, pathWaypoints, tileSize, routes);
    return existing;
  }
  const next = enemyPositionPool.pop() ?? [0, 0, 0];
  writeEnemyWorldPosition(next, enemy, pathWaypoints, tileSize, routes);
  enemyPositions.set(enemy.id, next);
  return next;
};

export const findTargetsInSplash = (
  impactPos: EngineVector3,
  splashRadius: number,
  enemies: readonly EngineEnemy[],
  context: ImpactContext,
  callback: (enemy: EngineEnemy, distanceXZ: number) => void,
) => {
  const splashRadiusSquared = splashRadius ** 2;
  const { spatialGrid, tileSize } = context;

  if (spatialGrid) {
    forEachNearbyEnemy(
      spatialGrid,
      impactPos,
      splashRadius,
      tileSize,
      context.mapWidth ?? DEFAULT_MAP_WIDTH,
      context.mapHeight ?? DEFAULT_MAP_HEIGHT,
      (enemy) => {
        const pos = ensureEnemyPosition(enemy, context);
        const distSq = distanceSquaredXZ(impactPos, pos);
        if (distSq <= splashRadiusSquared) {
          callback(enemy, Math.sqrt(distSq));
        }
      },
    );
  } else {
    for (const enemy of enemies) {
      const pos = ensureEnemyPosition(enemy, context);
      const distSq = distanceSquaredXZ(impactPos, pos);
      if (distSq <= splashRadiusSquared) {
        callback(enemy, Math.sqrt(distSq));
      }
    }
  }
};
