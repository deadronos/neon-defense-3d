import { ENEMY_CONFIG_BY_TYPE, ENEMY_TYPES } from '../config/enemyConfigs';
import type { EnemyArchetypeConfig } from '../config/enemyConfigs';
import { isSectorCompleteWave } from '../progression';

import { calculateWaveClearBonus } from './economy';
import type { EngineEvent } from './events';
import { allocateId, applyEnginePatch } from './state';
import type {
  EngineEnemy,
  EngineEvents,
  EngineIdCounters,
  EnginePatch,
  EngineState,
  EngineTickContext,
  EngineTickResult,
  EngineVector2,
  EngineWaveState,
} from './types';
import { buildWavePlan, getWavePreview } from './waveDirector';

const DEFAULT_PREP_TIME_MS = 5000;
const BASE_SPAWN_INTERVAL_MS = 2000;
const INTERVAL_DECAY_PER_WAVE_MS = 100;
const MIN_SPAWN_INTERVAL_MS = 300;

export interface StepWaveOptions {
  prepTimeMs?: number;
  roguePhase?: number;
  runSeed?: string;
  currentMoney?: number;
  greedMultiplier?: number;
  enemySpeedMultiplier?: number;
  enemyHpMultiplier?: number;
  bountyMultiplier?: number;
  routes?: readonly (readonly EngineVector2[])[];
}

interface LegacyWaveConfig {
  count: number;
  bossCount: number;
  intervalMs: number;
  types: EnemyArchetypeConfig[];
}

const createLegacyWaveConfig = (wave: number): LegacyWaveConfig => {
  const count = 5 + Math.floor(wave * 1.5);
  const intervalMs = Math.max(
    MIN_SPAWN_INTERVAL_MS,
    BASE_SPAWN_INTERVAL_MS - wave * INTERVAL_DECAY_PER_WAVE_MS,
  );
  const types: EnemyArchetypeConfig[] = [ENEMY_TYPES.BASIC];
  if (wave >= 2) types.push(ENEMY_TYPES.FAST);
  if (wave >= 5) types.push(ENEMY_TYPES.TANK);
  const bossCount = wave % 5 === 0 ? Math.floor(wave / 5) : 0;
  return { count, bossCount, intervalMs, types };
};

export const createInitialWaveState = (
  prepTimeMs: number = DEFAULT_PREP_TIME_MS,
): EngineWaveState => ({
  wave: 0,
  phase: 'preparing',
  enemiesRemainingToSpawn: 0,
  enemiesAlive: 0,
  timerMs: prepTimeMs,
  spawnIntervalMs: BASE_SPAWN_INTERVAL_MS,
});

const chooseEnemyType = <T>(types: T[], rng: () => number): T => {
  if (types.length === 1) return types[0];
  const index = Math.floor(rng() * types.length);
  return types[Math.min(index, types.length - 1)];
};

const sampleWaveSeed = (rng: () => number): number => Math.floor(rng() * 0x100000000);

const ensureNextWavePreview = (
  waveState: EngineWaveState,
  roguePhase: number,
  runSeed: string | undefined,
  rng: () => number,
): EngineWaveState => {
  const nextWave = waveState.wave + 1;
  const isSameTargetWave = waveState.nextWavePreview?.wave === nextWave;
  const hasMatchingPreview =
    isSameTargetWave &&
    waveState.nextWaveRoguePhase === roguePhase &&
    (runSeed === undefined || waveState.nextWaveSeed === runSeed) &&
    waveState.nextWaveSeed !== undefined;

  if (hasMatchingPreview) return waveState;

  const nextWaveSeed =
    runSeed ??
    (isSameTargetWave && waveState.nextWaveSeed !== undefined
      ? waveState.nextWaveSeed
      : sampleWaveSeed(rng));
  const nextWavePreview = getWavePreview(nextWave, roguePhase, nextWaveSeed);

  return {
    ...waveState,
    nextWaveSeed,
    nextWaveRoguePhase: roguePhase,
    nextWavePreview,
  };
};

const spawnEnemy = (
  state: EngineState,
  wave: number,
  typeConfig: EnemyArchetypeConfig,
  rng: () => number,
  idCounters: EngineIdCounters,
  phaseMultiplier: number,
  enemyHpMultiplier: number,
  enemySpeedMultiplier: number,
  bountyMultiplier: number,
  routeIndex?: number,
): { enemy: EngineEnemy; idCounters: EngineIdCounters } => {
  const waveMultiplier = wave;
  const hp =
    typeConfig.hpBase * (1 + (waveMultiplier - 1) * 0.4) * phaseMultiplier * enemyHpMultiplier;
  const shield =
    (typeConfig.shield || 0) *
    (1 + (waveMultiplier - 1) * 0.5) *
    phaseMultiplier *
    enemyHpMultiplier;
  const abilityCooldown =
    typeConfig.abilities?.includes('dash') !== true ? undefined : 2000 + rng() * 3000;

  const allocationState = applyEnginePatch(state, { idCounters });
  const { id, state: afterId } = allocateId(allocationState, 'enemy');

  const enemy: EngineEnemy = {
    id,
    type: typeConfig.name,
    ...(routeIndex !== undefined && { routeIndex }),
    pathIndex: 0,
    progress: 0,
    hp,
    maxHp: hp,
    shield,
    maxShield: shield,
    speed: typeConfig.speed * enemySpeedMultiplier,
    reward: Math.floor((typeConfig.reward + Math.floor(waveMultiplier * 2)) * bountyMultiplier),
    color: typeConfig.color,
    scale: typeConfig.scale,
    abilityCooldown: abilityCooldown !== undefined ? abilityCooldown / 1000 : undefined,
    abilityActiveTimer: 0,
    frozen: 0,
    leakCost: typeConfig.leakCost,
    armor: typeConfig.armor,
    shieldRegenDelaySec: typeConfig.shieldRegenDelaySec,
    shieldRegenRatePerSec: typeConfig.shieldRegenRatePerSec,
    timeSinceLastHit: 0,
  };

  return { enemy, idCounters: afterId.idCounters };
};

const startNextWave = (
  waveState: EngineWaveState,
  roguePhase: number,
  runSeed: string | undefined,
  rng: () => number,
): { wave: EngineWaveState; events: EngineEvent[] } => {
  const nextWave = waveState.wave + 1;
  const currentSeed = runSeed ?? waveState.nextWaveSeed ?? sampleWaveSeed(rng);
  const plan = buildWavePlan(nextWave, roguePhase, currentSeed);
  const followingWave = nextWave + 1;
  const followingSeed = runSeed ?? sampleWaveSeed(rng);
  const followingPreview = getWavePreview(followingWave, roguePhase, followingSeed);

  const nextWaveState: EngineWaveState = {
    wave: nextWave,
    phase: 'spawning',
    enemiesRemainingToSpawn: plan.entries.length,
    enemiesAlive: 0,
    timerMs: plan.entries[0]?.delayMs ?? plan.spawnIntervalMs,
    spawnIntervalMs: plan.spawnIntervalMs,
    archetypeId: plan.archetypeId,
    archetypeName: plan.archetypeName,
    spawnQueue: plan.entries,
    spawnCursor: 0,
    nextWaveSeed: followingSeed,
    nextWaveRoguePhase: roguePhase,
    nextWavePreview: followingPreview,
    leaksThisWave: 0,
  };

  return { wave: nextWaveState, events: [{ type: 'WaveStarted', wave: nextWave }] };
};

interface SpawnStepOutput {
  waveState: EngineWaveState;
  enemies: EngineEnemy[];
  idCounters: EngineIdCounters;
  bossEvents: EngineEvent[];
}

const hasAvailablePath = (
  pathWaypoints: readonly EngineVector2[],
  routes?: readonly (readonly EngineVector2[])[],
): boolean => {
  if (routes && routes.length > 0) {
    return routes.some((route) => route.length > 0);
  }
  return pathWaypoints.length > 0;
};

const stepScheduledSpawning = (
  state: EngineState,
  waveState: EngineWaveState,
  pathWaypoints: readonly EngineVector2[],
  context: EngineTickContext,
  phaseMultiplier: number,
  enemyHpMultiplier: number,
  enemySpeedMultiplier: number,
  bountyMultiplier: number,
  idCounters: EngineIdCounters,
  routes?: readonly (readonly EngineVector2[])[],
): SpawnStepOutput => {
  const spawnQueue = waveState.spawnQueue ?? [];
  let spawnCursor = waveState.spawnCursor ?? 0;
  let timerMs = waveState.timerMs - context.deltaMs;
  let remaining = waveState.enemiesRemainingToSpawn;
  const spawnIntervalMs = waveState.spawnIntervalMs;
  const spawnList: EngineEnemy[] = [];
  const bossEvents: EngineEvent[] = [];
  let nextCounters = idCounters;
  const routeCount = routes && routes.length > 1 ? routes.length : 1;

  while (remaining > 0 && spawnCursor < spawnQueue.length && timerMs <= 0) {
    if (!hasAvailablePath(pathWaypoints, routes)) break;

    const entry = spawnQueue[spawnCursor];
    const typeConfig = ENEMY_CONFIG_BY_TYPE[entry.enemyType];
    const routeIndex = routeCount > 1 ? spawnCursor % routeCount : undefined;
    const spawnResult = spawnEnemy(
      state,
      waveState.wave,
      typeConfig,
      context.rng,
      nextCounters,
      phaseMultiplier,
      enemyHpMultiplier,
      enemySpeedMultiplier,
      bountyMultiplier,
      routeIndex,
    );
    nextCounters = spawnResult.idCounters;
    spawnList.push(spawnResult.enemy);

    if (entry.isBoss) {
      bossEvents.push({
        type: 'BossSpawned',
        enemyId: spawnResult.enemy.id,
        wave: waveState.wave,
      });
    }

    spawnCursor += 1;
    remaining -= 1;
    const nextDelayMs =
      spawnCursor < spawnQueue.length ? spawnQueue[spawnCursor].delayMs : spawnIntervalMs;
    timerMs += nextDelayMs;
  }

  const enemies = spawnList.length > 0 ? [...state.enemies, ...spawnList] : state.enemies;
  const phase = remaining === 0 ? 'active' : 'spawning';

  return {
    waveState: {
      ...waveState,
      phase,
      enemiesRemainingToSpawn: remaining,
      enemiesAlive: enemies.length,
      spawnCursor,
      timerMs: timerMs > 0 ? timerMs : spawnIntervalMs + timerMs,
    },
    enemies,
    idCounters: nextCounters,
    bossEvents,
  };
};

const stepLegacySpawning = (
  state: EngineState,
  waveState: EngineWaveState,
  pathWaypoints: readonly EngineVector2[],
  context: EngineTickContext,
  phaseMultiplier: number,
  enemyHpMultiplier: number,
  enemySpeedMultiplier: number,
  bountyMultiplier: number,
  idCounters: EngineIdCounters,
  routes?: readonly (readonly EngineVector2[])[],
): SpawnStepOutput => {
  let timerMs = waveState.timerMs - context.deltaMs;
  let remaining = waveState.enemiesRemainingToSpawn;
  let spawnCursor = waveState.spawnCursor ?? 0;
  const spawnIntervalMs = waveState.spawnIntervalMs;
  const spawnList: EngineEnemy[] = [];
  const bossEvents: EngineEvent[] = [];
  let nextCounters = idCounters;
  const routeCount = routes && routes.length > 1 ? routes.length : 1;

  const config = createLegacyWaveConfig(waveState.wave);
  while (remaining > 0 && timerMs <= 0) {
    if (!hasAvailablePath(pathWaypoints, routes)) break;

    const escortStride = Math.floor((config.count + config.bossCount) / (config.bossCount + 1));
    const isBoss = remaining % escortStride === 0 && remaining / escortStride <= config.bossCount;
    const typeConfig = isBoss ? ENEMY_TYPES.BOSS : chooseEnemyType(config.types, context.rng);
    const routeIndex = routeCount > 1 ? spawnCursor % routeCount : undefined;
    const spawnResult = spawnEnemy(
      state,
      waveState.wave,
      typeConfig,
      context.rng,
      nextCounters,
      phaseMultiplier,
      enemyHpMultiplier,
      enemySpeedMultiplier,
      bountyMultiplier,
      routeIndex,
    );
    nextCounters = spawnResult.idCounters;
    spawnList.push(spawnResult.enemy);

    if (isBoss) {
      bossEvents.push({
        type: 'BossSpawned',
        enemyId: spawnResult.enemy.id,
        wave: waveState.wave,
      });
    }
    spawnCursor += 1;
    timerMs += isBoss ? spawnIntervalMs * 1.5 : spawnIntervalMs;
    remaining -= 1;
  }

  const enemies = spawnList.length > 0 ? [...state.enemies, ...spawnList] : state.enemies;
  const phase = remaining === 0 ? 'active' : 'spawning';

  return {
    waveState: {
      ...waveState,
      phase,
      enemiesRemainingToSpawn: remaining,
      enemiesAlive: enemies.length,
      ...(routeCount > 1 && { spawnCursor }),
      timerMs: timerMs > 0 ? timerMs : spawnIntervalMs + timerMs,
    },
    enemies,
    idCounters: nextCounters,
    bossEvents,
  };
};

/* eslint-disable complexity */
export const stepWave = (
  state: EngineState,
  pathWaypoints: readonly EngineVector2[],
  context: EngineTickContext,
  options: StepWaveOptions = {},
): EngineTickResult => {
  const prepTimeMs = options.prepTimeMs ?? DEFAULT_PREP_TIME_MS;
  const roguePhase = options.roguePhase ?? 1;
  const phaseMultiplier = 1 + 0.35 * Math.max(0, roguePhase - 1);
  const enemySpeedMultiplier = options.enemySpeedMultiplier ?? 1;
  const enemyHpMultiplier = options.enemyHpMultiplier ?? 1;
  const bountyMultiplier = options.bountyMultiplier ?? 1;
  const initialWave = state.wave ?? createInitialWaveState(prepTimeMs);
  let waveState = { ...initialWave };
  let idCounters = { ...state.idCounters };
  let enemies = state.enemies;

  const events: EngineEvents = { immediate: [], deferred: [] };

  // Transition from active -> completed when enemies are cleared
  const shouldCompleteWave =
    waveState.phase === 'active' && waveState.enemiesRemainingToSpawn === 0 && enemies.length === 0;
  if (shouldCompleteWave) {
    if (waveState.wave >= 1) {
      let pendingMoney = 0;
      for (const pending of state.pendingEvents) {
        if (pending.type === 'EnemyKilled') pendingMoney += pending.reward;
        else if (pending.type === 'MoneyAwarded') pendingMoney += pending.amount;
      }
      const effectiveMoney =
        options.currentMoney !== undefined ? options.currentMoney + pendingMoney : undefined;
      const bonus = calculateWaveClearBonus({
        wave: waveState.wave,
        roguePhase: options.roguePhase,
        leaksThisWave: waveState.leaksThisWave ?? 0,
        currentMoney: effectiveMoney,
        greedMultiplier: options.greedMultiplier,
      });
      events.immediate.push({
        type: 'WaveBonusAwarded',
        wave: waveState.wave,
        clearBonus: bonus.clearBonus,
        noLeakBonus: bonus.noLeakBonus,
        interestBonus: bonus.interestBonus,
        totalBonus: bonus.totalBonus,
      });
    }
    events.immediate.push({ type: 'WaveCompleted', wave: waveState.wave });
    waveState = {
      ...waveState,
      phase: 'completed',
      timerMs: prepTimeMs,
      enemiesAlive: 0,
    };
  }

  const awaitingNextPhase =
    options.roguePhase !== undefined && isSectorCompleteWave(waveState.wave);
  if (waveState.phase === 'completed' && !awaitingNextPhase) {
    waveState = { ...waveState, phase: 'preparing', timerMs: prepTimeMs };
  }

  if (waveState.phase === 'preparing') {
    waveState = ensureNextWavePreview(waveState, roguePhase, options.runSeed, context.rng);
    const nextTimer = waveState.timerMs - context.deltaMs;
    if (nextTimer <= 0) {
      const started = startNextWave(waveState, roguePhase, options.runSeed, context.rng);
      waveState = started.wave;
      events.immediate.push(...started.events);
    } else {
      waveState = { ...waveState, timerMs: nextTimer };
    }
  } else if (waveState.phase === 'spawning') {
    const spawnStep =
      waveState.spawnQueue !== undefined
        ? stepScheduledSpawning(
            state,
            waveState,
            pathWaypoints,
            context,
            phaseMultiplier,
            enemyHpMultiplier,
            enemySpeedMultiplier,
            bountyMultiplier,
            idCounters,
            options.routes,
          )
        : stepLegacySpawning(
            state,
            waveState,
            pathWaypoints,
            context,
            phaseMultiplier,
            enemyHpMultiplier,
            enemySpeedMultiplier,
            bountyMultiplier,
            idCounters,
            options.routes,
          );

    waveState = spawnStep.waveState;
    enemies = spawnStep.enemies;
    idCounters = spawnStep.idCounters;
    events.immediate.push(...spawnStep.bossEvents);
  } else if (waveState.phase === 'active') {
    waveState = { ...waveState, enemiesAlive: enemies.length };
  }

  const patch: EnginePatch = {
    enemies: enemies !== state.enemies ? enemies : undefined,
    idCounters: idCounters !== state.idCounters ? idCounters : undefined,
    wave: waveState,
  };

  return { patch, events };
};
/* eslint-enable complexity */
