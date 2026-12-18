import { EffectKind, ProjectileBehavior } from '../../types';

import { getOrCreateProjectileCaches, resetEnemyPositionsCache } from './cacheUtils';
import type { EngineEvent } from './events';
import { distanceSquaredXZ } from './math';
import { createEffectIntent } from './projectile/effects';
import {
  DEFAULT_BALLISTIC_HIT_RADIUS,
  addHit,
  applyFreeze,
  computeSplashDamage,
} from './projectile/hitResolution';
import { ensureEnemyPosition, findTargetsInSplash } from './projectile/impactSearch';
import type { ImpactContext } from './projectile/impactSearch';
import type { EngineCache } from './step';
import type {
  EngineEffectIntent,
  EngineEnemy,
  EngineEvents,
  EngineMutableVector3,
  EnginePatch,
  EngineProjectile,
  EngineState,
  EngineTickContext,
  EngineTickResult,
  EngineVector2,
  EngineVector3,
} from './types';

export interface StepProjectilesOptions {
  greedMultiplier?: number;
  tileSize?: number;
}

const DEFAULT_TILE_SIZE = 2;
const DEFAULT_EFFECT_SCALE = 0.4;
const HP_HIT_EFFECT_COLOR = '#ffb347';
const SHIELD_HIT_EFFECT_COLOR = '#22d3ee';
const FREEZE_EFFECT_COLOR = '#a5f3fc';
const HP_HIT_EFFECT_DURATION = 0.35;
const SHIELD_HIT_EFFECT_DURATION = 0.45;
const FREEZE_EFFECT_DURATION = 0.55;
const SPLASH_EFFECT_DURATION = 0.5;
const DEATH_EFFECT_DURATION = 0.8;

interface EnemyImpactResult {
  survivors: EngineEnemy[];
  effects: EngineEffectIntent[];
  killedEvents: EngineEvent[];
  nextEffectCounter: number;
}

const pushEffect = (
  effects: EngineEffectIntent[],
  kind: EffectKind,
  effectCounter: number,
  position: EngineVector3,
  color: string | undefined,
  scale: number,
  createdAt: number,
  duration: number,
): number => {
  const result = createEffectIntent(
    kind,
    effectCounter,
    position,
    color,
    scale,
    createdAt,
    duration,
  );
  effects.push(result.effect);
  return result.newCounter;
};

const emitEnemyHitEffects = (
  effects: EngineEffectIntent[],
  enemy: EngineEnemy,
  position: EngineVector3,
  shieldDamage: number,
  hpDamage: number,
  remainingHp: number,
  addedFreeze: number | undefined,
  nowSeconds: number,
  effectCounter: number,
): number => {
  const enemyScale = enemy.scale ?? DEFAULT_EFFECT_SCALE;
  let nextEffectCounter = effectCounter;

  if (shieldDamage > 0) {
    nextEffectCounter = pushEffect(
      effects,
      EffectKind.ShieldHit,
      nextEffectCounter,
      position,
      SHIELD_HIT_EFFECT_COLOR,
      enemyScale,
      nowSeconds,
      SHIELD_HIT_EFFECT_DURATION,
    );
  }

  if (hpDamage > 0 && remainingHp > 0) {
    nextEffectCounter = pushEffect(
      effects,
      EffectKind.HpHit,
      nextEffectCounter,
      position,
      HP_HIT_EFFECT_COLOR,
      enemyScale,
      nowSeconds,
      HP_HIT_EFFECT_DURATION,
    );
  }

  if (addedFreeze !== undefined && addedFreeze > 0) {
    nextEffectCounter = pushEffect(
      effects,
      EffectKind.Freeze,
      nextEffectCounter,
      position,
      FREEZE_EFFECT_COLOR,
      enemyScale,
      nowSeconds,
      FREEZE_EFFECT_DURATION,
    );
  }

  if (remainingHp <= 0) {
    nextEffectCounter = pushEffect(
      effects,
      EffectKind.Death,
      nextEffectCounter,
      position,
      enemy.color,
      enemyScale,
      nowSeconds,
      DEATH_EFFECT_DURATION,
    );
  }

  return nextEffectCounter;
};

const applyEnemyImpacts = (
  state: EngineState,
  hits: ReadonlyMap<string, number>,
  freezeHits: ReadonlyMap<string, number>,
  enemyPositions: ReadonlyMap<string, EngineMutableVector3>,
  impactContext: ImpactContext,
  greedMultiplier: number,
  effectCounter: number,
  nowSeconds: number,
): EnemyImpactResult => {
  const survivors: EngineEnemy[] = [];
  const effects: EngineEffectIntent[] = [];
  const killedEvents: EngineEvent[] = [];
  let nextEffectCounter = effectCounter;

  for (const enemy of state.enemies) {
    const damage = hits.get(enemy.id) ?? 0;
    if (damage <= 0) {
      survivors.push(enemy);
      continue;
    }

    const currentShield = enemy.shield ?? 0;
    const shieldDamage = Math.min(currentShield, damage);
    const hpDamage = damage - shieldDamage;

    const remainingShield = currentShield - shieldDamage;
    const remainingHp = enemy.hp - hpDamage;

    const addedFreeze = freezeHits.get(enemy.id);
    const frozenValue = enemy.frozen ?? 0;
    const nextFrozen = addedFreeze !== undefined ? Math.max(frozenValue, addedFreeze) : frozenValue;

    const rawPosition = enemyPositions.get(enemy.id) ?? ensureEnemyPosition(enemy, impactContext);
    const position: EngineVector3 = [rawPosition[0], rawPosition[1], rawPosition[2]];

    nextEffectCounter = emitEnemyHitEffects(
      effects,
      enemy,
      position,
      shieldDamage,
      hpDamage,
      remainingHp,
      addedFreeze,
      nowSeconds,
      nextEffectCounter,
    );

    if (remainingHp <= 0) {
      const reward = Math.floor((enemy.reward ?? 0) * greedMultiplier);
      killedEvents.push({ type: 'EnemyKilled', enemyId: enemy.id, reward });
      continue;
    }

    survivors.push({ ...enemy, hp: remainingHp, shield: remainingShield, frozen: nextFrozen });
  }

  return { survivors, effects, killedEvents, nextEffectCounter };
};

const resolveLiveTargetPosition = (
  target: EngineEnemy | undefined,
  previous: EngineVector3 | undefined,
  enemyPositions: ReadonlyMap<string, EngineMutableVector3>,
  targetPositions: Map<string, EngineVector3>,
  impactContext: ImpactContext,
): EngineVector3 | undefined => {
  if (!target) return undefined;
  const shared = targetPositions.get(target.id);
  if (shared) return shared;
  const p = enemyPositions.get(target.id) ?? ensureEnemyPosition(target, impactContext);
  const resolved: EngineVector3 =
    previous && previous[0] === p[0] && previous[1] === p[1] && previous[2] === p[2]
      ? previous
      : [p[0], p[1], p[2]];
  targetPositions.set(target.id, resolved);
  return resolved;
};

interface ImpactResolutionParams {
  projectile: EngineProjectile;
  impactPos: EngineVector3;
  target: EngineEnemy | undefined;
  liveTargetPos: EngineVector3 | undefined;
  enemies: readonly EngineEnemy[];
  impactContext: ImpactContext;
  hits: Map<string, number>;
  freezeHits: Map<string, number>;
  addedEffects: EngineEffectIntent[];
  deferredEvents: EngineEvent[];
  effectCounter: number;
  nowSeconds: number;
}

const applySplashImpact = (
  params: ImpactResolutionParams,
): { effectCounter: number; totalDamage: number } => {
  const {
    projectile,
    impactPos,
    enemies,
    impactContext,
    hits,
    freezeHits,
    addedEffects,
    deferredEvents,
    nowSeconds,
  } = params;
  const splashRadius = projectile.splashRadius ?? 0;
  const splash = createEffectIntent(
    EffectKind.Splash,
    params.effectCounter,
    impactPos,
    projectile.color,
    splashRadius,
    nowSeconds,
    SPLASH_EFFECT_DURATION,
  );
  addedEffects.push(splash.effect);
  deferredEvents.push({ type: 'EffectSpawned', effectId: splash.effect.id });

  let totalDamage = 0;
  findTargetsInSplash(impactPos, splashRadius, enemies, impactContext, (enemy, distanceXZ) => {
    const damage = computeSplashDamage(
      projectile.damage,
      distanceXZ,
      splashRadius,
      projectile.splashFalloffMin,
      projectile.behavior,
    );
    if (damage <= 0) return;
    addHit(hits, enemy.id, damage);
    applyFreeze(freezeHits, enemy.id, projectile.freezeDuration);
    totalDamage += damage;
  });

  return { effectCounter: splash.newCounter, totalDamage };
};

const resolveProjectileHit = (
  params: ImpactResolutionParams,
): { effectCounter: number; totalDamage: number } => {
  const { projectile, impactPos, target, liveTargetPos } = params;
  if (projectile.splashRadius != null && projectile.splashRadius > 0) {
    return applySplashImpact(params);
  }
  if (!target) {
    return { effectCounter: params.effectCounter, totalDamage: 0 };
  }
  if (projectile.behavior === ProjectileBehavior.Ballistic) {
    if (!liveTargetPos) {
      return { effectCounter: params.effectCounter, totalDamage: 0 };
    }
    const hitRadius = projectile.hitRadius ?? DEFAULT_BALLISTIC_HIT_RADIUS;
    if (distanceSquaredXZ(impactPos, liveTargetPos) > hitRadius * hitRadius) {
      return { effectCounter: params.effectCounter, totalDamage: 0 };
    }
  }
  addHit(params.hits, projectile.targetId, projectile.damage);
  applyFreeze(params.freezeHits, projectile.targetId, projectile.freezeDuration);
  return { effectCounter: params.effectCounter, totalDamage: projectile.damage };
};

export const stepProjectiles = (
  state: EngineState,
  pathWaypoints: readonly EngineVector2[],
  context: EngineTickContext,
  options: StepProjectilesOptions = {},
  cache?: EngineCache,
): EngineTickResult => {
  const tileSize = options.tileSize ?? DEFAULT_TILE_SIZE;
  const greedMultiplier = options.greedMultiplier ?? 1;
  const deltaSeconds = context.deltaMs / 1000;
  const nowSeconds = context.nowMs / 1000;

  const events: EngineEvents = { immediate: [], deferred: [] };

  if (state.projectiles.length === 0) {
    return { patch: {}, events };
  }

  // Reuse or create structures
  const { hits, freezeHits, activeProjectiles, enemiesById } = getOrCreateProjectileCaches(cache);

  let frameTotalDamage = 0;
  let nextEffectCounter = state.idCounters.effect;
  const addedEffects: EngineEffectIntent[] = [];

  // Cache enemy positions for splash checks and effects.
  const enemyPositions = cache ? cache.enemyPositions : new Map<string, EngineMutableVector3>();
  const enemyPositionPool = cache ? cache.enemyPositionPool : [];
  const positionsFromCache = cache?.enemyPositionsSource === state.enemies;
  if (cache && !positionsFromCache) {
    resetEnemyPositionsCache(cache);
  }

  // Build context for impact search
  const impactContext: ImpactContext = {
    enemyPositions,
    enemyPositionPool,
    spatialGrid: cache?.spatialGrid,
    pathWaypoints,
    tileSize,
  };

  // Published tuples can outlive this tick. Share one immutable position per
  // target instead of retaining mutable entries from the enemy position pool.
  const targetPositions = cache
    ? (cache.projectileTargetPositions ??= new Map<string, EngineVector3>())
    : new Map<string, EngineVector3>();
  targetPositions.clear();
  for (const enemy of state.enemies) {
    enemiesById.set(enemy.id, enemy);
  }

  for (const projectile of state.projectiles) {
    const target = enemiesById.get(projectile.targetId);
    const liveTargetPos = resolveLiveTargetPosition(
      target,
      projectile.lastTargetPosition,
      enemyPositions,
      targetPositions,
      impactContext,
    );

    if (projectile.behavior === ProjectileBehavior.Hitscan) {
      const hitscanImpactPos =
        projectile.impactPosition ?? liveTargetPos ?? projectile.lastTargetPosition;
      if (!hitscanImpactPos) continue;
      const resolved = resolveProjectileHit({
        projectile,
        impactPos: hitscanImpactPos,
        target,
        liveTargetPos,
        enemies: state.enemies,
        impactContext,
        hits,
        freezeHits,
        addedEffects,
        deferredEvents: events.deferred,
        effectCounter: nextEffectCounter,
        nowSeconds,
      });
      nextEffectCounter = resolved.effectCounter;
      frameTotalDamage += resolved.totalDamage;
      continue;
    }

    const isBallistic = projectile.behavior === ProjectileBehavior.Ballistic;
    const destination = isBallistic
      ? (projectile.impactPosition ?? projectile.lastTargetPosition ?? liveTargetPos)
      : (liveTargetPos ?? projectile.lastTargetPosition);
    if (!destination) continue;

    const dist = Math.hypot(
      destination[0] - projectile.origin[0],
      destination[1] - projectile.origin[1],
      destination[2] - projectile.origin[2],
    );
    const progressRate = dist > 0 ? projectile.speed / dist : 1;
    const nextProgress = projectile.progress + deltaSeconds * progressRate;

    if (nextProgress >= 1) {
      const impactPos = projectile.impactPosition ?? destination;
      const resolved = resolveProjectileHit({
        projectile,
        impactPos,
        target,
        liveTargetPos,
        enemies: state.enemies,
        impactContext,
        hits,
        freezeHits,
        addedEffects,
        deferredEvents: events.deferred,
        effectCounter: nextEffectCounter,
        nowSeconds,
      });
      nextEffectCounter = resolved.effectCounter;
      frameTotalDamage += resolved.totalDamage;
      continue;
    }

    activeProjectiles.push({
      ...projectile,
      lastTargetPosition: destination,
      progress: nextProgress,
    });
  }

  let nextEnemies: EngineEnemy[] = state.enemies;
  let nextEffects: EngineEffectIntent[] = state.effects;

  if (hits.size > 0) {
    const impact = applyEnemyImpacts(
      state,
      hits,
      freezeHits,
      enemyPositions,
      impactContext,
      greedMultiplier,
      nextEffectCounter,
      context.nowMs / 1000,
    );
    nextEnemies = impact.survivors;
    nextEffectCounter = impact.nextEffectCounter;
    events.deferred.push(...impact.killedEvents);
    addedEffects.push(...impact.effects);
  }

  if (addedEffects.length > 0) {
    nextEffects = [...state.effects, ...addedEffects];
  }

  const patch: EnginePatch = {
    projectiles: cache ? activeProjectiles.slice() : activeProjectiles,
    enemies: hits.size > 0 ? nextEnemies : undefined,
    effects: nextEffects !== state.effects ? nextEffects : undefined,
    idCounters:
      nextEffectCounter !== state.idCounters.effect ? { effect: nextEffectCounter } : undefined,
  };

  if (frameTotalDamage > 0) {
    events.deferred.push({ type: 'DamageDealt', amount: frameTotalDamage });
  }

  return { patch, events };
};
