import { calculateRunShardReward } from './metaProgression';

/** Number of waves per sector / roguelite phase. */
export const SECTOR_LENGTH = 10;
export const BASE_STARTING_MONEY = 150;
export const GREED_BONUS_PER_LEVEL = 0.05;
export const RESEARCH_REWARD_BASE = 3;
export const RESEARCH_REWARD_MAX_BONUS = 5;
export const RESEARCH_DAMAGE_DIVISOR = 5000;
export const RESEARCH_CURRENCY_DIVISOR = 2500;

export interface GameModeProgressInput {
  wave: number;
  gameMode: 'CLASSIC' | 'ROGUELITE';
  roguePhase: number;
}

export interface ResearchRewardInput {
  totalDamageDealt: number;
  totalCurrencyEarned: number;
}

export const isSectorCompleteWave = (wave: number): boolean =>
  wave > 0 && wave % SECTOR_LENGTH === 0;

export const calculateSectorEndWave = (phase: number): number => phase * SECTOR_LENGTH;

export const calculateGreedMultiplier = (greedLevel: number, economyMultiplierBonus = 0): number =>
  1 + greedLevel * GREED_BONUS_PER_LEVEL + economyMultiplierBonus;

export const calculateStartingMoney = (greedLevel: number, startingCredits: number): number =>
  Math.floor((BASE_STARTING_MONEY + startingCredits) * calculateGreedMultiplier(greedLevel));

export const calculateResearchReward = ({
  totalDamageDealt,
  totalCurrencyEarned,
}: ResearchRewardInput): number =>
  RESEARCH_REWARD_BASE +
  Math.min(
    RESEARCH_REWARD_MAX_BONUS,
    Math.floor(
      totalDamageDealt / RESEARCH_DAMAGE_DIVISOR + totalCurrencyEarned / RESEARCH_CURRENCY_DIVISOR,
    ),
  );

export const calculateWavesCleared = (wave: number): number => Math.max(0, wave - 1);

export const calculateSectorVictoryShards = (): number =>
  calculateRunShardReward({
    wavesCleared: SECTOR_LENGTH,
    isVictory: true,
    gameMode: 'CLASSIC',
  });

export const calculateRoguelitePhaseShards = (): number =>
  calculateRunShardReward({
    wavesCleared: SECTOR_LENGTH,
    isVictory: false,
    gameMode: 'ROGUELITE',
    roguePhasesCleared: 1,
  });

export const calculateGameOverHighestWave = ({
  wave,
  gameMode,
  roguePhase,
}: GameModeProgressInput): number =>
  gameMode === 'ROGUELITE' ? (roguePhase - 1) * SECTOR_LENGTH + calculateWavesCleared(wave) : wave;

export const calculateGameOverShards = ({
  wave,
  gameMode,
  roguePhase,
}: GameModeProgressInput): number =>
  calculateRunShardReward({
    wavesCleared: calculateWavesCleared(wave),
    isVictory: false,
    gameMode,
    roguePhasesCleared: gameMode === 'ROGUELITE' ? Math.max(0, roguePhase - 1) : 0,
  });
