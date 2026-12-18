// @vitest-environment node

import { describe, expect, it } from 'vitest';

import { stepEnemies } from '../../../game/engine/enemy';
import { stepProjectiles } from '../../../game/engine/projectile';
import { applyEnginePatch, createInitialEngineState } from '../../../game/engine/state';
import type { EngineEnemy } from '../../../game/engine/types';
import { EnemyTypeName, TowerType } from '../../../types';

const baseEnemy = (overrides: Partial<EngineEnemy> = {}): EngineEnemy => ({
  id: 'enemy-1',
  type: 'Drone',
  pathIndex: 0,
  progress: 0,
  hp: 100,
  speed: 2,
  ...overrides,
});

const context = {
  deltaMs: 500,
  nowMs: 0,
  rng: () => 0.5,
};

const path = [
  [0, 0],
  [1, 0],
] as const;

describe('engine stepEnemies', () => {
  it('advances enemies along the path', () => {
    const state = {
      ...createInitialEngineState(),
      enemies: [baseEnemy()],
    };

    const result = stepEnemies(state, path, context, { tileSize: 2 });
    const moved = result.patch.enemies?.[0];

    expect(moved?.progress).toBeCloseTo(0.5, 3);
    expect(moved?.pathIndex).toBe(0);
    expect(result.events.immediate).toEqual([]);
  });

  it('emits life loss with breach details when enemies reach the end', () => {
    const state = {
      ...createInitialEngineState(),
      enemies: [baseEnemy({ progress: 0.9, speed: 4 })],
    };

    const result = stepEnemies(state, path, context, { tileSize: 2 });

    expect(result.patch.enemies).toEqual([]);
    expect(result.events.immediate).toEqual([
      {
        type: 'LivesLost',
        amount: 1,
        source: 'enemy-leak',
        breaches: [{ enemyId: 'enemy-1', enemyType: EnemyTypeName.Drone, leakCost: 1 }],
      },
    ]);
  });

  it.each([
    [EnemyTypeName.Drone, 1],
    [EnemyTypeName.Scout, 1],
    [EnemyTypeName.Heavy, 2],
    [EnemyTypeName.Titan, 5],
  ])('applies configured leakCost for %s (%i lives)', (enemyType, expectedCost) => {
    const state = {
      ...createInitialEngineState(),
      enemies: [baseEnemy({ id: 'leak-1', type: enemyType, progress: 0.95, speed: 4 })],
    };

    const result = stepEnemies(state, path, context, { tileSize: 2 });

    expect(result.events.immediate).toEqual([
      {
        type: 'LivesLost',
        amount: expectedCost,
        source: 'enemy-leak',
        breaches: [{ enemyId: 'leak-1', enemyType, leakCost: expectedCost }],
      },
    ]);
  });

  it('sums leakCost across multiple leaked enemies in one tick', () => {
    const state = {
      ...createInitialEngineState(),
      enemies: [
        baseEnemy({ id: 'e-heavy', type: EnemyTypeName.Heavy, progress: 0.95, speed: 4 }),
        baseEnemy({ id: 'e-titan', type: EnemyTypeName.Titan, progress: 0.95, speed: 4 }),
      ],
    };

    const result = stepEnemies(state, path, context, { tileSize: 2 });

    expect(result.events.immediate).toEqual([
      {
        type: 'LivesLost',
        amount: 7,
        source: 'enemy-leak',
        breaches: [
          { enemyId: 'e-heavy', enemyType: EnemyTypeName.Heavy, leakCost: 2 },
          { enemyId: 'e-titan', enemyType: EnemyTypeName.Titan, leakCost: 5 },
        ],
      },
    ]);
  });

  it('applies dash speed multiplier while the ability is active', () => {
    const state = {
      ...createInitialEngineState(),
      enemies: [baseEnemy({ abilityActiveTimer: 0.5, speed: 0.5 })],
    };

    const result = stepEnemies(state, path, context, { tileSize: 2 });
    const dashed = result.patch.enemies?.[0];

    expect(dashed?.progress).toBeGreaterThan(0.2);
    expect(dashed?.abilityActiveTimer).toBeCloseTo(0, 3);
  });

  it('reduces speed when frozen', () => {
    const state = {
      ...createInitialEngineState(),
      enemies: [baseEnemy({ speed: 4, frozen: 1.0 })],
    };

    // speed 4, delta 0.5s. Normal dist = 2.
    // Frozen 50% => speed 2. dist = 1.
    // path is [0,0]->[1,0], dist 2.
    // progress should be 1/2 = 0.5.

    const result = stepEnemies(state, path, context, { tileSize: 2 });
    const moved = result.patch.enemies?.[0];

    expect(moved?.progress).toBeCloseTo(0.5, 3);
    expect(moved?.frozen).toBeCloseTo(0.5, 3); // 1.0 - 0.5
  });
});

describe('engine stepEnemies fidelity rules', () => {
  it('suppresses active dash and pauses dash cooldown progression while frozen', () => {
    const longPath = [
      [0, 0],
      [10, 0],
    ] as const;

    // Scout with active dash AND pending cooldown gets frozen.
    const state = {
      ...createInitialEngineState(),
      enemies: [
        baseEnemy({
          id: 'scout-1',
          type: EnemyTypeName.Scout,
          speed: 4,
          frozen: 1.0,
          abilityActiveTimer: 0.4,
          abilityCooldown: 1.2,
        }),
      ],
    };

    // Tick 1: delta 0.5s while frozen -> speed is 4 * 0.5 = 2 (not 6!), dist = 1 out of 20 => progress 0.05.
    // Active dash cancelled to 0, cooldown remains paused at 1.2, frozen drops to 0.5.
    const tick1 = stepEnemies(
      state,
      longPath,
      { deltaMs: 500, nowMs: 500, rng: () => 0.5 },
      { tileSize: 2 },
    );
    const afterTick1 = tick1.patch.enemies?.[0];
    expect(afterTick1?.progress).toBeCloseTo(0.05, 5);
    expect(afterTick1?.abilityActiveTimer).toBe(0);
    expect(afterTick1?.abilityCooldown).toBeCloseTo(1.2, 5);
    expect(afterTick1?.frozen).toBeCloseTo(0.5, 5);

    // Tick 2: delta 0.5s while still frozen (frozen was 0.5 > 0) -> cooldown still paused at 1.2.
    const tick2 = stepEnemies(
      applyEnginePatch(state, tick1.patch),
      longPath,
      { deltaMs: 500, nowMs: 1000, rng: () => 0.5 },
      { tileSize: 2 },
    );
    const afterTick2 = tick2.patch.enemies?.[0];
    expect(afterTick2?.frozen).toBe(0);
    expect(afterTick2?.abilityCooldown).toBeCloseTo(1.2, 5);
    expect(afterTick2?.abilityActiveTimer).toBe(0);

    // Tick 3: delta 1.5s now unfrozen -> cooldown resumes (1.2 - 1.5 <= 0) and triggers dash.
    const tick3 = stepEnemies(
      applyEnginePatch(state, tick2.patch),
      longPath,
      { deltaMs: 1500, nowMs: 2500, rng: () => 0.5 },
      { tileSize: 2 },
    );
    const afterTick3 = tick3.patch.enemies?.[0];
    expect(afterTick3?.abilityActiveTimer).toBeCloseTo(0.5, 5);
  });

  it('regenerates shield after out-of-combat delay, caps at maxShield, and resets timer on hit', () => {
    const longPath = [
      [0, 0],
      [20, 0],
    ] as const;

    let state = {
      ...createInitialEngineState(),
      enemies: [
        baseEnemy({
          id: 'heavy-1',
          type: EnemyTypeName.Heavy,
          hp: 150,
          shield: 20,
          maxShield: 50,
          speed: 1,
          shieldRegenDelaySec: 3.0,
          shieldRegenRatePerSec: 10,
          timeSinceLastHit: 0,
        }),
      ],
    };

    // 2.0s elapsed: still below 3.0s delay -> no shield regen yet.
    const step1 = stepEnemies(state, longPath, { deltaMs: 2000, nowMs: 2000, rng: () => 0.5 });
    state = applyEnginePatch(state, step1.patch);
    expect(state.enemies[0]?.shield).toBe(20);
    expect(state.enemies[0]?.timeSinceLastHit).toBeCloseTo(2.0, 5);

    // 2.0s more elapsed (total 4.0s -> 1.0s past 3.0s delay): regenerates 10 * 1.0 = +10 shield => 30.
    const step2 = stepEnemies(state, longPath, { deltaMs: 2000, nowMs: 4000, rng: () => 0.5 });
    state = applyEnginePatch(state, step2.patch);
    expect(state.enemies[0]?.shield).toBeCloseTo(30, 5);

    // Hit by projectile: deals 5 shield damage (30 -> 25) and resets timeSinceLastHit to 0.
    const hitState = {
      ...state,
      projectiles: [
        {
          id: 'p1',
          origin: [0, 1, 0] as const,
          targetId: 'heavy-1',
          speed: 20,
          progress: 0.99,
          damage: 5,
          color: '#fff',
          weaponType: TowerType.Basic,
        },
      ],
    };
    const hitResult = stepProjectiles(hitState, longPath, {
      deltaMs: 100,
      nowMs: 4100,
      rng: () => 0.5,
    });
    state = applyEnginePatch(hitState, hitResult.patch);
    expect(state.enemies[0]?.shield).toBeCloseTo(25, 5);
    expect(state.enemies[0]?.timeSinceLastHit).toBe(0);

    // 2.5s after hit (< 3.0s delay): still no regen.
    const step3 = stepEnemies(state, longPath, { deltaMs: 2500, nowMs: 6600, rng: () => 0.5 });
    state = applyEnginePatch(state, step3.patch);
    expect(state.enemies[0]?.shield).toBeCloseTo(25, 5);

    // 10.0s more elapsed: regenerates and caps cleanly at maxShield (50).
    const step4 = stepEnemies(state, longPath, { deltaMs: 10000, nowMs: 16600, rng: () => 0.5 });
    state = applyEnginePatch(state, step4.patch);
    expect(state.enemies[0]?.shield).toBe(50);
  });
});
