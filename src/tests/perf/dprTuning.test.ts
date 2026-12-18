// @vitest-environment node

import { describe, it, expect } from 'vitest';

import {
  computeNextDpr,
  DEFAULT_QUALITY_TIER_TUNING,
  INITIAL_QUALITY_TIER_STATE,
  resolveEffectiveQualityProfile,
  stepAdaptiveQuality,
  type DprTuning,
  type QualityTierState,
} from '../../game/perf/dprTuning';

const TUNING: DprTuning = {
  targetFps: 60,
  fpsTolerance: 5,
  minDpr: 0.5,
  maxDpr: 2,
  step: 0.1,
};

describe('computeNextDpr', () => {
  it('returns currentDpr unchanged when fps is inside the band', () => {
    expect(computeNextDpr(1, 55, TUNING)).toBe(1);
    expect(computeNextDpr(1, 57, TUNING)).toBe(1);
  });

  it('preserves a deadband with a two-FPS tolerance', () => {
    const tuning = { ...TUNING, fpsTolerance: 2 };

    expect(computeNextDpr(1, 57.9, tuning)).toBeCloseTo(0.9);
    expect(computeNextDpr(1, 58, tuning)).toBe(1);
    expect(computeNextDpr(1, 58.9, tuning)).toBe(1);
    expect(computeNextDpr(1, 59, tuning)).toBeCloseTo(1.1);
    expect(computeNextDpr(1, 58, TUNING)).toBeCloseTo(1.1);
  });

  it('decreases dpr by step when fps is below target - tolerance', () => {
    expect(computeNextDpr(1.0, 40, TUNING)).toBeCloseTo(0.9, 10);
    expect(computeNextDpr(0.6, 0, TUNING)).toBeCloseTo(0.5, 10);
  });

  it('increases dpr by step when fps reaches the recovery threshold', () => {
    expect(computeNextDpr(1.0, 60, TUNING)).toBeCloseTo(1.1, 10);
    expect(computeNextDpr(1.9, 240, TUNING)).toBeCloseTo(2.0, 10);
  });

  it('clamps dpr to minDpr at or below minDpr', () => {
    expect(computeNextDpr(0.5, 0, TUNING)).toBe(0.5);
    expect(computeNextDpr(0.4, 0, TUNING)).toBe(0.5);
  });

  it('clamps dpr to maxDpr at or above maxDpr', () => {
    expect(computeNextDpr(2.0, 240, TUNING)).toBe(2);
    expect(computeNextDpr(2.1, 240, TUNING)).toBe(2);
  });

  it('returns currentDpr unchanged when fps is NaN or Infinity', () => {
    expect(computeNextDpr(1.0, Number.NaN, TUNING)).toBe(1.0);
    expect(computeNextDpr(1.0, Number.POSITIVE_INFINITY, TUNING)).toBe(1.0);
    expect(computeNextDpr(1.0, Number.NEGATIVE_INFINITY, TUNING)).toBe(1.0);
  });
});

describe('stepAdaptiveQuality', () => {
  it('ignores transient low FPS and steps down only after sustained low FPS', () => {
    let state = INITIAL_QUALITY_TIER_STATE;

    state = stepAdaptiveQuality(state, 45, 1.0);
    expect(state.tier).toBe('high');
    expect(state.degradeStreak).toBe(1);

    // Deadband FPS resets the degrade streak
    state = stepAdaptiveQuality(state, 54, 1.0);
    expect(state.tier).toBe('high');
    expect(state.degradeStreak).toBe(0);

    for (let i = 0; i < DEFAULT_QUALITY_TIER_TUNING.degradeChecks; i += 1) {
      state = stepAdaptiveQuality(state, 44, 0.9);
    }
    expect(state.tier).toBe('medium');

    for (let i = 0; i < DEFAULT_QUALITY_TIER_TUNING.degradeChecks; i += 1) {
      state = stepAdaptiveQuality(state, 44, 0.7);
    }
    expect(state.tier).toBe('low');
  });

  it('steps down immediately under critical FPS', () => {
    const mediumState = stepAdaptiveQuality(
      INITIAL_QUALITY_TIER_STATE,
      DEFAULT_QUALITY_TIER_TUNING.criticalFpsThreshold,
      1.0,
    );
    expect(mediumState.tier).toBe('medium');

    const lowState = stepAdaptiveQuality(mediumState, 20, 0.6);
    expect(lowState.tier).toBe('low');
  });

  it('requires sustained healthy FPS and recovered DPR before stepping up', () => {
    let state: QualityTierState = { tier: 'low', degradeStreak: 0, recoveryStreak: 0 };

    // Healthy FPS but DPR below recovery floor does not step up
    for (let i = 0; i < DEFAULT_QUALITY_TIER_TUNING.recoveryChecks + 2; i += 1) {
      state = stepAdaptiveQuality(state, 60, 0.6);
    }
    expect(state.tier).toBe('low');

    // Healthy FPS with recovered DPR steps up after recoveryChecks
    for (let i = 0; i < DEFAULT_QUALITY_TIER_TUNING.recoveryChecks - 1; i += 1) {
      state = stepAdaptiveQuality(state, 60, 0.9);
    }
    expect(state.tier).toBe('low');

    state = stepAdaptiveQuality(state, 60, 0.9);
    expect(state.tier).toBe('medium');

    for (let i = 0; i < DEFAULT_QUALITY_TIER_TUNING.recoveryChecks; i += 1) {
      state = stepAdaptiveQuality(state, 60, 1.0);
    }
    expect(state.tier).toBe('high');
  });

  it('ignores non-finite FPS values', () => {
    const state = { tier: 'medium' as const, degradeStreak: 1, recoveryStreak: 2 };
    expect(stepAdaptiveQuality(state, Number.NaN, 1.0)).toBe(state);
    expect(stepAdaptiveQuality(state, Number.POSITIVE_INFINITY, 1.0)).toBe(state);
  });
});

describe('resolveEffectiveQualityProfile', () => {
  it('forces low quality when user graphics preset is low', () => {
    const profile = resolveEffectiveQualityProfile('high', 'low', false);
    expect(profile.tier).toBe('low');
    expect(profile.enablePostProcessing).toBe(false);
    expect(profile.enableBloom).toBe(false);
    expect(profile.enableTrails).toBe(false);
    expect(profile.particleDensity).toBe(0.25);
    expect(profile.feedbackIntensity).toBe(0.3);
  });

  it('exposes feedback intensity per quality tier', () => {
    expect(resolveEffectiveQualityProfile('high', 'high', false).feedbackIntensity).toBe(1);
    expect(resolveEffectiveQualityProfile('medium', 'high', false).feedbackIntensity).toBe(0.65);
    expect(resolveEffectiveQualityProfile('low', 'high', false).feedbackIntensity).toBe(0.3);
  });

  it('caps particle density and zeros feedback when reduced motion is enabled', () => {
    const highReduced = resolveEffectiveQualityProfile('high', 'high', true);
    expect(highReduced.tier).toBe('high');
    expect(highReduced.particleDensity).toBe(0.5);
    expect(highReduced.feedbackIntensity).toBe(0);

    const mediumReduced = resolveEffectiveQualityProfile('medium', 'high', true);
    expect(mediumReduced.feedbackIntensity).toBe(0);

    const lowReduced = resolveEffectiveQualityProfile('low', 'high', true);
    expect(lowReduced.particleDensity).toBe(0.25);
    expect(lowReduced.feedbackIntensity).toBe(0);
  });
});
