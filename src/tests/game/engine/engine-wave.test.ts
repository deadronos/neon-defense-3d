// @vitest-environment node

import { describe, expect, it } from 'vitest';

import { createDeterministicRng } from '../../../game/engine/rng';
import { applyEnginePatch, createInitialEngineState } from '../../../game/engine/state';
import type { EngineTickContext } from '../../../game/engine/types';
import { stepWave } from '../../../game/engine/wave';

const makeContext = (deltaMs: number, seed = 7): EngineTickContext => ({
  deltaMs,
  nowMs: 0,
  rng: createDeterministicRng(seed),
});

const path: [number, number][] = [
  [0, 0],
  [1, 0],
];

describe('engine wave prep and start', () => {
  it('populates nextWavePreview while preparing without mutating composition on start', () => {
    const initial = createInitialEngineState();
    const prepTick = stepWave(initial, path, makeContext(100), { runSeed: 'preview-seed' });

    expect(prepTick.patch.wave?.phase).toBe('preparing');
    const preview = prepTick.patch.wave?.nextWavePreview;
    expect(preview).toBeDefined();
    expect(preview?.wave).toBe(1);
    expect(preview?.totalEnemies).toBeGreaterThan(0);

    const afterPrep = applyEnginePatch(initial, prepTick.patch);
    const started = stepWave(afterPrep, path, makeContext(4900), { runSeed: 'preview-seed' });

    expect(started.events.immediate).toEqual([{ type: 'WaveStarted', wave: 1 }]);
    expect(started.patch.wave?.phase).toBe('spawning');
    expect(started.patch.wave?.archetypeId).toBe(preview?.archetypeId);
    expect(started.patch.wave?.archetypeName).toBe(preview?.archetypeName);
    expect(started.patch.wave?.enemiesRemainingToSpawn).toBe(preview?.totalEnemies);
    expect(started.patch.wave?.nextWavePreview?.wave).toBe(2);
  });

  it('counts down prep time then starts the first wave with a WaveStarted event', () => {
    const initial = createInitialEngineState();
    const result = stepWave(initial, path, makeContext(5000));

    expect(result.events.immediate).toEqual([{ type: 'WaveStarted', wave: 1 }]);
    expect(result.patch.wave?.phase).toBe('spawning');
    expect(result.patch.wave?.archetypeId).toBe('vanguard');
    expect(result.patch.wave?.spawnQueue?.length).toBeGreaterThan(0);
    expect(result.patch.wave?.enemiesRemainingToSpawn).toBe(result.patch.wave?.spawnQueue?.length);
    expect(result.patch.wave?.timerMs).toBe(result.patch.wave?.spawnQueue?.[0]?.delayMs);
  });

  it.each([
    [5, 1],
    [10, 2],
  ])('adds bosses among the normal escorts on wave %i', (wave, bosses) => {
    const state = applyEnginePatch(createInitialEngineState(), {
      wave: {
        wave: wave - 1,
        phase: 'preparing',
        enemiesRemainingToSpawn: 0,
        enemiesAlive: 0,
        timerMs: 0,
        spawnIntervalMs: 1000,
      },
    });

    const result = stepWave(state, path, makeContext(0));

    expect(result.events.immediate).toEqual([{ type: 'WaveStarted', wave }]);
    expect(result.patch.wave?.archetypeId).toBe('boss-assault');
    const expectedTotal = result.patch.wave?.enemiesRemainingToSpawn ?? 0;
    expect(expectedTotal).toBeGreaterThan(bosses);

    const spawn = stepWave(applyEnginePatch(state, result.patch), path, makeContext(100_000));
    const enemies = spawn.patch.enemies ?? [];
    expect(enemies).toHaveLength(expectedTotal);
    expect(enemies.filter((enemy) => enemy.type === 'Titan')).toHaveLength(bosses);
    expect(enemies.filter((enemy) => enemy.type !== 'Titan').length).toBe(expectedTotal - bosses);
    expect(enemies[0]?.type).not.toBe('Titan');
    expect(enemies.at(-1)?.type).not.toBe('Titan');
  });
});

describe('engine wave spawning', () => {
  it.each([
    [5, 1],
    [10, 2],
  ])('emits BossSpawned for each boss spawned on wave %i', (wave, bossCount) => {
    const state = applyEnginePatch(createInitialEngineState(), {
      wave: {
        wave: wave - 1,
        phase: 'preparing',
        enemiesRemainingToSpawn: 0,
        enemiesAlive: 0,
        timerMs: 0,
        spawnIntervalMs: 1000,
      },
    });
    const started = stepWave(state, path, makeContext(0));
    const spawned = stepWave(applyEnginePatch(state, started.patch), path, makeContext(100_000));
    const bosses = (spawned.patch.enemies ?? []).filter((enemy) => enemy.type === 'Titan');

    expect(bosses).toHaveLength(bossCount);
    expect(spawned.events.immediate).toEqual(
      bosses.map((boss) => ({ type: 'BossSpawned', enemyId: boss.id, wave })),
    );
  });

  it('spawns enemies along the wave schedule using deterministic rng and increments id counters', () => {
    let engine = createInitialEngineState();
    const startResult = stepWave(engine, path, makeContext(5000));
    engine = applyEnginePatch(engine, startResult.patch);

    const startedWave = engine.wave!;
    const initialRemaining = startedWave.enemiesRemainingToSpawn;
    const expectedFirstType = startedWave.spawnQueue![0].enemyType;
    const spawnResult = stepWave(engine, path, makeContext(startedWave.timerMs));

    const spawnedList = spawnResult.patch.enemies!;
    expect(spawnedList).toHaveLength(1);
    const spawned = spawnedList[0];
    expect(spawned.id).toBe('enemy-1');
    expect(spawned.type).toBe(expectedFirstType);
    expect(spawned.hp).toBeCloseTo(50);
    expect(spawned.reward).toBe(12);
    expect(spawnResult.patch.idCounters?.enemy).toBe(1);

    const updatedWave = spawnResult.patch.wave!;
    expect(updatedWave.enemiesRemainingToSpawn).toBe(initialRemaining - 1);
    expect(updatedWave.spawnCursor).toBe(1);
    expect(updatedWave.phase).toBe('spawning');
  });
});

describe('engine wave completion', () => {
  it('transitions to preparing after active waves end with no enemies alive', () => {
    const state = applyEnginePatch(createInitialEngineState(), {
      wave: {
        wave: 1,
        phase: 'active',
        enemiesRemainingToSpawn: 0,
        enemiesAlive: 0,
        timerMs: 0,
        spawnIntervalMs: 1000,
      },
    });

    const result = stepWave(state, path, makeContext(100));

    expect(result.patch.wave?.phase).toBe('preparing');
    expect(result.patch.wave?.timerMs).toBe(4900);
    expect(result.patch.wave?.nextWavePreview?.wave).toBe(2);
    expect(result.events.immediate).toEqual([
      {
        type: 'WaveBonusAwarded',
        wave: 1,
        clearBonus: 20,
        noLeakBonus: 13,
        interestBonus: 0,
        totalBonus: 33,
      },
      { type: 'WaveCompleted', wave: 1 },
    ]);
  });

  it('omits no-leak bonus when leaksThisWave > 0 and resets leaks on next wave start', () => {
    const leakedActiveState = applyEnginePatch(createInitialEngineState(), {
      wave: {
        wave: 2,
        phase: 'active',
        enemiesRemainingToSpawn: 0,
        enemiesAlive: 0,
        timerMs: 0,
        spawnIntervalMs: 1000,
        leaksThisWave: 2,
      },
    });

    const completed = stepWave(leakedActiveState, path, makeContext(100), {
      roguePhase: 2,
      currentMoney: 200,
    });

    expect(completed.events.immediate).toEqual([
      {
        type: 'WaveBonusAwarded',
        wave: 2,
        clearBonus: 31,
        noLeakBonus: 0,
        interestBonus: 10,
        totalBonus: 41,
      },
      { type: 'WaveCompleted', wave: 2 },
    ]);

    const afterPrep = applyEnginePatch(leakedActiveState, completed.patch);
    const nextStarted = stepWave(afterPrep, path, makeContext(4900));
    expect(nextStarted.events.immediate).toEqual([{ type: 'WaveStarted', wave: 3 }]);
    expect(nextStarted.patch.wave?.leaksThisWave).toBe(0);
  });

  it('includes pending EnemyKilled rewards in currentMoney when calculating wave-clear interest', () => {
    const activeState = applyEnginePatch(createInitialEngineState(), {
      wave: {
        wave: 2,
        phase: 'active',
        enemiesRemainingToSpawn: 0,
        enemiesAlive: 0,
        timerMs: 0,
        spawnIntervalMs: 1000,
        leaksThisWave: 0,
      },
      pendingEvents: [{ type: 'EnemyKilled', enemyId: 'enemy-last', reward: 100 }],
    });

    const completed = stepWave(activeState, path, makeContext(100), {
      currentMoney: 100,
    });

    const bonusEvent = completed.events.immediate.find(
      (event) => event.type === 'WaveBonusAwarded',
    );
    // 5% interest on (100 currentMoney + 100 pending EnemyKilled reward) = 10
    expect(bonusEvent).toMatchObject({
      type: 'WaveBonusAwarded',
      interestBonus: 10,
    });
  });
});
