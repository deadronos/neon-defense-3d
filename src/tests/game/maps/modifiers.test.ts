// @vitest-environment node

import { describe, expect, it } from 'vitest';

import { TOWER_CONFIGS } from '../../../game/config/towerConfigs';
import { stepEnemies } from '../../../game/engine/enemy';
import type { EngineTickContext } from '../../../game/engine/step';
import { stepTowers } from '../../../game/engine/tower';
import type { EngineState, EngineVector2 } from '../../../game/engine/types';
import { CLASSIC_MAPS, createMapDefinitionFromLayout } from '../../../game/maps/mapDefinition';
import type { MapDefinition } from '../../../game/maps/mapDefinition';
import { TILE_SIZE } from '../../../game/maps/mapLayouts';
import {
  TILE_MODIFIER_CONFIGS,
  filterCompatibleTileModifiers,
  getEnemyTileModifierEffects,
  getTileModifierAt,
  getTowerModifierBonuses,
  isTileModifierType,
  validateTileModifiers,
} from '../../../game/maps/modifiers';
import { getTowerStats } from '../../../game/utils';
import { TileModifierType, TileType, TowerType } from '../../../types';
import type { TileModifier } from '../../../types';

const makeContext = (deltaMs = 1000, nowMs = 10_000): EngineTickContext => ({
  deltaMs,
  nowMs,
  rng: () => 0.5,
});

const SAMPLE_LAYOUT: number[][] = [
  [0, 0, 0, 0, 0],
  [2, 1, 1, 1, 3],
  [0, 0, 0, 0, 0],
];

const SAMPLE_PATH: readonly EngineVector2[] = [
  [0, 1],
  [1, 1],
  [2, 1],
  [3, 1],
  [4, 1],
];

const makeBaseState = (): EngineState => ({
  enemies: [],
  towers: [],
  projectiles: [],
  effects: [],
  wave: null,
  idCounters: { enemy: 1, tower: 1, projectile: 0, effect: 0 },
  pendingEvents: [],
});

describe('TILE_MODIFIER_CONFIGS and pure helpers', () => {
  it('defines complete configs for every TileModifierType', () => {
    for (const type of Object.values(TileModifierType)) {
      expect(isTileModifierType(type)).toBe(true);
      const cfg = TILE_MODIFIER_CONFIGS[type];
      expect(cfg.label.length).toBeGreaterThan(0);
      expect(cfg.description.length).toBeGreaterThan(0);
      expect(cfg.color.startsWith('#')).toBe(true);
      expect(cfg.damageMultiplier).toBeGreaterThan(0);
      expect(cfg.rangeMultiplier).toBeGreaterThan(0);
      expect(cfg.cooldownMultiplier).toBeGreaterThan(0);
      expect(cfg.enemySpeedMultiplier).toBeGreaterThan(0);
      expect(cfg.enemyDamagePerSec).toBeGreaterThanOrEqual(0);
      expect(typeof cfg.buildable).toBe('boolean');
    }
    expect(isTileModifierType('unknown_mod')).toBe(false);
  });

  it('looks up modifiers and returns neutral bonuses when absent or unknown', () => {
    const modifiers: TileModifier[] = [
      { x: 1, z: 0, type: TileModifierType.Energized },
      { x: 2, z: 0, type: TileModifierType.HighGround },
      { x: 3, z: 0, type: TileModifierType.PowerNode },
      { x: 2, z: 1, type: TileModifierType.Hazard },
    ];

    expect(getTileModifierAt(modifiers, 1, 0)).toEqual({
      x: 1,
      z: 0,
      type: TileModifierType.Energized,
    });
    expect(getTileModifierAt(modifiers, 4, 2)).toBeUndefined();
    expect(getTileModifierAt([{ x: 0, z: 0, type: 'legacy' }], 0, 0)).toBeUndefined();

    expect(getTowerModifierBonuses(modifiers, 1, 0)).toMatchObject({
      damageMultiplier: 1.25,
      rangeMultiplier: 1,
      cooldownMultiplier: 0.9,
    });
    expect(getTowerModifierBonuses(modifiers, 2, 0)).toMatchObject({
      damageMultiplier: 1,
      rangeMultiplier: 1.25,
      cooldownMultiplier: 1,
    });
    expect(getTowerModifierBonuses(modifiers, 3, 0)).toMatchObject({
      damageMultiplier: 1.15,
      rangeMultiplier: 1.15,
      cooldownMultiplier: 1,
    });
    expect(getTowerModifierBonuses(modifiers, 0, 0)).toEqual({
      damageMultiplier: 1,
      rangeMultiplier: 1,
      cooldownMultiplier: 1,
      modifier: undefined,
    });

    expect(getEnemyTileModifierEffects(modifiers, 2, 1)).toMatchObject({
      speedMultiplier: 0.75,
      damagePerSec: 6,
    });
    expect(getEnemyTileModifierEffects(modifiers, 1, 1)).toEqual({
      speedMultiplier: 1,
      damagePerSec: 0,
      modifier: undefined,
    });
  });

  it('validates modifier placement, bounds, types, values, and duplicates', () => {
    const valid: TileModifier[] = [
      { x: 1, z: 0, type: TileModifierType.Energized },
      { x: 2, z: 0, type: TileModifierType.HighGround },
      { x: 3, z: 2, type: TileModifierType.PowerNode },
      { x: 2, z: 1, type: TileModifierType.Hazard },
    ];
    expect(validateTileModifiers(valid, SAMPLE_LAYOUT)).toEqual({ ok: true, errors: [] });
    expect(validateTileModifiers(undefined, SAMPLE_LAYOUT)).toEqual({ ok: true, errors: [] });

    const invalid = [
      { x: 1.5, z: 0, type: TileModifierType.Energized },
      { x: 9, z: 0, type: TileModifierType.Energized },
      { x: 0, z: 0, type: 'bogus' },
      { x: 1, z: 0, type: TileModifierType.HighGround, value: -1 },
      { x: 2, z: 1, type: TileModifierType.Energized }, // Grass-only modifier on Path
      { x: 0, z: 2, type: TileModifierType.Hazard }, // Hazard on Grass
      { x: 1, z: 2, type: TileModifierType.PowerNode },
      { x: 1, z: 2, type: TileModifierType.HighGround }, // Duplicate
    ];
    const result = validateTileModifiers(invalid, SAMPLE_LAYOUT);
    expect(result.ok).toBe(false);
    expect(result.errors.length).toBeGreaterThanOrEqual(7);
  });

  it('ships valid authored modifiers on Sector 01 (CLASSIC_MAPS[0])', () => {
    const sector1 = CLASSIC_MAPS[0];
    expect((sector1.modifiers ?? []).length).toBeGreaterThan(0);
    expect(validateTileModifiers(sector1.modifiers, sector1.layout)).toEqual({
      ok: true,
      errors: [],
    });
  });
});

describe('tower stat application on modified tiles', () => {
  it('applies energized, high_ground, and power_node bonuses in getTowerStats', () => {
    const base = getTowerStats(TowerType.Basic, 1);
    const energized = getTowerStats(TowerType.Basic, 1, {
      tileModifier: { x: 0, z: 0, type: TileModifierType.Energized },
    });
    const highGround = getTowerStats(TowerType.Basic, 1, {
      tileModifier: { x: 0, z: 0, type: TileModifierType.HighGround },
    });
    const powerNode = getTowerStats(TowerType.Basic, 1, {
      tileModifier: { x: 0, z: 0, type: TileModifierType.PowerNode },
    });

    expect(energized.damage).toBe(Math.floor(TOWER_CONFIGS[TowerType.Basic].damage * 1.25));
    expect(energized.cooldown).toBeCloseTo(base.cooldown * 0.9);
    expect(highGround.range).toBeCloseTo(base.range * 1.25);
    expect(powerNode.damage).toBe(Math.floor(TOWER_CONFIGS[TowerType.Basic].damage * 1.15));
    expect(powerNode.range).toBeCloseTo(base.range * 1.15);
  });

  it('applies energized and high_ground modifiers during stepTowers', () => {
    const state: EngineState = {
      ...makeBaseState(),
      enemies: [{ id: 'e1', type: 'Drone', pathIndex: 2, progress: 0, hp: 100 }],
      towers: [
        { id: 't-en', type: TowerType.Basic, level: 1, gridPosition: [2, 0], lastFired: 0 },
        { id: 't-hg', type: TowerType.Basic, level: 1, gridPosition: [0, 0], lastFired: 0 },
      ],
    };
    const modifiers: TileModifier[] = [
      { x: 2, z: 0, type: TileModifierType.Energized },
      { x: 0, z: 0, type: TileModifierType.HighGround },
    ];
    const baseCooldownMs = TOWER_CONFIGS[TowerType.Basic].cooldown * 1000;
    const result = stepTowers(state, SAMPLE_PATH, makeContext(16, 5000), {
      tileSize: TILE_SIZE,
      mapWidth: 5,
      mapHeight: 3,
      tileModifiers: modifiers,
    });

    const energizedProj = result.patch.projectiles?.find((p) => p.origin[0] === 2 * TILE_SIZE);
    const energizedTower = result.patch.towers?.find((t) => t.id === 't-en');
    expect(energizedProj?.damage).toBe(Math.floor(TOWER_CONFIGS[TowerType.Basic].damage * 1.25));
    expect(energizedTower?.cooldownRemainingMs).toBeCloseTo(baseCooldownMs * 0.9);

    // High ground tower at (0,0) targets enemy at (2,1) (dist = sqrt(20) ≈ 4.47) within boosted range
    const hgProj = result.patch.projectiles?.find((p) => p.origin[0] === 0);
    expect(hgProj).toBeDefined();
    expect(hgProj?.targetId).toBe('e1');
  });
});

describe('enemy hazard effects in stepEnemies', () => {
  it('slows enemies and deals non-lethal chip damage clamped to >= 1 hp', () => {
    const modifiers: TileModifier[] = [{ x: 1, z: 1, type: TileModifierType.Hazard }];

    const normalState: EngineState = {
      ...makeBaseState(),
      enemies: [{ id: 'normal', type: 'Drone', pathIndex: 1, progress: 0, hp: 50, speed: 1 }],
    };
    const hazardState: EngineState = {
      ...makeBaseState(),
      enemies: [
        { id: 'hazard', type: 'Drone', pathIndex: 1, progress: 0, hp: 50, speed: 1 },
        { id: 'low-hp', type: 'Drone', pathIndex: 1, progress: 0, hp: 3, speed: 1 },
      ],
    };

    const normalRes = stepEnemies(normalState, SAMPLE_PATH, makeContext(1000), {
      tileSize: TILE_SIZE,
    });
    const hazardRes = stepEnemies(hazardState, SAMPLE_PATH, makeContext(1000), {
      tileSize: TILE_SIZE,
      tileModifiers: modifiers,
    });

    const normalEnemy = normalRes.patch.enemies?.[0];
    const hazardEnemy = hazardRes.patch.enemies?.find((e) => e.id === 'hazard');
    const lowHpEnemy = hazardRes.patch.enemies?.find((e) => e.id === 'low-hp');

    expect(normalEnemy?.progress).toBeCloseTo(0.5);
    expect(hazardEnemy?.progress).toBeCloseTo(0.5 * 0.75);
    expect(hazardEnemy?.hp).toBeCloseTo(44);
    expect(lowHpEnemy?.hp).toBe(1);
    expect(hazardRes.events.immediate).toEqual([]);
  });
});

describe('MapDefinition JSON serialization', () => {
  it('round-trips tile modifier metadata cleanly through JSON', () => {
    const mapDef = createMapDefinitionFromLayout({
      id: 'mod-test',
      name: 'Modifier Test',
      layout: SAMPLE_LAYOUT,
      modifiers: [
        { x: 1, z: 0, type: TileModifierType.Energized, value: 1.25 },
        { x: 2, z: 1, type: TileModifierType.Hazard },
      ],
    });

    const parsed = JSON.parse(JSON.stringify(mapDef)) as MapDefinition;
    expect(parsed.modifiers).toEqual(mapDef.modifiers);
    expect(validateTileModifiers(parsed.modifiers, parsed.layout)).toEqual({
      ok: true,
      errors: [],
    });
  });

  it('filters incompatible, duplicate, and out-of-bounds modifiers in createMapDefinitionFromLayout', () => {
    const rawModifiers = [
      { x: 1, z: 0, type: TileModifierType.Energized }, // valid (Grass)
      { x: 1, z: 0, type: TileModifierType.HighGround }, // duplicate
      { x: 2, z: 1, type: TileModifierType.PowerNode }, // invalid: buildable buff on Path
      { x: 0, z: 0, type: TileModifierType.Hazard }, // invalid: hazard on Grass
      { x: 99, z: 0, type: TileModifierType.Energized }, // out of bounds
      { x: 2, z: 1, type: TileModifierType.Hazard }, // valid (Path)
    ];

    expect(filterCompatibleTileModifiers(rawModifiers, SAMPLE_LAYOUT)).toEqual([
      { x: 1, z: 0, type: TileModifierType.Energized },
      { x: 2, z: 1, type: TileModifierType.Hazard },
    ]);

    const mapDef = createMapDefinitionFromLayout({
      id: 'filtered-test',
      name: 'Filtered Test',
      layout: SAMPLE_LAYOUT,
      modifiers: rawModifiers,
    });
    expect(mapDef.modifiers).toEqual([
      { x: 1, z: 0, type: TileModifierType.Energized },
      { x: 2, z: 1, type: TileModifierType.Hazard },
    ]);
  });
});
