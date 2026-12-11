// @vitest-environment node

import { describe, expect, it } from 'vitest';

import {
  computeCombatIntensity,
  computeDistanceGain,
  computeStereoPan,
  DEFAULT_SPATIAL_BOUNDS,
  resolveSpatialSfxOptions,
} from '../../../game/audio/spatialAudio';

describe('spatialAudio', () => {
  it('maps world X coordinates to clamped stereo pan values', () => {
    expect(computeStereoPan([DEFAULT_SPATIAL_BOUNDS.centerX, 0, 7])).toBe(0);
    expect(computeStereoPan([0, 0, 7])).toBe(-1);
    expect(computeStereoPan([DEFAULT_SPATIAL_BOUNDS.centerX * 2, 0, 7])).toBe(1);
    expect(computeStereoPan([-50, 0, 7])).toBe(-1);
    expect(computeStereoPan([500, 0, 7])).toBe(1);
    expect(computeStereoPan([Number.NaN, 0, 7])).toBe(0);
  });

  it('attenuates distant positions while maintaining a minimum gain floor', () => {
    const centerGain = computeDistanceGain([
      DEFAULT_SPATIAL_BOUNDS.centerX,
      0,
      DEFAULT_SPATIAL_BOUNDS.centerZ,
    ]);
    const cornerGain = computeDistanceGain([0, 0, 0]);
    const farGain = computeDistanceGain([200, 0, 200]);

    expect(centerGain).toBe(1);
    expect(cornerGain).toBeLessThan(centerGain);
    expect(cornerGain).toBeGreaterThanOrEqual(0.55);
    expect(farGain).toBeGreaterThanOrEqual(0.55);
  });

  it('computes normalized combat intensity from entity and event counts', () => {
    expect(computeCombatIntensity(0, 0, 0)).toBe(0);
    expect(computeCombatIntensity(15, 0, 0)).toBe(0.5);
    expect(computeCombatIntensity(50, 40, 20)).toBe(1);
  });

  it('resolves combined spatial and intensity options', () => {
    const leftIntense = resolveSpatialSfxOptions([0, 1, 7], 1);
    expect(leftIntense.pan).toBe(-1);
    expect(leftIntense.intensity).toBe(1);
    expect(leftIntense.gain).toBeGreaterThan(0.45);
    expect(leftIntense.gain).toBeLessThanOrEqual(1.15);

    const globalEvent = resolveSpatialSfxOptions(undefined, 0.4);
    expect(globalEvent.pan).toBeUndefined();
    expect(globalEvent.intensity).toBe(0.4);
    expect(globalEvent.gain).toBeCloseTo(0.95);
  });
});
