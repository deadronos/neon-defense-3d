import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';

import { advanceFixedStep } from '../fixedStep';
import type { FixedStepState } from '../fixedStep';
import { useGameCallbacks, useGameSpeed, useRenderState, useUiSelector } from '../gameContexts';

export { FIXED_STEP, MAX_FRAME_TIME, MAX_STEPS_PER_FRAME, advanceFixedStep } from '../fixedStep';
export type { FixedStepState } from '../fixedStep';

/**
 * Component that hooks into the render loop to handle game logic updates.
 */
export const GameLoopBridge = () => {
  const gameStatus = useUiSelector((state) => state.ui.gameStatus);
  const gameSpeed = useGameSpeed();
  const { step } = useGameCallbacks();
  const renderStateRef = useRenderState();
  const loopStateRef = useRef<FixedStepState>({ accumulator: 0, simTime: 0 });

  useFrame((_, delta) => {
    if (gameStatus !== 'playing') {
      loopStateRef.current.accumulator = 0;
      renderStateRef.current.renderAlpha = 0;
      return;
    }

    if (gameSpeed === 0) return;

    renderStateRef.current.renderAlpha = advanceFixedStep(
      loopStateRef.current,
      delta,
      gameSpeed,
      step,
    );
  });

  return null;
};
