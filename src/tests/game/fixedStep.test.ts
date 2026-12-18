// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';

import {
  FIXED_STEP,
  MAX_FRAME_TIME,
  MAX_STEPS_PER_FRAME,
  advanceFixedStep,
} from '../../game/fixedStep';
import type { FixedStepState } from '../../game/fixedStep';

describe('fixedStep', () => {
  it.each([
    [1, 60, 60],
    [2, 60, 120],
    [3, 60, 180],
    [1, 30, 60],
    [2, 30, 120],
    [3, 30, 180],
  ] as const)(
    'maintains exact cadence at %ix speed over 1s (%i frames -> %i steps)',
    (speed, frames, expectedSteps) => {
      const state: FixedStepState = { accumulator: 0, simTime: 0 };
      const frameDelta = 1 / frames;
      const stepTimes: number[] = [];

      for (let frame = 0; frame < frames; frame += 1) {
        const alpha = advanceFixedStep(state, frameDelta, speed, (dt, simTime) => {
          expect(dt).toBe(FIXED_STEP);
          stepTimes.push(simTime);
        });
        expect(alpha).toBeGreaterThanOrEqual(0);
        expect(alpha).toBeLessThan(1);
      }

      expect(stepTimes).toHaveLength(expectedSteps);
      expect(state.simTime).toBeCloseTo(expectedSteps * FIXED_STEP, 12);
    },
  );

  it('caps substeps per frame at MAX_STEPS_PER_FRAME and drops excess backlog', () => {
    const state: FixedStepState = { accumulator: 0, simTime: 0 };
    const onStep = vi.fn();

    // 0.25s at 3x = 0.75s = 45 steps without cap; must clamp to MAX_STEPS_PER_FRAME.
    const alphaAfterSpike = advanceFixedStep(state, MAX_FRAME_TIME, 3, onStep);

    expect(onStep).toHaveBeenCalledTimes(MAX_STEPS_PER_FRAME);
    expect(state.accumulator).toBe(0);
    expect(alphaAfterSpike).toBe(0);

    // Next normal frame must run only its normal 3 steps (no spiral-of-death backlog).
    onStep.mockClear();
    const alphaNext = advanceFixedStep(state, FIXED_STEP, 3, onStep);
    expect(onStep).toHaveBeenCalledTimes(3);
    expect(alphaNext).toBeCloseTo(0, 12);
  });

  it('clamps raw frame delta to MAX_FRAME_TIME before scaling', () => {
    const state: FixedStepState = { accumulator: 0, simTime: 0 };
    const onStep = vi.fn();

    // Even at 1x speed, a 2.0s stall clamps to 0.25s (15 steps), which then hits MAX_STEPS_PER_FRAME.
    const alpha = advanceFixedStep(state, 2.0, 1, onStep);
    expect(onStep).toHaveBeenCalledTimes(MAX_STEPS_PER_FRAME);
    expect(alpha).toBe(0);
  });

  it('preserves sub-step remainder and returns renderAlpha in [0, 1) when below the cap', () => {
    const state: FixedStepState = { accumulator: 0, simTime: 0 };
    const onStep = vi.fn();

    const alpha = advanceFixedStep(state, FIXED_STEP * 1.5, 1, onStep);

    expect(onStep).toHaveBeenCalledTimes(1);
    expect(alpha).toBeCloseTo(0.5, 12);

    // Another 0.5 step completes the next fixed step cleanly.
    const alpha2 = advanceFixedStep(state, FIXED_STEP * 0.5, 1, onStep);
    expect(onStep).toHaveBeenCalledTimes(2);
    expect(alpha2).toBeCloseTo(0, 12);
  });

  it('does not step when gameSpeed is 0 or delta is non-positive / non-finite', () => {
    const state: FixedStepState = { accumulator: FIXED_STEP * 0.25, simTime: 10 };
    const onStep = vi.fn();

    expect(advanceFixedStep(state, FIXED_STEP, 0, onStep)).toBeCloseTo(0.25, 12);
    expect(advanceFixedStep(state, -0.5, 1, onStep)).toBeCloseTo(0.25, 12);
    expect(advanceFixedStep(state, Number.NaN, 1, onStep)).toBeCloseTo(0.25, 12);
    expect(onStep).not.toHaveBeenCalled();
    expect(state.simTime).toBe(10);
  });
});
