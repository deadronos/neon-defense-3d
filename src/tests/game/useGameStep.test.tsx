import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { applyEnginePatch, createInitialEngineState } from '../../game/engine/state';
import type { EngineEnemy, EngineProjectile, EngineVector2 } from '../../game/engine/types';
import { createInitialUiState } from '../../game/engine/uiReducer';
import { useGameStep } from '../../game/hooks/useGameStep';
import { createInitialRenderState } from '../../game/renderStateUtils';
import { runtimeReducer } from '../../game/stores/runtimeReducer';
import type { RuntimeAction, RuntimeState } from '../../game/stores/runtimeReducer';
import { buildEnemyTypeMap } from '../../game/transforms';

const PATH: readonly EngineVector2[] = [
  [0, 0],
  [5, 0],
];

const createKillSetup = (killCount: number, runtime: RuntimeState) => {
  const enemies: EngineEnemy[] = [];
  const projectiles: EngineProjectile[] = [];
  for (let i = 1; i <= killCount; i += 1) {
    const enemyId = `enemy-kill-${i}`;
    enemies.push({
      id: enemyId,
      type: 'Drone',
      pathIndex: 0,
      progress: 0.5,
      hp: 5,
      reward: 10,
      speed: 0,
    });
    projectiles.push({
      id: `proj-kill-${i}`,
      origin: [0, 1, 0],
      targetId: enemyId,
      speed: 100,
      progress: 0.99,
      damage: 20,
      color: '#ff0055',
    });
  }

  return {
    ...runtime,
    engine: applyEnginePatch(runtime.engine, {
      enemies,
      projectiles,
      wave: {
        wave: 1,
        phase: 'active',
        enemiesRemainingToSpawn: 0,
        enemiesAlive: enemies.length,
        timerMs: 0,
        spawnIntervalMs: 1000,
      },
    }),
  };
};

describe('useGameStep kill-streak announcements', () => {
  it('dispatches each announcement once per threshold crossing and does not re-dispatch on 6th/7th/8th kill', () => {
    let runtime: RuntimeState = {
      engine: createInitialEngineState(),
      ui: {
        ...createInitialUiState(),
        gameStatus: 'playing',
      },
    };
    const renderStateRef = { current: createInitialRenderState() };
    const announcements: Array<{ text: string; subtext?: string }> = [];

    const dispatch = vi.fn((action: RuntimeAction) => {
      if (action.type === 'uiAction' && action.action.type === 'setAnnouncement') {
        if (action.action.announcement) {
          announcements.push({
            text: action.action.announcement.text,
            subtext: action.action.announcement.subtext,
          });
        }
      }
      runtime = runtimeReducer(runtime, action);
    });

    const { result } = renderHook(() =>
      useGameStep({
        getRuntime: () => runtime,
        renderStateRef,
        dispatch,
        enginePathWaypoints: PATH,
        enemyTypeMap: buildEnemyTypeMap(),
        playSFX: vi.fn(),
      }),
    );

    // Trigger 8 single-kill ticks within the 1.5s streak window.
    for (let kill = 1; kill <= 8; kill += 1) {
      runtime = createKillSetup(1, runtime);
      result.current.step(1 / 60, kill * 0.2);
    }

    expect(announcements).toEqual([
      { text: 'DOUBLE KILL', subtext: '' },
      { text: 'TRIPLE KILL', subtext: '' },
      { text: 'QUADRA KILL', subtext: '' },
      { text: 'PENTA KILL', subtext: '' },
      { text: 'RAMPAGE', subtext: '6 KILLS!' },
    ]);

    // Advancing past the streak window (1.5s) resets the threshold so a new streak can announce again.
    runtime = createKillSetup(2, runtime);
    result.current.step(1 / 60, 4.0);
    expect(announcements).toHaveLength(6);
    expect(announcements[5]).toEqual({ text: 'DOUBLE KILL', subtext: '' });
  });

  it('resets kill streak state when sessionNonce changes', () => {
    let runtime: RuntimeState = {
      engine: createInitialEngineState(),
      ui: {
        ...createInitialUiState(),
        gameStatus: 'playing',
        sessionNonce: 1,
      },
    };
    const renderStateRef = { current: createInitialRenderState() };
    const announcements: string[] = [];

    const dispatch = vi.fn((action: RuntimeAction) => {
      if (
        action.type === 'uiAction' &&
        action.action.type === 'setAnnouncement' &&
        action.action.announcement
      ) {
        announcements.push(action.action.announcement.text);
      }
      runtime = runtimeReducer(runtime, action);
    });

    const { result } = renderHook(() =>
      useGameStep({
        getRuntime: () => runtime,
        renderStateRef,
        dispatch,
        enginePathWaypoints: PATH,
        enemyTypeMap: buildEnemyTypeMap(),
        playSFX: vi.fn(),
      }),
    );

    // 6 kills -> RAMPAGE
    runtime = createKillSetup(6, runtime);
    result.current.step(1 / 60, 1.0);
    expect(announcements).toEqual(['RAMPAGE']);

    // New session within 0.2s still resets streak because sessionNonce changed.
    runtime = {
      ...createKillSetup(2, runtime),
      ui: { ...runtime.ui, sessionNonce: 2 },
    };
    result.current.step(1 / 60, 1.2);
    expect(announcements).toEqual(['RAMPAGE', 'DOUBLE KILL']);
  });
});
