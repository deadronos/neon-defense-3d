import { ProjectileBehavior, TowerType } from '../../types';
import type { TowerConfig } from '../../types';

/**
 * Configuration definitions for different tower types.
 * Keys are TowerType enum values.
 */
export const TOWER_CONFIGS: Record<TowerType, TowerConfig> = {
  [TowerType.Basic]: {
    name: 'Pulse Cannon',
    cost: 50,
    range: 5, // in world units
    damage: 20,
    cooldown: 0.8, // seconds
    color: '#ff0055',
    description: 'Balanced kinetic energy pulses.',
    projectileSpeed: 24,
    projectileBehavior: ProjectileBehavior.Homing,
  },
  [TowerType.Rapid]: {
    name: 'Flux Emitter',
    cost: 120,
    range: 4,
    damage: 8,
    cooldown: 0.15,
    color: '#00f2ff',
    description: 'High-frequency particle stream.',
    projectileSpeed: 28,
    projectileBehavior: ProjectileBehavior.Homing,
  },
  [TowerType.Sniper]: {
    name: 'Phase Driver',
    cost: 200,
    range: 9,
    damage: 100,
    cooldown: 2.5,
    color: '#f9f871',
    description: 'Long-range quantum destabilizer.',
    projectileSpeed: 120,
    projectileBehavior: ProjectileBehavior.Hitscan,
  },
  [TowerType.Cryo]: {
    name: 'Cryo Projector',
    cost: 80,
    range: 4,
    damage: 5,
    cooldown: 0.5,
    color: '#00ffff',
    description: 'Freezes enemies, slowing them down.',
    projectileSpeed: 18,
    projectileBehavior: ProjectileBehavior.Homing,
    freezeDuration: 2.0,
  },
  [TowerType.Missile]: {
    name: 'Missile Launcher',
    cost: 150,
    range: 7,
    damage: 40,
    cooldown: 2.0,
    color: '#ff4500',
    description: 'Deals splash damage to clustered enemies.',
    projectileSpeed: 13,
    projectileBehavior: ProjectileBehavior.Ballistic,
    splashFalloffMin: 0.35,
    hitRadius: 0.75,
    splashRadius: 3.0,
  },
};
