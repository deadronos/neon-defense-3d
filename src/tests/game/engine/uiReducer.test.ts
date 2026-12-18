// @vitest-environment node

import { describe, expect, it } from 'vitest';

import { uiReducer, createInitialUiState } from '../../../game/engine/uiReducer';
import { EnemyTypeName, TowerType, UpgradeType } from '../../../types';

describe('engine uiReducer', () => {
  it('startGame initializes session values', () => {
    const initial = createInitialUiState();
    const next = uiReducer(initial, { type: 'startGame' });
    expect(next.gameStatus).toBe('playing');
    expect(next.money).toBe(150);
    expect(next.lives).toBe(20);
    expect(next.wave).toBe(1);
    expect(next.upgrades).toEqual({});
  });

  it('resetGame returns to idle baseline values', () => {
    const playing = uiReducer(createInitialUiState(), { type: 'startGame' });
    const next = uiReducer(playing, { type: 'resetGame' });
    expect(next.gameStatus).toBe('idle');
    expect(next.money).toBe(150);
    expect(next.lives).toBe(20);
    expect(next.wave).toBe(1);
    expect(next.currentMapIndex).toBe(0);
    expect(next.selectedEntityId).toBeNull();
    expect(next.selectedTower).toBeNull();
  });

  it('purchaseUpgrade spends RP and increments level', () => {
    const initial = { ...createInitialUiState(), researchPoints: 5 };
    const next = uiReducer(initial, {
      type: 'purchaseUpgrade',
      upgrade: UpgradeType.GLOBAL_DAMAGE,
      cost: 2,
    });
    expect(next.researchPoints).toBe(4);
    expect(next.upgrades[UpgradeType.GLOBAL_DAMAGE]).toBe(1);
  });

  it('purchaseUpgrade is a no-op when insufficient RP', () => {
    const initial = {
      ...createInitialUiState(),
      researchPoints: 1,
      upgrades: { [UpgradeType.GLOBAL_DAMAGE]: 1 },
    };
    const next = uiReducer(initial, {
      type: 'purchaseUpgrade',
      upgrade: UpgradeType.GLOBAL_DAMAGE,
      cost: 2,
    });
    // reducer intentionally returns the same state object when no changes are made
    expect(next).toBe(initial);
  });

  it.each([
    { type: 'startGame' },
    { type: 'startRogueliteRun', seed: 'seed' },
    { type: 'startNextSector' },
  ] as const)('applies greed and restores lives on $type', (action) => {
    const next = uiReducer(
      { ...createInitialUiState(), lives: 1, upgrades: { [UpgradeType.GLOBAL_GREED]: 3 } },
      action,
    );
    expect(next.money).toBe(172);
    expect(next.lives).toBe(20);
  });

  it('startNextSector advances map index and applies GLOBAL_GREED start money', () => {
    const initial = {
      ...createInitialUiState(),
      gameStatus: 'victory' as const,
      currentMapIndex: 0,
      upgrades: { [UpgradeType.GLOBAL_GREED]: 1 },
      selectedEntityId: 't1',
      selectedTower: TowerType.Basic,
    };

    const next = uiReducer(initial, { type: 'startNextSector' });
    expect(next.gameStatus).toBe('playing');
    expect(next.currentMapIndex).toBe(1);
    expect(next.wave).toBe(1);
    expect(next.money).toBe(157);
    expect(next.totalDamageDealt).toBe(0);
    expect(next.totalCurrencyEarned).toBe(0);
    expect(next.selectedEntityId).toBeNull();
    expect(next.selectedTower).toBeNull();
  });

  it('spendMoney clamps at 0', () => {
    const initial = { ...createInitialUiState(), money: 10 };
    const next = uiReducer(initial, { type: 'spendMoney', amount: 999 });
    expect(next.money).toBe(0);
  });

  it('grantMoney increases money', () => {
    const initial = { ...createInitialUiState(), money: 10 };
    const next = uiReducer(initial, { type: 'grantMoney', amount: 25 });
    expect(next.money).toBe(35);
  });

  it('setGraphicsQuality updates graphics preset', () => {
    const initial = createInitialUiState();
    const next = uiReducer(initial, { type: 'setGraphicsQuality', quality: 'low' });
    expect(next.graphicsQuality).toBe('low');
  });

  it('setSelectedTower and setSelectedEntity update selection', () => {
    const initial = createInitialUiState();
    const next1 = uiReducer(initial, { type: 'setSelectedTower', tower: TowerType.Sniper });
    expect(next1.selectedTower).toBe(TowerType.Sniper);
    const next2 = uiReducer(next1, { type: 'setSelectedEntity', id: 'tower-1' });
    expect(next2.selectedEntityId).toBe('tower-1');
  });

  it('WaveCompleted triggers victory every 10 waves and awards RP', () => {
    const playing = {
      ...createInitialUiState(),
      gameStatus: 'playing' as const,
      totalDamageDealt: 400,
      totalCurrencyEarned: 200,
      researchPoints: 0,
    };

    const next = uiReducer(playing, {
      type: 'applyEngineEvents',
      events: [{ type: 'WaveCompleted', wave: 10 }],
    });

    expect(next.gameStatus).toBe('victory');
    expect(next.researchPoints).toBe(3);
  });

  it('applyEngineEvents reduces events: money/lives/damage/wave/reward and non-victory WaveCompleted', () => {
    const initial = {
      ...createInitialUiState(),
      gameStatus: 'playing' as const,
      money: 0,
      lives: 5,
      wave: 1,
      totalDamageDealt: 0,
      totalCurrencyEarned: 0,
    };

    const next = uiReducer(initial, {
      type: 'applyEngineEvents',
      events: [
        { type: 'MoneyAwarded', amount: 10 },
        { type: 'DamageDealt', amount: 123 },
        { type: 'EnemyKilled', enemyId: 'enemy-1', reward: 7 },
        { type: 'WaveStarted', wave: 2 },
        // not a victory wave
        { type: 'WaveCompleted', wave: 2 },
        // should clamp lives and set gameover when <= 0
        { type: 'LivesLost', amount: 10 },
      ],
    });

    expect(next.money).toBe(17);
    expect(next.totalCurrencyEarned).toBe(7);
    expect(next.totalDamageDealt).toBe(123);
    expect(next.wave).toBe(2);
    expect(next.lives).toBe(0);
    expect(next.gameStatus).toBe('gameover');
    expect(next.breachAlert).toMatchObject({
      livesLost: 10,
      label: 'BREACH -10 LIVES',
    });
  });
});

describe('engine uiReducer breach alerts', () => {
  it('records typed breach alerts on LivesLost and clears them via clearBreachAlert or reset', () => {
    const playing = uiReducer(createInitialUiState(), { type: 'startGame' });

    const afterBoss = uiReducer(playing, {
      type: 'applyEngineEvents',
      events: [
        {
          type: 'LivesLost',
          amount: 5,
          source: 'enemy-leak',
          breaches: [{ enemyId: 'e1', enemyType: EnemyTypeName.Titan, leakCost: 5 }],
        },
      ],
    });
    expect(afterBoss.lives).toBe(15);
    expect(afterBoss.breachAlert).toEqual({
      id: 1,
      livesLost: 5,
      enemyTypes: [EnemyTypeName.Titan],
      label: 'BOSS BREACH -5 LIVES',
      sublabel: 'Titan breached the core',
    });

    const afterMulti = uiReducer(afterBoss, {
      type: 'applyEngineEvents',
      events: [
        {
          type: 'LivesLost',
          amount: 3,
          source: 'enemy-leak',
          breaches: [
            { enemyId: 'e2', enemyType: EnemyTypeName.Heavy, leakCost: 2 },
            { enemyId: 'e3', enemyType: EnemyTypeName.Drone, leakCost: 1 },
          ],
        },
      ],
    });
    expect(afterMulti.lives).toBe(12);
    expect(afterMulti.breachAlert).toEqual({
      id: 2,
      livesLost: 3,
      enemyTypes: [EnemyTypeName.Heavy, EnemyTypeName.Drone],
      label: 'BREACH -3 LIVES',
      sublabel: 'Heavy, Drone',
    });

    const cleared = uiReducer(afterMulti, { type: 'clearBreachAlert' });
    expect(cleared.breachAlert).toBeNull();
    expect(uiReducer(cleared, { type: 'clearBreachAlert' })).toBe(cleared);

    const reset = uiReducer(afterMulti, { type: 'resetGame' });
    expect(reset.breachAlert).toBeNull();
  });
});

it('enforces the research cap in the reducer', () => {
  const initial = {
    ...createInitialUiState(),
    researchPoints: 100,
    upgrades: { [UpgradeType.GLOBAL_DAMAGE]: 10 },
  };
  expect(
    uiReducer(initial, { type: 'purchaseUpgrade', upgrade: UpgradeType.GLOBAL_DAMAGE, cost: 0 }),
  ).toBe(initial);
});

describe('engine uiReducer wave income tracking', () => {
  it('tracks EnemyKilled and WaveBonusAwarded into money, totalCurrencyEarned, and lastWaveIncome', () => {
    const playing = uiReducer(createInitialUiState(), { type: 'startGame' });

    const afterWave1 = uiReducer(playing, {
      type: 'applyEngineEvents',
      events: [
        { type: 'WaveStarted', wave: 1 },
        { type: 'EnemyKilled', enemyId: 'e1', reward: 12 },
        { type: 'EnemyKilled', enemyId: 'e2', reward: 18 },
        {
          type: 'WaveBonusAwarded',
          wave: 1,
          clearBonus: 20,
          noLeakBonus: 13,
          interestBonus: 9,
          totalBonus: 42,
        },
        { type: 'WaveCompleted', wave: 1 },
      ],
    });

    expect(afterWave1.money).toBe(150 + 30 + 42);
    expect(afterWave1.totalCurrencyEarned).toBe(30 + 42);
    expect(afterWave1.currentWaveKillIncome).toBe(0);
    expect(afterWave1.lastWaveIncome).toEqual({
      wave: 1,
      killIncome: 30,
      clearBonus: 20,
      noLeakBonus: 13,
      interestBonus: 9,
      totalIncome: 72,
    });
    expect(afterWave1.waveIncomeBanner).toEqual({
      id: 1,
      wave: 1,
      killIncome: 30,
      clearBonus: 20,
      noLeakBonus: 13,
      interestBonus: 9,
      totalIncome: 72,
    });

    const dismissed = uiReducer(afterWave1, { type: 'clearWaveIncomeBanner' });
    expect(dismissed.waveIncomeBanner).toBeNull();
    expect(dismissed.lastWaveIncome).toEqual(afterWave1.lastWaveIncome);
    expect(uiReducer(dismissed, { type: 'clearWaveIncomeBanner' })).toBe(dismissed);
  });

  it('supports bonus payloads directly on WaveCompleted and resets income state on new run', () => {
    const playing = uiReducer(createInitialUiState(), { type: 'startGame' });

    const afterWave2 = uiReducer(playing, {
      type: 'applyEngineEvents',
      events: [
        { type: 'WaveStarted', wave: 2 },
        { type: 'EnemyKilled', enemyId: 'e1', reward: 25 },
        {
          type: 'WaveCompleted',
          wave: 2,
          clearBonus: 25,
          noLeakBonus: 0,
          interestBonus: 5,
          totalBonus: 30,
        },
      ],
    });

    expect(afterWave2.money).toBe(150 + 25 + 30);
    expect(afterWave2.lastWaveIncome).toEqual({
      wave: 2,
      killIncome: 25,
      clearBonus: 25,
      noLeakBonus: 0,
      interestBonus: 5,
      totalIncome: 55,
    });

    const reset = uiReducer(afterWave2, { type: 'resetGame' });
    expect(reset.currentWaveKillIncome).toBe(0);
    expect(reset.lastWaveIncome).toBeNull();
    expect(reset.waveIncomeBanner).toBeNull();
  });

  it('includes WaveBonusAwarded currency when computing wave 10 victory research points', () => {
    const playing = {
      ...uiReducer(createInitialUiState(), { type: 'startGame' }),
      totalDamageDealt: 0,
      totalCurrencyEarned: 2420,
    };

    const victory = uiReducer(playing, {
      type: 'applyEngineEvents',
      events: [
        {
          type: 'WaveBonusAwarded',
          wave: 10,
          clearBonus: 65,
          noLeakBonus: 40,
          interestBonus: 10,
          totalBonus: 115,
        },
        { type: 'WaveCompleted', wave: 10 },
      ],
    });

    expect(victory.gameStatus).toBe('victory');
    expect(victory.totalCurrencyEarned).toBe(2535);
    expect(victory.researchPoints).toBe(4);
  });
});
