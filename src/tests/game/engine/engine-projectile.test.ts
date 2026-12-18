// @vitest-environment node

import { describe, expect, it } from 'vitest';

import { stepProjectiles } from '../../../game/engine/projectile';
import { createInitialEngineState } from '../../../game/engine/state';
import type { EngineProjectile, EngineEnemy, EngineState } from '../../../game/engine/types';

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
});
