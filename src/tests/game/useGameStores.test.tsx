import { act, render, renderHook } from '@testing-library/react';
import { useLayoutEffect } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { useBattleSelector, useGameSpeed, useGameUi, useUiSelector } from '../../game/gameContexts';
import { GameProvider } from '../../game/GameState';
import { useGameStores } from '../../game/hooks/useGameStores';
import { createBattleStore } from '../../game/stores/battleStore';
import { createUiStore } from '../../game/stores/uiStore';
import { TowerType } from '../../types';

vi.mock('../../game/audio/useAudio', () => ({
  useAudio: () => ({ playSFX: vi.fn() }),
}));

describe('useGameStores', () => {
  it('creates separate battle and UI stores without cross-coupling state', () => {
    const battleStore = createBattleStore();
    const uiStore = createUiStore();

    expect(battleStore.getState().engine).toBeDefined();
    expect(battleStore.getState().hudTowers).toEqual([]);
    expect('ui' in battleStore.getState()).toBe(false);
    expect('runtime' in battleStore.getState()).toBe(false);

    expect(uiStore.getState().ui).toBeDefined();
    expect('engine' in uiStore.getState()).toBe(false);
    expect('runtime' in uiStore.getState()).toBe(false);
  });

  it('routes UI-only actions to uiStore without notifying battleStore subscribers', () => {
    const { result } = renderHook(() => useGameStores());
    const battleListener = vi.fn();
    const uiListener = vi.fn();

    const unsubBattle = result.current.battleStore.subscribe(battleListener);
    const unsubUi = result.current.uiStore.subscribe(uiListener);

    act(() => {
      result.current.dispatch({
        type: 'uiAction',
        action: { type: 'setGraphicsQuality', quality: 'low' },
      });
    });

    expect(result.current.ui.graphicsQuality).toBe('low');
    expect(uiListener).toHaveBeenCalledTimes(1);
    expect(battleListener).not.toHaveBeenCalled();

    unsubBattle();
    unsubUi();
  });

  it('routes battle-only actions to battleStore without notifying uiStore subscribers', () => {
    const { result } = renderHook(() => useGameStores());
    const battleListener = vi.fn();
    const uiListener = vi.fn();

    act(() => {
      result.current.dispatch({
        type: 'uiAction',
        action: { type: 'startGame' },
      });
      result.current.dispatch({
        type: 'placeTower',
        x: 2,
        z: 2,
        towerType: TowerType.Basic,
      });
    });

    const towerId = result.current.getRuntime().engine.towers[0].id;

    const unsubBattle = result.current.battleStore.subscribe(battleListener);
    const unsubUi = result.current.uiStore.subscribe(uiListener);

    act(() => {
      result.current.dispatch({
        type: 'setTowerTargetingMode',
        id: towerId,
        mode: 'strongest',
      });
    });

    expect(battleListener).toHaveBeenCalledTimes(1);
    expect(uiListener).not.toHaveBeenCalled();
    expect(result.current.getRuntime().engine.towers[0].targetingMode).toBe('strongest');

    unsubBattle();
    unsubUi();
  });

  it('updates both battleStore and uiStore atomically for tower placement, upgrade, and sell', () => {
    const { result } = renderHook(() => useGameStores());

    act(() => {
      result.current.dispatch({ type: 'uiAction', action: { type: 'startGame' } });
      result.current.dispatch({ type: 'resetEngine' });
    });

    const initialMoney = result.current.ui.money;

    act(() => {
      result.current.dispatch({
        type: 'placeTower',
        x: 1,
        z: 1,
        towerType: TowerType.Basic,
      });
    });

    expect(result.current.hudTowers).toHaveLength(1);
    expect(result.current.getRuntime().engine.towers).toHaveLength(1);
    expect(result.current.ui.money).toBeLessThan(initialMoney);

    const towerId = result.current.hudTowers[0].id;
    const afterPlaceMoney = result.current.ui.money;

    act(() => {
      result.current.dispatch({ type: 'upgradeTower', id: towerId });
    });

    expect(result.current.hudTowers[0].level).toBe(2);
    expect(result.current.ui.money).toBeLessThan(afterPlaceMoney);

    const afterUpgradeMoney = result.current.ui.money;

    act(() => {
      result.current.dispatch({ type: 'sellTower', id: towerId });
    });

    expect(result.current.hudTowers).toHaveLength(0);
    expect(result.current.ui.money).toBeGreaterThan(afterUpgradeMoney);
  });

  it('does not notify uiStore on steady applyTickResult with no UI events', () => {
    const { result } = renderHook(() => useGameStores());
    const uiListener = vi.fn();
    const initialTowersRef = result.current.hudTowers;

    const unsubUi = result.current.uiStore.subscribe(uiListener);

    act(() => {
      result.current.dispatch({
        type: 'applyTickResult',
        result: {
          patch: {
            idCounters: {
              ...result.current.getRuntime().engine.idCounters,
              enemy: result.current.getRuntime().engine.idCounters.enemy + 1,
            },
          },
          events: { immediate: [], deferred: [] },
        },
      });
    });

    expect(uiListener).not.toHaveBeenCalled();
    expect(result.current.hudTowers).toBe(initialTowersRef);

    unsubUi();
  });
});

describe('store selector isolation', () => {
  it('isolates selector subscribers from unrelated UI, battle, and speed updates', () => {
    const qualityRenders = vi.fn();
    const sessionRenders = vi.fn();
    const towersRenders = vi.fn();
    const speedRenders = vi.fn();
    let controls!: ReturnType<typeof useGameUi>;

    function Controls() {
      const ui = useGameUi();
      useLayoutEffect(() => {
        controls = ui;
      }, [ui]);
      return null;
    }

    function QualitySubscriber() {
      const quality = useUiSelector((state) => state.ui.graphicsQuality);
      qualityRenders(quality);
      return null;
    }

    function SessionSubscriber() {
      const sessionNonce = useUiSelector((state) => state.ui.sessionNonce);
      sessionRenders(sessionNonce);
      return null;
    }

    function TowersSubscriber() {
      const hudTowers = useBattleSelector((state) => state.hudTowers);
      towersRenders(hudTowers.length);
      return null;
    }

    function SpeedSubscriber() {
      const gameSpeed = useGameSpeed();
      speedRenders(gameSpeed);
      return null;
    }

    render(
      <GameProvider>
        <Controls />
        <QualitySubscriber />
        <SessionSubscriber />
        <TowersSubscriber />
        <SpeedSubscriber />
      </GameProvider>,
    );

    qualityRenders.mockClear();
    sessionRenders.mockClear();
    towersRenders.mockClear();
    speedRenders.mockClear();

    // UI selection change should not re-render quality, session, towers, or speed subscribers.
    act(() => {
      controls.setSelectedTower(TowerType.Sniper);
      controls.setSelectedEntityId('non-existent');
    });

    expect(qualityRenders).not.toHaveBeenCalled();
    expect(sessionRenders).not.toHaveBeenCalled();
    expect(towersRenders).not.toHaveBeenCalled();
    expect(speedRenders).not.toHaveBeenCalled();

    // Speed change should only re-render speed subscriber.
    act(() => {
      controls.setGameSpeed(2);
    });

    expect(speedRenders).toHaveBeenCalledTimes(1);
    expect(qualityRenders).not.toHaveBeenCalled();
    expect(sessionRenders).not.toHaveBeenCalled();
    expect(towersRenders).not.toHaveBeenCalled();

    // Graphics quality change should only re-render quality subscriber.
    act(() => {
      controls.setGraphicsQuality('low');
    });

    expect(qualityRenders).toHaveBeenCalledTimes(1);
    expect(sessionRenders).not.toHaveBeenCalled();
    expect(towersRenders).not.toHaveBeenCalled();
    expect(speedRenders).toHaveBeenCalledTimes(1);
  });
});
