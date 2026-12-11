import { create } from 'zustand';

import { QUALITY_PROFILES, type AdaptiveQualityTier, type QualityTierProfile } from './dprTuning';

export interface AdaptiveQualityState extends QualityTierProfile {
  setAdaptiveTier: (tier: AdaptiveQualityTier) => void;
  resetAdaptiveTier: () => void;
}

export const useAdaptiveQualityStore = create<AdaptiveQualityState>((set, get) => ({
  ...QUALITY_PROFILES.high,
  setAdaptiveTier: (tier) => {
    if (get().tier === tier) return;
    set(QUALITY_PROFILES[tier]);
  },
  resetAdaptiveTier: () => {
    if (get().tier === 'high') return;
    set(QUALITY_PROFILES.high);
  },
}));
