import { EnemyTypeName } from '../../types';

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
  },
};
