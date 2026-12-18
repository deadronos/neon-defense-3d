// @vitest-environment node

import { describe, it, expect } from 'vitest';

import { TOWER_CONFIGS } from '../../game/config/towerConfigs';
import { MetaUpgradeId } from '../../game/metaProgression';
import { calculateSynergies } from '../../game/synergies';
import {
  calculateTowerRefundValue,
  calculateTowerTotalInvestment,
  getPlacementPreviewStats,
  getTowerStats,
} from '../../game/utils';
import { TowerType, UpgradeType, SynergyType } from '../../types';

describe('getTowerStats', () => {
  it('calculates base stats for level 1 tower without upgrades', () => {
    const stats = getTowerStats(TowerType.Basic, 1);
    const base = TOWER_CONFIGS[TowerType.Basic];
    expect(stats.damage).toBe(base.damage);
    expect(stats.range).toBe(base.range);
    expect(stats.cooldown).toBe(base.cooldown);
    expect(stats.upgradeCost).toBe(Math.floor(base.cost * 0.55));
  });

  it('scales stats with level', () => {
    const stats = getTowerStats(TowerType.Basic, 2);
    const base = TOWER_CONFIGS[TowerType.Basic];
    // damage: base * (1 + (2-1)*0.25) = base * 1.25
    expect(stats.damage).toBe(Math.floor(base.damage * Math.pow(1.5, 2 - 1)));
    // range: base * (1 + (2-1)*0.1) = base * 1.1
    expect(stats.range).toBe(base.range * 1.1);
    // cooldown: base * (1 - (2-1)*0.05) = base * 0.95
    expect(stats.cooldown).toBeCloseTo(base.cooldown * 0.95);
  });

  it('applies global damage upgrade', () => {
    const upgrades = { [UpgradeType.GLOBAL_DAMAGE]: 2 }; // 10% increase
    const stats = getTowerStats(TowerType.Basic, 1, { upgrades });
    const base = TOWER_CONFIGS[TowerType.Basic];

    expect(stats.damage).toBeCloseTo(base.damage * 1.1);
  });

  it('applies global range upgrade', () => {
    const upgrades = { [UpgradeType.GLOBAL_RANGE]: 4 }; // 20% increase
    const stats = getTowerStats(TowerType.Basic, 1, { upgrades });
    const base = TOWER_CONFIGS[TowerType.Basic];

    expect(stats.range).toBeCloseTo(base.range * 1.2);
  });

  it('applies SYNCHRONIZED_FIRE synergy (reduces cooldown)', () => {
    const synergies = [{ type: SynergyType.SYNCHRONIZED_FIRE, partnerId: 'ally-1' }];
    const stats = getTowerStats(TowerType.Basic, 1, { activeSynergies: synergies });
    const base = TOWER_CONFIGS[TowerType.Basic];

    expect(stats.cooldown).toBeCloseTo(base.cooldown / 1.15);
  });

  it('applies TRIANGULATION synergy (range + damage)', () => {
    const synergies = [{ type: SynergyType.TRIANGULATION, partnerId: 'ally-1' }];
    const stats = getTowerStats(TowerType.Basic, 1, { activeSynergies: synergies });
    const base = TOWER_CONFIGS[TowerType.Basic];

    expect(stats.damage).toBeCloseTo(base.damage * 1.1);
    expect(stats.range).toBeCloseTo(base.range * 1.2);
  });

  it('applies COVER_FIRE_SOURCE and COVER_FIRE_RECEIVER synergies', () => {
    const src = [{ type: SynergyType.COVER_FIRE_SOURCE, partnerId: 'ally-1' }];
    const rcv = [{ type: SynergyType.COVER_FIRE_RECEIVER, partnerId: 'ally-1' }];
    const base = TOWER_CONFIGS[TowerType.Basic];

    const sstats = getTowerStats(TowerType.Basic, 1, { activeSynergies: src });
    expect(sstats.damage).toBeCloseTo(base.damage * 1.1);

    const rstats = getTowerStats(TowerType.Basic, 1, { activeSynergies: rcv });
    expect(rstats.range).toBeCloseTo(base.range * 1.05);
  });

  it('stacks multiple synergies correctly', () => {
    const synergies = [
      { type: SynergyType.SYNCHRONIZED_FIRE, partnerId: 'ally-1' },
      { type: SynergyType.TRIANGULATION, partnerId: 'ally-2' },
    ];
    const stats = getTowerStats(TowerType.Basic, 1, { activeSynergies: synergies });
    const base = TOWER_CONFIGS[TowerType.Basic];

    expect(stats.damage).toBeCloseTo(base.damage * 1.1);
    expect(stats.range).toBeCloseTo(base.range * 1.2);
    expect(stats.cooldown).toBeCloseTo(base.cooldown / 1.15);
  });

  it('enforces cooldown lower bound before applying fireRate multiplier', () => {
    // level high enough to trigger the relative cooldown floor
    const highLevel = 20;
    const statsNoSynergy = getTowerStats(TowerType.Basic, highLevel);
    expect(statsNoSynergy.cooldown).toBeCloseTo(0.4);

    const synergies = [{ type: SynergyType.SYNCHRONIZED_FIRE, partnerId: 'ally-1' }];
    const statsWithSynergy = getTowerStats(TowerType.Basic, highLevel, {
      activeSynergies: synergies,
    });
    // clamp happens to 0.4 then divided by 1.15
    expect(statsWithSynergy.cooldown).toBeCloseTo(0.4 / 1.15);
  });

  it('calculates cumulative tower investment and pro-rated refund value', () => {
    const base = TOWER_CONFIGS[TowerType.Basic];
    const totalLevel1 = calculateTowerTotalInvestment(TowerType.Basic, 1);
    const totalLevel2 = calculateTowerTotalInvestment(TowerType.Basic, 2);

    expect(totalLevel1).toBe(base.cost);
    expect(totalLevel2).toBe(base.cost + Math.floor(base.cost * 0.55));
    expect(calculateTowerRefundValue(TowerType.Basic, 2)).toBe(Math.floor(totalLevel2 * 0.7));
  });
});

it('rewards Cryo and Missile adjacency and scales both effects with tower level', () => {
  const synergies = calculateSynergies([
    { id: 'cryo', type: TowerType.Cryo, gridPosition: [0, 0] },
    { id: 'missile', type: TowerType.Missile, gridPosition: [0, 1] },
  ]);
  for (const [id, type] of [
    ['cryo', TowerType.Cryo],
    ['missile', TowerType.Missile],
  ] as const) {
    const activeSynergies = synergies.get(id);
    expect(activeSynergies?.[0]?.type).toBe(SynergyType.SHATTER);
    expect(getTowerStats(type, 1, { activeSynergies }).damage).toBeGreaterThan(
      getTowerStats(type, 1).damage,
    );
  }
  expect(getTowerStats(TowerType.Cryo, 2).freezeDuration).toBe(2.4);
  expect(getTowerStats(TowerType.Missile, 2).splashRadius).toBeCloseTo(3.45);
});

describe('getPlacementPreviewStats', () => {
  const sniperBase = TOWER_CONFIGS[TowerType.Sniper];

  it('returns level-1 stats with no adjacency synergies', () => {
    const stats = getPlacementPreviewStats(TowerType.Sniper, 1, 1, []);
    expect(stats.range).toBe(sniperBase.range);
    expect(stats.damage).toBe(sniperBase.damage);
  });

  it('applies Triangulation range and damage for an adjacent Sniper', () => {
    const stats = getPlacementPreviewStats(TowerType.Sniper, 1, 1, [
      { id: 'ally', type: TowerType.Sniper, gridPosition: [2, 1] },
    ]);
    expect(stats.range).toBeCloseTo(sniperBase.range * 1.2);
    expect(stats.damage).toBeCloseTo(Math.floor(sniperBase.damage * 1.1));
  });

  it('applies Cover Fire receiver range when placing next to a Basic tower', () => {
    const stats = getPlacementPreviewStats(TowerType.Sniper, 1, 1, [
      { id: 'basic', type: TowerType.Basic, gridPosition: [1, 2] },
    ]);
    expect(stats.range).toBeCloseTo(sniperBase.range * 1.05);
  });

  it('applies Cover Fire source damage when placing a Basic tower next to any tower', () => {
    const base = TOWER_CONFIGS[TowerType.Basic];
    const stats = getPlacementPreviewStats(TowerType.Basic, 1, 1, [
      { id: 'rapid', type: TowerType.Rapid, gridPosition: [0, 1] },
    ]);
    expect(stats.damage).toBeCloseTo(Math.floor(base.damage * 1.1));
  });

  it('ignores non-orthogonal towers', () => {
    const stats = getPlacementPreviewStats(TowerType.Sniper, 1, 1, [
      { id: 'ally', type: TowerType.Sniper, gridPosition: [2, 2] },
    ]);
    expect(stats.range).toBe(sniperBase.range);
  });

  it('includes global upgrades and meta bonuses with prospective synergies', () => {
    const stats = getPlacementPreviewStats(
      TowerType.Sniper,
      1,
      1,
      [{ id: 'ally', type: TowerType.Sniper, gridPosition: [0, 1] }],
      { [UpgradeType.GLOBAL_RANGE]: 4, [UpgradeType.GLOBAL_DAMAGE]: 2 },
      { [MetaUpgradeId.TOWER_RANGE]: 2, [MetaUpgradeId.TOWER_DAMAGE]: 1 },
    );
    // range: 1 + 0.2 (global) + 0.06 (meta) + 0.2 (Triangulation)
    expect(stats.range).toBeCloseTo(sniperBase.range * 1.46);
    // damage: 1 + 0.1 (global) + 0.03 (meta) + 0.1 (Triangulation)
    expect(stats.damage).toBeCloseTo(Math.floor(sniperBase.damage * 1.23));
  });

  it('does not mutate the input tower list and tolerates preview-id collisions', () => {
    const towers = [
      { id: '__placement_preview__', type: TowerType.Sniper, gridPosition: [2, 1] as const },
    ];
    const snapshot = JSON.parse(JSON.stringify(towers));
    const stats = getPlacementPreviewStats(TowerType.Sniper, 1, 1, towers);
    expect(stats.range).toBeCloseTo(sniperBase.range * 1.2);
    expect(towers).toEqual(snapshot);
  });
});
