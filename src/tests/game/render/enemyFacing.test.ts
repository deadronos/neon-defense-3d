// @vitest-environment node

import { describe, expect, it } from 'vitest';

import type { EngineVector2 } from '../../../game/engine/types';
import {
  computeMovementHeading,
  computePathSegmentHeading,
  interpolateHeading,
  resolveEnemyHeading,
  wrapAngle,
} from '../../../game/render/enemyFacing';

describe('enemyFacing helpers', () => {
  it('wraps angles and interpolates across the ±PI boundary along the shortest arc', () => {
    expect(wrapAngle(Math.PI * 3)).toBeCloseTo(Math.PI, 5);
    expect(interpolateHeading(0, Math.PI / 2, 0.5)).toBeCloseTo(Math.PI / 4, 5);

    const crossed = interpolateHeading(3, -3, 0.5);
    expect(Math.cos(crossed)).toBeLessThan(-0.99);
    expect(Math.abs(crossed)).toBeCloseTo(Math.PI, 2);

    expect(interpolateHeading(0, 1, -1)).toBeCloseTo(0, 5);
    expect(interpolateHeading(0, 1, 2)).toBeCloseTo(1, 5);
  });

  it('computes yaw from tile-scaled path segments', () => {
    const path: readonly EngineVector2[] = [
      [0, 0],
      [1, 0],
      [1, 2],
      [0, 2],
    ];
    expect(computePathSegmentHeading(path, 0, 2)).toBeCloseTo(Math.PI / 2, 5);
    expect(computePathSegmentHeading(path, 1, 2)).toBeCloseTo(0, 5);
    expect(computePathSegmentHeading(path, 2, 2)).toBeCloseTo(-Math.PI / 2, 5);
    expect(computePathSegmentHeading(path, 3, 2)).toBeNull();
    expect(
      computePathSegmentHeading(
        [
          [0, 0],
          [0, 0],
        ],
        0,
        2,
      ),
    ).toBeNull();
  });

  it('falls back to movement delta and then the previous heading', () => {
    const zeroSegment: readonly EngineVector2[] = [
      [0, 0],
      [0, 0],
    ];
    expect(
      resolveEnemyHeading({
        pathWaypoints: zeroSegment,
        pathIndex: 0,
        tileSize: 2,
        previousPosition: [0, 1, 0],
        position: [2, 1, 0],
        previousHeading: 0,
      }),
    ).toBeCloseTo(Math.PI / 2, 5);

    expect(computeMovementHeading([0, 1, 0], [0, 1, -3])).toBeCloseTo(Math.PI, 5);
    expect(computeMovementHeading([0, 1, 0], [0, 1, 0])).toBeNull();
    expect(
      resolveEnemyHeading({
        pathWaypoints: zeroSegment,
        pathIndex: 0,
        tileSize: 2,
        previousPosition: [0, 1, 0],
        position: [0, 1, 0],
        previousHeading: 1.25,
      }),
    ).toBeCloseTo(1.25, 5);
    expect(
      resolveEnemyHeading({
        pathWaypoints: [],
        pathIndex: 0,
        tileSize: 2,
        position: [0, 0, 0],
      }),
    ).toBe(0);
  });
});
