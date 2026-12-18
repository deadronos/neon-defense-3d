import { useCallback, useRef } from 'react';

import { TILE_SIZE } from '../../constants';
import { UpgradeType } from '../../types';
import {
  computeCombatIntensity,
  resolveSpatialSfxOptions,
  type SfxPlayOptions,
} from '../audio/spatialAudio';
import { createSeededRng } from '../engine/rng';
import { stepEngine } from '../engine/step';
import type { EngineCache } from '../engine/step';
import type { EngineVector2 } from '../engine/types';
import { getMetaBonuses } from '../metaProgression';
import { syncRenderState } from '../renderStateUtils';
import type { RenderStateStoreState } from '../stores/renderStateStore';
import type { RuntimeAction, RuntimeState } from '../stores/runtimeReducer';
import type { buildEnemyTypeMap } from '../transforms';

type PlaySfx = (id: string, options?: SfxPlayOptions) => void;

interface RunRngState {
  key: string;
  next: () => number;
}

const resolveRunRng = (
  ref: { current: RunRngState | null },
  seed: string,
  sessionNonce: number,
): (() => number) => {
  const key = `${seed}:${sessionNonce}`;
  const existing = ref.current;
  if (existing?.key === key) return existing.next;
  const created: RunRngState = { key, next: createSeededRng(seed) };
  ref.current = created;
  return created.next;
};

interface UseGameStepParams {
  getRuntime: () => RuntimeState;
  renderStateRef: RenderStateStoreState['renderStateRef'];
  dispatch: (action: RuntimeAction) => void;
  enginePathWaypoints: readonly EngineVector2[];
  enemyTypeMap: ReturnType<typeof buildEnemyTypeMap>;
  playSFX: PlaySfx;
}

export const useGameStep = ({
  getRuntime,
  renderStateRef,
  dispatch,
  enginePathWaypoints,
  enemyTypeMap,
  playSFX,
}: UseGameStepParams) => {
  const engineCacheRef = useRef<EngineCache>({
    projectileHits: new Map(),
    projectileFreeze: new Map(),
    activeProjectiles: [],
    enemiesById: new Map(),
    enemyPositions: new Map(),
    enemyPositionPool: [],
    nextEnemies: [],
    pathSegmentLengths: [],
    scratchEnemyPos: [0, 0, 0],
    targetPositionPool: [],
  });

  const killStreakRef = useRef({ count: 0, lastTime: 0 });
  const rngRef = useRef<RunRngState | null>(null);

  const step = useCallback(
    // eslint-disable-next-line complexity
    (deltaSeconds: number, nowSeconds: number) => {
      const snapshot = getRuntime();
      const { ui } = snapshot;
      if (ui.gameStatus !== 'playing') return;
      if (
        ui.gameMode === 'ROGUELITE' &&
        (ui.roguePhaseCompleted || (ui.customMapSeed !== null && !ui.customMapLayout))
      )
        return;

      const deltaMs = deltaSeconds * 1000;
      const nowMs = nowSeconds * 1000;
      const greedLevel = snapshot.ui.upgrades[UpgradeType.GLOBAL_GREED] ?? 0;
      const metaBonuses = getMetaBonuses(ui.metaProgression.upgrades);
      const greedMultiplier = 1 + greedLevel * 0.05 + metaBonuses.economyMultiplierBonus;
      const rng = resolveRunRng(rngRef, ui.runSeed, ui.sessionNonce);

      const result = stepEngine(
        snapshot.engine,
        enginePathWaypoints,
        { deltaMs, nowMs, rng },
        {
          tileSize: TILE_SIZE,
          greedMultiplier,
          upgrades: ui.upgrades,
          metaUpgrades: ui.metaProgression.upgrades,
          roguePhase: ui.gameMode === 'ROGUELITE' ? ui.roguePhase : undefined,
        },
        engineCacheRef.current,
      );

      // --- Sync Engine State to Mutable Render State ---
      syncRenderState(result.state, renderStateRef.current, {
        enemyTypeMap,
        pathWaypoints: enginePathWaypoints,
        tileSize: TILE_SIZE,
      });

      // Process engine events for Audio
      if (result.events.immediate.length > 0 || result.events.deferred.length > 0) {
        const allEvents = [...result.events.immediate, ...result.events.deferred];
        const combatIntensity = computeCombatIntensity(
          result.state.enemies.length,
          result.state.projectiles.length,
          allEvents.length,
        );

        // Kill Streak Logic
        let killsThisTick = 0;
        for (const e of allEvents) {
          if (e.type === 'EffectSpawned') {
            const effect = result.state.effects.find((item) => item.id === e.effectId);
            playSFX('impact', resolveSpatialSfxOptions(effect?.position, combatIntensity));
          } else if (e.type === 'ProjectileFired') {
            const projectile = result.state.projectiles.find((item) => item.id === e.projectileId);
            playSFX('shoot', resolveSpatialSfxOptions(projectile?.origin, combatIntensity));
          } else if (e.type === 'EnemyKilled') {
            const enemyPos = engineCacheRef.current.enemyPositions.get(e.enemyId);
            playSFX('kill', resolveSpatialSfxOptions(enemyPos, combatIntensity));
            killsThisTick++;
          } else if (e.type === 'WaveStarted') {
            playSFX('wave', { intensity: combatIntensity });
          } else if (e.type === 'LivesLost') {
            playSFX('lifeLost', { intensity: combatIntensity });
          }
        }

        if (killsThisTick > 0) {
          const streakState = killStreakRef.current;
          const timeSinceLast = nowSeconds - streakState.lastTime;

          if (timeSinceLast < 1.5) {
            streakState.count += killsThisTick;
          } else {
            streakState.count = killsThisTick;
          }
          streakState.lastTime = nowSeconds;

          let announcementText = '';
          let subtext = '';

          // Determine announcement
          // Simple thresholds for now
          if (streakState.count === 2) {
            announcementText = 'DOUBLE KILL';
          } else if (streakState.count === 3) {
            announcementText = 'TRIPLE KILL';
          } else if (streakState.count === 4) {
            announcementText = 'QUADRA KILL';
          } else if (streakState.count === 5) {
            announcementText = 'PENTA KILL';
          } else if (streakState.count > 5) {
            announcementText = 'RAMPAGE';
            subtext = `${streakState.count} KILLS!`;
          }

          if (announcementText) {
            dispatch({
              type: 'uiAction',
              action: {
                type: 'setAnnouncement',
                announcement: {
                  text: announcementText,
                  subtext,
                  id: Date.now(),
                },
              },
            });
          }
        }
      }

      dispatch({ type: 'applyTickResult', result });
    },
    [dispatch, enemyTypeMap, enginePathWaypoints, getRuntime, playSFX, renderStateRef],
  );

  return { step };
};
