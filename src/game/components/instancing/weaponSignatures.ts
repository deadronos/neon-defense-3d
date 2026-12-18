import * as THREE from 'three';

import { TowerType, type Position3 } from '../../../types';

/** Fixed capacity per projectile batch; matches the previous single-batch cap. */
export const PROJECTILE_CAPACITY = 2000;

/** Deterministic per-type projectile batch order. */
export const PROJECTILE_TYPES: readonly TowerType[] = [
  TowerType.Basic,
  TowerType.Rapid,
  TowerType.Sniper,
  TowerType.Cryo,
  TowerType.Missile,
];

export interface ProjectileSignature {
  /** Local scale applied to the type geometry, aligned along +Z. */
  readonly scale: readonly [number, number, number];
  /** Emissive multiplier fed into the bloom-friendly vertex color. */
  readonly intensity: number;
  /** Orient elongated/cone shapes along the travel direction. */
  readonly orientToTravel: boolean;
}

/** Per-weapon projectile silhouette and glow signature. */
export const PROJECTILE_SIGNATURES: Record<TowerType, ProjectileSignature> = {
  [TowerType.Basic]: {
    scale: [0.3, 0.3, 0.3],
    intensity: 3.0,
    orientToTravel: false,
  },
  [TowerType.Rapid]: {
    scale: [0.55, 0.55, 0.55],
    intensity: 3.4,
    orientToTravel: true,
  },
  [TowerType.Sniper]: {
    scale: [0.55, 0.55, 0.55],
    intensity: 3.6,
    orientToTravel: true,
  },
  [TowerType.Cryo]: {
    scale: [0.5, 0.5, 0.5],
    intensity: 2.8,
    orientToTravel: true,
  },
  [TowerType.Missile]: {
    scale: [0.55, 0.55, 0.55],
    intensity: 3.2,
    orientToTravel: true,
  },
};

export interface MuzzleSignature {
  /** Forward offset from the tower/turret center along the firing angle. */
  readonly offset: number;
  /** Shape emphasis (x, y, z) where z points along the firing angle. */
  readonly scale: readonly [number, number, number];
  /** Emissive multiplier at peak flash. */
  readonly intensity: number;
  /** Recoil scale boost applied to the turret while the pulse is active. */
  readonly recoil: number;
}

/** Per-weapon muzzle flash shape and recoil emphasis. */
export const MUZZLE_SIGNATURES: Record<TowerType, MuzzleSignature> = {
  [TowerType.Basic]: {
    offset: 0.85,
    scale: [0.6, 0.6, 0.6],
    intensity: 3.0,
    recoil: 0.22,
  },
  [TowerType.Rapid]: {
    offset: 0.8,
    scale: [0.42, 0.42, 0.5],
    intensity: 3.5,
    recoil: 0.12,
  },
  [TowerType.Sniper]: {
    offset: 1.3,
    scale: [0.48, 0.48, 1.4],
    intensity: 3.8,
    recoil: 0.34,
  },
  [TowerType.Cryo]: {
    offset: 0.95,
    scale: [0.62, 0.62, 0.62],
    intensity: 2.8,
    recoil: 0.18,
  },
  [TowerType.Missile]: {
    offset: 1.0,
    scale: [0.72, 0.72, 0.92],
    intensity: 3.2,
    recoil: 0.4,
  },
};

export interface EffectAttenuation {
  /** Uniform scale multiplier for effect geometry and pulse boosts. */
  readonly sizeScale: number;
  /** Length multiplier for elongated projectile shapes. */
  readonly lengthScale: number;
  /** Emissive color multiplier. */
  readonly intensityScale: number;
}

/**
 * Resolves quality and reduced-motion attenuation once per render so per-frame
 * loops stay allocation-free. Full quality + motion returns exactly 1s.
 */
export const resolveEffectAttenuation = (
  effectDensity = 1,
  reducedMotion = false,
): EffectAttenuation => {
  const density = Number.isFinite(effectDensity) ? Math.min(1, Math.max(0, effectDensity)) : 1;
  const sizeScale = 0.6 + 0.4 * density;
  const lengthScale = reducedMotion ? 0.55 : 0.7 + 0.3 * density;
  const intensityScale = sizeScale * (reducedMotion ? 0.8 : 1);
  return { sizeScale, lengthScale, intensityScale };
};

const FORWARD_Z = new THREE.Vector3(0, 0, 1);
const TEMP_DIRECTION = new THREE.Vector3();
const ZERO_DIRECTION_EPSILON_SQ = 1e-8;

/** Creates the pooled (+Z aligned where elongated) projectile geometry for a weapon type. */
export const createProjectileGeometry = (type: TowerType): THREE.BufferGeometry => {
  switch (type) {
    case TowerType.Basic:
      return new THREE.IcosahedronGeometry(0.5, 0);
    case TowerType.Rapid:
      return new THREE.BoxGeometry(0.22, 0.22, 1.0);
    case TowerType.Sniper:
      return new THREE.CylinderGeometry(0.09, 0.09, 2.4, 6).rotateX(Math.PI / 2);
    case TowerType.Cryo:
      return new THREE.OctahedronGeometry(0.4, 0).scale(0.8, 0.8, 1.3);
    case TowerType.Missile:
      return new THREE.ConeGeometry(0.26, 0.85, 6).rotateX(Math.PI / 2);
  }
};

export const createProjectileGeometries = (): Record<TowerType, THREE.BufferGeometry> => {
  const geometries = {} as Record<TowerType, THREE.BufferGeometry>;
  for (const type of PROJECTILE_TYPES) {
    geometries[type] = createProjectileGeometry(type);
  }
  return geometries;
};

/**
 * Orient an effect object's local +Z along a projectile's travel direction.
 * Falls back to the last known target direction, then to identity (+Z) when the
 * projectile has not moved yet.
 */
export const alignProjectileToTravel = (
  dummy: THREE.Object3D,
  previousPosition: Position3,
  currentPosition: Position3,
  fallbackTarget: Position3 | undefined,
  orientToTravel: boolean,
): void => {
  if (!orientToTravel) {
    dummy.quaternion.identity();
    return;
  }

  let dx = currentPosition[0] - previousPosition[0];
  let dy = currentPosition[1] - previousPosition[1];
  let dz = currentPosition[2] - previousPosition[2];

  if (dx * dx + dy * dy + dz * dz < ZERO_DIRECTION_EPSILON_SQ && fallbackTarget) {
    dx = fallbackTarget[0] - currentPosition[0];
    dy = fallbackTarget[1] - currentPosition[1];
    dz = fallbackTarget[2] - currentPosition[2];
  }

  if (dx * dx + dy * dy + dz * dz < ZERO_DIRECTION_EPSILON_SQ) {
    dummy.quaternion.identity();
    return;
  }

  TEMP_DIRECTION.set(dx, dy, dz).normalize();
  dummy.quaternion.setFromUnitVectors(FORWARD_Z, TEMP_DIRECTION);
};
