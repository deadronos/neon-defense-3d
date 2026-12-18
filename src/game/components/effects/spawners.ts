import * as THREE from 'three';

import { EffectKind } from '../../../types';
import { createSeededRng } from '../../engine/rng';
import type { ParticlePool } from '../instancing/ParticlePool';

/** Injectable random source returning values in [0, 1). */
export type RandomSource = () => number;

export type EffectPattern = 'burst' | 'sparks' | 'shieldRim' | 'crystalShards' | 'wideBurst';

export type EffectColorMode = 'hot' | 'shield' | 'freeze' | 'inherit';

export interface ShockwaveProfile {
  /** Number of rings emitted for one effect (0 disables rings). */
  rings: number;
  /** Ring radius multiplier applied to the effect scale. */
  scaleMultiplier: number;
  /** Lower bound for the first ring radius so small effects stay visible. */
  minScale: number;
  /** Upper bound for ring animation lifetime in seconds. */
  durationCap: number;
  /** Additional radius multiplier added per ring beyond the first. */
  ringScaleStep: number;
  /** Delay before each subsequent ring starts expanding, in seconds. */
  staggerSeconds: number;
  /** Additive color intensity multiplier applied when drawing rings. */
  intensity: number;
}

export interface EffectProfile {
  kind: EffectKind;
  pattern: EffectPattern;
  /** Base particle count at density 1. */
  particleCount: number;
  /** Minimum particle count even at very low density. */
  minParticles: number;
  speedMin: number;
  speedMax: number;
  /** Multiplier applied to the base effect duration for particle lifetime. */
  lifeScale: number;
  /** Multiplier applied to the effect scale for particle size. */
  sizeScale: number;
  defaultDuration: number;
  colorMode: EffectColorMode;
  fallbackColor: string;
  /** Relative spread used by patterns that offset particle origins. */
  spreadScale: number;
  shockwave: ShockwaveProfile;
}

export interface SpawnEffectParticlesParams {
  /** Typed or legacy effect kind; unknown values fall back to the death profile. */
  kind: string | undefined;
  position: readonly [number, number, number];
  color?: string;
  effectId: string;
  duration?: number;
  scale?: number;
  density?: number;
  reducedMotion?: boolean;
  random?: RandomSource;
}

export interface ShockwaveSpawn {
  delay: number;
  duration: number;
  maxScale: number;
  intensity: number;
  colorHex: string;
}

export interface SpawnEffectResult {
  kind: EffectKind;
  profile: EffectProfile;
  particleCount: number;
  shockwaveColor: string;
  shockwaves: ShockwaveSpawn[];
}

const DEFAULT_BASE_SCALE = 0.4;
const MIN_DENSITY = 0.1;
const MAX_DENSITY = 1;
const REDUCED_MOTION_DENSITY_CAP = 0.4;
const TAU = Math.PI * 2;

const HOT_SPARK_PALETTE = ['#fff3b0', '#ffb347', '#ff7a1a'] as const;
const SHIELD_PALETTE = ['#7df9ff', '#22d3ee'] as const;
const FREEZE_PALETTE = ['#e0ffff', '#a5f3fc', '#67e8f9'] as const;

const HOT_SHOCKWAVE_COLOR = '#ffb347';
const SHIELD_SHOCKWAVE_COLOR = '#22d3ee';
const FREEZE_SHOCKWAVE_COLOR = '#a5f3fc';

const NO_SHOCKWAVE: ShockwaveProfile = {
  rings: 0,
  scaleMultiplier: 0,
  minScale: 0,
  durationCap: 0,
  ringScaleStep: 0,
  staggerSeconds: 0,
  intensity: 0,
};

export const EFFECT_PROFILES: Record<EffectKind, EffectProfile> = {
  [EffectKind.HpHit]: {
    kind: EffectKind.HpHit,
    pattern: 'sparks',
    particleCount: 10,
    minParticles: 3,
    speedMin: 7,
    speedMax: 13,
    lifeScale: 0.55,
    sizeScale: 0.6,
    defaultDuration: 0.35,
    colorMode: 'hot',
    fallbackColor: HOT_SHOCKWAVE_COLOR,
    spreadScale: 0,
    shockwave: NO_SHOCKWAVE,
  },
  [EffectKind.ShieldHit]: {
    kind: EffectKind.ShieldHit,
    pattern: 'shieldRim',
    particleCount: 14,
    minParticles: 4,
    speedMin: 2.5,
    speedMax: 4.5,
    lifeScale: 0.8,
    sizeScale: 0.55,
    defaultDuration: 0.45,
    colorMode: 'shield',
    fallbackColor: SHIELD_SHOCKWAVE_COLOR,
    spreadScale: 1.05,
    shockwave: {
      rings: 1,
      scaleMultiplier: 1.9,
      minScale: 0.55,
      durationCap: 0.35,
      ringScaleStep: 0,
      staggerSeconds: 0,
      intensity: 2.2,
    },
  },
  [EffectKind.Freeze]: {
    kind: EffectKind.Freeze,
    pattern: 'crystalShards',
    particleCount: 12,
    minParticles: 4,
    speedMin: 0.6,
    speedMax: 1.8,
    lifeScale: 1.3,
    sizeScale: 0.75,
    defaultDuration: 0.55,
    colorMode: 'freeze',
    fallbackColor: FREEZE_SHOCKWAVE_COLOR,
    spreadScale: 0.35,
    shockwave: {
      rings: 1,
      scaleMultiplier: 2.1,
      minScale: 0.6,
      durationCap: 0.45,
      ringScaleStep: 0,
      staggerSeconds: 0,
      intensity: 2.0,
    },
  },
  [EffectKind.Splash]: {
    kind: EffectKind.Splash,
    pattern: 'wideBurst',
    particleCount: 26,
    minParticles: 6,
    speedMin: 3.5,
    speedMax: 7,
    lifeScale: 0.9,
    sizeScale: 0.8,
    defaultDuration: 0.5,
    colorMode: 'inherit',
    fallbackColor: '#ff0000',
    spreadScale: 0.35,
    shockwave: {
      rings: 2,
      scaleMultiplier: 2.2,
      minScale: 0.9,
      durationCap: 0.6,
      ringScaleStep: 0.4,
      staggerSeconds: 0.08,
      intensity: 2.4,
    },
  },
  [EffectKind.Death]: {
    kind: EffectKind.Death,
    pattern: 'burst',
    particleCount: 20,
    minParticles: 4,
    speedMin: 5,
    speedMax: 10,
    lifeScale: 1,
    sizeScale: 1,
    defaultDuration: 0.8,
    colorMode: 'inherit',
    fallbackColor: '#ff0000',
    spreadScale: 0,
    shockwave: {
      rings: 1,
      scaleMultiplier: 3,
      minScale: 0.8,
      durationCap: 0.55,
      ringScaleStep: 0,
      staggerSeconds: 0,
      intensity: 2.8,
    },
  },
};

const LEGACY_EFFECT_KINDS: Record<string, EffectKind> = {
  explosion: EffectKind.Death,
  hit: EffectKind.HpHit,
};

/**
 * Normalizes typed and legacy effect names to a known {@link EffectKind}.
 * Unknown or missing kinds fall back to death so older state still renders.
 */
export const resolveEffectKind = (rawKind?: string): EffectKind => {
  if (rawKind !== undefined && Object.hasOwn(EFFECT_PROFILES, rawKind)) {
    return rawKind as EffectKind;
  }
  if (rawKind !== undefined && Object.hasOwn(LEGACY_EFFECT_KINDS, rawKind)) {
    return LEGACY_EFFECT_KINDS[rawKind];
  }
  return EffectKind.Death;
};

export const getEffectProfile = (rawKind?: string): EffectProfile =>
  EFFECT_PROFILES[resolveEffectKind(rawKind)];

const resolveCountFromProfile = (
  profile: EffectProfile,
  density: number,
  reducedMotion: boolean,
): number => {
  const effectiveDensity = reducedMotion ? Math.min(density, REDUCED_MOTION_DENSITY_CAP) : density;
  const clampedDensity = Math.max(MIN_DENSITY, Math.min(MAX_DENSITY, effectiveDensity));
  return Math.max(profile.minParticles, Math.round(profile.particleCount * clampedDensity));
};

export const resolveEffectParticleCount = (
  rawKind: string | undefined,
  density = 1,
  reducedMotion = false,
): number => resolveCountFromProfile(getEffectProfile(rawKind), density, reducedMotion);

const resolveVisualScale = (density: number, reducedMotion: boolean): number => {
  const clampedDensity = Math.max(MIN_DENSITY, Math.min(MAX_DENSITY, density));
  const densityFactor = 0.75 + 0.25 * clampedDensity;
  return reducedMotion ? densityFactor * 0.85 : densityFactor;
};

const resolvePalette = (profile: EffectProfile, baseColor?: string): readonly string[] => {
  switch (profile.colorMode) {
    case 'hot':
      return HOT_SPARK_PALETTE;
    case 'shield':
      return SHIELD_PALETTE;
    case 'freeze':
      return FREEZE_PALETTE;
    case 'inherit':
    default:
      return [baseColor ?? profile.fallbackColor];
  }
};

const resolveShockwaveColor = (profile: EffectProfile, baseColor?: string): string => {
  switch (profile.colorMode) {
    case 'hot':
      return HOT_SHOCKWAVE_COLOR;
    case 'shield':
      return SHIELD_SHOCKWAVE_COLOR;
    case 'freeze':
      return FREEZE_SHOCKWAVE_COLOR;
    case 'inherit':
    default:
      return baseColor ?? profile.fallbackColor;
  }
};

export const createShockwaveSpawns = (
  profile: EffectProfile,
  colorHex: string,
  scale: number,
  duration: number,
  reducedMotion = false,
): ShockwaveSpawn[] => {
  const { shockwave } = profile;
  if (shockwave.rings <= 0) return [];

  const ringCount = reducedMotion ? Math.min(shockwave.rings, 1) : shockwave.rings;
  const baseScale = Math.max(shockwave.minScale, scale * shockwave.scaleMultiplier);
  const ringDuration = Math.min(duration, shockwave.durationCap);
  const spawns: ShockwaveSpawn[] = [];

  for (let index = 0; index < ringCount; index += 1) {
    spawns.push({
      delay: index * shockwave.staggerSeconds,
      duration: ringDuration,
      maxScale: baseScale * (1 + index * shockwave.ringScaleStep),
      intensity: shockwave.intensity,
      colorHex,
    });
  }

  return spawns;
};

interface ParticleSpawn {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

const spawnScratch: ParticleSpawn = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
const spawnColorScratch = new THREE.Color();

type PatternWriter = (
  out: ParticleSpawn,
  position: readonly [number, number, number],
  profile: EffectProfile,
  baseScale: number,
  random: RandomSource,
) => void;

const writeBurst: PatternWriter = (out, position, profile, _baseScale, random) => {
  const theta = random() * TAU;
  const phi = Math.acos(2 * random() - 1);
  const speed = profile.speedMin + random() * (profile.speedMax - profile.speedMin);
  const sinPhi = Math.sin(phi);

  out.x = position[0];
  out.y = position[1];
  out.z = position[2];
  out.vx = sinPhi * Math.cos(theta) * speed;
  out.vy = sinPhi * Math.sin(theta) * speed;
  out.vz = Math.cos(phi) * speed;
};

const writeSparks: PatternWriter = (out, position, profile, _baseScale, random) => {
  const theta = random() * TAU;
  const speed = profile.speedMin + random() * (profile.speedMax - profile.speedMin);
  const vertical = (random() - 0.5) * 0.6;

  out.x = position[0];
  out.y = position[1];
  out.z = position[2];
  out.vx = Math.cos(theta) * speed;
  out.vy = vertical * speed;
  out.vz = Math.sin(theta) * speed;
};

const writeShieldRim: PatternWriter = (out, position, profile, baseScale, random) => {
  const theta = random() * TAU;
  const radius = baseScale * profile.spreadScale;
  const speed = profile.speedMin + random() * (profile.speedMax - profile.speedMin);
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);

  out.x = position[0] + cos * radius;
  out.y = position[1] + (random() - 0.5) * radius * 0.35;
  out.z = position[2] + sin * radius;
  out.vx = -sin * speed;
  out.vy = (random() - 0.35) * speed * 0.3;
  out.vz = cos * speed;
};

const writeCrystalShards: PatternWriter = (out, position, profile, baseScale, random) => {
  const theta = random() * TAU;
  const phi = Math.acos(2 * random() - 1);
  const speed = profile.speedMin + random() * (profile.speedMax - profile.speedMin);
  const sinPhi = Math.sin(phi);
  const spread = baseScale * profile.spreadScale;

  out.x = position[0] + Math.cos(theta) * spread * sinPhi;
  out.y = position[1] + (random() - 0.5) * spread;
  out.z = position[2] + Math.sin(theta) * spread * sinPhi;
  out.vx = sinPhi * Math.cos(theta) * speed;
  out.vy = Math.abs(Math.cos(phi)) * speed + speed * 0.25;
  out.vz = sinPhi * Math.sin(theta) * speed;
};

const writeWideBurst: PatternWriter = (out, position, profile, baseScale, random) => {
  const theta = random() * TAU;
  const speed = profile.speedMin + random() * (profile.speedMax - profile.speedMin);
  const spread = baseScale * profile.spreadScale * Math.sqrt(random());
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);

  out.x = position[0] + cos * spread;
  out.y = position[1] + (random() - 0.5) * spread * 0.4;
  out.z = position[2] + sin * spread;
  out.vx = cos * speed;
  out.vy = speed * (0.15 + random() * 0.35);
  out.vz = sin * speed;
};

const writePattern = (
  pattern: EffectPattern,
  out: ParticleSpawn,
  position: readonly [number, number, number],
  profile: EffectProfile,
  baseScale: number,
  random: RandomSource,
): void => {
  switch (pattern) {
    case 'sparks':
      writeSparks(out, position, profile, baseScale, random);
      break;
    case 'shieldRim':
      writeShieldRim(out, position, profile, baseScale, random);
      break;
    case 'crystalShards':
      writeCrystalShards(out, position, profile, baseScale, random);
      break;
    case 'wideBurst':
      writeWideBurst(out, position, profile, baseScale, random);
      break;
    case 'burst':
    default:
      writeBurst(out, position, profile, baseScale, random);
      break;
  }
};

/**
 * Spawns pooled particles and returns shockwave ring descriptors for one effect.
 * Without an injected random source, variation is seeded deterministically from
 * `effectId` so replaying the same effect id yields an identical burst.
 */
export const spawnEffectParticles = (
  pool: ParticlePool,
  params: SpawnEffectParticlesParams,
): SpawnEffectResult => {
  const profile = getEffectProfile(params.kind);
  const random = params.random ?? createSeededRng(`effect:${params.effectId}`);
  const density = params.density ?? 1;
  const reducedMotion = params.reducedMotion ?? false;
  const particleCount = resolveCountFromProfile(profile, density, reducedMotion);
  const visualScale = resolveVisualScale(density, reducedMotion);
  const duration = params.duration ?? profile.defaultDuration;
  const baseScale = params.scale ?? DEFAULT_BASE_SCALE;
  const particleLife = duration * profile.lifeScale;
  const particleScale = baseScale * profile.sizeScale * visualScale;
  const palette = resolvePalette(profile, params.color);
  const shockwaveColor = resolveShockwaveColor(profile, params.color);
  const particleColor = spawnColorScratch;

  for (let index = 0; index < particleCount; index += 1) {
    writePattern(profile.pattern, spawnScratch, params.position, profile, baseScale, random);

    const colorHex =
      palette.length === 1
        ? palette[0]
        : palette[Math.min(palette.length - 1, Math.floor(random() * palette.length))];
    particleColor.set(colorHex);

    pool.activateParticle(
      spawnScratch.x,
      spawnScratch.y,
      spawnScratch.z,
      spawnScratch.vx,
      spawnScratch.vy,
      spawnScratch.vz,
      particleColor.r,
      particleColor.g,
      particleColor.b,
      particleScale,
      particleLife,
      params.effectId,
    );
  }

  const shockwaves = createShockwaveSpawns(
    profile,
    shockwaveColor,
    baseScale * visualScale,
    duration,
    reducedMotion,
  );

  return { kind: profile.kind, profile, particleCount, shockwaveColor, shockwaves };
};
