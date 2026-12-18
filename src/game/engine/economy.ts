export const BASE_WAVE_CLEAR_BONUS = 15;
export const WAVE_CLEAR_BONUS_PER_WAVE = 5;
export const NO_LEAK_BASE_BONUS = 10;
export const NO_LEAK_BONUS_PER_WAVE = 3;
export const ROGUE_PHASE_BONUS_STEP = 0.25;
export const WAVE_INTEREST_RATE = 0.05;
export const MAX_WAVE_INTEREST_BONUS = 50;

export interface WaveClearBonusInput {
  wave: number;
  roguePhase?: number;
  leaksThisWave?: number;
  currentMoney?: number;
  greedMultiplier?: number;
}

export interface WaveClearBonusResult {
  clearBonus: number;
  noLeakBonus: number;
  interestBonus: number;
  totalBonus: number;
}

export interface WaveIncomeDetailsInput {
  killIncome: number;
  clearBonus: number;
  noLeakBonus: number;
  interestBonus: number;
}

/**
 * Computes deterministic end-of-wave economy bonuses (clear, no-leak, and capped interest).
 */
export const calculateWaveClearBonus = ({
  wave,
  roguePhase = 1,
  leaksThisWave = 0,
  currentMoney = 0,
  greedMultiplier = 1,
}: WaveClearBonusInput): WaveClearBonusResult => {
  if (!Number.isFinite(wave) || wave < 1) {
    return { clearBonus: 0, noLeakBonus: 0, interestBonus: 0, totalBonus: 0 };
  }

  const normalizedWave = Math.floor(wave);
  const normalizedPhase =
    Number.isFinite(roguePhase) && roguePhase > 1 ? Math.floor(roguePhase) : 1;
  const phaseScale = 1 + ROGUE_PHASE_BONUS_STEP * (normalizedPhase - 1);
  const safeGreed = Number.isFinite(greedMultiplier) && greedMultiplier > 0 ? greedMultiplier : 1;
  const safeLeaks = Number.isFinite(leaksThisWave) ? Math.max(0, leaksThisWave) : 0;
  const safeMoney =
    Number.isFinite(currentMoney) && currentMoney > 0 ? Math.floor(currentMoney) : 0;

  const clearBonus = Math.floor(
    (BASE_WAVE_CLEAR_BONUS + normalizedWave * WAVE_CLEAR_BONUS_PER_WAVE) * phaseScale * safeGreed,
  );
  const noLeakBonus =
    safeLeaks === 0
      ? Math.floor(
          (NO_LEAK_BASE_BONUS + normalizedWave * NO_LEAK_BONUS_PER_WAVE) * phaseScale * safeGreed,
        )
      : 0;
  const interestBonus = Math.min(
    MAX_WAVE_INTEREST_BONUS,
    Math.floor(safeMoney * WAVE_INTEREST_RATE),
  );
  const totalBonus = clearBonus + noLeakBonus + interestBonus;

  return {
    clearBonus,
    noLeakBonus,
    interestBonus,
    totalBonus,
  };
};

/**
 * Formats per-wave income components into a concise summary string for HUD display.
 */
export const formatWaveIncomeDetails = ({
  killIncome,
  clearBonus,
  noLeakBonus,
  interestBonus,
}: WaveIncomeDetailsInput): string => {
  const parts = [`Kills +$${killIncome}`, `Clear +$${clearBonus}`];
  if (noLeakBonus > 0) {
    parts.push(`Perfect +$${noLeakBonus}`);
  }
  if (interestBonus > 0) {
    parts.push(`Interest +$${interestBonus}`);
  }
  return parts.join(' · ');
};
