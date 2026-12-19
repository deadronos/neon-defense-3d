import type { WaveArchetypeId, WavePreview } from './game/engine/waveDirector';
import type { SectorModifier } from './game/maps/challenges';
import type { MetaProgressionState } from './game/metaProgression';

export type { MapDefinition, MapSize, TileModifierEntry } from './game/maps/mapDefinition';

/**
 * Closed union of supported tile modifier types.
 */
export const TileModifierType = {
  /** Boosts tower damage (+25%) and reduces cooldown (-10%). */
  Energized: 'energized',
  /** Boosts tower range (+25%). */
  HighGround: 'high_ground',
  /** Slows enemies (-25%) and applies non-lethal chip damage on path tiles. */
  Hazard: 'hazard',
  /** Balanced node granting +15% damage and +15% range. */
  PowerNode: 'power_node',
} as const;

export type TileModifierType = (typeof TileModifierType)[keyof typeof TileModifierType];

/**
 * Placement and behavior metadata for a single modified map tile.
 */
export interface TileModifier {
  x: number;
  z: number;
  type: TileModifierType;
  value?: number;
}

/**
 * Represents a 2D vector as a tuple of [x, y] coordinates.
 */
export type Vector2 = [number, number];

/**
 * Represents a 3D vector as a tuple of [x, y, z] coordinates.
 */
export type Position3 = readonly [number, number, number];

/** Renderer quality preset for performance tuning. */
export type GraphicsQuality = 'high' | 'low';

/**
 * Interface representing the global state of the game.
 */
export interface GameState {
  /** Current amount of money available to the player. */
  money: number;
  /** Current number of lives remaining. */
  lives: number;
  /** Current wave number. */
  wave: number;
  /** Monotonic marker incremented only when a WaveStarted engine event is applied. */
  waveStartedNonce: number;
  /** Last wave number observed in a WaveStarted engine event (diagnostic). */
  lastWaveStartedWave: number;
  /** Boolean indicating if the game loop is currently running (enemies moving, etc). */
  isPlaying: boolean;
  /** Whether the game has reached a terminal game over state. */
  isGameOver?: boolean;
  /** Current status of the game session. */
  gameStatus: 'idle' | 'playing' | 'gameover' | 'victory'; // Added 'victory'

  /** Currently selected entity id for inspectors or null. */
  selectedEntityId: string | null;
  /** Currently selected tower type when placing; null otherwise. */
  selectedTower: TowerType | null;

  /** Graphics quality preset (affects postprocessing, trails, etc.). */
  graphicsQuality: GraphicsQuality;

  /** Index of the current map in the campaign. -1 indicates procedural/custom. */
  currentMapIndex: number;

  /** Procedural Generation State */
  gameMode: 'CLASSIC' | 'ROGUELITE';
  roguePhase: number; // 1-indexed difficulty phase
  roguePhaseCompleted: boolean;

  customMapSeed: string | null;
  customMapLayout: number[][] | null;
  /** Seed for the deterministic run-scoped engine RNG. */
  runSeed?: string;
  /** Active daily challenge or selected sector ID, if any. */
  activeChallengeId?: string | null;
  /** Active sector-wide modifiers for the current run, if any. */
  activeSectorModifiers?: SectorModifier[];

  // Campaign & Tech Tree
  researchPoints: number;
  totalDamageDealt: number;
  totalCurrencyEarned: number;
  upgrades: UpgradeLevels;

  // Persistent Meta-Progression
  metaProgression: MetaProgressionState;
  lastRunShardsAwarded: number;

  /**
   * Incremented whenever a major state change (like loading a save) requires
   * a full remount of the game scene components.
   */
  sessionNonce: number;
  /** Kill streak / announcer payload (null when hidden). */
  announcement: {
    text: string;
    subtext?: string;
    id: number;
  } | null;
  /** Latest base breach alert payload (null when hidden). */
  breachAlert?: BreachAlert | null;
  /** Kill bounty income accumulated during the currently active wave. */
  currentWaveKillIncome?: number;
  /** Income breakdown for the most recently completed wave. */
  lastWaveIncome?: WaveIncomeBreakdown | null;
  /** Latest wave-clear income summary banner payload (null when hidden). */
  waveIncomeBanner?: WaveIncomeBanner | null;
}

export interface WaveIncomeBreakdown {
  wave: number;
  killIncome: number;
  clearBonus: number;
  noLeakBonus: number;
  interestBonus: number;
  totalIncome: number;
}

export interface WaveIncomeBanner extends WaveIncomeBreakdown {
  id: number;
}

export interface BreachAlert {
  id: number;
  livesLost: number;
  enemyTypes: EnemyTypeName[];
  label: string;
  sublabel?: string;
}

export const UpgradeType = {
  GLOBAL_DAMAGE: 'GLOBAL_DAMAGE',
  GLOBAL_RANGE: 'GLOBAL_RANGE',
  GLOBAL_GREED: 'GLOBAL_GREED',
  // Per-tower or specific upgrades
  // Can add specific tower upgrades later if needed, generic for now
} as const;

export type UpgradeType = (typeof UpgradeType)[keyof typeof UpgradeType];

/** Sparse per-upgrade level map keyed by {@link UpgradeType}. */
export type UpgradeLevels = { [key in UpgradeType]?: number };

/**
 * Display names for enemy archetypes. Shared by ENEMY_TYPES and engine entities.
 */
export const EnemyTypeName = {
  Drone: 'Drone',
  Scout: 'Scout',
  Heavy: 'Heavy',
  Titan: 'Titan',
} as const;

export type EnemyTypeName = (typeof EnemyTypeName)[keyof typeof EnemyTypeName];

/**
 * Configuration settings for an enemy type.
 */
export interface EnemyConfig {
  /** Movement speed of the enemy in world units per second. */
  speed: number;
  /** Base hit points of the enemy. */
  hp: number;
  /** Base shield points of the enemy. */
  shield: number;
  /** Money reward for killing this enemy. */
  reward: number;
  /** Color of the enemy for rendering. */
  color: string;
  /** Visual scale of the enemy. */
  scale?: number;
  /** Optional list of special abilities (e.g., 'dash'). */
  abilities?: string[] | undefined;
  /** Lives lost if this enemy reaches the base. */
  leakCost?: number;
  /** Fractional HP damage mitigation (0..1) applied after shields break. */
  armor?: number;
  /** Out-of-combat delay in seconds before shield regeneration starts. */
  shieldRegenDelaySec?: number;
  /** Shield points regenerated per second once regen delay has elapsed. */
  shieldRegenRatePerSec?: number;
}

/**
 * Represents an active enemy entity in the game world.
 */
export interface EnemyEntity {
  type?: EnemyTypeName;
  /** Unique identifier for the enemy instance. */
  id: string;
  /** Configuration settings for this enemy type. */
  config: EnemyConfig;
  /** Index of the current waypoint in the path. */
  pathIndex: number;
  /** Progress towards the next waypoint (0 to 1). */
  progress: number;
  /** Current 3D position of the enemy. */
  position: Position3;
  /** Current hit points remaining. */
  hp: number;
  maxHp?: number;
  /** Current shield points remaining. */
  shield: number;
  /** Maximum shield points. */
  maxShield: number;
  /** Timer for frozen status effect (0 if not frozen). */
  frozen: number;
  /** Cooldown timer for enemy ability usage. */
  abilityCooldown: number;
  /** Timer for active duration of an ability. */
  abilityActiveTimer: number;
  /** Visual-only hit flash intensity (0..1), decayed by renderer. */
  hitFlash?: number;
  /** Yaw heading in radians (atan2(dx, dz)) facing the enemy's travel direction. */
  heading?: number;
}

/**
 * Closed union of projectile flight and hit resolution behaviors.
 */
export const ProjectileBehavior = {
  /** Tracks the live target position until impact. */
  Homing: 'homing',
  /** Aims at a fixed predictive impact position without mid-flight tracking. */
  Ballistic: 'ballistic',
  /** Resolves impact immediately on the locked target without flight delay. */
  Hitscan: 'hitscan',
} as const;

export type ProjectileBehavior = (typeof ProjectileBehavior)[keyof typeof ProjectileBehavior];

/**
 * Represents an active projectile entity.
 */
export interface ProjectileEntity {
  /** Unique identifier for the projectile. */
  id: string;
  /** Starting position of the projectile. */
  startPos: Position3;
  /** Current world position of the projectile. */
  position: Position3;
  /** Last known target world position, used when the live target is no longer available. */
  lastTargetPosition?: Position3;
  /** ID of the target enemy. */
  targetId: string | null;
  /** Speed of the projectile. */
  speed: number;
  /** Progress of the projectile towards the target (0 to 1). */
  progress: number;
  /** Damage dealt by the projectile. */
  damage: number;
  /** Color of the projectile. */
  color: string;
  /** Tower type that fired the projectile; renderer falls back to Basic when absent. */
  weaponType?: TowerType;
  /** Flight/resolution behavior of the projectile. */
  behavior?: ProjectileBehavior;
  /** Fixed world impact position for ballistic projectiles. */
  impactPosition?: Position3;
}

/**
 * Enum defining the available tower types.
 */
export const TowerType = {
  /** Basic balanced tower. */
  Basic: 'Basic',
  /** High fire rate, low range tower. */
  Rapid: 'Rapid',
  /** Long range, high damage tower. */
  Sniper: 'Sniper',
  /** Slows enemies down. */
  Cryo: 'Cryo',
  /** Deals splash damage. */
  Missile: 'Missile',
} as const;

export type TowerType = (typeof TowerType)[keyof typeof TowerType];

/**
 * Configuration settings for a tower type.
 */
export interface TowerConfig {
  name: string;
  cost: number;
  range: number;
  damage: number;
  cooldown: number;
  color: string;
  description: string;
  /** Projectile flight speed in world units per second. */
  projectileSpeed: number;
  /** Flight and impact resolution behavior. */
  projectileBehavior: ProjectileBehavior;
  /** Minimum damage multiplier at the outer edge of splashRadius (0..1). */
  splashFalloffMin?: number;
  /** Direct hit tolerance radius in XZ world units for non-splash ballistic shots. */
  hitRadius?: number;
  freezeDuration?: number;
  splashRadius?: number;
}

/**
 * Represents an active tower entity placed on the grid.
 */
export const TargetingMode = {
  First: 'first',
  Strongest: 'strongest',
  Closest: 'closest',
  Last: 'last',
} as const;

export type TargetingMode = (typeof TargetingMode)[keyof typeof TargetingMode];

export interface TowerEntity {
  targetingMode?: TargetingMode;
  /** Unique identifier for the tower. */
  id: string;
  /** Type of the tower. */
  type: TowerType;
  /** Grid coordinates [x, z] where the tower is placed. */
  gridPos: Vector2;
  /** World position of the tower. */
  position: Position3;
  /** Timestamp of the last shot fired. */
  lastFired: number;
  /** ID of the current target enemy. */
  targetId: string | null;
  /** Upgrade level of the tower. */
  level: number;
  /** Active synergies affecting this tower. */
  activeSynergies?: ActiveSynergy[];
}

/**
 * Closed union of impact effect kinds emitted by the engine.
 */
export const EffectKind = {
  /** Non-lethal hit point damage. */
  HpHit: 'hpHit',
  /** Shield absorbed damage. */
  ShieldHit: 'shieldHit',
  /** Freeze status applied. */
  Freeze: 'freeze',
  /** Splash damage impact. */
  Splash: 'splash',
  /** Enemy destroyed. */
  Death: 'death',
} as const;

export type EffectKind = (typeof EffectKind)[keyof typeof EffectKind];

/**
 * Represents a visual effect entity (particles, explosions, etc.).
 */
export interface EffectEntity {
  /** Unique identifier for the effect. */
  id: string;
  /** Kind of impact effect; renderer falls back to a default profile when absent or legacy. */
  type?: EffectKind;
  /** World position of the effect. */
  position: Position3;
  /** Color of the effect. */
  color?: string;
  /** Visual scale of the effect. */
  scale?: number;
  /** Timestamp when the effect was created. */
  createdAt?: number;
  /** Duration of the effect in seconds. */
  duration?: number;
}

/**
 * Enum defining the types of tiles in the map grid.
 */
export const TileType = {
  /** Empty grass tile (buildable?). Usually non-path. */
  Grass: 0,
  /** Path tile where enemies walk. */
  Path: 1,
  /** Enemy spawn point. */
  Spawn: 2,
  /** Player base (destination). */
  Base: 3,
} as const;

export type TileType = (typeof TileType)[keyof typeof TileType];

/**
 * Represents the current state of the wave system.
 */

export type WavePhase = 'preparing' | 'spawning' | 'active' | 'completed';

export interface WaveState {
  wave: number;
  phase: WavePhase;
  nextWaveTime: number; // Timestamp for when the next wave/phase starts
  enemiesAlive: number;
  enemiesRemainingToSpawn: number;
  /** Seconds remaining in current phase (if applicable). */
  timer: number;
  archetypeId?: WaveArchetypeId;
  archetypeName?: string;
  nextWavePreview?: WavePreview;
}

export const SynergyType = {
  SYNCHRONIZED_FIRE: 'SYNCHRONIZED_FIRE',
  TRIANGULATION: 'TRIANGULATION',
  SHATTER: 'SHATTER',
  COVER_FIRE_SOURCE: 'COVER_FIRE_SOURCE',
  COVER_FIRE_RECEIVER: 'COVER_FIRE_RECEIVER',
} as const;

export type SynergyType = (typeof SynergyType)[keyof typeof SynergyType];

export interface ActiveSynergy {
  type: SynergyType;
  partnerId: string;
}
