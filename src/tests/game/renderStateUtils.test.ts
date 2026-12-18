// @vitest-environment node

import { describe, it, expect } from 'vitest';

import type { EngineState } from '../../game/engine/types';
import { TILE_SIZE, MAP_LAYOUTS } from '../../game/maps/mapLayouts';
import { createInitialRenderState, syncRenderState } from '../../game/renderStateUtils';
import { SynergyType, TowerType } from '../../types';
import type { EnemyConfig, EnemyTypeName } from '../../types';

const pathWaypoints = MAP_LAYOUTS[0]
  .map((row, z) => row.map((_, x) => [x, z] as [number, number])[0])
  .filter(Boolean);

describe('renderStateUtils.syncRenderState', () => {
  it('syncs enemies, towers, projectiles, and effects into render state', () => {
    const renderState = createInitialRenderState();
    const enemyTypeMap = new Map<EnemyTypeName, EnemyConfig>([
      ['Drone', { speed: 2.5, hp: 50, shield: 0, reward: 10, color: '#ff0055', scale: 0.4 }],
    ]);

    const engineState: EngineState = {
      enemies: [
        {
          id: 'e1',
          type: 'Drone',
          pathIndex: 0,
          progress: 0.5,
          hp: 50,
        },
      ],
      towers: [
        {
          id: 't1',
          type: 'Basic',
          level: 1,
          gridPosition: [1, 2],
          lastFired: 0,
          activeSynergies: [{ type: SynergyType.TRIANGULATION, partnerId: 't2' }],
        },
      ],
      projectiles: [
        {
          id: 'p1',
          origin: [0, 1, 0],
          targetId: 'e1',
          speed: 1,
          progress: 0.5,
          damage: 10,
          color: '#fff',
          lastTargetPosition: [10, 1, 0],
        },
      ],
      effects: [
        {
          id: 'fx1',
          type: 'death',
          position: [1, 0, 1],
          color: '#fff',
          scale: 1,
          duration: 100,
          createdAt: Date.now(),
        },
      ],
      wave: null,
      idCounters: { enemy: 0, tower: 0, projectile: 0, effect: 0 },
      pendingEvents: [],
    };

    syncRenderState(engineState, renderState, { enemyTypeMap, pathWaypoints, tileSize: TILE_SIZE });

    // Enemies
    expect(renderState.enemies.length).toBe(1);
    const e = renderState.enemies[0];
    expect(e.id).toBe('e1');
    expect(renderState.enemiesById.get('e1')).toBe(e);
    expect(renderState.previousEnemyPositions.has('e1')).toBe(true);

    // Towers & occupancy
    expect(renderState.towers.length).toBe(1);
    const t = renderState.towers[0];
    expect(t.activeSynergies).toEqual(engineState.towers[0].activeSynergies);
    expect(renderState.gridOccupancy.get('1,2')).toBe(t);

    // Projectiles
    expect(renderState.projectiles.length).toBe(1);
    const p = renderState.projectiles[0];
    expect(renderState.projectilePositions.get('p1')).toEqual(p.position);
    expect(renderState.previousProjectilePositions.has('p1')).toBe(true);
    expect(p.lastTargetPosition).toEqual([10, 1, 0]);

    // Effects
    expect(renderState.effects.length).toBe(1);
    expect(renderState.effects[0].type).toBe('death');
  });

  it('removes previous positions when entities are no longer present', () => {
    const renderState = createInitialRenderState();
    const enemyTypeMap = new Map<EnemyTypeName, EnemyConfig>([
      ['Drone', { speed: 2.5, hp: 50, shield: 0, reward: 10, color: '#ff0055', scale: 0.4 }],
    ]);

    const engineStateA: EngineState = {
      enemies: [{ id: 'e1', type: 'Drone', pathIndex: 0, progress: 0.1, hp: 50 }],
      towers: [],
      projectiles: [],
      effects: [],
      wave: null,
      idCounters: { enemy: 0, tower: 0, projectile: 0, effect: 0 },
      pendingEvents: [],
    };
    syncRenderState(engineStateA, renderState, {
      enemyTypeMap,
      pathWaypoints,
      tileSize: TILE_SIZE,
    });
    expect(renderState.previousEnemyPositions.has('e1')).toBe(true);

    // Now sync with empty enemies
    const engineStateB = { ...engineStateA, enemies: [] };
    syncRenderState(engineStateB, renderState, {
      enemyTypeMap,
      pathWaypoints,
      tileSize: TILE_SIZE,
    });

    expect(renderState.enemies.length).toBe(0);
    expect(renderState.previousEnemyPositions.has('e1')).toBe(false);
  });

  it('uses last known target position when the live target is missing', () => {
    const renderState = createInitialRenderState();

    const engineState: EngineState = {
      enemies: [],
      towers: [],
      projectiles: [
        {
          id: 'p1',
          origin: [0, 0, 0],
          targetId: 'missing-target',
          speed: 1,
          progress: 0.5,
          damage: 10,
          color: '#fff',
          lastTargetPosition: [10, 0, 0],
        },
      ],
      effects: [],
      wave: null,
      idCounters: { enemy: 0, tower: 0, projectile: 0, effect: 0 },
      pendingEvents: [],
    };

    syncRenderState(engineState, renderState, {
      enemyTypeMap: new Map<EnemyTypeName, EnemyConfig>(),
      pathWaypoints,
      tileSize: TILE_SIZE,
    });

    expect(renderState.projectiles[0].position).toEqual([5, 0, 0]);
  });

  it('triggers hitFlash when an enemy takes HP or shield damage', () => {
    const renderState = createInitialRenderState();
    const enemyTypeMap = new Map<EnemyTypeName, EnemyConfig>([
      ['Heavy', { speed: 1.5, hp: 100, shield: 50, reward: 20, color: '#ffaa00', scale: 0.6 }],
    ]);

    const baseState: EngineState = {
      enemies: [{ id: 'e1', type: 'Heavy', pathIndex: 0, progress: 0.1, hp: 100, shield: 50 }],
      towers: [],
      projectiles: [],
      effects: [],
      wave: null,
      idCounters: { enemy: 0, tower: 0, projectile: 0, effect: 0 },
      pendingEvents: [],
    };

    syncRenderState(baseState, renderState, {
      enemyTypeMap,
      pathWaypoints,
      tileSize: TILE_SIZE,
    });
    expect(renderState.enemies[0].hitFlash).toBe(0);

    // Shield damage triggers hitFlash
    syncRenderState(
      {
        ...baseState,
        enemies: [{ id: 'e1', type: 'Heavy', pathIndex: 0, progress: 0.2, hp: 100, shield: 30 }],
      },
      renderState,
      { enemyTypeMap, pathWaypoints, tileSize: TILE_SIZE },
    );
    expect(renderState.enemies[0].hitFlash).toBe(1);

    // Reset hitFlash as renderer would
    renderState.enemies[0].hitFlash = 0;

    // HP damage triggers hitFlash
    syncRenderState(
      {
        ...baseState,
        enemies: [{ id: 'e1', type: 'Heavy', pathIndex: 0, progress: 0.3, hp: 75, shield: 30 }],
      },
      renderState,
      { enemyTypeMap, pathWaypoints, tileSize: TILE_SIZE },
    );
    expect(renderState.enemies[0].hitFlash).toBe(1);
  });
});

it('propagates projectile weaponType and tolerates legacy projectiles', () => {
  const renderState = createInitialRenderState();
  const baseState: EngineState = {
    enemies: [],
    towers: [],
    projectiles: [
      {
        id: 'p-typed',
        origin: [0, 0, 0],
        targetId: 'missing',
        speed: 1,
        progress: 0.5,
        damage: 10,
        color: '#fff',
        weaponType: TowerType.Cryo,
        lastTargetPosition: [10, 0, 0],
      },
    ],
    effects: [],
    wave: null,
    idCounters: { enemy: 0, tower: 0, projectile: 0, effect: 0 },
    pendingEvents: [],
  };
  const context = {
    enemyTypeMap: new Map<EnemyTypeName, EnemyConfig>(),
    pathWaypoints,
    tileSize: TILE_SIZE,
  };

  syncRenderState(baseState, renderState, context);
  expect(renderState.projectiles[0].weaponType).toBe(TowerType.Cryo);

  syncRenderState(
    {
      ...baseState,
      projectiles: [{ ...baseState.projectiles[0], id: 'p-legacy', weaponType: undefined }],
    },
    renderState,
    context,
  );
  expect(renderState.projectiles[0].weaponType).toBeUndefined();
});

const makeEnemyState = (enemies: EngineState['enemies']): EngineState => ({
  enemies,
  towers: [],
  projectiles: [],
  effects: [],
  wave: null,
  idCounters: { enemy: 0, tower: 0, projectile: 0, effect: 0 },
  pendingEvents: [],
});

const getRenderedEnemy = (renderState: ReturnType<typeof createInitialRenderState>, id: string) => {
  const enemy = renderState.enemies.find((candidate) => candidate.id === id);
  if (!enemy) throw new Error(`Expected enemy ${id}`);
  return enemy;
};

describe('renderStateUtils enemy headings', () => {
  const enemyTypeMap = new Map<EnemyTypeName, EnemyConfig>([
    ['Drone', { speed: 2, hp: 50, shield: 0, reward: 10, color: '#ff0055', scale: 0.4 }],
    ['Scout', { speed: 3, hp: 30, shield: 0, reward: 8, color: '#00ff88', scale: 0.35 }],
  ]);

  it('updates path-segment headings, stores previous headings, and cleans up inactive ids', () => {
    const renderState = createInitialRenderState();
    const turnPath: readonly [number, number][] = [
      [0, 0],
      [1, 0],
      [1, 1],
    ];
    const context = { enemyTypeMap, pathWaypoints: turnPath, tileSize: TILE_SIZE };

    syncRenderState(
      makeEnemyState([{ id: 'e1', type: 'Drone', pathIndex: 0, progress: 0.5, hp: 50 }]),
      renderState,
      context,
    );
    expect(getRenderedEnemy(renderState, 'e1').heading).toBeCloseTo(Math.PI / 2, 5);
    expect(getRenderedEnemy(renderState, 'e1').position).toEqual([1, 1, 0]);
    expect(renderState.previousEnemyHeadings.get('e1')).toBeCloseTo(Math.PI / 2, 5);

    syncRenderState(
      makeEnemyState([
        { id: 'e1', type: 'Drone', pathIndex: 1, progress: 0.5, hp: 50 },
        { id: 'e2', type: 'Scout', pathIndex: 0, progress: 0, hp: 30 },
      ]),
      renderState,
      context,
    );
    const e1 = getRenderedEnemy(renderState, 'e1');
    expect(e1.position).toEqual([2, 1, 1]);
    expect(e1.heading).toBeCloseTo(0, 5);
    expect(renderState.previousEnemyHeadings.get('e1')).toBeCloseTo(Math.PI / 2, 5);
    expect(renderState.previousEnemyPositions.get('e1')).toEqual([1, 1, 0]);
    expect(renderState.previousEnemyHeadings.get('e2')).toBeCloseTo(Math.PI / 2, 5);

    syncRenderState(
      makeEnemyState([{ id: 'e2', type: 'Scout', pathIndex: 0, progress: 0, hp: 30 }]),
      renderState,
      context,
    );
    expect(renderState.previousEnemyHeadings.has('e1')).toBe(false);
    expect(renderState.previousEnemyHeadings.has('e2')).toBe(true);
    expect(renderState.previousEnemyPositions.has('e1')).toBe(false);
  });

  it('falls back to the previous heading when the current path segment is degenerate', () => {
    const renderState = createInitialRenderState();
    const degeneratePath: readonly [number, number][] = [
      [0, 0],
      [1, 0],
      [1, 0],
    ];
    const context = { enemyTypeMap, pathWaypoints: degeneratePath, tileSize: TILE_SIZE };

    syncRenderState(
      makeEnemyState([{ id: 'e1', type: 'Drone', pathIndex: 0, progress: 1, hp: 50 }]),
      renderState,
      context,
    );
    expect(getRenderedEnemy(renderState, 'e1').heading).toBeCloseTo(Math.PI / 2, 5);

    syncRenderState(
      makeEnemyState([{ id: 'e1', type: 'Drone', pathIndex: 1, progress: 0, hp: 50 }]),
      renderState,
      context,
    );
    expect(getRenderedEnemy(renderState, 'e1').position).toEqual([2, 1, 0]);
    expect(getRenderedEnemy(renderState, 'e1').heading).toBeCloseTo(Math.PI / 2, 5);
    expect(renderState.previousEnemyHeadings.get('e1')).toBeCloseTo(Math.PI / 2, 5);

    const emptyState = createInitialRenderState();
    syncRenderState(
      makeEnemyState([{ id: 'e3', type: 'Drone', pathIndex: 0, progress: 0, hp: 50 }]),
      emptyState,
      { enemyTypeMap, pathWaypoints: [], tileSize: TILE_SIZE },
    );
    expect(getRenderedEnemy(emptyState, 'e3').heading).toBe(0);
  });
});
