// @vitest-environment node

import { describe, expect, it } from 'vitest';

import { TOWER_CONFIGS } from '../../../game/config/towerConfigs';
import { createInitialEngineState } from '../../../game/engine/state';
import { stepTowers } from '../../../game/engine/tower';
import type {
  EngineVector2,
  EngineTower,
  EngineEnemy,
  EngineState,
} from '../../../game/engine/types';
import { TowerType } from '../../../types';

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
});
