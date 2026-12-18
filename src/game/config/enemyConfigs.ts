import { EnemyTypeName } from '../../types';

export interface EnemyArchetypeConfig {
  name: EnemyTypeName;
  speed: number;
  hpBase: number;
  shield: number;
  reward: number;
  color: string;
  scale: number;
  abilities: string[] | undefined;
  leakCost: number;
  armor: number;
  shieldRegenDelaySec: number;
  shieldRegenRatePerSec: number;
}

/**
 * Configuration definitions for different enemy types.
 */
export const ENEMY_TYPES = {
  BASIC: {
    name: EnemyTypeName.Drone,
    speed: 2.5,
    hpBase: 50,
    shield: 0,
    reward: 10,
    color: '#ff0055',
    scale: 0.4,
    abilities: undefined,
    leakCost: 1,
    armor: 0,
    shieldRegenDelaySec: 0,
    shieldRegenRatePerSec: 0,
  },
  FAST: {
    name: EnemyTypeName.Scout,
    speed: 4.5,
    hpBase: 30,
    shield: 10,
    reward: 15,
    color: '#fbbf24',
    scale: 0.3,
    abilities: ['dash'],
    leakCost: 1,
    armor: 0,
    shieldRegenDelaySec: 2.5,
    shieldRegenRatePerSec: 5,
  },
  TANK: {
    name: EnemyTypeName.Heavy,
    speed: 1.5,
    hpBase: 150,
    shield: 50,
    reward: 25,
    color: '#8b5cf6',
    scale: 0.6,
    abilities: undefined,
    leakCost: 2,
    armor: 0.25,
    shieldRegenDelaySec: 3.0,
    shieldRegenRatePerSec: 8,
  },
  BOSS: {
    name: EnemyTypeName.Titan,
    speed: 1.0,
    hpBase: 600,
    shield: 200,
    reward: 100,
    color: '#ef4444',
    scale: 0.9,
    abilities: undefined,
    leakCost: 5,
    armor: 0.35,
    shieldRegenDelaySec: 3.5,
    shieldRegenRatePerSec: 15,
  },
} satisfies Record<string, EnemyArchetypeConfig>;

export const ENEMY_CONFIG_BY_TYPE: Record<EnemyTypeName, EnemyArchetypeConfig> = {
  [EnemyTypeName.Drone]: ENEMY_TYPES.BASIC,
  [EnemyTypeName.Scout]: ENEMY_TYPES.FAST,
  [EnemyTypeName.Heavy]: ENEMY_TYPES.TANK,
  [EnemyTypeName.Titan]: ENEMY_TYPES.BOSS,
};

export const getEnemyTypeConfig = (type: EnemyTypeName): EnemyArchetypeConfig | undefined =>
  ENEMY_CONFIG_BY_TYPE[type];
