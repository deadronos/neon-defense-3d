import { ProjectileBehavior } from '../../../types';

export const DEFAULT_BALLISTIC_SPLASH_FALLOFF_MIN = 0.35;
export const DEFAULT_BALLISTIC_HIT_RADIUS = 0.75;

export const addHit = (hits: Map<string, number>, enemyId: string, damage: number) => {
  hits.set(enemyId, (hits.get(enemyId) ?? 0) + damage);
};

export const applyFreeze = (
  freezeHits: Map<string, number>,
  enemyId: string,
  freezeDuration: number | undefined,
) => {
  if (freezeDuration === undefined || freezeDuration <= 0) return;
  const current = freezeHits.get(enemyId) ?? 0;
  freezeHits.set(enemyId, Math.max(current, freezeDuration));
};

/**
 * Computes linear splash damage falloff from `1.0` at the impact center
 * down to `splashFalloffMin` at `splashRadius` using XZ distance.
 * Preserves full damage when neither `splashFalloffMin` nor ballistic behavior is set.
 */
export const computeSplashDamage = (
  baseDamage: number,
  distanceXZ: number,
  splashRadius: number,
  splashFalloffMin: number | undefined,
  behavior: ProjectileBehavior | undefined,
): number => {
  const rawMin =
    splashFalloffMin ??
    (behavior === ProjectileBehavior.Ballistic ? DEFAULT_BALLISTIC_SPLASH_FALLOFF_MIN : 1);
  const clampedMin = Number.isFinite(rawMin) ? Math.min(1, Math.max(0, rawMin)) : 1;
  if (clampedMin >= 1 || splashRadius <= 0) {
    return baseDamage;
  }
  const normalizedDist = Math.min(1, Math.max(0, distanceXZ / splashRadius));
  const multiplier = 1 - normalizedDist + clampedMin * normalizedDist;
  return baseDamage * multiplier;
};
