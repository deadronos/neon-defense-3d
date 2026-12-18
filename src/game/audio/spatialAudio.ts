import { MAP_HEIGHT, MAP_WIDTH, TILE_SIZE } from '../maps/mapLayouts';

export interface SfxPlayOptions {
  /** World-space [x, y, z] coordinates of the sound source. */
  position?: readonly [number, number, number];
  /** Normalized combat intensity in [0, 1]. */
  intensity?: number;
  /** Optional explicit stereo pan override in [-1, 1]. */
  pan?: number;
  /** Optional explicit gain multiplier in [0.05, 1.25]. */
  gain?: number;
}

export interface SpatialBounds {
  centerX: number;
  centerZ: number;
  halfWidth: number;
  halfDepth: number;
}

export const DEFAULT_SPATIAL_BOUNDS: SpatialBounds = {
  centerX: ((MAP_WIDTH - 1) * TILE_SIZE) / 2,
  centerZ: ((MAP_HEIGHT - 1) * TILE_SIZE) / 2,
  halfWidth: Math.max(1, ((MAP_WIDTH - 1) * TILE_SIZE) / 2),
  halfDepth: Math.max(1, ((MAP_HEIGHT - 1) * TILE_SIZE) / 2),
};

export const clamp = (value: number, min: number, max: number): number => {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
};

export const computeStereoPan = (
  position: readonly [number, number, number],
  bounds: SpatialBounds = DEFAULT_SPATIAL_BOUNDS,
): number => {
  const x = position[0];
  if (!Number.isFinite(x)) return 0;
  return clamp((x - bounds.centerX) / bounds.halfWidth, -1, 1);
};

export const computeDistanceGain = (
  position: readonly [number, number, number],
  bounds: SpatialBounds = DEFAULT_SPATIAL_BOUNDS,
): number => {
  const x = position[0];
  const z = position[2];
  if (!Number.isFinite(x) || !Number.isFinite(z)) return 1;
  const dx = x - bounds.centerX;
  const dz = z - bounds.centerZ;
  const maxDist = Math.hypot(bounds.halfWidth, bounds.halfDepth);
  if (maxDist <= 0) return 1;
  const normalizedDist = Math.min(1.5, Math.hypot(dx, dz) / maxDist);
  return clamp(1 - normalizedDist * 0.35, 0.55, 1);
};

export const computeCombatIntensity = (
  activeEnemies: number,
  activeProjectiles: number,
  eventsInTick = 0,
): number => {
  const load =
    Math.max(0, activeEnemies) +
    Math.max(0, activeProjectiles) * 0.5 +
    Math.max(0, eventsInTick) * 1.5;
  return clamp(load / 30, 0, 1);
};

export const resolveSpatialSfxOptions = (
  position: readonly [number, number, number] | undefined,
  intensity = 0,
  bounds: SpatialBounds = DEFAULT_SPATIAL_BOUNDS,
): SfxPlayOptions => {
  const clampedIntensity = clamp(intensity, 0, 1);
  if (!position) {
    return {
      intensity: clampedIntensity,
      gain: 0.85 + clampedIntensity * 0.25,
    };
  }

  const pan = computeStereoPan(position, bounds);
  const distanceGain = computeDistanceGain(position, bounds);
  return {
    position,
    pan,
    intensity: clampedIntensity,
    gain: clamp(distanceGain * (0.85 + clampedIntensity * 0.25), 0.45, 1.15),
  };
};
