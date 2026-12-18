// @vitest-environment node

import { describe, expect, it } from 'vitest';

import { createSeededRng } from '../../../game/engine/rng';
import { applyEnginePatch, createInitialEngineState } from '../../../game/engine/state';
import { stepWave } from '../../../game/engine/wave';
import {
  buildWavePlan,
  calculateThreatBudget,
  getWavePreview,
  WaveArchetypeId,
} from '../../../game/engine/waveDirector';
import { EnemyTypeName } from '../../../types';

const path: [number, number][] = [
  [0, 0],
  [2, 0],
];

describe('waveDirector', () => {
  it('produces multiple distinct archetypes across waves 1-10', () => {
    for (const seed of ['alpha', 'beta', 'gamma', 'delta']) {
      const seenArchetypes = new Set<string>();
      for (let wave = 1; wave <= 10; wave += 1) {
        const plan = buildWavePlan(wave, 1, seed);
        seenArchetypes.add(plan.archetypeId);
        expect(plan.entries.length).toBeGreaterThan(0);
        expect(plan.preview.totalEnemies).toBe(plan.entries.length);
      }
      expect(seenArchetypes.size).toBeGreaterThanOrEqual(3);
      expect(seenArchetypes.has(WaveArchetypeId.Vanguard)).toBe(true);
      expect(seenArchetypes.has(WaveArchetypeId.BossAssault)).toBe(true);
    }
  });

  it('includes bosses and escorts on boss waves (5, 10, 15)', () => {
    for (const [wave, expectedBosses] of [
      [5, 1],
      [10, 2],
      [15, 3],
    ] as const) {
      const plan = buildWavePlan(wave, 1, 'boss-seed');
      expect(plan.archetypeId).toBe(WaveArchetypeId.BossAssault);
      expect(plan.preview.hasBoss).toBe(true);

      const bosses = plan.entries.filter((entry) => entry.isBoss);
      const escorts = plan.entries.filter((entry) => !entry.isBoss);
      expect(bosses).toHaveLength(expectedBosses);
      expect(bosses.every((entry) => entry.enemyType === EnemyTypeName.Titan)).toBe(true);
      expect(escorts.length).toBeGreaterThanOrEqual(expectedBosses + 1);
      expect(plan.entries[0]?.isBoss).toBe(false);
      expect(plan.entries.at(-1)?.isBoss).toBe(false);
    }
  });

  it('scales threat budget monotonically with wave number and roguePhase', () => {
    let previousWaveBudget = 0;
    for (let wave = 1; wave <= 12; wave += 1) {
      const budget = calculateThreatBudget(wave, 1);
      expect(budget).toBeGreaterThan(previousWaveBudget);
      previousWaveBudget = budget;

      const phase2Budget = calculateThreatBudget(wave, 2);
      const phase3Budget = calculateThreatBudget(wave, 3);
      expect(phase2Budget).toBeGreaterThan(budget);
      expect(phase3Budget).toBeGreaterThan(phase2Budget);
    }

    const p1Plan = buildWavePlan(6, 1, 'scale-seed');
    const p3Plan = buildWavePlan(6, 3, 'scale-seed');
    expect(p3Plan.threatBudget).toBeGreaterThan(p1Plan.threatBudget);
    expect(p3Plan.entries.length).toBeGreaterThanOrEqual(p1Plan.entries.length);
  });

  it('is deterministic for the same seed and diverges across seeds', () => {
    const first = buildWavePlan(7, 2, 'seed-one');
    const repeat = buildWavePlan(7, 2, 'seed-one');
    expect(first).toEqual(repeat);

    const waveSequenceA = Array.from({ length: 10 }, (_, idx) =>
      buildWavePlan(idx + 1, 1, 'seed-one').entries.map((e) => e.enemyType),
    );
    const waveSequenceB = Array.from({ length: 10 }, (_, idx) =>
      buildWavePlan(idx + 1, 1, 'seed-two').entries.map((e) => e.enemyType),
    );
    expect(waveSequenceA).not.toEqual(waveSequenceB);
  });

  it('getWavePreview does not mutate simulation RNG state and matches spawned enemies', () => {
    const runSeed = 'hud-match-seed';
    const simRng = createSeededRng(runSeed);
    const baselineRng = createSeededRng(runSeed);

    // Calling getWavePreview repeatedly must not touch simRng
    const preview1 = getWavePreview(1, 1, runSeed);
    const preview4 = getWavePreview(4, 1, runSeed);
    const preview5 = getWavePreview(5, 1, runSeed);
    expect(simRng()).toBe(baselineRng());

    let state = createInitialEngineState();

    for (let wave = 1; wave <= 6; wave += 1) {
      const expectedPreview = getWavePreview(wave, 1, runSeed);

      // Tick during preparing and verify EngineWaveState.nextWavePreview matches
      const prepStep = stepWave(state, path, { deltaMs: 100, nowMs: 0, rng: simRng }, { runSeed });
      state = applyEnginePatch(state, prepStep.patch);
      expect(state.wave?.phase).toBe('preparing');
      expect(state.wave?.nextWavePreview).toEqual(expectedPreview);

      // Start the wave
      const startStep = stepWave(
        state,
        path,
        { deltaMs: 5000, nowMs: 100, rng: simRng },
        { runSeed },
      );
      state = applyEnginePatch(state, startStep.patch);
      expect(state.wave?.phase).toBe('spawning');
      expect(state.wave?.archetypeId).toBe(expectedPreview.archetypeId);

      // Spawn the entire wave and verify actual spawned enemy composition matches preview
      const spawnStep = stepWave(
        state,
        path,
        { deltaMs: 200_000, nowMs: 200, rng: simRng },
        { runSeed },
      );
      state = applyEnginePatch(state, spawnStep.patch);

      const counts: Partial<Record<EnemyTypeName, number>> = {};
      for (const enemy of state.enemies) {
        counts[enemy.type] = (counts[enemy.type] ?? 0) + 1;
      }
      expect(state.enemies).toHaveLength(expectedPreview.totalEnemies);
      expect(counts).toEqual(expectedPreview.countsByType);
      expect(state.enemies.some((e) => e.type === EnemyTypeName.Titan)).toBe(
        expectedPreview.hasBoss,
      );

      // Clear enemies to advance to next wave
      state = applyEnginePatch(state, { enemies: [] });
      const clearStep = stepWave(
        state,
        path,
        { deltaMs: 100, nowMs: 300, rng: simRng },
        { runSeed },
      );
      state = applyEnginePatch(state, clearStep.patch);
      expect(state.wave?.phase).toBe('preparing');
    }

    expect(preview1.wave).toBe(1);
    expect(preview4.wave).toBe(4);
    expect(preview5.hasBoss).toBe(true);
  });

  it('matches EngineWaveState.nextWavePreview with spawned composition even without runSeed', () => {
    const rng = createSeededRng('no-run-seed');
    let state = createInitialEngineState();

    const prep = stepWave(state, path, { deltaMs: 100, nowMs: 0, rng });
    state = applyEnginePatch(state, prep.patch);
    const preview = state.wave?.nextWavePreview;
    expect(preview).toBeDefined();

    const started = stepWave(state, path, { deltaMs: 5000, nowMs: 100, rng });
    state = applyEnginePatch(state, started.patch);

    const spawned = stepWave(state, path, { deltaMs: 200_000, nowMs: 200, rng });
    const counts: Partial<Record<EnemyTypeName, number>> = {};
    for (const enemy of spawned.patch.enemies ?? []) {
      counts[enemy.type] = (counts[enemy.type] ?? 0) + 1;
    }

    expect(spawned.patch.enemies).toHaveLength(preview!.totalEnemies);
    expect(counts).toEqual(preview!.countsByType);
  });
});
