// @vitest-environment node

import { describe, expect, it } from 'vitest';

import {
  SECTOR_MODIFIERS,
  aggregateSectorModifiers,
  calculateChallengeScore,
  getDailyChallenge,
  getSectorOptions,
  toUtcDateKey,
} from '../../../game/maps/challenges';
import { MAP_THEMES } from '../../../game/render/mapThemes';
import { MAP_TOPOLOGIES } from '../../../game/wfc/generateMap';

const VALID_MODIFIER_IDS = new Set(SECTOR_MODIFIERS.map((m) => m.id));
const VALID_THEME_IDS = new Set(MAP_THEMES.map((t) => t.id));
const VALID_TOPOLOGIES = new Set<string>(MAP_TOPOLOGIES);

describe('challenges module', () => {
  it('normalizes dates and ISO strings to UTC YYYY-MM-DD keys', () => {
    expect(toUtcDateKey('2026-12-19')).toBe('2026-12-19');
    expect(toUtcDateKey(new Date('2026-12-19T00:00:01Z'))).toBe('2026-12-19');
    expect(toUtcDateKey(new Date('2026-12-19T23:59:59Z'))).toBe('2026-12-19');
  });

  it('produces identical daily challenges for identical UTC date inputs', () => {
    const a = getDailyChallenge('2026-12-19');
    const b = getDailyChallenge(new Date('2026-12-19T14:30:00Z'));

    expect(a.dateKey).toBe('2026-12-19');
    expect(a.seed).toBe('daily-2026-12-19');
    expect(a.id).toBe(a.seed);
    expect(a).toEqual(b);

    expect(a.modifiers.length).toBeGreaterThanOrEqual(1);
    expect(a.modifiers.length).toBeLessThanOrEqual(2);
    expect(new Set(a.modifiers.map((m) => m.id)).size).toBe(a.modifiers.length);
    for (const mod of a.modifiers) {
      expect(VALID_MODIFIER_IDS.has(mod.id)).toBe(true);
    }
    expect(VALID_THEME_IDS.has(a.themeId)).toBe(true);
    expect(VALID_TOPOLOGIES.has(a.topology)).toBe(true);
    expect(a.map.width).toBe(a.width);
    expect(a.map.height).toBe(a.height);
  });

  it('varies daily challenges across different dates', () => {
    const samples = Array.from({ length: 7 }, (_, i) =>
      getDailyChallenge(`2026-12-${String(10 + i).padStart(2, '0')}`),
    );
    const uniqueSeeds = new Set(samples.map((s) => s.seed));
    const uniqueLayouts = new Set(samples.map((s) => JSON.stringify(s.map.layout)));
    const uniqueThemes = new Set(samples.map((s) => s.themeId));

    expect(uniqueSeeds.size).toBe(7);
    expect(uniqueLayouts.size).toBeGreaterThan(1);
    expect(uniqueThemes.size).toBeGreaterThan(1);
  });

  it('returns 3 distinct deterministic sector options for a given index and seed', () => {
    const first = getSectorOptions(0, 'run-alpha');
    const repeat = getSectorOptions(0, 'run-alpha');
    const nextSector = getSectorOptions(1, 'run-alpha');

    expect(first).toHaveLength(3);
    expect(first).toEqual(repeat);
    expect(first.map((o) => o.id)).not.toEqual(nextSector.map((o) => o.id));
    expect(new Set(first.map((o) => o.id)).size).toBe(3);
    expect(new Set(first.map((o) => o.topology)).size).toBe(3);
    expect(new Set(first.map((o) => o.themeId)).size).toBe(3);

    for (const option of first) {
      expect(option.modifiers.length).toBeGreaterThanOrEqual(1);
      expect(option.modifiers.length).toBeLessThanOrEqual(2);
      expect(option.bonusRpMultiplier).toBeGreaterThanOrEqual(1);
      expect(option.bonusBountyMultiplier).toBe(option.multipliers.bountyMultiplier);
    }
  });

  it('aggregates sector modifiers with neutral 1.0 defaults', () => {
    expect(aggregateSectorModifiers()).toEqual({
      enemySpeedMultiplier: 1,
      bountyMultiplier: 1,
      enemyHpMultiplier: 1,
    });
    expect(aggregateSectorModifiers([])).toEqual({
      enemySpeedMultiplier: 1,
      bountyMultiplier: 1,
      enemyHpMultiplier: 1,
    });

    const overclocked = SECTOR_MODIFIERS.find((m) => m.id === 'overclocked');
    const armored = SECTOR_MODIFIERS.find((m) => m.id === 'armored-plating');
    expect(overclocked).toBeDefined();
    expect(armored).toBeDefined();
    expect(aggregateSectorModifiers([overclocked!, armored!])).toEqual({
      enemySpeedMultiplier: 1.2,
      bountyMultiplier: 1.38,
      enemyHpMultiplier: 1.25,
    });
  });

  it('calculates leaderboard-ready challenge scores deterministically', () => {
    const base = calculateChallengeScore({
      wavesCleared: 10,
      livesRemaining: 20,
      totalCurrencyEarned: 1000,
      totalDamageDealt: 5000,
      isVictory: true,
    });
    expect(base.waveScore).toBe(2500);
    expect(base.livesBonus).toBe(1000);
    expect(base.economyBonus).toBe(650);
    expect(base.modifierMultiplier).toBe(1);
    expect(base.totalScore).toBe(5150);
    expect(base.grade).toBe('S');

    const modified = calculateChallengeScore({
      wavesCleared: 10,
      livesRemaining: 20,
      totalCurrencyEarned: 1000,
      totalDamageDealt: 5000,
      modifiers: [SECTOR_MODIFIERS[0]],
      isVictory: true,
    });
    expect(modified.totalScore).toBeGreaterThan(base.totalScore);
    expect(modified.modifierMultiplier).toBe(1.2);

    const low = calculateChallengeScore({
      wavesCleared: 1,
      livesRemaining: 0,
      totalCurrencyEarned: 50,
      totalDamageDealt: 100,
      isVictory: false,
    });
    expect(low.grade).toBe('D');
  });
});
