// @vitest-environment node

import { describe, expect, it } from 'vitest';

import {
  BASE_WAVE_CLEAR_BONUS,
  MAX_WAVE_INTEREST_BONUS,
  NO_LEAK_BASE_BONUS,
  NO_LEAK_BONUS_PER_WAVE,
  WAVE_CLEAR_BONUS_PER_WAVE,
  calculateWaveClearBonus,
  formatWaveIncomeDetails,
} from '../../../game/engine/economy';
import type { EngineEvent } from '../../../game/engine/events';
import { createSeededRng } from '../../../game/engine/rng';
import { applyEnginePatch, createInitialEngineState } from '../../../game/engine/state';
import { stepEngine } from '../../../game/engine/step';
import type { EngineTower } from '../../../game/engine/types';
import { INITIAL_PATH } from '../../../game/maps/initialPath';
import { TILE_SIZE } from '../../../game/maps/mapLayouts';
import { TowerType } from '../../../types';

const runWaveOneSimulation = (seed: string, towers: EngineTower[]) => {
  const rng = createSeededRng(seed);
  let state = applyEnginePatch(createInitialEngineState(), { towers });
  const events: EngineEvent[] = [];

  for (let tick = 0; tick < 600; tick += 1) {
    const result = stepEngine(
      state,
      INITIAL_PATH,
      { deltaMs: 100, nowMs: tick * 100, rng },
      { tileSize: TILE_SIZE, greedMultiplier: 1, currentMoney: 100, runSeed: seed },
    );
    state = result.state;
    events.push(...result.events.immediate, ...result.events.deferred);
    if (events.some((event) => event.type === 'WaveCompleted' && event.wave === 1)) {
      break;
    }
  }

  return { state, events };
};

describe('calculateWaveClearBonus', () => {
  it('scales clear and no-leak bonuses linearly with wave for clean waves', () => {
    const w1 = calculateWaveClearBonus({ wave: 1, leaksThisWave: 0 });
    const w5 = calculateWaveClearBonus({ wave: 5, leaksThisWave: 0 });

    expect(w1).toEqual({
      clearBonus: BASE_WAVE_CLEAR_BONUS + WAVE_CLEAR_BONUS_PER_WAVE,
      noLeakBonus: NO_LEAK_BASE_BONUS + NO_LEAK_BONUS_PER_WAVE,
      interestBonus: 0,
      totalBonus:
        BASE_WAVE_CLEAR_BONUS +
        WAVE_CLEAR_BONUS_PER_WAVE +
        NO_LEAK_BASE_BONUS +
        NO_LEAK_BONUS_PER_WAVE,
    });

    expect(w5).toEqual({
      clearBonus: BASE_WAVE_CLEAR_BONUS + 5 * WAVE_CLEAR_BONUS_PER_WAVE,
      noLeakBonus: NO_LEAK_BASE_BONUS + 5 * NO_LEAK_BONUS_PER_WAVE,
      interestBonus: 0,
      totalBonus:
        BASE_WAVE_CLEAR_BONUS +
        5 * WAVE_CLEAR_BONUS_PER_WAVE +
        NO_LEAK_BASE_BONUS +
        5 * NO_LEAK_BONUS_PER_WAVE,
    });
  });

  it('omits no-leak bonus when at least one enemy leaked during the wave', () => {
    const clean = calculateWaveClearBonus({ wave: 4, leaksThisWave: 0, currentMoney: 100 });
    const leaked = calculateWaveClearBonus({ wave: 4, leaksThisWave: 2, currentMoney: 100 });

    expect(clean.noLeakBonus).toBeGreaterThan(0);
    expect(leaked.noLeakBonus).toBe(0);
    expect(leaked.clearBonus).toBe(clean.clearBonus);
    expect(leaked.interestBonus).toBe(clean.interestBonus);
    expect(leaked.totalBonus).toBe(clean.clearBonus + clean.interestBonus);
  });

  it('scales bonuses with roguePhase and greedMultiplier and caps bank interest', () => {
    const base = calculateWaveClearBonus({
      wave: 4,
      roguePhase: 1,
      leaksThisWave: 0,
      currentMoney: 200,
      greedMultiplier: 1,
    });
    const scaled = calculateWaveClearBonus({
      wave: 4,
      roguePhase: 3,
      leaksThisWave: 0,
      currentMoney: 10_000,
      greedMultiplier: 1.2,
    });

    expect(base.interestBonus).toBe(10);
    expect(scaled.clearBonus).toBeGreaterThan(base.clearBonus);
    expect(scaled.noLeakBonus).toBeGreaterThan(base.noLeakBonus);
    expect(scaled.interestBonus).toBe(MAX_WAVE_INTEREST_BONUS);
  });

  it('returns zero bonuses for invalid or wave <= 0 inputs', () => {
    expect(calculateWaveClearBonus({ wave: 0 })).toEqual({
      clearBonus: 0,
      noLeakBonus: 0,
      interestBonus: 0,
      totalBonus: 0,
    });
    expect(calculateWaveClearBonus({ wave: Number.NaN, currentMoney: -50 })).toEqual({
      clearBonus: 0,
      noLeakBonus: 0,
      interestBonus: 0,
      totalBonus: 0,
    });
  });
});

describe('formatWaveIncomeDetails', () => {
  it('formats active income components and omits zero optional bonuses', () => {
    expect(
      formatWaveIncomeDetails({
        killIncome: 72,
        clearBonus: 20,
        noLeakBonus: 13,
        interestBonus: 5,
      }),
    ).toBe('Kills +$72 · Clear +$20 · Perfect +$13 · Interest +$5');

    expect(
      formatWaveIncomeDetails({
        killIncome: 40,
        clearBonus: 20,
        noLeakBonus: 0,
        interestBonus: 0,
      }),
    ).toBe('Kills +$40 · Clear +$20');
  });
});

describe('deterministic wave-clear bonus simulation', () => {
  it('replays identical WaveBonusAwarded events for the same seed and distinguishes clean vs leaked waves', () => {
    const defenseTowers: EngineTower[] = [
      { id: 't1', type: TowerType.Basic, level: 3, gridPosition: [2, 0], lastFired: 0 },
      { id: 't2', type: TowerType.Basic, level: 3, gridPosition: [2, 2], lastFired: 0 },
      { id: 't3', type: TowerType.Rapid, level: 2, gridPosition: [4, 2], lastFired: 0 },
    ];

    const cleanA = runWaveOneSimulation('economy-seed-1', defenseTowers);
    const cleanB = runWaveOneSimulation('economy-seed-1', defenseTowers);
    const leaked = runWaveOneSimulation('economy-seed-1', []);

    const cleanBonusA = cleanA.events.find((event) => event.type === 'WaveBonusAwarded');
    const cleanBonusB = cleanB.events.find((event) => event.type === 'WaveBonusAwarded');
    const leakedBonus = leaked.events.find((event) => event.type === 'WaveBonusAwarded');

    expect(cleanBonusA).toBeDefined();
    expect(cleanBonusA).toEqual(cleanBonusB);
    expect(cleanBonusA).toMatchObject({
      type: 'WaveBonusAwarded',
      wave: 1,
      clearBonus: 20,
      noLeakBonus: 13,
      interestBonus: 5,
      totalBonus: 38,
    });

    expect(leakedBonus).toMatchObject({
      type: 'WaveBonusAwarded',
      wave: 1,
      clearBonus: 20,
      noLeakBonus: 0,
      interestBonus: 5,
      totalBonus: 25,
    });
  });
});
