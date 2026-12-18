import type { Position3 } from '../../types';
import type { EngineVector2 } from '../engine/types';

const ZERO_DIRECTION_EPSILON_SQ = 1e-8;

/**
 * Wraps an angle in radians into (-PI, PI] so angle differences take the
 * shortest rotation path.
 */
export const wrapAngle = (angle: number): number => Math.atan2(Math.sin(angle), Math.cos(angle));

/** Interpolates between two yaw headings along the shortest angular arc. */
export const interpolateHeading = (previous: number, current: number, alpha: number): number => {
  if (!Number.isFinite(previous) || !Number.isFinite(current)) return 0;
  const t = Number.isFinite(alpha) ? Math.min(1, Math.max(0, alpha)) : 0;
  const delta = wrapAngle(current - previous);
  return wrapAngle(previous + delta * t);
};

/** Computes the yaw facing the current path segment, or null when unavailable/degenerate. */
export const computePathSegmentHeading = (
  pathWaypoints: readonly EngineVector2[],
  pathIndex: number,
  tileSize: number,
): number | null => {
  const from = pathWaypoints.at(pathIndex);
  const to = pathWaypoints.at(pathIndex + 1);
  if (from === undefined || to === undefined) return null;

  const dx = (to[0] - from[0]) * tileSize;
  const dz = (to[1] - from[1]) * tileSize;
  if (dx * dx + dz * dz < ZERO_DIRECTION_EPSILON_SQ) return null;
  return Math.atan2(dx, dz);
};

/** Computes a yaw from world-space movement delta, or null when the enemy did not move. */
export const computeMovementHeading = (
  previousPosition: Position3 | undefined,
  currentPosition: Position3,
): number | null => {
  if (previousPosition === undefined) return null;

  const dx = currentPosition[0] - previousPosition[0];
  const dz = currentPosition[2] - previousPosition[2];
  if (dx * dx + dz * dz < ZERO_DIRECTION_EPSILON_SQ) return null;
  return Math.atan2(dx, dz);
};

export interface ResolveEnemyHeadingParams {
  pathWaypoints: readonly EngineVector2[];
  pathIndex: number;
  tileSize: number;
  previousPosition?: Position3;
  position: Position3;
  previousHeading?: number;
}

/**
 * Resolves an enemy yaw heading: path segment direction first, then actual
 * movement delta, then the last known heading (0 when none exists).
 */
export const resolveEnemyHeading = ({
  pathWaypoints,
  pathIndex,
  tileSize,
  previousPosition,
  position,
  previousHeading,
}: ResolveEnemyHeadingParams): number => {
  const pathHeading = computePathSegmentHeading(pathWaypoints, pathIndex, tileSize);
  if (pathHeading !== null) return pathHeading;

  const movementHeading = computeMovementHeading(previousPosition, position);
  if (movementHeading !== null) return movementHeading;

  return previousHeading !== undefined && Number.isFinite(previousHeading) ? previousHeading : 0;
};
