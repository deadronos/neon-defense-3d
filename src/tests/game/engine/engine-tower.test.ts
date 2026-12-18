// @vitest-environment node

import { describe, expect, it } from 'vitest';

import { TOWER_CONFIGS } from '../../../game/config/towerConfigs';
import { distanceSquaredXZ } from '../../../game/engine/math';
import { computeBallisticImpactPosition } from '../../../game/engine/projectile/lead';
import { createInitialEngineState } from '../../../game/engine/state';
import { computeStrongestScore, stepTowers } from '../../../game/engine/tower';
import type {
  EngineVector2,
  EngineTower,
  EngineEnemy,
  EngineState,
} from '../../../game/engine/types';
import { createInitialRuntimeState, runtimeReducer } from '../../../game/stores/runtimeReducer';
import { ProjectileBehavior, TowerType } from '../../../types';

/* eslint-disable max-lines-per-function */

const setupTowerTest = (towers: Partial<EngineTower>[], enemies: Partial<EngineEnemy>[]) =>
  ({
    ...createInitialEngineState(),
    enemies,
    towers,
  }) as unknown as EngineState;

const path: [number, number][] = [
  [0, 0],
  [1, 0],
];

describe('engine stepTowers', () => {
  const basicCooldownMs = TOWER_CONFIGS[TowerType.Basic].cooldown * 1000;
  const aoeCooldownMs =
    Math.max(TOWER_CONFIGS[TowerType.Cryo].cooldown, TOWER_CONFIGS[TowerType.Missile].cooldown) *
    1000;

  it('spawns a projectile with deterministic id counters when an enemy is in range', () => {
    const state = setupTowerTest(
      [
        {
          id: 'tower-1',
          type: TowerType.Basic,
          level: 1,
          gridPosition: [0, 0] as [number, number],
          lastFired: 0,
        },
      ],
      [
        {
          id: 'enemy-1',
          type: 'Drone',
          pathIndex: 0,
          progress: 0,
          hp: 10,
          reward: 10,
          speed: 0,
        },
      ],
    );

    const result = stepTowers(
      state,
      path,
      { deltaMs: 16, nowMs: basicCooldownMs + 1, rng: () => 0.5 },
      { tileSize: 2 },
    );

    expect(result.patch.idCounters).toEqual({ projectile: 1 });
    expect(result.patch.projectiles).toHaveLength(1);
    expect(result.patch.projectiles?.[0]?.id).toBe('projectile-1');
    expect(result.patch.projectiles?.[0]?.targetId).toBe('enemy-1');
    expect(result.patch.projectiles?.[0]?.origin).toEqual([0, 2, 0]);
    expect(result.patch.projectiles?.[0]?.color).toBe('#ff0055');
    expect(result.patch.projectiles?.[0]?.weaponType).toBe(TowerType.Basic);

    expect(result.patch.towers).toHaveLength(1);
    expect(result.patch.towers?.[0]?.targetId).toBe('enemy-1');
    expect(result.patch.towers?.[0]?.lastFired).toBe(basicCooldownMs + 1);
    expect(result.patch.towers?.[0]?.cooldownRemainingMs).toBe(basicCooldownMs);
  });

  it('fires once without burst firing after a large delta tick', () => {
    const state = setupTowerTest(
      [
        {
          id: 'tower-1',
          type: TowerType.Basic,
          level: 1,
          gridPosition: [0, 0] as [number, number],
          lastFired: 0,
          cooldownRemainingMs: 100,
        },
      ],
      [
        {
          id: 'enemy-1',
          type: 'Drone',
          pathIndex: 0,
          progress: 0,
          hp: 10,
          reward: 10,
          speed: 0,
        },
      ],
    );

    const result = stepTowers(
      state,
      path,
      { deltaMs: 5000, nowMs: 5000, rng: () => 0.5 },
      { tileSize: 2 },
    );

    expect(result.patch.projectiles).toHaveLength(1);
    expect(result.patch.towers?.[0]?.lastFired).toBe(5000);
    expect(result.patch.towers?.[0]?.cooldownRemainingMs).toBe(0);
  });

  it('does not fire when the tower is on cooldown and decrements cooldownRemainingMs', () => {
    const state = setupTowerTest(
      [
        {
          id: 'tower-1',
          type: TowerType.Basic,
          level: 1,
          gridPosition: [0, 0] as [number, number],
          lastFired: 0,
          cooldownRemainingMs: basicCooldownMs,
        },
      ],
      [
        {
          id: 'enemy-1',
          type: 'Drone',
          pathIndex: 0,
          progress: 0,
          hp: 10,
          reward: 10,
          speed: 0,
        },
      ],
    );

    const result = stepTowers(
      state,
      path,
      { deltaMs: 16, nowMs: 10_000, rng: () => 0.5 },
      { tileSize: 2 },
    );

    expect(result.patch.projectiles).toBeUndefined();
    expect(result.patch.towers?.[0]?.cooldownRemainingMs).toBe(basicCooldownMs - 16);
    expect(result.patch.idCounters).toBeUndefined();
    expect(result.events.immediate).toEqual([]);
  });

  it.each([
    [undefined, 'enemy-far'],
    ['first', 'enemy-far'],
    ['last', 'enemy-close'],
    ['closest', 'enemy-close'],
    ['strongest', 'enemy-close'],
  ] as const)('targets according to %s priority', (targetingMode, expectedTarget) => {
    const state = setupTowerTest(
      [
        {
          id: 'tower-1',
          type: TowerType.Basic,
          level: 1,
          gridPosition: [0, 0] as [number, number],
          targetingMode,
          lastFired: 0,
        },
      ],
      [
        {
          id: 'enemy-close',
          shield: 100,
          type: 'Drone',
          pathIndex: 0,
          progress: 0,
          hp: 10,
          reward: 10,
          speed: 0,
        },
        {
          id: 'enemy-far',
          type: 'Drone',
          pathIndex: 0,
          progress: 0.5,
          hp: 10,
          reward: 10,
          speed: 0,
        },
      ],
    );

    const result = stepTowers(
      state,
      path,
      { deltaMs: 16, nowMs: basicCooldownMs + 1, rng: () => 0.5 },
      { tileSize: 2 },
    );

    expect(result.patch.projectiles?.[0]?.targetId).toBe(expectedTarget);
    expect(result.patch.towers?.[0]?.targetId).toBe(expectedTarget);
  });

  it('adds freeze or splash metadata based on tower config', () => {
    const state = setupTowerTest(
      [
        {
          id: 'tower-1',
          type: TowerType.Cryo,
          level: 1,
          gridPosition: [0, 0] as [number, number],
          lastFired: 0,
        },
        {
          id: 'tower-2',
          type: TowerType.Missile,
          level: 1,
          gridPosition: [1, 0] as [number, number],
          lastFired: 0,
        },
      ],
      [
        {
          id: 'enemy-1',
          type: 'Drone',
          pathIndex: 0,
          progress: 0,
          hp: 10,
          reward: 10,
          speed: 0,
        },
      ],
    );

    const result = stepTowers(
      state,
      path,
      { deltaMs: 16, nowMs: aoeCooldownMs + 1, rng: () => 0.5 },
      { tileSize: 2 },
    );

    const projectiles = result.patch.projectiles ?? [];
    const cryo = projectiles.find((proj) => proj.id === 'projectile-1');
    const missile = projectiles.find((proj) => proj.id === 'projectile-2');

    expect(cryo?.freezeDuration).toBeGreaterThan(0);
    expect(cryo?.weaponType).toBe(TowerType.Cryo);
    expect(missile?.splashRadius).toBeGreaterThan(0);
    expect(missile?.weaponType).toBe(TowerType.Missile);
  });

  it('tags spawned projectiles with the firing tower type for every weapon', () => {
    const types = [
      TowerType.Basic,
      TowerType.Rapid,
      TowerType.Sniper,
      TowerType.Cryo,
      TowerType.Missile,
    ];
    const state = setupTowerTest(
      types.map((type, index) => ({
        id: `tower-${index}`,
        type,
        level: 1,
        gridPosition: [0, 0] as [number, number],
        lastFired: 0,
      })),
      [
        {
          id: 'enemy-1',
          type: 'Drone',
          pathIndex: 0,
          progress: 0,
          hp: 1000,
          reward: 10,
          speed: 0,
        },
      ],
    );

    const result = stepTowers(
      state,
      path,
      { deltaMs: 16, nowMs: 3000, rng: () => 0.5 },
      { tileSize: 2 },
    );

    expect(result.patch.projectiles?.map((proj) => proj.weaponType)).toEqual(types);
  });

  it('fires at extended range with GLOBAL_RANGE upgrade', () => {
    const longPath: EngineVector2[] = [
      [0, 0],
      [10, 0],
    ];

    // Tower at 0,0. Range 5.
    // We want enemy at ~5.2 distance.
    // Path length is 10 (with tileSize 1).
    // Progress 0.52 => x=5.2.
    // Tower world y=0.5. Enemy world y=0.
    // dx=5.2, dy=0.5. d2 = 27.04 + 0.25 = 27.29.
    // Base Range^2 = 25. No fire.
    // Upgrade 1 (+5%) => Range 5.25. Range^2 = 27.56. Fire.

    const state = setupTowerTest(
      [
        {
          id: 'tower-1',
          type: TowerType.Basic,
          level: 1,
          gridPosition: [0, 0] as [number, number],
          lastFired: 0,
        },
      ],
      [
        {
          id: 'enemy-far',
          type: 'Drone',
          pathIndex: 0,
          progress: 0.52, // 5.2 units along the 10-unit path
          hp: 10,
          reward: 10,
          speed: 0,
        },
      ],
    );

    // 1. Verify no fire without upgrade
    const resultNoUpgrade = stepTowers(
      state,
      longPath,
      { deltaMs: 16, nowMs: basicCooldownMs + 1, rng: () => 0.5 },
      { tileSize: 1 },
    );
    expect(resultNoUpgrade.patch.projectiles).toBeUndefined();

    // 2. Verify fire with upgrade (range + 5% per level)
    const resultWithUpgrade = stepTowers(
      state,
      longPath,
      {
        deltaMs: 16,
        nowMs: basicCooldownMs + 1,
        rng: () => 0.5,
        upgrades: { GLOBAL_RANGE: 1 },
      },
      { tileSize: 1 },
    );

    // Check if it fired
    expect(resultWithUpgrade.patch.projectiles).toHaveLength(1);
    expect(resultWithUpgrade.patch.projectiles?.[0]?.targetId).toBe('enemy-far');
  });

  it('fires on exact fixed-step cadence independent of wall clock nowMs', () => {
    const fixedDeltaMs = (1 / 60) * 1000;
    const rapidCooldownMs = TOWER_CONFIGS[TowerType.Rapid].cooldown * 1000; // 150ms = 9 ticks at 60Hz
    let state = setupTowerTest(
      [
        {
          id: 'tower-1',
          type: TowerType.Rapid,
          level: 1,
          gridPosition: [0, 0] as [number, number],
          lastFired: 99_999,
          cooldownRemainingMs: 0,
        },
      ],
      [
        {
          id: 'enemy-1',
          type: 'Drone',
          pathIndex: 0,
          progress: 0,
          hp: 10_000,
          reward: 10,
          speed: 0,
        },
      ],
    );

    const firedTicks: number[] = [];
    for (let tick = 0; tick < 30; tick += 1) {
      // Hold nowMs at 0 to prove readiness is completely decoupled from wall clock.
      const result = stepTowers(
        state,
        path,
        { deltaMs: fixedDeltaMs, nowMs: 0, rng: () => 0.5 },
        { tileSize: 2 },
      );
      if ((result.patch.projectiles?.length ?? 0) > state.projectiles.length) {
        firedTicks.push(tick);
      }
      state = {
        ...state,
        towers: result.patch.towers ?? state.towers,
        projectiles: result.patch.projectiles ?? state.projectiles,
        idCounters: { ...state.idCounters, ...result.patch.idCounters },
      };
    }

    expect(rapidCooldownMs).toBe(150);
    expect(firedTicks).toEqual([0, 9, 18, 27]);
  });

  it('carries over fractional cooldown remainder without long-term drift', () => {
    // Rapid cooldown is 150ms. At 16ms/tick, 9 ticks = 144ms (+6ms left), 10th tick overshoots by -10ms.
    // Carrying -10ms means next cooldown starts at 140ms (9 ticks = 144ms -> overshoots by -4ms -> 146ms, etc.).
    let state = setupTowerTest(
      [
        {
          id: 'tower-1',
          type: TowerType.Rapid,
          level: 1,
          gridPosition: [0, 0] as [number, number],
          lastFired: 0,
          cooldownRemainingMs: 0,
        },
      ],
      [
        {
          id: 'enemy-1',
          type: 'Drone',
          pathIndex: 0,
          progress: 0,
          hp: 10_000,
          reward: 10,
          speed: 0,
        },
      ],
    );

    const firedTicks: number[] = [];
    for (let tick = 0; tick <= 60; tick += 1) {
      const result = stepTowers(
        state,
        path,
        { deltaMs: 16, nowMs: tick * 16, rng: () => 0.5 },
        { tileSize: 2 },
      );
      if ((result.patch.projectiles?.length ?? 0) > state.projectiles.length) {
        firedTicks.push(tick);
      }
      state = {
        ...state,
        towers: result.patch.towers ?? state.towers,
        projectiles: result.patch.projectiles ?? state.projectiles,
        idCounters: { ...state.idCounters, ...result.patch.idCounters },
      };
    }

    // 60 ticks * 16ms = 960ms -> initial shot at 0 + floor(960 / 150) = 6 more shots => 7 total shots.
    expect(firedTicks).toEqual([0, 10, 19, 29, 38, 47, 57]);
  });

  it('maintains idle-ready state at 0ms without accruing negative debt when no target is in range', () => {
    // Tower starts with 10ms cooldown remaining and no enemies in range.
    let state = setupTowerTest(
      [
        {
          id: 'tower-1',
          type: TowerType.Basic,
          level: 1,
          gridPosition: [0, 0] as [number, number],
          lastFired: 0,
          cooldownRemainingMs: 10,
        },
      ],
      [],
    );

    const idleTick1 = stepTowers(
      state,
      path,
      { deltaMs: 16, nowMs: 16, rng: () => 0.5 },
      { tileSize: 2 },
    );
    expect(idleTick1.patch.towers?.[0]?.cooldownRemainingMs).toBe(0);
    state = { ...state, towers: idleTick1.patch.towers ?? state.towers };

    // Further idle ticks should leave cooldownRemainingMs at 0 with no unnecessary patch allocation.
    const idleTick2 = stepTowers(
      state,
      path,
      { deltaMs: 16, nowMs: 32, rng: () => 0.5 },
      { tileSize: 2 },
    );
    expect(idleTick2.patch.towers).toBeUndefined();

    // Once an enemy enters range, the idle-ready tower fires immediately with a full cooldown.
    state = {
      ...state,
      enemies: [
        {
          id: 'enemy-1',
          type: 'Drone',
          pathIndex: 0,
          progress: 0,
          hp: 100,
          reward: 10,
          speed: 0,
        },
      ],
    };
    const fireTick = stepTowers(
      state,
      path,
      { deltaMs: 16, nowMs: 48, rng: () => 0.5 },
      { tileSize: 2 },
    );
    expect(fireTick.patch.projectiles).toHaveLength(1);
    expect(fireTick.patch.towers?.[0]?.cooldownRemainingMs).toBe(basicCooldownMs);
  });

  it('uses XZ distance for exact range checks, ignoring Y elevation offset', () => {
    // Tower is at y=0.5, enemies are at y=1.0; Basic range is 5.
    expect(distanceSquaredXZ([0, 0.5, 0], [5, 1, 0])).toBe(25);
    expect(distanceSquaredXZ([0, 0.5, 0], [4, 1, 3])).toBe(25);

    const axisPath: EngineVector2[] = [
      [0, 0],
      [10, 0],
    ];
    const diagonalPath: EngineVector2[] = [
      [4, 3],
      [4, 4],
    ];

    // Enemy at exact axis XZ boundary x=5 (3D distance^2 would be 25.25 > 25) IS in range.
    const exactBoundaryState = setupTowerTest(
      [
        {
          id: 'tower-1',
          type: TowerType.Basic,
          level: 1,
          gridPosition: [0, 0],
          lastFired: 0,
        },
      ],
      [
        {
          id: 'enemy-exact',
          type: 'Drone',
          pathIndex: 0,
          progress: 0.5,
          hp: 50,
        },
      ],
    );

    const exactResult = stepTowers(
      exactBoundaryState,
      axisPath,
      { deltaMs: 16, nowMs: basicCooldownMs + 1, rng: () => 0.5 },
      { tileSize: 1 },
    );
    expect(exactResult.patch.projectiles?.[0]?.targetId).toBe('enemy-exact');

    // Enemy at 3-4-5 diagonal XZ boundary (4, 3) => distance 5 IS in range.
    const diagonalState = setupTowerTest(
      [
        {
          id: 'tower-1',
          type: TowerType.Basic,
          level: 1,
          gridPosition: [0, 0],
          lastFired: 0,
        },
      ],
      [
        {
          id: 'enemy-diag',
          type: 'Drone',
          pathIndex: 0,
          progress: 0,
          hp: 50,
        },
      ],
    );

    const diagonalResult = stepTowers(
      diagonalState,
      diagonalPath,
      { deltaMs: 16, nowMs: basicCooldownMs + 1, rng: () => 0.5 },
      { tileSize: 1 },
    );
    expect(diagonalResult.patch.projectiles?.[0]?.targetId).toBe('enemy-diag');

    // Enemy just outside XZ boundary (x=5.01) is NOT in range.
    const outOfRangeState = setupTowerTest(
      [
        {
          id: 'tower-1',
          type: TowerType.Basic,
          level: 1,
          gridPosition: [0, 0],
          lastFired: 0,
        },
      ],
      [
        {
          id: 'enemy-out',
          type: 'Drone',
          pathIndex: 0,
          progress: 0.501,
          hp: 50,
        },
      ],
    );

    const outResult = stepTowers(
      outOfRangeState,
      axisPath,
      { deltaMs: 16, nowMs: basicCooldownMs + 1, rng: () => 0.5 },
      { tileSize: 1 },
    );
    expect(outResult.patch.projectiles).toBeUndefined();
  });

  it('keeps sticky target while alive and in XZ range even if higher-priority enemy enters', () => {
    const longPath: EngineVector2[] = [
      [0, 0],
      [4, 0],
    ];
    // Tick 1: only enemy-a is in range -> tower locks onto enemy-a.
    let state = setupTowerTest(
      [
        {
          id: 'tower-1',
          type: TowerType.Basic,
          level: 1,
          gridPosition: [0, 0],
          targetingMode: 'first',
          lastFired: 0,
        },
      ],
      [
        {
          id: 'enemy-a',
          type: 'Drone',
          pathIndex: 0,
          progress: 0.2,
          hp: 100,
        },
      ],
    );

    const tick1 = stepTowers(
      state,
      longPath,
      { deltaMs: 16, nowMs: 1000, rng: () => 0.5 },
      { tileSize: 1 },
    );
    expect(tick1.patch.projectiles?.[0]?.targetId).toBe('enemy-a');
    expect(tick1.patch.towers?.[0]?.targetId).toBe('enemy-a');
    expect(tick1.patch.towers?.[0]?.lastTargetingMode).toBe('first');

    // Tick 2: enemy-b enters ahead on the path (higher 'first' priority),
    // but tower-1 sticks to enemy-a because enemy-a is alive, in range, and mode is unchanged.
    state = {
      ...state,
      towers: tick1.patch.towers ?? state.towers,
      enemies: [
        ...state.enemies,
        {
          id: 'enemy-b',
          type: 'Drone',
          pathIndex: 0,
          progress: 0.9,
          hp: 100,
        },
      ],
    };

    const tick2 = stepTowers(
      state,
      longPath,
      { deltaMs: basicCooldownMs, nowMs: 2000, rng: () => 0.5 },
      { tileSize: 1 },
    );
    expect(tick2.patch.projectiles?.[0]?.targetId).toBe('enemy-a');
    expect(tick2.patch.towers?.[0]?.targetId).toBe('enemy-a');
  });

  it('re-evaluates targets immediately when sticky target dies or leaves XZ range', () => {
    const longPath: EngineVector2[] = [
      [0, 0],
      [10, 0],
    ];
    let state = setupTowerTest(
      [
        {
          id: 'tower-1',
          type: TowerType.Basic,
          level: 1,
          gridPosition: [0, 0],
          targetingMode: 'first',
          lastFired: 0,
          targetId: 'enemy-a',
          lastTargetingMode: 'first',
        },
      ],
      [
        {
          id: 'enemy-a',
          type: 'Drone',
          pathIndex: 0,
          progress: 0.6, // x = 6 (outside Basic range 5!)
          hp: 100,
        },
        {
          id: 'enemy-b',
          type: 'Drone',
          pathIndex: 0,
          progress: 0.3, // x = 3 (in range)
          hp: 100,
        },
        {
          id: 'enemy-c',
          type: 'Drone',
          pathIndex: 0,
          progress: 0.4, // x = 4 (in range and further along than enemy-b)
          hp: 100,
        },
      ],
    );

    // Sticky target enemy-a moved out of XZ range -> immediately picks enemy-c.
    const outOfRangeTick = stepTowers(
      state,
      longPath,
      { deltaMs: 16, nowMs: 1000, rng: () => 0.5 },
      { tileSize: 1 },
    );
    expect(outOfRangeTick.patch.projectiles?.[0]?.targetId).toBe('enemy-c');
    expect(outOfRangeTick.patch.towers?.[0]?.targetId).toBe('enemy-c');

    // Sticky target enemy-c dies (removed from enemies) -> immediately picks enemy-b.
    state = {
      ...state,
      towers: outOfRangeTick.patch.towers ?? state.towers,
      enemies: state.enemies.filter((e) => e.id === 'enemy-b'),
    };
    const afterDeathTick = stepTowers(
      state,
      longPath,
      { deltaMs: basicCooldownMs, nowMs: 2000, rng: () => 0.5 },
      { tileSize: 1 },
    );
    expect(afterDeathTick.patch.projectiles?.[0]?.targetId).toBe('enemy-b');
    expect(afterDeathTick.patch.towers?.[0]?.targetId).toBe('enemy-b');
  });

  it('breaks sticky targeting immediately when targetingMode changes directly or via runtimeReducer', () => {
    const longPath: EngineVector2[] = [
      [0, 0],
      [4, 0],
    ];
    const state = setupTowerTest(
      [
        {
          id: 'tower-1',
          type: TowerType.Basic,
          level: 1,
          gridPosition: [0, 0],
          targetingMode: 'strongest',
          lastTargetingMode: 'first',
          targetId: 'enemy-weak',
          lastFired: 0,
        },
      ],
      [
        {
          id: 'enemy-weak',
          type: 'Drone',
          pathIndex: 0,
          progress: 0.9,
          hp: 20,
          maxHp: 20,
        },
        {
          id: 'enemy-boss',
          type: 'Titan',
          pathIndex: 0,
          progress: 0.1,
          hp: 600,
          maxHp: 600,
        },
      ],
    );

    const directChangeTick = stepTowers(
      state,
      longPath,
      { deltaMs: 16, nowMs: 1000, rng: () => 0.5 },
      { tileSize: 1 },
    );
    expect(directChangeTick.patch.projectiles?.[0]?.targetId).toBe('enemy-boss');
    expect(directChangeTick.patch.towers?.[0]?.targetId).toBe('enemy-boss');
    expect(directChangeTick.patch.towers?.[0]?.lastTargetingMode).toBe('strongest');

    // Also verify runtimeReducer clears targetId & records lastTargetingMode on mode change.
    const runtime = createInitialRuntimeState();
    const seededRuntime = {
      ...runtime,
      engine: {
        ...runtime.engine,
        towers: [
          {
            id: 'tower-1',
            type: TowerType.Basic,
            level: 1,
            gridPosition: [0, 0] as [number, number],
            lastFired: 0,
            targetingMode: 'first' as const,
            lastTargetingMode: 'first' as const,
            targetId: 'enemy-weak',
          },
        ],
      },
    };
    const updatedRuntime = runtimeReducer(seededRuntime, {
      type: 'setTowerTargetingMode',
      id: 'tower-1',
      mode: 'last',
    });
    expect(updatedRuntime.engine.towers[0]?.targetingMode).toBe('last');
    expect(updatedRuntime.engine.towers[0]?.lastTargetingMode).toBe('last');
    expect(updatedRuntime.engine.towers[0]?.targetId).toBeUndefined();
  });

  it('computes normalized strongest scores favoring high effective HP and healthier ratios', () => {
    // 90%-HP Boss (900/1000 = 855) still beats 100%-HP Basic (100/100 = 100).
    const bossScore = computeStrongestScore({
      id: 'boss',
      type: 'Titan',
      pathIndex: 0,
      progress: 0,
      hp: 700,
      maxHp: 800,
      shield: 200,
      maxShield: 200,
    });
    const basicScore = computeStrongestScore({
      id: 'basic',
      type: 'Drone',
      pathIndex: 0,
      progress: 0,
      hp: 100,
      maxHp: 100,
    });
    expect(bossScore).toBeCloseTo(855, 6);
    expect(basicScore).toBe(100);
    expect(bossScore).toBeGreaterThan(basicScore);

    // Equal remaining effective HP: healthier ratio (100/100 = 100) beats wounded (100/400 = 62.5).
    const healthyScore = computeStrongestScore({
      id: 'healthy',
      type: 'Drone',
      pathIndex: 0,
      progress: 0,
      hp: 100,
      maxHp: 100,
    });
    const woundedScore = computeStrongestScore({
      id: 'wounded',
      type: 'Heavy',
      pathIndex: 0,
      progress: 0,
      hp: 100,
      maxHp: 400,
    });
    expect(healthyScore).toBe(100);
    expect(woundedScore).toBeCloseTo(62.5, 6);
    expect(healthyScore).toBeGreaterThan(woundedScore);

    // Missing maxHp/maxShield falls back gracefully to hp + shield; negative/NaN clamp to 0.
    expect(
      computeStrongestScore({
        id: 'legacy',
        type: 'Drone',
        pathIndex: 0,
        progress: 0,
        hp: 40,
        shield: 15,
      }),
    ).toBe(55);
    expect(
      computeStrongestScore({
        id: 'invalid',
        type: 'Drone',
        pathIndex: 0,
        progress: 0,
        hp: Number.NaN,
        shield: -10,
      }),
    ).toBe(0);
  });

  it('breaks ties deterministically across all 4 targeting modes', () => {
    const branchPath: EngineVector2[] = [
      [0, 0],
      [2, 0],
    ];

    const symmetricPath: EngineVector2[] = [
      [0, 0],
      [2, 0],
      [2, 2],
      [0, 2],
    ];
    // Tower at [1, 1] (tileSize=1).
    // 'early-equidistant' at [1, 0] (distXZ^2 = 1, totalProgress = 0.5).
    // 'late-equidistant' at [1, 2] (distXZ^2 = 1, totalProgress = 2.5).
    const closestTieState = setupTowerTest(
      [
        {
          id: 'tower-closest',
          type: TowerType.Basic,
          level: 1,
          gridPosition: [1, 1],
          targetingMode: 'closest',
          lastFired: 0,
        },
        {
          id: 'tower-strongest',
          type: TowerType.Basic,
          level: 1,
          gridPosition: [1, 1],
          targetingMode: 'strongest',
          lastFired: 0,
        },
        {
          id: 'tower-first',
          type: TowerType.Basic,
          level: 1,
          gridPosition: [1, 1],
          targetingMode: 'first',
          lastFired: 0,
        },
        {
          id: 'tower-last',
          type: TowerType.Basic,
          level: 1,
          gridPosition: [1, 1],
          targetingMode: 'last',
          lastFired: 0,
        },
      ],
      [
        {
          id: 'early-equidistant',
          type: 'Drone',
          pathIndex: 0,
          progress: 0.5,
          hp: 100,
          maxHp: 100,
        },
        {
          id: 'late-equidistant',
          type: 'Drone',
          pathIndex: 2,
          progress: 0.5,
          hp: 100,
          maxHp: 100,
        },
      ],
    );

    const tieResult = stepTowers(
      closestTieState,
      symmetricPath,
      { deltaMs: 16, nowMs: basicCooldownMs + 1, rng: () => 0.5 },
      { tileSize: 1 },
    );

    const targetByTower = new Map(
      (tieResult.patch.towers ?? []).map((t) => [t.id, t.targetId] as const),
    );
    // 'closest' breaks equidistant tie by higher path progress -> 'late-equidistant'.
    expect(targetByTower.get('tower-closest')).toBe('late-equidistant');
    // 'strongest' breaks equal-score tie by higher path progress -> 'late-equidistant'.
    expect(targetByTower.get('tower-strongest')).toBe('late-equidistant');
    // 'first' picks higher progress -> 'late-equidistant'.
    expect(targetByTower.get('tower-first')).toBe('late-equidistant');
    // 'last' picks lower progress -> 'early-equidistant'.
    expect(targetByTower.get('tower-last')).toBe('early-equidistant');

    // Also verify 'first' / 'last' keep existing path logic on branchPath.
    const ratioTieState = setupTowerTest(
      [
        {
          id: 'tower-strongest-ratio',
          type: TowerType.Basic,
          level: 1,
          gridPosition: [0, 0],
          targetingMode: 'strongest',
          lastFired: 0,
        },
      ],
      [
        {
          id: 'wounded-tank',
          type: 'Heavy',
          pathIndex: 0,
          progress: 0.9,
          hp: 100,
          maxHp: 400,
        },
        {
          id: 'full-drone',
          type: 'Drone',
          pathIndex: 0,
          progress: 0.1,
          hp: 100,
          maxHp: 100,
        },
      ],
    );
    const ratioResult = stepTowers(
      ratioTieState,
      branchPath,
      { deltaMs: 16, nowMs: basicCooldownMs + 1, rng: () => 0.5 },
      { tileSize: 1 },
    );
    expect(ratioResult.patch.projectiles?.[0]?.targetId).toBe('full-drone');
  });

  it('assigns per-tower projectile speed, behavior, and ballistic parameters', () => {
    const types = [
      TowerType.Basic,
      TowerType.Rapid,
      TowerType.Sniper,
      TowerType.Cryo,
      TowerType.Missile,
    ] as const;

    const state = setupTowerTest(
      types.map((type, index) => ({
        id: `tower-${index}`,
        type,
        level: 1,
        gridPosition: [0, 0] as [number, number],
        lastFired: 0,
      })),
      [
        {
          id: 'enemy-1',
          type: 'Drone',
          pathIndex: 0,
          progress: 0,
          hp: 1000,
          speed: 2.5,
        },
      ],
    );

    const result = stepTowers(
      state,
      path,
      { deltaMs: 16, nowMs: 3000, rng: () => 0.5 },
      { tileSize: 2 },
    );

    const byWeapon = new Map(
      (result.patch.projectiles ?? []).map((proj) => [proj.weaponType, proj] as const),
    );

    expect(byWeapon.get(TowerType.Basic)?.speed).toBe(
      TOWER_CONFIGS[TowerType.Basic].projectileSpeed,
    );
    expect(byWeapon.get(TowerType.Basic)?.behavior).toBe(ProjectileBehavior.Homing);
    expect(byWeapon.get(TowerType.Basic)?.impactPosition).toBeUndefined();

    expect(byWeapon.get(TowerType.Rapid)?.speed).toBe(
      TOWER_CONFIGS[TowerType.Rapid].projectileSpeed,
    );
    expect(byWeapon.get(TowerType.Rapid)?.behavior).toBe(ProjectileBehavior.Homing);

    expect(byWeapon.get(TowerType.Sniper)?.speed).toBe(
      TOWER_CONFIGS[TowerType.Sniper].projectileSpeed,
    );
    expect(byWeapon.get(TowerType.Sniper)?.behavior).toBe(ProjectileBehavior.Hitscan);

    expect(byWeapon.get(TowerType.Cryo)?.speed).toBe(TOWER_CONFIGS[TowerType.Cryo].projectileSpeed);
    expect(byWeapon.get(TowerType.Cryo)?.behavior).toBe(ProjectileBehavior.Homing);

    const missile = byWeapon.get(TowerType.Missile);
    expect(missile?.speed).toBe(TOWER_CONFIGS[TowerType.Missile].projectileSpeed);
    expect(missile?.behavior).toBe(ProjectileBehavior.Ballistic);
    expect(missile?.splashFalloffMin).toBe(TOWER_CONFIGS[TowerType.Missile].splashFalloffMin);
    expect(missile?.hitRadius).toBe(TOWER_CONFIGS[TowerType.Missile].hitRadius);
    expect(missile?.impactPosition).toBeDefined();
    expect(missile?.impactPosition?.[0]).toBeGreaterThan(0);
    expect(missile?.impactPosition?.[1]).toBe(1);
  });

  it('computes deterministic predictive lead along straight and corner paths', () => {
    const straightPath: EngineVector2[] = [
      [0, 0],
      [20, 0],
    ];
    const movingEnemy: EngineEnemy = {
      id: 'e1',
      type: 'Drone',
      pathIndex: 0,
      progress: 0.25, // x = 5 with tileSize=1
      hp: 100,
      speed: 3,
    };
    const predicted = computeBallisticImpactPosition({
      origin: [5, 2, 2],
      enemy: movingEnemy,
      enemyPos: [5, 1, 0],
      projectileSpeed: 13,
      pathWaypoints: straightPath,
      tileSize: 1,
    });
    expect(predicted[0]).toBeGreaterThan(5);
    expect(predicted[1]).toBe(1);
    expect(predicted[2]).toBe(0);

    // Frozen target receives shorter predictive lead.
    const frozenPredicted = computeBallisticImpactPosition({
      origin: [5, 2, 2],
      enemy: { ...movingEnemy, frozen: 2 },
      enemyPos: [5, 1, 0],
      projectileSpeed: 13,
      pathWaypoints: straightPath,
      tileSize: 1,
    });
    expect(frozenPredicted[0]).toBeGreaterThan(5);
    expect(frozenPredicted[0]).toBeLessThan(predicted[0]);

    // Corner turn: enemy near end of segment [0,0]->[2,0] turns onto [2,0]->[2,10].
    const cornerPath: EngineVector2[] = [
      [0, 0],
      [2, 0],
      [2, 10],
    ];
    const cornerPredicted = computeBallisticImpactPosition({
      origin: [0, 2, 4],
      enemy: { id: 'e2', type: 'Scout', pathIndex: 0, progress: 0.9, hp: 50, speed: 4.5 },
      enemyPos: [1.8, 1, 0],
      projectileSpeed: 13,
      pathWaypoints: cornerPath,
      tileSize: 1,
    });
    expect(cornerPredicted[0]).toBeCloseTo(2, 5);
    expect(cornerPredicted[2]).toBeGreaterThan(0);

    // Clamps cleanly at the final waypoint instead of overshooting off the path.
    const clamped = computeBallisticImpactPosition({
      origin: [0, 2, 0],
      enemy: { id: 'e3', type: 'Scout', pathIndex: 0, progress: 0.99, hp: 50, speed: 10 },
      enemyPos: [19.8, 1, 0],
      projectileSpeed: 13,
      pathWaypoints: straightPath,
      tileSize: 1,
    });
    expect(clamped).toEqual([20, 1, 0]);
  });
});
