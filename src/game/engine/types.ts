import type {
  ActiveSynergy,
  EffectKind,
  EnemyTypeName,
  ProjectileBehavior,
  TargetingMode,
  TowerType,
  UpgradeLevels,
} from '../../types';
import type { MetaUpgradeLevels } from '../metaProgression';

import type { EngineEvent } from './events';
import type { WaveArchetypeId, WavePreview, WaveSpawnEntry } from './waveDirector';

export type EngineVector2 = readonly [number, number];
export type EngineVector3 = readonly [number, number, number];
export type EngineMutableVector3 = [number, number, number];

export interface EngineEnemy {
  id: string;
  type: EnemyTypeName;
  /** Index of the assigned route when a map defines multiple routes (defaults to 0). */
  routeIndex?: number;
  pathIndex: number;
  progress: number;
  hp: number;
  maxHp?: number;
  shield?: number;
  maxShield?: number;
  speed?: number;
  reward?: number;
  color?: string;
  scale?: number;
  abilityCooldown?: number;
  abilityActiveTimer?: number;
  frozen?: number;
  leakCost?: number;
  armor?: number;
  shieldRegenDelaySec?: number;
  shieldRegenRatePerSec?: number;
  timeSinceLastHit?: number;
}

export interface EngineTower {
  id: string;
  type: TowerType;
  level: number;
  gridPosition: EngineVector2;
  /** Timestamp of the most recent shot (ms), kept for muzzle/recoil visuals and compatibility. */
  lastFired: number;
  /** Fixed-step cooldown timer remaining until the tower can fire again (ms). Undefined/<=0 means ready. */
  cooldownRemainingMs?: number;
  targetId?: string;
  targetingMode?: TargetingMode;
  /** Last targeting mode evaluated for sticky targeting; mode changes invalidate `targetId`. */
  lastTargetingMode?: TargetingMode;
  activeSynergies?: ActiveSynergy[];
}

export interface EngineProjectile {
  id: string;
  origin: EngineVector3;
  targetId: string;
  speed: number;
  progress: number;
  damage: number;
  color: string;
  weaponType?: TowerType;
  behavior?: ProjectileBehavior;
  impactPosition?: EngineVector3;
  hitRadius?: number;
  splashFalloffMin?: number;
  freezeDuration?: number;
  splashRadius?: number;
  lastTargetPosition?: EngineVector3;
}

export interface EngineEffectIntent {
  id: string;
  type: EffectKind;
  position: EngineVector3;
  color?: string;
  scale?: number;
  duration?: number;
  createdAt?: number;
}

export interface EngineWaveState {
  wave: number;
  phase: 'preparing' | 'spawning' | 'active' | 'completed';
  enemiesRemainingToSpawn: number;
  enemiesAlive: number;
  timerMs: number;
  spawnIntervalMs: number;
  archetypeId?: WaveArchetypeId;
  archetypeName?: string;
  spawnQueue?: readonly WaveSpawnEntry[];
  spawnCursor?: number;
  nextWaveSeed?: string | number;
  nextWaveRoguePhase?: number;
  nextWavePreview?: WavePreview;
  /** Number of enemy leaks recorded during the current wave. */
  leaksThisWave?: number;
}

export interface EngineIdCounters {
  enemy: number;
  tower: number;
  projectile: number;
  effect: number;
}

export interface EngineState {
  enemies: EngineEnemy[];
  towers: EngineTower[];
  projectiles: EngineProjectile[];
  effects: EngineEffectIntent[];
  wave: EngineWaveState | null;
  idCounters: EngineIdCounters;
  pendingEvents: EngineEvent[];
}

export interface EnginePatch {
  enemies?: EngineEnemy[];
  towers?: EngineTower[];
  projectiles?: EngineProjectile[];
  effects?: EngineEffectIntent[];
  wave?: EngineWaveState | null;
  idCounters?: Partial<EngineIdCounters>;
  pendingEvents?: EngineEvent[];
}

export interface EngineEvents {
  immediate: EngineEvent[];
  deferred: EngineEvent[];
}

export interface EngineTickContext {
  deltaMs: number;
  nowMs: number;
  rng: () => number;
  upgrades?: UpgradeLevels;
  metaUpgrades?: MetaUpgradeLevels;
}

export interface EngineTickResult {
  patch: EnginePatch;
  events: EngineEvents;
}

export interface EngineImpactAccumulator {
  shield: number;
  hp: number;
  armor: number;
  shieldDamage: number;
  hpDamage: number;
  totalDamage: number;
}

export type EngineAction =
  | { type: 'applyTickResult'; result: EngineTickResult }
  | { type: 'removeEffect'; effectId: string };
