export interface FixedStepState {
  accumulator: number;
  simTime: number;
}

export const FIXED_STEP = 1 / 60;
export const MAX_FRAME_TIME = 0.25;
export const MAX_STEPS_PER_FRAME = 8;

/**
 * Advances a fixed-timestep simulation accumulator and executes up to `MAX_STEPS_PER_FRAME` ticks.
 *
 * Leftover-time policy:
 * - Raw frame `delta` is clamped to `[0, MAX_FRAME_TIME]` before scaling by `gameSpeed`.
 * - At most `MAX_STEPS_PER_FRAME` fixed ticks run in a single frame.
 * - If at least one full `FIXED_STEP` remains after hitting `MAX_STEPS_PER_FRAME`, the excess
 *   backlog is dropped (`state.accumulator = 0`) to prevent spiral-of-death stalls and keep
 *   the returned `renderAlpha` within `[0, 1)`.
 */
export const advanceFixedStep = (
  state: FixedStepState,
  delta: number,
  gameSpeed: number,
  onStep: (fixedStepSeconds: number, simTimeSeconds: number) => void,
): number => {
  if (gameSpeed <= 0 || !Number.isFinite(gameSpeed)) {
    return state.accumulator / FIXED_STEP;
  }

  const safeDelta = Number.isFinite(delta) ? Math.max(0, Math.min(delta, MAX_FRAME_TIME)) : 0;
  state.accumulator += safeDelta * gameSpeed;

  let steps = 0;
  while (state.accumulator >= FIXED_STEP && steps < MAX_STEPS_PER_FRAME) {
    state.simTime += FIXED_STEP;
    onStep(FIXED_STEP, state.simTime);
    state.accumulator -= FIXED_STEP;
    steps += 1;
  }

  if (state.accumulator >= FIXED_STEP) {
    state.accumulator = 0;
  }

  return state.accumulator / FIXED_STEP;
};
