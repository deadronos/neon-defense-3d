import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MAX_LIVES, createInitialUiState, uiReducer } from '../../game/engine/uiReducer';
import {
  META_SCHEMA_VERSION,
  META_STORAGE_KEY_V1,
  META_UPGRADES,
  MetaUpgradeId,
  calculateRunShardReward,
  clearMetaProgression,
  createInitialMetaProgression,
  getMetaBonuses,
  getMetaUpgradeCost,
  getMetaUpgradeTotalSpent,
  loadMetaProgression,
  migrateMetaProgression,
  purchaseMetaUpgrade,
  recordMetaRunReward,
  refundAllMetaUpgrades,
  saveMetaProgression,
  validateMetaProgression,
} from '../../game/metaProgression';
import { createRuntimeStore } from '../../game/stores/runtimeStore';
import { createUiStore } from '../../game/stores/uiStore';
import { getTowerStats } from '../../game/utils';
import { TowerType, UpgradeType } from '../../types';

describe('metaProgression', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('bonuses & baseline parity', () => {
    it('returns zero bonuses when no upgrades are unlocked', () => {
      expect(getMetaBonuses()).toEqual({
        startingCredits: 0,
        maxLives: 0,
        damageMultiplierBonus: 0,
        rangeMultiplierBonus: 0,
        economyMultiplierBonus: 0,
      });
    });

    it('matches baseline getTowerStats when metaUpgrades is empty', () => {
      expect(getTowerStats(TowerType.Basic, 1, { metaUpgrades: {} })).toEqual(
        getTowerStats(TowerType.Basic, 1),
      );
    });

    it('applies damage and range bonuses to getTowerStats', () => {
      const base = getTowerStats(TowerType.Sniper, 1);
      const boosted = getTowerStats(TowerType.Sniper, 1, {
        metaUpgrades: {
          [MetaUpgradeId.TOWER_DAMAGE]: 5, // +15%
          [MetaUpgradeId.TOWER_RANGE]: 5, // +15%
        },
      });
      expect(boosted.damage).toBe(Math.floor(base.damage * 1.15));
      expect(boosted.range).toBeCloseTo(base.range * 1.15);
    });
  });

  describe('shard rewards', () => {
    it('awards 0 shards when 0 waves cleared and not victory', () => {
      expect(
        calculateRunShardReward({ wavesCleared: 0, isVictory: false, gameMode: 'CLASSIC' }),
      ).toBe(0);
    });

    it('awards 2 shards per wave cleared on Classic game over', () => {
      expect(
        calculateRunShardReward({ wavesCleared: 6, isVictory: false, gameMode: 'CLASSIC' }),
      ).toBe(12);
    });

    it('awards wave shards + victory bonus on Classic sector victory', () => {
      expect(
        calculateRunShardReward({ wavesCleared: 10, isVictory: true, gameMode: 'CLASSIC' }),
      ).toBe(35);
    });

    it('awards wave shards + phase bonus in Roguelite mode', () => {
      expect(
        calculateRunShardReward({
          wavesCleared: 10,
          isVictory: false,
          gameMode: 'ROGUELITE',
          roguePhasesCleared: 1,
        }),
      ).toBe(30);
    });
  });

  describe('purchasing, capping, and refunding', () => {
    it('purchases upgrade when shards are sufficient and caps at maxLevel', () => {
      let state = { ...createInitialMetaProgression(), shards: 500 };
      const def = META_UPGRADES.find((u) => u.id === MetaUpgradeId.STARTING_CREDITS)!;

      for (let i = 0; i < def.maxLevel; i += 1) {
        const expectedCost = getMetaUpgradeCost(def.id, i);
        const before = state.shards;
        state = purchaseMetaUpgrade(state, def.id);
        expect(state.shards).toBe(before - expectedCost);
        expect(state.upgrades[def.id]).toBe(i + 1);
      }

      // Further purchase at max level is a no-op
      expect(getMetaUpgradeCost(def.id, def.maxLevel)).toBe(Infinity);
      expect(purchaseMetaUpgrade(state, def.id)).toBe(state);
    });

    it('is a no-op when shards are insufficient', () => {
      const state = { ...createInitialMetaProgression(), shards: 5 };
      expect(purchaseMetaUpgrade(state, MetaUpgradeId.STARTING_CREDITS)).toBe(state);
    });

    it('refunds all spent shards and clears upgrades', () => {
      let state = { ...createInitialMetaProgression(), shards: 100 };
      state = purchaseMetaUpgrade(state, MetaUpgradeId.STARTING_CREDITS); // 10
      state = purchaseMetaUpgrade(state, MetaUpgradeId.STARTING_CREDITS); // 20
      state = purchaseMetaUpgrade(state, MetaUpgradeId.BASE_INTEGRITY); // 12
      expect(state.shards).toBe(58);
      expect(getMetaUpgradeTotalSpent(MetaUpgradeId.STARTING_CREDITS, 2)).toBe(30);

      const refunded = refundAllMetaUpgrades(state);
      expect(refunded.shards).toBe(100);
      expect(refunded.upgrades).toEqual({});
      expect(refundAllMetaUpgrades(refunded)).toBe(refunded);
    });
  });

  describe('persistence, validation, and migration', () => {
    it('saves, loads, and clears meta-progression in localStorage', () => {
      const state = recordMetaRunReward(
        {
          ...createInitialMetaProgression(),
          upgrades: { [MetaUpgradeId.TOWER_DAMAGE]: 2 },
        },
        25,
        8,
      );

      expect(saveMetaProgression(state)).toEqual({ ok: true });
      expect(loadMetaProgression()).toEqual(state);

      clearMetaProgression();
      expect(loadMetaProgression()).toEqual(createInitialMetaProgression());
    });

    it('returns default state for corrupted JSON in localStorage', () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      localStorage.setItem(META_STORAGE_KEY_V1, '{broken json');
      expect(loadMetaProgression()).toEqual(createInitialMetaProgression());
      expect(warnSpy).toHaveBeenCalled();
    });

    it('validates and migrates malformed payloads safely', () => {
      expect(validateMetaProgression(null).ok).toBe(false);

      const valid = createInitialMetaProgression();
      expect(validateMetaProgression(valid)).toEqual({ ok: true, errors: [] });

      const migrated = migrateMetaProgression({
        schemaVersion: 99,
        shards: -5,
        totalShardsEarned: 10,
        runsCompleted: '3',
        highestWave: 12.7,
        upgrades: {
          [MetaUpgradeId.TOWER_DAMAGE]: 99, // clamped to 5
          [MetaUpgradeId.BASE_INTEGRITY]: -2, // clamped to 0 (omitted)
          UNKNOWN_KEY: 4, // stripped
        },
      });

      expect(migrated.ok).toBe(true);
      expect(migrated.state).toEqual({
        schemaVersion: META_SCHEMA_VERSION,
        shards: 0,
        totalShardsEarned: 10,
        runsCompleted: 3,
        highestWave: 12,
        upgrades: {
          [MetaUpgradeId.TOWER_DAMAGE]: 5,
        },
      });
      expect(migrated.warnings.length).toBeGreaterThan(0);
    });
  });

  describe('uiReducer and runtimeStore integration', () => {
    it('applies startingCredits and maxLives bonuses on startGame', () => {
      const initial = {
        ...createInitialUiState(),
        upgrades: { [UpgradeType.GLOBAL_GREED]: 2 }, // +10%
        metaProgression: {
          ...createInitialMetaProgression(),
          upgrades: {
            [MetaUpgradeId.STARTING_CREDITS]: 2, // +30 -> 180 * 1.1 = 198
            [MetaUpgradeId.BASE_INTEGRITY]: 3, // +6 -> 26 lives
          },
        },
      };

      const next = uiReducer(initial, { type: 'startGame' });
      expect(next.money).toBe(198);
      expect(next.lives).toBe(MAX_LIVES + 6);
      expect(next.lastRunShardsAwarded).toBe(0);
    });

    it('awards shards on game over and victory', () => {
      const playing = {
        ...createInitialUiState(),
        gameStatus: 'playing' as const,
        wave: 5,
        lives: 1,
      };

      const lost = uiReducer(playing, {
        type: 'applyEngineEvents',
        events: [{ type: 'LivesLost', amount: 1 }],
      });
      expect(lost.gameStatus).toBe('gameover');
      expect(lost.lastRunShardsAwarded).toBe(8); // 4 waves cleared * 2
      expect(lost.metaProgression.shards).toBe(8);
      expect(lost.metaProgression.runsCompleted).toBe(1);
      expect(lost.metaProgression.highestWave).toBe(5);
    });

    it('uiStore hydrates from localStorage and persists meta purchases', () => {
      saveMetaProgression({
        ...createInitialMetaProgression(),
        shards: 25,
      });

      const uiStore = createUiStore();
      expect(uiStore.getState().ui.metaProgression.shards).toBe(25);

      uiStore.getState().dispatch({
        type: 'purchaseMetaUpgrade',
        upgrade: MetaUpgradeId.STARTING_CREDITS,
      });

      expect(uiStore.getState().ui.metaProgression.shards).toBe(15);
      expect(uiStore.getState().ui.metaProgression.upgrades[MetaUpgradeId.STARTING_CREDITS]).toBe(
        1,
      );
      expect(loadMetaProgression().shards).toBe(15);
    });

    it('runtimeStore hydrates from localStorage and persists meta purchases', () => {
      saveMetaProgression({
        ...createInitialMetaProgression(),
        shards: 25,
      });

      const store = createRuntimeStore();
      expect(store.getState().runtime.ui.metaProgression.shards).toBe(25);

      store.getState().dispatch({
        type: 'uiAction',
        action: { type: 'purchaseMetaUpgrade', upgrade: MetaUpgradeId.STARTING_CREDITS },
      });

      expect(store.getState().runtime.ui.metaProgression.shards).toBe(15);
      expect(
        store.getState().runtime.ui.metaProgression.upgrades[MetaUpgradeId.STARTING_CREDITS],
      ).toBe(1);
      expect(loadMetaProgression().shards).toBe(15);
    });
  });
});
