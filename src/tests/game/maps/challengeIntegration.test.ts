// @vitest-environment node

import { describe, expect, it } from 'vitest';

import { createDeterministicRng } from '../../../game/engine/rng';
import { createInitialEngineState } from '../../../game/engine/state';
import { createInitialUiState, uiReducer } from '../../../game/engine/uiReducer';
import { stepWave } from '../../../game/engine/wave';
import { getDailyChallenge, SECTOR_MODIFIERS } from '../../../game/maps/challenges';
import { INITIAL_PATH } from '../../../game/maps/initialPath';
import { migrateSave } from '../../../game/persistence/migrate';
import { buildRuntimeFromCheckpoint } from '../../../game/persistence/runtime';
import { serializeCheckpoint } from '../../../game/persistence/serialize';
import { validateSave } from '../../../game/persistence/validation';
import { resolveActiveMap } from '../../../game/runtimeSync';

describe('challenge state, persistence, and engine integration', () => {
  it('stores active challenge state on startChallenge and clears on resetGame / factoryReset', () => {
    const daily = getDailyChallenge('2026-12-19');
    const started = uiReducer(createInitialUiState(), {
      type: 'startChallenge',
      challengeId: daily.id,
      seed: daily.seed,
      layout: daily.map.layout,
      modifiers: daily.modifiers,
    });

    expect(started.gameStatus).toBe('playing');
    expect(started.activeChallengeId).toBe('daily-2026-12-19');
    expect(started.activeSectorModifiers).toEqual(daily.modifiers);
    expect(started.runSeed).toBe('daily-2026-12-19');
    expect(started.currentMapIndex).toBe(-1);

    const afterReset = uiReducer(started, { type: 'resetGame' });
    expect(afterReset.activeChallengeId).toBeNull();
    expect(afterReset.activeSectorModifiers).toEqual([]);

    const afterFactory = uiReducer(started, { type: 'factoryReset' });
    expect(afterFactory.activeChallengeId).toBeNull();
    expect(afterFactory.activeSectorModifiers).toEqual([]);
  });

  it('forwards custom and challenge tile modifiers and themeId through resolveActiveMap', () => {
    const daily = getDailyChallenge('2026-12-19');
    const tileModifiers = [{ x: 1, z: 0, type: 'energized' as const }];
    const started = uiReducer(createInitialUiState(), {
      type: 'startChallenge',
      challengeId: daily.id,
      seed: daily.seed,
      layout: daily.map.layout,
      modifiers: daily.modifiers,
      tileModifiers,
      themeId: 'cyber-grid',
    });

    const activeMap = resolveActiveMap(started);
    expect(activeMap.modifiers).toEqual(tileModifiers);
    expect(activeMap.themeId).toBe('cyber-grid');

    const customStarted = uiReducer(createInitialUiState(), {
      type: 'startCustomMap',
      layout: daily.map.layout,
      modifiers: tileModifiers,
      themeId: 'solar-forge',
    });
    const customActiveMap = resolveActiveMap(customStarted);
    expect(customActiveMap.modifiers).toEqual(tileModifiers);
    expect(customActiveMap.themeId).toBe('solar-forge');

    const afterReset = uiReducer(started, { type: 'resetGame' });
    expect(afterReset.customMapModifiers).toBeNull();
    expect(afterReset.customMapThemeId).toBeNull();
  });

  it('persists and restores challenge metadata cleanly across variable map dimensions', () => {
    const daily = getDailyChallenge('2026-12-21');
    const ui = uiReducer(createInitialUiState(), {
      type: 'startChallenge',
      challengeId: daily.id,
      seed: daily.seed,
      layout: daily.map.layout,
      modifiers: daily.modifiers,
    });
    const engine = createInitialEngineState();
    const save = serializeCheckpoint(ui, engine);

    expect(validateSave(save)).toEqual({ ok: true, errors: [] });
    const migrated = migrateSave(save);
    expect(migrated.ok).toBe(true);
    expect(migrated.warnings).toEqual([]);
    expect(migrated.save?.ui.activeChallengeId).toBe(daily.id);
    expect(migrated.save?.ui.activeSectorModifiers).toEqual(daily.modifiers);

    const restored = buildRuntimeFromCheckpoint(migrated.save!, createInitialUiState());
    expect(restored.ui.activeChallengeId).toBe(daily.id);
    expect(restored.ui.activeSectorModifiers).toEqual(daily.modifiers);
  });

  it('remains backward compatible with legacy saves lacking challenge fields', () => {
    const legacySave = {
      schemaVersion: 1,
      timestamp: '2026-01-01T00:00:00.000Z',
      ui: {
        currentMapIndex: 0,
        money: 150,
        lives: 20,
        totalEarned: 0,
        totalSpent: 0,
        researchPoints: 0,
        upgrades: {},
      },
      checkpoint: {
        waveToStart: 1,
        towers: [],
      },
    };

    expect(validateSave(legacySave)).toEqual({ ok: true, errors: [] });
    const migrated = migrateSave(legacySave);
    expect(migrated.ok).toBe(true);
    expect(migrated.warnings).toEqual([]);

    const restored = buildRuntimeFromCheckpoint(migrated.save!, createInitialUiState());
    expect(restored.ui.activeChallengeId).toBeNull();
    expect(restored.ui.activeSectorModifiers).toEqual([]);
  });

  it('applies sector enemy HP, speed, and bounty multipliers in stepWave', () => {
    const baseState = createInitialEngineState();
    const startedBase = stepWave(baseState, INITIAL_PATH, {
      deltaMs: 5000,
      nowMs: 5000,
      rng: createDeterministicRng(42),
    });
    const spawningState = {
      ...baseState,
      wave: startedBase.patch.wave ?? null,
    };

    const firstDelay = spawningState.wave?.timerMs ?? 5000;
    const baseline = stepWave(spawningState, INITIAL_PATH, {
      deltaMs: firstDelay,
      nowMs: 5000 + firstDelay,
      rng: createDeterministicRng(42),
    });
    const mod = SECTOR_MODIFIERS.find((m) => m.id === 'black-market')!;
    const modified = stepWave(
      spawningState,
      INITIAL_PATH,
      {
        deltaMs: firstDelay,
        nowMs: 5000 + firstDelay,
        rng: createDeterministicRng(42),
      },
      {
        enemySpeedMultiplier: mod.enemySpeedMultiplier,
        enemyHpMultiplier: mod.enemyHpMultiplier,
        bountyMultiplier: mod.bountyMultiplier,
      },
    );

    const baseEnemy = baseline.patch.enemies?.[0];
    const modEnemy = modified.patch.enemies?.[0];
    expect(baseEnemy).toBeDefined();
    expect(modEnemy).toBeDefined();
    expect(modEnemy!.hp).toBeCloseTo(baseEnemy!.hp * mod.enemyHpMultiplier, 5);
    expect(modEnemy!.speed!).toBeCloseTo(baseEnemy!.speed! * mod.enemySpeedMultiplier, 5);
    expect(modEnemy!.reward).toBe(Math.floor(baseEnemy!.reward! * mod.bountyMultiplier));
  });
});
