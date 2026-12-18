// @vitest-environment node

import { describe, expect, it } from 'vitest';

import { stepProjectiles } from '../../../game/engine/projectile';
import { createInitialEngineState } from '../../../game/engine/state';
import { stepEngine } from '../../../game/engine/step';
import type {
  EngineProjectile,
  EngineEnemy,
  EngineState,
  EngineVector2,
} from '../../../game/engine/types';
import { ProjectileBehavior, TowerType } from '../../../types';

/* eslint-disable max-lines-per-function */

const setupProjectileTest = (
  projectiles: Partial<EngineProjectile>[],
  enemies: Partial<EngineEnemy>[],
) =>
  ({
    ...createInitialEngineState(),
    enemies,
    projectiles,
  }) as unknown as EngineState;

const path: [number, number][] = [
  [0, 0],
  [1, 0],
];

describe('engine stepProjectiles', () => {
  it('shares the last known target position for live projectiles and reuses it while the target is stationary', () => {
    const projectile = {
      id: 'p1',
      origin: [10, 1, 0] as const,
      targetId: 'e1',
      speed: 1,
      progress: 0,
      damage: 1,
    };
    const enemy: Partial<EngineEnemy> = {
      id: 'e1',
      type: 'Drone',
      pathIndex: 0,
      progress: 0,
      hp: 10,
      speed: 1,
    };
    const state = setupProjectileTest([projectile, { ...projectile, id: 'p2' }], [enemy]);
    const context = { deltaMs: 16, nowMs: 16, rng: () => 0.5 };
    const first = stepProjectiles(state, path, context).patch.projectiles ?? [];
    expect(first).toHaveLength(2);
    const position = first[0].lastTargetPosition;
    expect(first[1].lastTargetPosition).toBe(position);

    const second = stepProjectiles({ ...state, projectiles: first }, path, context).patch
      .projectiles;
    expect(second?.[0].lastTargetPosition).toBe(position);

    const movedEnemy = { ...state.enemies[0], progress: 0.5 };
    const moved = stepProjectiles(
      { ...state, projectiles: first, enemies: [movedEnemy] },
      path,
      context,
    ).patch.projectiles;
    expect(moved?.[0].lastTargetPosition).not.toEqual(position);
    expect(position).toEqual([0, 1, 0]);
  });

  it('resolves hits, kills enemies, spawns effects, and defers rewards', () => {
    const state = setupProjectileTest(
      [
        {
          id: 'projectile-1',
          origin: [0, 2, 0] as [number, number, number],
          targetId: 'enemy-1',
          speed: 20,
          progress: 0.99,
          damage: 50,
          color: '#fff',
        },
      ],
      [
        {
          id: 'enemy-1',
          type: 'Drone',
          pathIndex: 0,
          progress: 0,
          hp: 10,
          shield: 0,
          reward: 10,
          color: '#ff0055',
          scale: 0.4,
        },
      ],
    );

    const result = stepProjectiles(
      state,
      path,
      { deltaMs: 100, nowMs: 2000, rng: () => 0.5 },
      { tileSize: 2, greedMultiplier: 1.1 },
    );

    expect(result.patch.projectiles).toEqual([]);
    expect(result.patch.enemies).toEqual([]);
    expect(result.patch.effects).toHaveLength(1);
    expect(result.patch.effects?.[0]?.id).toBe('effect-1');
    expect(result.patch.effects?.[0]?.type).toBe('death');
    expect(result.patch.effects?.[0]?.position).toEqual([0, 1, 0]);
    expect(result.patch.effects?.[0]?.color).toBe('#ff0055');
    expect(result.patch.effects?.[0]?.scale).toBe(0.4);
    expect(result.patch.effects?.[0]?.createdAt).toBe(2);
    expect(result.patch.effects?.[0]?.duration).toBe(0.8);
    expect(result.patch.idCounters).toEqual({ effect: 1 });

    expect(result.events.immediate).toEqual([]);
    expect(result.events.deferred).toEqual([
      { type: 'EnemyKilled', enemyId: 'enemy-1', reward: 11 },
      { type: 'DamageDealt', amount: 50 },
    ]);
  });

  it('applies splash damage to nearby enemies', () => {
    const enemy1: Partial<EngineEnemy> = {
      id: 'enemy-1',
      type: 'Drone',
      pathIndex: 0,
      progress: 0, // Pos [0,0,0]
      hp: 100,
      shield: 0,
      reward: 10,
    };
    const enemy2: Partial<EngineEnemy> = {
      id: 'enemy-2',
      type: 'Drone',
      pathIndex: 0,
      progress: 0.1, // Pos near [0,0,0]. dist = 0.1 * 2 = 0.2
      hp: 100,
      shield: 0,
      reward: 10,
    };

    const state = setupProjectileTest(
      [
        {
          id: 'proj-1',
          origin: [0, 2, 0] as [number, number, number],
          targetId: 'enemy-1',
          speed: 20,
          progress: 0.99,
          damage: 50,
          color: '#fff',
          splashRadius: 1.0,
        },
      ],
      [enemy1, enemy2],
    );

    const result = stepProjectiles(
      state,
      path,
      { deltaMs: 100, nowMs: 2000, rng: () => 0.5 },
      { tileSize: 2 },
    );

    expect(result.patch.enemies).toHaveLength(2);
    expect(result.patch.enemies?.[0].hp).toBe(50);
    expect(result.patch.enemies?.[1].hp).toBe(50);
    expect(result.patch.effects).toHaveLength(3);
    expect(result.patch.effects?.map((effect) => effect.type)).toEqual([
      'splash',
      'hpHit',
      'hpHit',
    ]);
    expect(result.patch.effects?.map((effect) => effect.id)).toEqual([
      'effect-1',
      'effect-2',
      'effect-3',
    ]);
    expect(result.patch.effects?.[0]?.position).toEqual([0, 1, 0]);
    expect(result.patch.effects?.[0]?.color).toBe('#fff');
    expect(result.patch.effects?.[0]?.scale).toBe(1);
    expect(result.patch.idCounters).toEqual({ effect: 3 });
    expect(result.events.deferred).toContainEqual({ type: 'EffectSpawned', effectId: 'effect-1' });
    expect(result.events.deferred).toContainEqual({ type: 'DamageDealt', amount: 100 });
  });

  it('emits splash and death effects when lethal splash damage hits enemies', () => {
    const state = setupProjectileTest(
      [
        {
          id: 'proj-1',
          origin: [0, 2, 0] as [number, number, number],
          targetId: 'enemy-1',
          speed: 20,
          progress: 0.99,
          damage: 50,
          color: '#00ffff',
          splashRadius: 1.0,
        },
      ],
      [
        {
          id: 'enemy-1',
          type: 'Drone',
          pathIndex: 0,
          progress: 0,
          hp: 10,
          shield: 0,
          reward: 10,
          color: '#ff0055',
          scale: 0.4,
        },
        {
          id: 'enemy-2',
          type: 'Drone',
          pathIndex: 0,
          progress: 0.1,
          hp: 100,
          shield: 0,
          reward: 10,
        },
      ],
    );

    const result = stepProjectiles(
      state,
      path,
      { deltaMs: 100, nowMs: 2000, rng: () => 0.5 },
      { tileSize: 2 },
    );

    expect(result.patch.enemies).toHaveLength(1);
    expect(result.patch.enemies?.[0]?.id).toBe('enemy-2');
    expect(result.patch.effects?.map((effect) => effect.type)).toEqual([
      'splash',
      'death',
      'hpHit',
    ]);
    expect(result.patch.effects?.map((effect) => effect.id)).toEqual([
      'effect-1',
      'effect-2',
      'effect-3',
    ]);
    expect(result.patch.effects?.[1]?.position).toEqual([0, 1, 0]);
    expect(result.patch.effects?.[1]?.color).toBe('#ff0055');
    expect(result.patch.effects?.[1]?.scale).toBe(0.4);
    expect(result.patch.idCounters).toEqual({ effect: 3 });
    expect(result.events.deferred).toEqual([
      { type: 'EffectSpawned', effectId: 'effect-1' },
      { type: 'EnemyKilled', enemyId: 'enemy-1', reward: 10 },
      { type: 'DamageDealt', amount: 100 },
    ]);
  });

  it('applies shield damage before HP damage', () => {
    const state = setupProjectileTest(
      [
        {
          id: 'projectile-1',
          origin: [0, 2, 0] as [number, number, number],
          targetId: 'enemy-1',
          speed: 20,
          progress: 0.99,
          damage: 10,
          color: '#fff',
        },
      ],
      [
        {
          id: 'enemy-1',
          type: 'Drone',
          pathIndex: 0,
          progress: 0,
          hp: 100,
          shield: 20,
          reward: 10,
        },
      ],
    );

    const result = stepProjectiles(
      state,
      path,
      { deltaMs: 100, nowMs: 2000, rng: () => 0.5 },
      { tileSize: 2 },
    );

    expect(result.patch.enemies).toHaveLength(1);
    const enemy = result.patch.enemies?.[0];
    expect(enemy?.shield).toBe(10);
    expect(enemy?.hp).toBe(100);
    expect(result.patch.effects).toHaveLength(1);
    expect(result.patch.effects?.[0]?.type).toBe('shieldHit');
    expect(result.patch.effects?.[0]?.id).toBe('effect-1');
    expect(result.patch.effects?.[0]?.color).toBe('#22d3ee');
    expect(result.patch.effects?.[0]?.position).toEqual([0, 1, 0]);
    expect(result.patch.idCounters).toEqual({ effect: 1 });
    expect(result.events.deferred).toContainEqual({ type: 'DamageDealt', amount: 10 });
  });

  it('emits both shieldHit and hpHit for a non-lethal shield split', () => {
    const state = setupProjectileTest(
      [
        {
          id: 'projectile-1',
          origin: [0, 2, 0] as [number, number, number],
          targetId: 'enemy-1',
          speed: 20,
          progress: 0.99,
          damage: 50,
          color: '#fff',
        },
      ],
      [
        {
          id: 'enemy-1',
          type: 'Drone',
          pathIndex: 0,
          progress: 0,
          hp: 100,
          shield: 20,
          reward: 10,
        },
      ],
    );

    const result = stepProjectiles(
      state,
      path,
      { deltaMs: 100, nowMs: 2000, rng: () => 0.5 },
      { tileSize: 2 },
    );

    expect(result.patch.enemies?.[0]?.shield).toBe(0);
    expect(result.patch.enemies?.[0]?.hp).toBe(70);
    expect(result.patch.effects?.map((effect) => effect.type)).toEqual(['shieldHit', 'hpHit']);
    expect(result.patch.effects?.map((effect) => effect.id)).toEqual(['effect-1', 'effect-2']);
    expect(result.patch.effects?.[0]?.position).toEqual([0, 1, 0]);
    expect(result.patch.effects?.[1]?.position).toEqual([0, 1, 0]);
    expect(result.patch.effects?.[1]?.color).toBe('#ffb347');
    expect(result.patch.idCounters).toEqual({ effect: 2 });
    expect(result.events.deferred).toEqual([{ type: 'DamageDealt', amount: 50 }]);
  });

  it('emits shieldHit and death without hpHit when lethal damage breaks a shield', () => {
    const state = setupProjectileTest(
      [
        {
          id: 'projectile-1',
          origin: [0, 2, 0] as [number, number, number],
          targetId: 'enemy-1',
          speed: 20,
          progress: 0.99,
          damage: 20,
          color: '#fff',
        },
      ],
      [
        {
          id: 'enemy-1',
          type: 'Drone',
          pathIndex: 0,
          progress: 0,
          hp: 10,
          shield: 5,
          reward: 10,
          color: '#ff0055',
        },
      ],
    );

    const result = stepProjectiles(
      state,
      path,
      { deltaMs: 100, nowMs: 2000, rng: () => 0.5 },
      { tileSize: 2 },
    );

    expect(result.patch.enemies).toEqual([]);
    expect(result.patch.effects?.map((effect) => effect.type)).toEqual(['shieldHit', 'death']);
    expect(result.patch.effects?.map((effect) => effect.id)).toEqual(['effect-1', 'effect-2']);
    expect(result.patch.idCounters).toEqual({ effect: 2 });
    expect(result.events.deferred).toEqual([
      { type: 'EnemyKilled', enemyId: 'enemy-1', reward: 10 },
      { type: 'DamageDealt', amount: 20 },
    ]);
  });

  it('uses the max freeze duration when multiple hits apply freeze', () => {
    const state = setupProjectileTest(
      [
        {
          id: 'projectile-1',
          origin: [0, 2, 0] as [number, number, number],
          targetId: 'enemy-1',
          speed: 20,
          progress: 0.99,
          damage: 1,
          color: '#fff',
          freezeDuration: 1,
        },
        {
          id: 'projectile-2',
          origin: [0, 2, 0] as [number, number, number],
          targetId: 'enemy-1',
          speed: 20,
          progress: 0.99,
          damage: 1,
          color: '#fff',
          freezeDuration: 2,
        },
      ],
      [
        {
          id: 'enemy-1',
          type: 'Drone',
          pathIndex: 0,
          progress: 0,
          hp: 100,
          shield: 0,
          reward: 10,
          frozen: 0,
        },
      ],
    );

    const result = stepProjectiles(
      state,
      path,
      { deltaMs: 100, nowMs: 2000, rng: () => 0.5 },
      { tileSize: 2 },
    );

    expect(result.patch.enemies).toHaveLength(1);
    expect(result.patch.enemies?.[0]?.frozen).toBe(2);
    expect(result.patch.effects?.map((effect) => effect.type)).toEqual(['hpHit', 'freeze']);
    expect(result.patch.effects?.map((effect) => effect.id)).toEqual(['effect-1', 'effect-2']);
    expect(result.patch.effects?.[1]?.color).toBe('#a5f3fc');
    expect(result.patch.idCounters).toEqual({ effect: 2 });
  });

  it('emits freeze and death when a freezing hit kills an enemy', () => {
    const state = setupProjectileTest(
      [
        {
          id: 'projectile-1',
          origin: [0, 2, 0] as [number, number, number],
          targetId: 'enemy-1',
          speed: 20,
          progress: 0.99,
          damage: 50,
          color: '#fff',
          freezeDuration: 2,
        },
      ],
      [
        {
          id: 'enemy-1',
          type: 'Drone',
          pathIndex: 0,
          progress: 0,
          hp: 10,
          shield: 0,
          reward: 10,
          color: '#ff0055',
        },
      ],
    );

    const result = stepProjectiles(
      state,
      path,
      { deltaMs: 100, nowMs: 2000, rng: () => 0.5 },
      { tileSize: 2 },
    );

    expect(result.patch.enemies).toEqual([]);
    expect(result.patch.effects?.map((effect) => effect.type)).toEqual(['freeze', 'death']);
    expect(result.patch.effects?.map((effect) => effect.id)).toEqual(['effect-1', 'effect-2']);
    expect(result.patch.idCounters).toEqual({ effect: 2 });
    expect(result.events.deferred).toEqual([
      { type: 'EnemyKilled', enemyId: 'enemy-1', reward: 10 },
      { type: 'DamageDealt', amount: 50 },
    ]);
  });

  it('resolves hitscan projectiles immediately in 1 tick with guaranteed hit and FX', () => {
    const longPath: EngineVector2[] = [
      [0, 0],
      [20, 0],
    ];
    const state = setupProjectileTest(
      [
        {
          id: 'sniper-1',
          origin: [0, 2, 0],
          targetId: 'enemy-far',
          speed: 120,
          progress: 0,
          damage: 100,
          color: '#f9f871',
          weaponType: TowerType.Sniper,
          behavior: ProjectileBehavior.Hitscan,
        },
      ],
      [
        {
          id: 'enemy-far',
          type: 'Heavy',
          pathIndex: 0,
          progress: 0.9, // x = 18 with tileSize=1
          hp: 150,
          shield: 0,
          speed: 4,
          reward: 25,
        },
      ],
    );

    // Even with a tiny 1ms delta and far distance, hitscan resolves immediately.
    const result = stepProjectiles(
      state,
      longPath,
      { deltaMs: 1, nowMs: 1000, rng: () => 0.5 },
      { tileSize: 1 },
    );

    expect(result.patch.projectiles).toEqual([]);
    expect(result.patch.enemies?.[0]?.hp).toBe(50);
    expect(result.patch.effects?.[0]?.type).toBe('hpHit');
    expect(result.patch.effects?.[0]?.position).toEqual([18, 1, 0]);
    expect(result.events.deferred).toEqual([{ type: 'DamageDealt', amount: 100 }]);
  });

  it('fires and resolves Sniper hitscan in one stepEngine tick while emitting ProjectileFired and impact effects', () => {
    const longPath: EngineVector2[] = [
      [0, 0],
      [10, 0],
    ];
    const initialState: EngineState = {
      ...createInitialEngineState(),
      enemies: [
        {
          id: 'enemy-1',
          type: 'Drone',
          pathIndex: 0,
          progress: 0.8,
          hp: 50,
          shield: 0,
          speed: 2.5,
          reward: 10,
        },
      ],
      towers: [
        {
          id: 'sniper-tower',
          type: TowerType.Sniper,
          level: 1,
          gridPosition: [0, 0],
          lastFired: 0,
        },
      ],
      wave: {
        wave: 1,
        phase: 'active',
        enemiesRemainingToSpawn: 0,
        enemiesAlive: 1,
        timerMs: 0,
        spawnIntervalMs: 1000,
      },
    };

    const result = stepEngine(
      initialState,
      longPath,
      { deltaMs: 16, nowMs: 3000, rng: () => 0.5 },
      { tileSize: 1 },
    );

    expect(result.state.projectiles).toEqual([]);
    expect(result.state.enemies).toEqual([]);
    expect(result.events.immediate).toContainEqual({
      type: 'ProjectileFired',
      projectileId: 'projectile-1',
      towerId: 'sniper-tower',
      origin: [0, 2, 0],
    });
    expect(result.events.deferred).toContainEqual({
      type: 'EnemyKilled',
      enemyId: 'enemy-1',
      reward: 10,
    });
    expect(result.events.deferred).toContainEqual({ type: 'DamageDealt', amount: 100 });
    expect(result.state.effects.some((fx) => fx.type === 'death')).toBe(true);
  });

  it('applies linear splash falloff from impactPosition using XZ distance', () => {
    const longPath: EngineVector2[] = [
      [0, 0],
      [10, 0],
    ];
    // impactPosition at [2, 1, 0], splashRadius = 4, splashFalloffMin = 0.35, damage = 100.
    // enemy-center at x=2 (dist=0) -> 100% = 100 dmg
    // enemy-mid at x=4 (dist=2, half radius) -> 67.5% = 67.5 dmg
    // enemy-edge at x=6 (dist=4, full radius) -> 35% = 35 dmg
    // enemy-out at x=6.5 (dist=4.5, outside) -> 0 dmg
    const state = setupProjectileTest(
      [
        {
          id: 'missile-1',
          origin: [0, 2, 0],
          targetId: 'enemy-center',
          speed: 13,
          progress: 0.99,
          damage: 100,
          color: '#ff4500',
          weaponType: TowerType.Missile,
          behavior: ProjectileBehavior.Ballistic,
          impactPosition: [2, 1, 0],
          splashRadius: 4,
          splashFalloffMin: 0.35,
        },
      ],
      [
        { id: 'enemy-center', type: 'Heavy', pathIndex: 0, progress: 0.2, hp: 200, shield: 0 },
        { id: 'enemy-mid', type: 'Heavy', pathIndex: 0, progress: 0.4, hp: 200, shield: 0 },
        { id: 'enemy-edge', type: 'Heavy', pathIndex: 0, progress: 0.6, hp: 200, shield: 0 },
        { id: 'enemy-out', type: 'Heavy', pathIndex: 0, progress: 0.65, hp: 200, shield: 0 },
      ],
    );

    const result = stepProjectiles(
      state,
      longPath,
      { deltaMs: 100, nowMs: 2000, rng: () => 0.5 },
      { tileSize: 1 },
    );

    const byId = new Map((result.patch.enemies ?? []).map((e) => [e.id, e] as const));
    expect(byId.get('enemy-center')?.hp).toBeCloseTo(100, 6);
    expect(byId.get('enemy-mid')?.hp).toBeCloseTo(132.5, 6);
    expect(byId.get('enemy-edge')?.hp).toBeCloseTo(165, 6);
    expect(byId.get('enemy-out')?.hp).toBe(200);

    // Splash visual spawns at impactPosition, not target's current or origin pos.
    expect(result.patch.effects?.[0]?.type).toBe('splash');
    expect(result.patch.effects?.[0]?.position).toEqual([2, 1, 0]);
  });

  it('detonates ballistic projectiles at impactPosition and lets fast/dashing enemies dodge', () => {
    const longPath: EngineVector2[] = [
      [0, 0],
      [30, 0],
    ];

    const runBallisticScenario = (dashAfterLaunch: boolean) => {
      let state: EngineState = {
        ...createInitialEngineState(),
        enemies: [
          {
            id: 'scout-1',
            type: 'Scout',
            pathIndex: 0,
            progress: 0.1, // x = 3
            hp: 100,
            shield: 0,
            speed: 4.5,
            abilityCooldown: dashAfterLaunch ? 0.05 : 10,
            abilityActiveTimer: 0,
          },
        ],
        towers: [
          {
            id: 'missile-tower',
            type: TowerType.Missile,
            level: 1,
            gridPosition: [5, 6], // world [5, 0.5, 6] -> in range 7 of x=3..7, flight time ~0.5s
            lastFired: 0,
          },
        ],
      };

      for (let tick = 0; tick < 60; tick += 1) {
        const result = stepEngine(
          state,
          longPath,
          { deltaMs: 16, nowMs: (tick + 1) * 16, rng: () => 0.5 },
          { tileSize: 1 },
        );
        state = result.state;
        // Stop once the first missile has detonated (splash effect spawned).
        if (state.effects.some((fx) => fx.type === 'splash')) {
          break;
        }
      }
      return state;
    };

    const steadyState = runBallisticScenario(false);
    const dashState = runBallisticScenario(true);

    // Steady-speed enemy stays near predicted impactPosition and takes nearly full splash damage.
    expect(steadyState.enemies[0]?.hp).toBeLessThan(65);
    // Dashing enemy surges 3x speed after launch and completely dodges out of blast radius.
    expect(dashState.enemies[0]?.hp).toBe(100);
    // Splash effect still spawns at the predicted impactPosition.
    const splashFx = dashState.effects.find((fx) => fx.type === 'splash');
    expect(splashFx).toBeDefined();
    expect(splashFx?.position[0]).toBeGreaterThan(3);
  });

  it('misses non-splash ballistic shots when the target moves outside hitRadius before impact', () => {
    const longPath: EngineVector2[] = [
      [0, 0],
      [10, 0],
    ];
    const state = setupProjectileTest(
      [
        {
          id: 'ballistic-direct',
          origin: [0, 2, 0],
          targetId: 'enemy-1',
          speed: 13,
          progress: 0.99,
          damage: 80,
          color: '#ff4500',
          behavior: ProjectileBehavior.Ballistic,
          impactPosition: [2, 1, 0],
          hitRadius: 0.75,
        },
      ],
      [
        {
          id: 'enemy-1',
          type: 'Scout',
          pathIndex: 0,
          progress: 0.5, // x = 5, 3 units away from impactPosition [2, 1, 0]
          hp: 100,
          shield: 0,
        },
      ],
    );

    const result = stepProjectiles(
      state,
      longPath,
      { deltaMs: 100, nowMs: 2000, rng: () => 0.5 },
      { tileSize: 1 },
    );

    expect(result.patch.projectiles).toEqual([]);
    expect(result.patch.enemies).toBeUndefined();
    expect(result.patch.effects).toBeUndefined();
    expect(result.events.deferred).toEqual([]);
  });

  it('mitigates unpierced HP damage on armored Heavy/Titan enemies while Sniper ignores armor', () => {
    const state = setupProjectileTest(
      [
        {
          id: 'basic-hit',
          origin: [0, 2, 0],
          targetId: 'heavy-1',
          speed: 20,
          progress: 0.99,
          damage: 20,
          color: '#ff0055',
          weaponType: TowerType.Basic,
        },
        {
          id: 'sniper-hit',
          origin: [0, 2, 0],
          targetId: 'titan-1',
          speed: 120,
          progress: 0,
          damage: 100,
          color: '#f9f871',
          weaponType: TowerType.Sniper,
          behavior: ProjectileBehavior.Hitscan,
        },
      ],
      [
        { id: 'heavy-1', type: 'Heavy', pathIndex: 0, progress: 0, hp: 150, shield: 0 },
        { id: 'titan-1', type: 'Titan', pathIndex: 0, progress: 0.5, hp: 600, shield: 0 },
      ],
    );

    const result = stepProjectiles(
      state,
      path,
      { deltaMs: 100, nowMs: 2000, rng: () => 0.5 },
      { tileSize: 2 },
    );

    const byId = new Map((result.patch.enemies ?? []).map((e) => [e.id, e] as const));
    // Heavy has 25% armor -> Basic 20 dmg deals 15 HP dmg.
    expect(byId.get('heavy-1')?.hp).toBeCloseTo(135, 5);
    // Titan has 35% armor -> Sniper ignores 100% armor and deals full 100 HP dmg.
    expect(byId.get('titan-1')?.hp).toBeCloseTo(500, 5);
    expect(result.events.deferred).toContainEqual({ type: 'DamageDealt', amount: 115 });
  });

  it('applies Cryo 2x shield disruption and carries remaining raw damage through armor', () => {
    const state = setupProjectileTest(
      [
        {
          id: 'cryo-hit',
          origin: [0, 2, 0],
          targetId: 'heavy-1',
          speed: 18,
          progress: 0.99,
          damage: 10,
          color: '#00ffff',
          weaponType: TowerType.Cryo,
          freezeDuration: 2.0,
        },
      ],
      [{ id: 'heavy-1', type: 'Heavy', pathIndex: 0, progress: 0, hp: 150, shield: 12 }],
    );

    // 10 raw dmg * 2.0 shieldMultiplier = 20 shield potential -> breaks 12 shield (consumes 6 raw).
    // Remaining 4 raw dmg against Heavy 25% armor -> 3 HP dmg.
    // Total dealt = 12 + 3 = 15.
    const result = stepProjectiles(
      state,
      path,
      { deltaMs: 100, nowMs: 2000, rng: () => 0.5 },
      { tileSize: 2 },
    );

    const heavy = result.patch.enemies?.[0];
    expect(heavy?.shield).toBe(0);
    expect(heavy?.hp).toBeCloseTo(147, 5);
    expect(heavy?.frozen).toBe(2);
    expect(heavy?.timeSinceLastHit).toBe(0);
    expect(result.events.deferred).toContainEqual({ type: 'DamageDealt', amount: 15 });
  });

  it('applies per-weapon profiles across multiple hits on the same enemy in one tick', () => {
    const state = setupProjectileTest(
      [
        {
          id: 'cryo-1',
          origin: [0, 2, 0],
          targetId: 'heavy-1',
          speed: 18,
          progress: 0.99,
          damage: 5,
          color: '#00ffff',
          weaponType: TowerType.Cryo,
          freezeDuration: 2,
        },
        {
          id: 'basic-1',
          origin: [0, 2, 0],
          targetId: 'heavy-1',
          speed: 24,
          progress: 0.99,
          damage: 20,
          color: '#ff0055',
          weaponType: TowerType.Basic,
        },
      ],
      [{ id: 'heavy-1', type: 'Heavy', pathIndex: 0, progress: 0, hp: 100, shield: 10 }],
    );

    // Cryo 5 dmg * 2 = 10 shield dmg (breaks shield cleanly to 0).
    // Basic 20 dmg vs Heavy 25% armor = 15 HP dmg (hp 100 -> 85).
    const result = stepProjectiles(
      state,
      path,
      { deltaMs: 100, nowMs: 2000, rng: () => 0.5 },
      { tileSize: 2 },
    );

    const heavy = result.patch.enemies?.[0];
    expect(heavy?.shield).toBe(0);
    expect(heavy?.hp).toBeCloseTo(85, 5);
    expect(result.patch.effects?.map((fx) => fx.type)).toEqual(['shieldHit', 'hpHit', 'freeze']);
    expect(result.events.deferred).toEqual([{ type: 'DamageDealt', amount: 25 }]);
  });

  it('stays backward-compatible when weaponType is omitted on armored targets', () => {
    const state = setupProjectileTest(
      [
        {
          id: 'legacy-1',
          origin: [0, 2, 0],
          targetId: 'heavy-1',
          speed: 20,
          progress: 0.99,
          damage: 20,
          color: '#fff',
        },
      ],
      [{ id: 'heavy-1', type: 'Heavy', pathIndex: 0, progress: 0, hp: 100, shield: 0 }],
    );

    const result = stepProjectiles(
      state,
      path,
      { deltaMs: 100, nowMs: 2000, rng: () => 0.5 },
      { tileSize: 2 },
    );

    expect(result.patch.enemies?.[0]?.hp).toBeCloseTo(85, 5);
  });
});
