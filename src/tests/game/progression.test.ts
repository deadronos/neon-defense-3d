// @vitest-environment node

import { describe, expect, it } from 'vitest';

import {
  BASE_STARTING_MONEY,
  SECTOR_LENGTH,
  calculateGameOverHighestWave,
  calculateGameOverShards,
  calculateGreedMultiplier,
  calculateResearchReward,
  calculateRoguelitePhaseShards,
  calculateSectorEndWave,
  calculateSectorVictoryShards,
  calculateStartingMoney,
  calculateWavesCleared,
  isSectorCompleteWave,
} from '../../game/progression';

describe('progression', () => {
  it('defines sector length and boundary detection', () => {
    expect(SECTOR_LENGTH).toBe(10);
    expect(isSectorCompleteWave(0)).toBe(false);
    expect(isSectorCompleteWave(-10)).toBe(false);
    expect(isSectorCompleteWave(9)).toBe(false);
    expect(isSectorCompleteWave(10)).toBe(true);
    expect(isSectorCompleteWave(20)).toBe(true);
    expect(calculateSectorEndWave(3)).toBe(30);
  });

  it('calculates greed multiplier and starting money', () => {
    expect(calculateGreedMultiplier(0)).toBe(1);
    expect(calculateGreedMultiplier(3)).toBeCloseTo(1.15);
    expect(calculateGreedMultiplier(2, 0.12)).toBeCloseTo(1.22);
    expect(BASE_STARTING_MONEY).toBe(150);
    expect(calculateStartingMoney(0, 0)).toBe(150);
    expect(calculateStartingMoney(2, 30)).toBe(198);
  });

  it('calculates research reward with base and bonus cap', () => {
    expect(calculateResearchReward({ totalDamageDealt: 0, totalCurrencyEarned: 0 })).toBe(3);
    expect(calculateResearchReward({ totalDamageDealt: 400, totalCurrencyEarned: 200 })).toBe(3);
    expect(calculateResearchReward({ totalDamageDealt: 10000, totalCurrencyEarned: 0 })).toBe(5);
    expect(calculateResearchReward({ totalDamageDealt: 100000, totalCurrencyEarned: 100000 })).toBe(
      8,
    );
  });

  it('awards shards for sector victory and roguelite phase completion', () => {
    expect(calculateSectorVictoryShards()).toBe(35);
    expect(calculateRoguelitePhaseShards()).toBe(30);
  });

  it('calculates game-over shards and highest wave per game mode', () => {
    expect(calculateWavesCleared(0)).toBe(0);
    expect(calculateWavesCleared(6)).toBe(5);
    expect(calculateGameOverShards({ wave: 6, gameMode: 'CLASSIC', roguePhase: 1 })).toBe(10);
    expect(calculateGameOverShards({ wave: 5, gameMode: 'ROGUELITE', roguePhase: 3 })).toBe(28);
    expect(calculateGameOverHighestWave({ wave: 6, gameMode: 'CLASSIC', roguePhase: 1 })).toBe(6);
    expect(calculateGameOverHighestWave({ wave: 5, gameMode: 'ROGUELITE', roguePhase: 3 })).toBe(
      24,
    );
  });
});
