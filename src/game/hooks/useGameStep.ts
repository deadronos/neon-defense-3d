import { useCallback, useRef } from 'react';

import { UpgradeType } from '../../types';
import type { SfxPlayOptions } from '../audio/spatialAudio';
import { createSeededRng } from '../engine/rng';
import { stepEngine } from '../engine/step';
import type { EngineCache } from '../engine/step';
import { processTickEvents } from '../engine/tickEvents';
import type { EngineVector2 } from '../engine/types';
import {
  KILL_STREAK_WINDOW_SECONDS,
  createInitialKillStreakState,
  updateKillStreak,
} from '../killStreak';
import { aggregateSectorModifiers } from '../maps/challenges';
import { TILE_SIZE } from '../maps/mapLayouts';
import { buildWalkableRoutes } from '../maps/pathfinding';
import { getMetaBonuses } from '../metaProgression';
import { calculateGreedMultiplier } from '../progression';
import { collectFeedbackCues, enqueueFeedbackCues } from '../render/feedback';
import { syncRenderState } from '../renderStateUtils';
import { resolveActiveMap } from '../runtimeSync';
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

  const killStreakRef = useRef(createInitialKillStreakState());
  const rngRef = useRef<RunRngState | null>(null);
  const routesCacheRef = useRef<{
    layout: number[][] | null;
    routes: readonly (readonly EngineVector2[])[];
  }>({ layout: null, routes: [] });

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
      const metaBonuses = getMetaBonuses(ui.metaProgression.upgrades);
      const greedMultiplier = calculateGreedMultiplier(
        ui.upgrades[UpgradeType.GLOBAL_GREED] ?? 0,
        metaBonuses.economyMultiplierBonus,
      );
      const runKey = `${ui.runSeed}:${ui.sessionNonce}`;
      if (rngRef.current?.key !== runKey) {
        killStreakRef.current = createInitialKillStreakState();
      }
      const rng = resolveRunRng(rngRef, ui.runSeed, ui.sessionNonce);
      const activeMap = resolveActiveMap(ui);
      let activeRoutes = routesCacheRef.current.routes;
      if (routesCacheRef.current.layout !== activeMap.layout) {
        activeRoutes = buildWalkableRoutes(activeMap.layout).map((route) => route.waypoints);
        routesCacheRef.current = { layout: activeMap.layout, routes: activeRoutes };
      }
      const sectorMultipliers = aggregateSectorModifiers(ui.activeSectorModifiers);

      const result = stepEngine(
        snapshot.engine,
        enginePathWaypoints,
        { deltaMs, nowMs, rng },
        {
          tileSize: TILE_SIZE,
          mapWidth: activeMap.width,
          mapHeight: activeMap.height,
          routes: activeRoutes.length > 0 ? activeRoutes : undefined,
          greedMultiplier,
          enemySpeedMultiplier: sectorMultipliers.enemySpeedMultiplier,
          enemyHpMultiplier: sectorMultipliers.enemyHpMultiplier,
          bountyMultiplier: sectorMultipliers.bountyMultiplier,
          currentMoney: ui.money,
          upgrades: ui.upgrades,
          metaUpgrades: ui.metaProgression.upgrades,
          roguePhase: ui.gameMode === 'ROGUELITE' ? ui.roguePhase : undefined,
          runSeed: ui.runSeed,
          tileModifiers: activeMap.modifiers,
        },
        engineCacheRef.current,
      );

      // --- Sync Engine State to Mutable Render State ---
      syncRenderState(result.state, renderStateRef.current, {
        enemyTypeMap,
        pathWaypoints: enginePathWaypoints,
        routes: activeRoutes.length > 0 ? activeRoutes : undefined,
        tileSize: TILE_SIZE,
      });

      let kills = 0;

      // Process engine events for Audio and kill streaks
      if (result.events.immediate.length > 0 || result.events.deferred.length > 0) {
        const allEvents = [...result.events.immediate, ...result.events.deferred];
        enqueueFeedbackCues(renderStateRef.current, collectFeedbackCues(allEvents));
        const processed = processTickEvents(
          result.state,
          allEvents,
          engineCacheRef.current.enemyPositions,
        );
        kills = processed.kills;
        for (const cue of processed.sfx) {
          playSFX(cue.id, cue.options);
        }

        if (kills > 0) {
          const streak = updateKillStreak(killStreakRef.current, kills, nowSeconds);
          killStreakRef.current = streak.state;
          if (streak.announcement) {
            dispatch({
              type: 'uiAction',
              action: {
                type: 'setAnnouncement',
                announcement: {
                  ...streak.announcement,
                  id: Date.now(),
                },
              },
            });
          }
        }
      }

      if (kills === 0 && killStreakRef.current.count > 0) {
        const elapsed = nowSeconds - killStreakRef.current.lastTime;
        if (elapsed < 0 || elapsed >= KILL_STREAK_WINDOW_SECONDS) {
          killStreakRef.current = createInitialKillStreakState();
        }
      }

      dispatch({ type: 'applyTickResult', result });
    },
    [dispatch, enemyTypeMap, enginePathWaypoints, getRuntime, playSFX, renderStateRef],
  );

  return { step };
};
