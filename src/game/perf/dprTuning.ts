import type { GraphicsQuality } from '../../types';

export interface DprTuning {
  /** Target FPS the scaler tries to maintain. */
  targetFps: number;
  /** FPS below target allowed before reducing DPR. Recovery uses a smaller margin. */
  fpsTolerance: number;
  /** Lower clamp for DPR. */
  minDpr: number;
  /** Upper clamp for DPR. */
  maxDpr: number;
  /** Step size applied when adjusting DPR. */
  step: number;
}

export type AdaptiveQualityTier = 'high' | 'medium' | 'low';

export interface QualityTierProfile {
  tier: AdaptiveQualityTier;
  enableBloom: boolean;
  enablePostProcessing: boolean;
  enableTrails: boolean;
  particleDensity: number;
  /** Scales event-driven camera/screen feedback; 0 disables feedback entirely. */
  feedbackIntensity: number;
  starCount: number;
}

export const QUALITY_PROFILES: Record<AdaptiveQualityTier, QualityTierProfile> = {
  high: {
    tier: 'high',
    enableBloom: true,
    enablePostProcessing: true,
    enableTrails: true,
    particleDensity: 1,
    feedbackIntensity: 1,
    starCount: 3000,
  },
  medium: {
    tier: 'medium',
    enableBloom: true,
    enablePostProcessing: true,
    enableTrails: false,
    particleDensity: 0.55,
    feedbackIntensity: 0.65,
    starCount: 1800,
  },
  low: {
    tier: 'low',
    enableBloom: false,
    enablePostProcessing: false,
    enableTrails: false,
    particleDensity: 0.25,
    feedbackIntensity: 0.3,
    starCount: 1200,
  },
};

export interface QualityTierState {
  tier: AdaptiveQualityTier;
  degradeStreak: number;
  recoveryStreak: number;
}

export interface QualityTierTuning {
  /** Consecutive low-FPS checks required before stepping down a quality tier. */
  degradeChecks: number;
  /** Consecutive healthy-FPS checks required before stepping up a quality tier. */
  recoveryChecks: number;
  /** FPS below which quality degradation pressure accumulates. */
  lowFpsThreshold: number;
  /** FPS at or above which quality recovery pressure accumulates. */
  recoveryFpsThreshold: number;
  /** Minimum DPR required before recovering quality upward. */
  minDprForRecovery: number;
  /** FPS at or below which an immediate step-down occurs to protect responsiveness. */
  criticalFpsThreshold: number;
}

export const DEFAULT_QUALITY_TIER_TUNING: QualityTierTuning = {
  degradeChecks: 3,
  recoveryChecks: 6,
  lowFpsThreshold: 50,
  recoveryFpsThreshold: 58,
  minDprForRecovery: 0.8,
  criticalFpsThreshold: 32,
};

export const INITIAL_QUALITY_TIER_STATE: QualityTierState = {
  tier: 'high',
  degradeStreak: 0,
  recoveryStreak: 0,
};

/**
 * Reduces DPR below target minus tolerance. Recovers at target minus the
 * smaller of 2 FPS and half the tolerance. Holds DPR between those thresholds.
 */
export const computeNextDpr = (currentDpr: number, fps: number, tuning: DprTuning): number => {
  if (!Number.isFinite(fps)) return currentDpr;
  if (fps < tuning.targetFps - tuning.fpsTolerance) {
    return Math.max(tuning.minDpr, currentDpr - tuning.step);
  }
  const recoveryMargin = Math.min(2, tuning.fpsTolerance / 2);
  if (fps >= tuning.targetFps - recoveryMargin) {
    return Math.min(tuning.maxDpr, currentDpr + tuning.step);
  }
  return currentDpr;
};

const stepDownTier = (tier: AdaptiveQualityTier): AdaptiveQualityTier => {
  if (tier === 'high') return 'medium';
  return 'low';
};

const stepUpTier = (tier: AdaptiveQualityTier): AdaptiveQualityTier => {
  if (tier === 'low') return 'medium';
  return 'high';
};

/**
 * Advances the adaptive quality tier state machine with hysteresis so transient
 * frame spikes do not cause rapid quality oscillation.
 */
export const stepAdaptiveQuality = (
  state: QualityTierState,
  fps: number,
  currentDpr: number,
  tuning: QualityTierTuning = DEFAULT_QUALITY_TIER_TUNING,
): QualityTierState => {
  if (!Number.isFinite(fps)) return state;

  if (fps <= tuning.criticalFpsThreshold && state.tier !== 'low') {
    return {
      tier: stepDownTier(state.tier),
      degradeStreak: 0,
      recoveryStreak: 0,
    };
  }

  if (fps < tuning.lowFpsThreshold) {
    const nextDegrade = state.degradeStreak + 1;
    if (nextDegrade >= tuning.degradeChecks && state.tier !== 'low') {
      return {
        tier: stepDownTier(state.tier),
        degradeStreak: 0,
        recoveryStreak: 0,
      };
    }
    return {
      tier: state.tier,
      degradeStreak: nextDegrade,
      recoveryStreak: 0,
    };
  }

  if (fps >= tuning.recoveryFpsThreshold && currentDpr >= tuning.minDprForRecovery) {
    const nextRecovery = state.recoveryStreak + 1;
    if (nextRecovery >= tuning.recoveryChecks && state.tier !== 'high') {
      return {
        tier: stepUpTier(state.tier),
        degradeStreak: 0,
        recoveryStreak: 0,
      };
    }
    return {
      tier: state.tier,
      degradeStreak: 0,
      recoveryStreak: nextRecovery,
    };
  }

  if (state.degradeStreak === 0 && state.recoveryStreak === 0) return state;
  return {
    tier: state.tier,
    degradeStreak: 0,
    recoveryStreak: 0,
  };
};

/**
 * Combines the runtime adaptive tier with explicit user graphics and reduced-motion settings.
 */
export const resolveEffectiveQualityProfile = (
  adaptiveTier: AdaptiveQualityTier,
  graphicsQuality: GraphicsQuality,
  reducedMotion: boolean,
): QualityTierProfile => {
  const effectiveTier: AdaptiveQualityTier = graphicsQuality === 'low' ? 'low' : adaptiveTier;
  const base = QUALITY_PROFILES[effectiveTier];
  if (!reducedMotion) return base;

  return {
    ...base,
    particleDensity: Math.min(base.particleDensity, 0.5),
    feedbackIntensity: 0,
  };
};
