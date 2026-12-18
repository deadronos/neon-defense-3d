import { getEnemyTypeConfig } from '../config/enemyConfigs';

import { getOrCreateNextEnemies } from './cacheUtils';
import type { EnemyBreach, EngineEvent } from './events';
import type { EngineCache } from './step';
import type {
  EngineEnemy,
  EngineEvents,
  EnginePatch,
  EngineState,
  EngineTickContext,
  EngineTickResult,
  EngineVector2,
} from './types';

export interface StepEnemiesOptions {
  tileSize?: number;
}

const DEFAULT_TILE_SIZE = 2;

/** Speed multiplier when an enemy is frozen (50% speed). */
export const FROZEN_SPEED_MULTIPLIER = 0.5;
/** Speed multiplier during dash ability (3x normal speed). */
export const DASH_SPEED_MULTIPLIER = 3;
/** Duration of the dash ability in seconds. */
const DASH_DURATION_SECONDS = 0.5;
/** Cooldown between enemy dash abilities in seconds. */
const DASH_COOLDOWN_SECONDS = 4;

const resolveLeakCost = (enemy: EngineEnemy): number => {
  const raw = enemy.leakCost ?? getEnemyTypeConfig(enemy.type)?.leakCost ?? 1;
  return Number.isFinite(raw) && raw > 0 ? Math.max(1, Math.round(raw)) : 1;
};

const applyShieldRegeneration = (
  enemy: EngineEnemy,
  deltaSeconds: number,
): { shield: number | undefined; timeSinceLastHit: number | undefined } => {
  const maxShield = enemy.maxShield ?? enemy.shield ?? 0;
  const currentShield = enemy.shield ?? 0;
  if (maxShield <= 0 || currentShield >= maxShield) {
    return { shield: enemy.shield, timeSinceLastHit: enemy.timeSinceLastHit };
  }

  const typeConfig = getEnemyTypeConfig(enemy.type);
  const rate = enemy.shieldRegenRatePerSec ?? typeConfig?.shieldRegenRatePerSec ?? 0;
  if (rate <= 0) {
    return { shield: enemy.shield, timeSinceLastHit: enemy.timeSinceLastHit };
  }

  const delay = enemy.shieldRegenDelaySec ?? typeConfig?.shieldRegenDelaySec ?? 0;
  const prevSinceHit = enemy.timeSinceLastHit ?? 0;
  const nextSinceHit = prevSinceHit + deltaSeconds;
  const regenWindow = Math.min(deltaSeconds, Math.max(0, nextSinceHit - delay));
  const nextShield =
    regenWindow > 0 ? Math.min(maxShield, currentShield + rate * regenWindow) : currentShield;

  return { shield: nextShield, timeSinceLastHit: nextSinceHit };
};

const getOrUpdateSegmentLengths = (
  cache: EngineCache,
  pathWaypoints: readonly EngineVector2[],
  tileSize: number,
): number[] => {
  const needsRefresh =
    cache.pathWaypointsRef !== pathWaypoints ||
    cache.pathTileSize !== tileSize ||
    cache.pathSegmentLengths.length !== Math.max(0, pathWaypoints.length - 1);

  if (needsRefresh) {
    cache.pathSegmentLengths.length = 0;
    for (let i = 0; i < pathWaypoints.length - 1; i += 1) {
      const p1 = pathWaypoints[i];
      const p2 = pathWaypoints[i + 1];
      const segmentLength = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) * tileSize;
      cache.pathSegmentLengths.push(segmentLength);
    }
    cache.pathWaypointsRef = pathWaypoints;
    cache.pathTileSize = tileSize;
  }

  return cache.pathSegmentLengths;
};

const applyEnemyStatusAndAbility = (
  enemy: EngineEnemy,
  deltaSeconds: number,
): {
  speed: number;
  frozen: number;
  hasDashAbility: boolean;
  abilityActiveTimer?: number;
  abilityCooldown?: number;
} => {
  let speed = enemy.speed ?? 0;
  const isFrozen = (enemy.frozen ?? 0) > 0;

  let frozen = enemy.frozen ?? 0;
  if (isFrozen) {
    speed *= FROZEN_SPEED_MULTIPLIER;
    frozen = Math.max(0, frozen - deltaSeconds);
  }

  const hasDashAbility =
    enemy.abilityCooldown !== undefined || enemy.abilityActiveTimer !== undefined;
  if (!hasDashAbility) return { speed, frozen, hasDashAbility: false };

  const abilityActiveTimer = enemy.abilityActiveTimer ?? 0;
  const abilityCooldown = enemy.abilityCooldown ?? 0;

  // Freeze suppresses active dash and pauses dash cooldown progression.
  if (isFrozen) {
    return {
      speed,
      frozen,
      hasDashAbility: true,
      abilityActiveTimer: 0,
      abilityCooldown,
    };
  }

  if (abilityActiveTimer > 0) {
    return {
      speed: speed * DASH_SPEED_MULTIPLIER,
      frozen,
      hasDashAbility: true,
      abilityActiveTimer: Math.max(0, abilityActiveTimer - deltaSeconds),
      abilityCooldown,
    };
  }

  const nextCooldown = abilityCooldown - deltaSeconds;
  if (nextCooldown <= 0) {
    return {
      speed,
      frozen,
      hasDashAbility: true,
      abilityActiveTimer: DASH_DURATION_SECONDS,
      abilityCooldown: DASH_COOLDOWN_SECONDS,
    };
  }

  return {
    speed,
    frozen,
    hasDashAbility: true,
    abilityActiveTimer: 0,
    abilityCooldown: nextCooldown,
  };
};

const advanceAlongPath = (params: {
  pathWaypoints: readonly EngineVector2[];
  segmentLengths: number[] | undefined;
  tileSize: number;
  pathIndex: number;
  progress: number;
  distance: number;
}): { pathIndex: number; progress: number; leaked: boolean } => {
  const { pathWaypoints, segmentLengths, tileSize } = params;

  let searchIndex = params.pathIndex;
  let searchProgress = params.progress;
  let distanceRemaining = params.distance;

  // Safety break to prevent infinite loops in case of zero-length segments or massive deltas
  let loops = 0;
  while (distanceRemaining > 0 && loops < 20) {
    loops += 1;

    const s1 = pathWaypoints.at(searchIndex);
    const s2 = pathWaypoints.at(searchIndex + 1);
    if (s1 === undefined || s2 === undefined) {
      return { pathIndex: searchIndex, progress: searchProgress, leaked: true };
    }

    const cachedLength = segmentLengths?.at(searchIndex);
    const segLen = cachedLength ?? Math.hypot(s2[0] - s1[0], s2[1] - s1[1]) * tileSize;

    if (segLen <= 0.0001) {
      searchIndex += 1;
      searchProgress = 0;
      if (searchIndex >= pathWaypoints.length - 1) {
        return { pathIndex: searchIndex, progress: searchProgress, leaked: true };
      }
      continue;
    }

    const distanceToNext = (1 - searchProgress) * segLen;

    if (distanceRemaining >= distanceToNext) {
      distanceRemaining -= distanceToNext;
      searchProgress = 0;
      searchIndex += 1;
      if (searchIndex >= pathWaypoints.length - 1) {
        return { pathIndex: searchIndex, progress: searchProgress, leaked: true };
      }
      continue;
    }

    searchProgress += distanceRemaining / segLen;
    distanceRemaining = 0;
  }

  return { pathIndex: searchIndex, progress: searchProgress, leaked: false };
};

export const stepEnemies = (
  state: EngineState,
  pathWaypoints: readonly EngineVector2[],
  context: EngineTickContext,
  options: StepEnemiesOptions = {},
  cache?: EngineCache,
): EngineTickResult => {
  const tileSize = options.tileSize ?? DEFAULT_TILE_SIZE;
  const deltaSeconds = context.deltaMs / 1000;

  const events: EngineEvents = { immediate: [], deferred: [] };
  const nextEnemies = getOrCreateNextEnemies(cache);

  const segmentLengths = cache
    ? getOrUpdateSegmentLengths(cache, pathWaypoints, tileSize)
    : undefined;

  let livesLost = 0;
  let breaches: EnemyBreach[] | undefined;

  for (const enemy of state.enemies) {
    const status = applyEnemyStatusAndAbility(enemy, deltaSeconds);
    const movement = advanceAlongPath({
      pathWaypoints,
      segmentLengths,
      tileSize,
      pathIndex: enemy.pathIndex,
      progress: enemy.progress,
      distance: status.speed * deltaSeconds,
    });

    if (movement.leaked) {
      const leakCost = resolveLeakCost(enemy);
      livesLost += leakCost;
      breaches ??= [];
      breaches.push({ enemyId: enemy.id, enemyType: enemy.type, leakCost });
      continue;
    }

    const regen = applyShieldRegeneration(enemy, deltaSeconds);

    nextEnemies.push({
      ...enemy,
      pathIndex: movement.pathIndex,
      progress: movement.progress,
      frozen: status.frozen,
      abilityActiveTimer: status.hasDashAbility ? status.abilityActiveTimer : undefined,
      abilityCooldown: status.hasDashAbility ? status.abilityCooldown : undefined,
      ...(regen.shield !== undefined && { shield: regen.shield }),
      ...(regen.timeSinceLastHit !== undefined && { timeSinceLastHit: regen.timeSinceLastHit }),
    });
  }

  if (livesLost > 0) {
    const lifeLossEvent: EngineEvent = {
      type: 'LivesLost',
      amount: livesLost,
      source: 'enemy-leak',
      breaches,
    };
    events.immediate.push(lifeLossEvent);
  }

  const patch: EnginePatch = { enemies: cache ? nextEnemies.slice() : nextEnemies };

  return { patch, events };
};
