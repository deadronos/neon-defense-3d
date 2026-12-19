import { EffectKind, ProjectileBehavior, TowerType } from '../../types';
import { getEnemyTypeConfig } from '../config/enemyConfigs';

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
  EngineImpactAccumulator,
  EngineMutableVector3,
  EnginePatch,
  EngineProjectile,
  EngineState,
  EngineTickContext,
  EngineTickResult,
  EngineVector2,
  EngineVector3,
} from './types';

export interface TowerDamageProfile {
  /** Multiplier applied to energy shields (e.g., 2.0 for Cryo shield disruption). */
  shieldMultiplier: number;
  /** Fraction of enemy armor ignored (0..1, e.g., 1.0 ignores all armor). */
  armorPenetration: number;
}

const DEFAULT_DAMAGE_PROFILE: TowerDamageProfile = {
  shieldMultiplier: 1,
  armorPenetration: 0,
};

export const TOWER_DAMAGE_PROFILES: Record<TowerType, TowerDamageProfile> = {
  [TowerType.Basic]: { shieldMultiplier: 1, armorPenetration: 0 },
  [TowerType.Rapid]: { shieldMultiplier: 1, armorPenetration: 0 },
  [TowerType.Sniper]: { shieldMultiplier: 1, armorPenetration: 1 },
  [TowerType.Cryo]: { shieldMultiplier: 2, armorPenetration: 0 },
  [TowerType.Missile]: { shieldMultiplier: 1, armorPenetration: 1 },
};

export const getTowerDamageProfile = (weaponType: TowerType | undefined): TowerDamageProfile =>
  weaponType === undefined ? DEFAULT_DAMAGE_PROFILE : TOWER_DAMAGE_PROFILES[weaponType];

export const resolveEnemyArmor = (enemy: EngineEnemy): number => {
  const raw = enemy.armor ?? getEnemyTypeConfig(enemy.type)?.armor ?? 0;
  if (!Number.isFinite(raw)) return 0;
  return Math.min(0.95, Math.max(0, raw));
};

export interface StepProjectilesOptions {
  greedMultiplier?: number;
  tileSize?: number;
  mapWidth?: number;
  mapHeight?: number;
  routes?: readonly (readonly EngineVector2[])[];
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

const getOrCreateImpactAccumulator = (
  enemy: EngineEnemy,
  accumulators: Map<string, EngineImpactAccumulator>,
  pool: EngineImpactAccumulator[],
  poolCursor: { index: number },
): EngineImpactAccumulator => {
  const existing = accumulators.get(enemy.id);
  if (existing) return existing;

  let acc: EngineImpactAccumulator;
  if (poolCursor.index >= pool.length) {
    acc = {
      shield: 0,
      hp: 0,
      armor: 0,
      shieldDamage: 0,
      hpDamage: 0,
      totalDamage: 0,
    };
    pool.push(acc);
  } else {
    acc = pool[poolCursor.index];
  }
  poolCursor.index += 1;

  acc.shield = enemy.shield ?? 0;
  acc.hp = enemy.hp;
  acc.armor = resolveEnemyArmor(enemy);
  acc.shieldDamage = 0;
  acc.hpDamage = 0;
  acc.totalDamage = 0;

  accumulators.set(enemy.id, acc);
  return acc;
};

const applyHitDamage = (
  enemy: EngineEnemy,
  rawDamage: number,
  weaponType: TowerType | undefined,
  hits: Map<string, number>,
  accumulators: Map<string, EngineImpactAccumulator>,
  pool: EngineImpactAccumulator[],
  poolCursor: { index: number },
): number => {
  if (rawDamage <= 0) return 0;

  const acc = getOrCreateImpactAccumulator(enemy, accumulators, pool, poolCursor);
  const profile = getTowerDamageProfile(weaponType);

  let shieldDamage = 0;
  let remainingRaw = rawDamage;

  if (acc.shield > 0) {
    const shieldPotential = rawDamage * profile.shieldMultiplier;
    shieldDamage = Math.min(acc.shield, shieldPotential);
    acc.shield -= shieldDamage;
    acc.shieldDamage += shieldDamage;
    const consumedRaw =
      profile.shieldMultiplier > 0 ? shieldDamage / profile.shieldMultiplier : rawDamage;
    remainingRaw = Math.max(0, rawDamage - consumedRaw);
  }

  const effectiveArmor = acc.armor * (1 - profile.armorPenetration);
  const hpDamage = remainingRaw * (1 - effectiveArmor);
  acc.hp -= hpDamage;
  acc.hpDamage += hpDamage;

  const hitDealt = shieldDamage + hpDamage;
  acc.totalDamage += hitDealt;
  addHit(hits, enemy.id, hitDealt);

  return hitDealt;
};

const applyEnemyImpacts = (
  state: EngineState,
  accumulators: ReadonlyMap<string, EngineImpactAccumulator>,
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
    const acc = accumulators.get(enemy.id);
    if (!acc || acc.totalDamage <= 0) {
      survivors.push(enemy);
      continue;
    }

    const shieldDamage = acc.shieldDamage;
    const hpDamage = acc.hpDamage;
    const remainingShield = acc.shield;
    const remainingHp = acc.hp;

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

    survivors.push({
      ...enemy,
      hp: remainingHp,
      shield: remainingShield,
      frozen: nextFrozen,
      timeSinceLastHit: 0,
    });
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
  accumulators: Map<string, EngineImpactAccumulator>;
  impactPool: EngineImpactAccumulator[];
  impactPoolCursor: { index: number };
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
    accumulators,
    impactPool,
    impactPoolCursor,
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
    const hitDealt = applyHitDamage(
      enemy,
      damage,
      projectile.weaponType,
      hits,
      accumulators,
      impactPool,
      impactPoolCursor,
    );
    applyFreeze(freezeHits, enemy.id, projectile.freezeDuration);
    totalDamage += hitDealt;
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
  const hitDealt = applyHitDamage(
    target,
    projectile.damage,
    projectile.weaponType,
    params.hits,
    params.accumulators,
    params.impactPool,
    params.impactPoolCursor,
  );
  applyFreeze(params.freezeHits, projectile.targetId, projectile.freezeDuration);
  return { effectCounter: params.effectCounter, totalDamage: hitDealt };
};

interface StepProjectileFlightContext {
  enemies: readonly EngineEnemy[];
  enemiesById: ReadonlyMap<string, EngineEnemy>;
  enemyPositions: ReadonlyMap<string, EngineMutableVector3>;
  targetPositions: Map<string, EngineVector3>;
  impactContext: ImpactContext;
  hits: Map<string, number>;
  accumulators: Map<string, EngineImpactAccumulator>;
  impactPool: EngineImpactAccumulator[];
  impactPoolCursor: { index: number };
  freezeHits: Map<string, number>;
  addedEffects: EngineEffectIntent[];
  activeProjectiles: EngineProjectile[];
  deferredEvents: EngineEvent[];
  deltaSeconds: number;
  nowSeconds: number;
}

const stepSingleProjectile = (
  projectile: EngineProjectile,
  ctx: StepProjectileFlightContext,
  effectCounter: number,
): { effectCounter: number; damageDealt: number } => {
  const target = ctx.enemiesById.get(projectile.targetId);
  const liveTargetPos = resolveLiveTargetPosition(
    target,
    projectile.lastTargetPosition,
    ctx.enemyPositions,
    ctx.targetPositions,
    ctx.impactContext,
  );

  if (projectile.behavior === ProjectileBehavior.Hitscan) {
    const hitscanImpactPos =
      projectile.impactPosition ?? liveTargetPos ?? projectile.lastTargetPosition;
    if (!hitscanImpactPos) return { effectCounter, damageDealt: 0 };
    const resolved = resolveProjectileHit({
      projectile,
      impactPos: hitscanImpactPos,
      target,
      liveTargetPos,
      enemies: ctx.enemies,
      impactContext: ctx.impactContext,
      hits: ctx.hits,
      accumulators: ctx.accumulators,
      impactPool: ctx.impactPool,
      impactPoolCursor: ctx.impactPoolCursor,
      freezeHits: ctx.freezeHits,
      addedEffects: ctx.addedEffects,
      deferredEvents: ctx.deferredEvents,
      effectCounter,
      nowSeconds: ctx.nowSeconds,
    });
    return { effectCounter: resolved.effectCounter, damageDealt: resolved.totalDamage };
  }

  const isBallistic = projectile.behavior === ProjectileBehavior.Ballistic;
  const destination = isBallistic
    ? (projectile.impactPosition ?? projectile.lastTargetPosition ?? liveTargetPos)
    : (liveTargetPos ?? projectile.lastTargetPosition);
  if (!destination) return { effectCounter, damageDealt: 0 };

  const dist = Math.hypot(
    destination[0] - projectile.origin[0],
    destination[1] - projectile.origin[1],
    destination[2] - projectile.origin[2],
  );
  const progressRate = dist > 0 ? projectile.speed / dist : 1;
  const nextProgress = projectile.progress + ctx.deltaSeconds * progressRate;

  if (nextProgress >= 1) {
    const impactPos = projectile.impactPosition ?? destination;
    const resolved = resolveProjectileHit({
      projectile,
      impactPos,
      target,
      liveTargetPos,
      enemies: ctx.enemies,
      impactContext: ctx.impactContext,
      hits: ctx.hits,
      accumulators: ctx.accumulators,
      impactPool: ctx.impactPool,
      impactPoolCursor: ctx.impactPoolCursor,
      freezeHits: ctx.freezeHits,
      addedEffects: ctx.addedEffects,
      deferredEvents: ctx.deferredEvents,
      effectCounter,
      nowSeconds: ctx.nowSeconds,
    });
    return { effectCounter: resolved.effectCounter, damageDealt: resolved.totalDamage };
  }

  ctx.activeProjectiles.push({
    ...projectile,
    lastTargetPosition: destination,
    progress: nextProgress,
  });
  return { effectCounter, damageDealt: 0 };
};

const prepareProjectileStepCaches = (
  enemies: readonly EngineEnemy[],
  pathWaypoints: readonly EngineVector2[],
  tileSize: number,
  mapWidth?: number,
  mapHeight?: number,
  cache?: EngineCache,
  routes?: readonly (readonly EngineVector2[])[],
) => {
  const { hits, freezeHits, activeProjectiles, enemiesById } = getOrCreateProjectileCaches(cache);
  const accumulators = cache
    ? (cache.projectileImpactAccumulators ??= new Map<string, EngineImpactAccumulator>())
    : new Map<string, EngineImpactAccumulator>();
  accumulators.clear();
  const impactPool = cache
    ? (cache.projectileImpactPool ??= [])
    : ([] as EngineImpactAccumulator[]);

  const enemyPositions = cache ? cache.enemyPositions : new Map<string, EngineMutableVector3>();
  const enemyPositionPool = cache ? cache.enemyPositionPool : [];
  if (cache && cache.enemyPositionsSource !== enemies) {
    resetEnemyPositionsCache(cache);
  }

  const targetPositions = cache
    ? (cache.projectileTargetPositions ??= new Map<string, EngineVector3>())
    : new Map<string, EngineVector3>();
  targetPositions.clear();
  for (const enemy of enemies) {
    enemiesById.set(enemy.id, enemy);
  }

  const impactContext: ImpactContext = {
    enemyPositions,
    enemyPositionPool,
    spatialGrid: cache?.spatialGrid,
    pathWaypoints,
    routes,
    tileSize,
    mapWidth,
    mapHeight,
  };

  return {
    hits,
    freezeHits,
    activeProjectiles,
    enemiesById,
    accumulators,
    impactPool,
    enemyPositions,
    targetPositions,
    impactContext,
  };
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

  const {
    hits,
    freezeHits,
    activeProjectiles,
    enemiesById,
    accumulators,
    impactPool,
    enemyPositions,
    targetPositions,
    impactContext,
  } = prepareProjectileStepCaches(
    state.enemies,
    pathWaypoints,
    tileSize,
    options.mapWidth,
    options.mapHeight,
    cache,
    options.routes,
  );
  const impactPoolCursor = { index: 0 };

  let frameTotalDamage = 0;
  let nextEffectCounter = state.idCounters.effect;
  const addedEffects: EngineEffectIntent[] = [];

  const flightContext: StepProjectileFlightContext = {
    enemies: state.enemies,
    enemiesById,
    enemyPositions,
    targetPositions,
    impactContext,
    hits,
    accumulators,
    impactPool,
    impactPoolCursor,
    freezeHits,
    addedEffects,
    activeProjectiles,
    deferredEvents: events.deferred,
    deltaSeconds,
    nowSeconds,
  };

  for (const projectile of state.projectiles) {
    const step = stepSingleProjectile(projectile, flightContext, nextEffectCounter);
    nextEffectCounter = step.effectCounter;
    frameTotalDamage += step.damageDealt;
  }

  let nextEnemies: EngineEnemy[] = state.enemies;
  let nextEffects: EngineEffectIntent[] = state.effects;

  if (hits.size > 0) {
    const impact = applyEnemyImpacts(
      state,
      accumulators,
      freezeHits,
      enemyPositions,
      impactContext,
      greedMultiplier,
      nextEffectCounter,
      nowSeconds,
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
