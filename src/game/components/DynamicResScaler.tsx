import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';

import { useAdaptiveQualityStore } from '../perf/adaptiveQualityStore';
import {
  computeNextDpr,
  INITIAL_QUALITY_TIER_STATE,
  stepAdaptiveQuality,
  type DprTuning,
  type QualityTierState,
} from '../perf/dprTuning';
import { useFrameStats } from '../perf/useFrameStats';

const TUNING: DprTuning = {
  targetFps: 60,
  fpsTolerance: 5,
  minDpr: 0.5,
  maxDpr: typeof window !== 'undefined' ? Math.min(window.devicePixelRatio, 2) : 1,
  step: 0.1,
};
const CHECK_INTERVAL_MS = 500;
const MIN_SAMPLES_BEFORE_DPR = 2;
const RECOVERY_CHECKS = 3;

export const DynamicResScaler = () => {
  const setDpr = useThree((state) => state.setDpr);
  const stats = useFrameStats({ windowMs: 1000 });
  const dprRef = useRef(TUNING.maxDpr);
  const lastCheckRef = useRef(0);
  const recoveryChecksRef = useRef(0);
  const qualityStateRef = useRef<QualityTierState>(INITIAL_QUALITY_TIER_STATE);

  useEffect(() => {
    const start = performance.now();
    stats.recordFrame(start);
    lastCheckRef.current = start;
    qualityStateRef.current = INITIAL_QUALITY_TIER_STATE;
    useAdaptiveQualityStore.getState().resetAdaptiveTier();
    setDpr(dprRef.current);

    return () => {
      useAdaptiveQualityStore.getState().resetAdaptiveTier();
    };
  }, [setDpr, stats]);

  useFrame(() => {
    const now = performance.now();
    stats.recordFrame(now);
    if (now - lastCheckRef.current < CHECK_INTERVAL_MS) return;
    lastCheckRef.current = now;
    if (stats.sampleCount < MIN_SAMPLES_BEFORE_DPR) {
      recoveryChecksRef.current = 0;
      return;
    }

    const next = computeNextDpr(dprRef.current, stats.fps, TUNING);
    recoveryChecksRef.current = next > dprRef.current ? recoveryChecksRef.current + 1 : 0;
    const canApplyDpr = !(next > dprRef.current && recoveryChecksRef.current < RECOVERY_CHECKS);
    if (canApplyDpr && next !== dprRef.current) {
      recoveryChecksRef.current = 0;
      dprRef.current = next;
      setDpr(next);
    }

    const prevTier = qualityStateRef.current.tier;
    const nextQuality = stepAdaptiveQuality(qualityStateRef.current, stats.fps, dprRef.current);
    qualityStateRef.current = nextQuality;
    if (nextQuality.tier !== prevTier) {
      useAdaptiveQualityStore.getState().setAdaptiveTier(nextQuality.tier);
    }
  });

  return null;
};
