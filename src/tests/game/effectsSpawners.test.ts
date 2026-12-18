// @vitest-environment node

/* eslint-disable max-lines-per-function */

import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import {
  EFFECT_PROFILES,
  getEffectProfile,
  resolveEffectKind,
  resolveEffectParticleCount,
  spawnEffectParticles,
  type SpawnEffectParticlesParams,
} from '../../game/components/effects/spawners';
import { ParticlePool } from '../../game/components/instancing/ParticlePool';
import { createDeterministicRng } from '../../game/engine/rng';
import { EffectKind } from '../../types';

const POOL_SIZE = 512;
const DEFAULT_POSITION = [1, 2, 3] as const;

const spawn = (kind: string | undefined, overrides: Partial<SpawnEffectParticlesParams> = {}) => {
  const pool = new ParticlePool(POOL_SIZE);
  const params: SpawnEffectParticlesParams = {
    kind,
    position: DEFAULT_POSITION,
    color: '#ff0055',
    effectId: 'fx-1',
    scale: 1,
    ...overrides,
  };
  const result = spawnEffectParticles(pool, {
    ...params,
    random: params.random ?? createDeterministicRng(123),
  });
  return { pool, result };
};

const readVectors = (pool: ParticlePool, source: Float32Array): [number, number, number][] => {
  const vectors: [number, number, number][] = [];
  for (let i = 0; i < pool.activeListSize; i += 1) {
    const index = pool.activeList[i];
    vectors.push([source[index * 3], source[index * 3 + 1], source[index * 3 + 2]]);
  }
  return vectors;
};

describe('effect profiles and spawner helpers', () => {
  it('defines distinct patterns, counts, color treatments, and shockwave configs per kind', () => {
    const kinds = Object.values(EffectKind);
    expect(kinds).toEqual(['hpHit', 'shieldHit', 'freeze', 'splash', 'death']);

    const patterns = new Set(kinds.map((kind) => getEffectProfile(kind).pattern));
    expect(patterns.size).toBe(kinds.length);

    const counts = new Set(kinds.map((kind) => getEffectProfile(kind).particleCount));
    expect(counts.size).toBe(kinds.length);

    expect(getEffectProfile('hpHit').colorMode).toBe('hot');
    expect(getEffectProfile('shieldHit').colorMode).toBe('shield');
    expect(getEffectProfile('freeze').colorMode).toBe('freeze');
    expect(getEffectProfile('splash').colorMode).toBe('inherit');
    expect(getEffectProfile('death').colorMode).toBe('inherit');

    expect(getEffectProfile('hpHit').shockwave.rings).toBe(0);
    expect(getEffectProfile('shieldHit').shockwave.rings).toBe(1);
    expect(getEffectProfile('freeze').shockwave.rings).toBe(1);
    expect(getEffectProfile('splash').shockwave.rings).toBe(2);
    expect(getEffectProfile('death').shockwave.rings).toBe(1);

    const shieldRings = getEffectProfile('shieldHit').shockwave;
    const freezeRings = getEffectProfile('freeze').shockwave;
    const deathRings = getEffectProfile('death').shockwave;
    expect(shieldRings.scaleMultiplier).toBeLessThan(deathRings.scaleMultiplier);
    expect(freezeRings.scaleMultiplier).toBeLessThan(deathRings.scaleMultiplier);
    expect(shieldRings.durationCap).toBeLessThan(deathRings.durationCap);
    expect(freezeRings.durationCap).toBeLessThan(deathRings.durationCap);
    expect(getEffectProfile('splash').shockwave.staggerSeconds).toBeGreaterThan(0);
  });

  it('caps particle counts by density and reduced motion', () => {
    expect(resolveEffectParticleCount('death', 1, false)).toBe(20);
    expect(resolveEffectParticleCount('death', 0.5, false)).toBe(10);
    expect(resolveEffectParticleCount('death', 0.01, false)).toBe(4);
    expect(resolveEffectParticleCount('death', 1, true)).toBe(8);
    expect(resolveEffectParticleCount('hpHit', 1, true)).toBe(4);

    const splash = spawn('splash', { density: 0.25 });
    expect(splash.result.particleCount).toBe(7);
    expect(splash.pool.activeListSize).toBe(7);

    const reducedSplash = spawn('splash', { density: 1, reducedMotion: true });
    expect(reducedSplash.result.particleCount).toBe(10);
    expect(reducedSplash.pool.activeListSize).toBe(10);

    const fullHp = spawn('hpHit', { scale: 1 });
    const reducedHp = spawn('hpHit', { scale: 1, reducedMotion: true });
    expect(reducedHp.pool.scale[0]).toBeLessThan(fullHp.pool.scale[0]);

    const fullDeath = spawn('death', { scale: 0.4 });
    const lowDensityDeath = spawn('death', { scale: 0.4, density: 0.25 });
    expect(lowDensityDeath.result.shockwaves[0].maxScale).toBeLessThan(
      fullDeath.result.shockwaves[0].maxScale,
    );
  });

  it('spawns distinct velocity and origin patterns per kind', () => {
    const hp = spawn('hpHit', { scale: 1 });
    const shield = spawn('shieldHit', { scale: 1 });
    const freeze = spawn('freeze', { scale: 1 });
    const splash = spawn('splash', { scale: 1 });
    const death = spawn('death', { scale: 1 });

    const deathVelocities = readVectors(death.pool, death.pool.velocity);
    expect(deathVelocities).toHaveLength(20);
    for (const [x, y, z] of deathVelocities) {
      expect(Math.hypot(x, y, z)).toBeGreaterThanOrEqual(5 - 1e-5);
      expect(Math.hypot(x, y, z)).toBeLessThanOrEqual(10 + 1e-5);
    }
    for (const [x, y, z] of readVectors(death.pool, death.pool.position)) {
      expect(x).toBeCloseTo(1, 5);
      expect(y).toBeCloseTo(2, 5);
      expect(z).toBeCloseTo(3, 5);
    }

    for (const [vx, vy, vz] of readVectors(hp.pool, hp.pool.velocity)) {
      const horizontal = Math.hypot(vx, vz);
      expect(horizontal).toBeGreaterThanOrEqual(7 - 1e-5);
      expect(horizontal).toBeLessThanOrEqual(13 + 1e-5);
      expect(Math.abs(vy)).toBeLessThanOrEqual(horizontal * 0.3 + 1e-5);
    }
    for (const [x, y, z] of readVectors(hp.pool, hp.pool.position)) {
      expect(x).toBeCloseTo(1, 5);
      expect(y).toBeCloseTo(2, 5);
      expect(z).toBeCloseTo(3, 5);
    }

    for (let i = 0; i < shield.pool.activeListSize; i += 1) {
      const index = shield.pool.activeList[i];
      const dx = shield.pool.position[index * 3] - 1;
      const dz = shield.pool.position[index * 3 + 2] - 3;
      const vx = shield.pool.velocity[index * 3];
      const vz = shield.pool.velocity[index * 3 + 2];
      expect(Math.hypot(dx, dz)).toBeCloseTo(1.05, 4);
      expect(Math.abs(dx * vx + dz * vz)).toBeLessThan(1e-4);
    }

    for (const [x, y, z] of readVectors(freeze.pool, freeze.pool.velocity)) {
      const speed = Math.hypot(x, y, z);
      expect(speed).toBeGreaterThan(0);
      expect(speed).toBeLessThan(2.5);
    }
    for (const [x, , z] of readVectors(freeze.pool, freeze.pool.position)) {
      expect(Math.hypot(x - 1, z - 3)).toBeLessThanOrEqual(0.35 + 1e-5);
    }

    let spreadCount = 0;
    for (let i = 0; i < splash.pool.activeListSize; i += 1) {
      const index = splash.pool.activeList[i];
      const dx = splash.pool.position[index * 3] - 1;
      const dz = splash.pool.position[index * 3 + 2] - 3;
      const radius = Math.hypot(dx, dz);
      if (radius > 1e-6) spreadCount += 1;
      expect(radius).toBeLessThanOrEqual(0.35 + 1e-5);
      expect(splash.pool.velocity[index * 3 + 1]).toBeGreaterThan(0);
    }
    expect(spreadCount).toBeGreaterThan(splash.pool.activeListSize / 2);
  });

  it('applies distinct lifetime and size profiles per kind at equal duration and scale', () => {
    const durations = Object.fromEntries(
      Object.values(EffectKind).map((kind) => [kind, spawn(kind, { duration: 1, scale: 1 })]),
    ) as Record<EffectKind, ReturnType<typeof spawn>>;

    expect(durations.hpHit.pool.maxLife[0]).toBeCloseTo(0.55, 5);
    expect(durations.shieldHit.pool.maxLife[0]).toBeCloseTo(0.8, 5);
    expect(durations.freeze.pool.maxLife[0]).toBeCloseTo(1.3, 5);
    expect(durations.splash.pool.maxLife[0]).toBeCloseTo(0.9, 5);
    expect(durations.death.pool.maxLife[0]).toBeCloseTo(1, 5);

    expect(durations.hpHit.pool.scale[0]).toBeCloseTo(0.6, 5);
    expect(durations.shieldHit.pool.scale[0]).toBeCloseTo(0.55, 5);
    expect(durations.freeze.pool.scale[0]).toBeCloseTo(0.75, 5);
    expect(durations.splash.pool.scale[0]).toBeCloseTo(0.8, 5);
    expect(durations.death.pool.scale[0]).toBeCloseTo(1, 5);
  });

  it('applies color treatment per kind and inherits tint for splash and death', () => {
    const splashColor = new THREE.Color('#123456');
    const splash = spawn('splash', { color: '#123456' });
    expect(splash.result.shockwaveColor).toBe('#123456');
    for (const [r, g, b] of readVectors(splash.pool, splash.pool.color)) {
      expect(r).toBeCloseTo(splashColor.r, 5);
      expect(g).toBeCloseTo(splashColor.g, 5);
      expect(b).toBeCloseTo(splashColor.b, 5);
    }

    const deathColor = new THREE.Color('#00ff88');
    const death = spawn('death', { color: '#00ff88' });
    expect(death.result.shockwaveColor).toBe('#00ff88');
    for (const [r, g, b] of readVectors(death.pool, death.pool.color)) {
      expect(r).toBeCloseTo(deathColor.r, 5);
      expect(g).toBeCloseTo(deathColor.g, 5);
      expect(b).toBeCloseTo(deathColor.b, 5);
    }

    const shield = spawn('shieldHit', { color: '#123456' });
    expect(shield.result.shockwaveColor).toBe('#22d3ee');
    for (const [r, g, b] of readVectors(shield.pool, shield.pool.color)) {
      expect(g).toBeGreaterThan(r);
      expect(b).toBeGreaterThan(r);
    }

    const hp = spawn('hpHit', { color: '#0000ff' });
    expect(hp.result.shockwaveColor).toBe('#ffb347');
    for (const [r, , b] of readVectors(hp.pool, hp.pool.color)) {
      expect(r).toBeGreaterThan(b);
      expect(r).toBeGreaterThan(0.5);
    }

    const freeze = spawn('freeze', { color: '#ff0000' });
    expect(freeze.result.shockwaveColor).toBe('#a5f3fc');
    for (const [r, g, b] of readVectors(freeze.pool, freeze.pool.color)) {
      expect(g).toBeGreaterThan(0.75);
      expect(b).toBeGreaterThan(0.85);
      expect(g).toBeGreaterThan(r);
    }
  });

  it('produces differentiated shockwave rings and preserves death ring behavior', () => {
    const hp = spawn('hpHit', { scale: 0.4, duration: 0.8 });
    expect(hp.result.shockwaves).toHaveLength(0);

    const shield = spawn('shieldHit', { scale: 0.4, duration: 0.8 });
    expect(shield.result.shockwaves).toHaveLength(1);
    expect(shield.result.shockwaves[0].maxScale).toBeCloseTo(Math.max(0.55, 0.4 * 1.9), 5);
    expect(shield.result.shockwaves[0].duration).toBeCloseTo(0.35, 5);

    const freeze = spawn('freeze', { scale: 0.4, duration: 0.8 });
    expect(freeze.result.shockwaves).toHaveLength(1);
    expect(freeze.result.shockwaves[0].duration).toBeCloseTo(0.45, 5);

    const splash = spawn('splash', { scale: 1.5, duration: 0.8 });
    expect(splash.result.shockwaves).toHaveLength(2);
    expect(splash.result.shockwaves[0].delay).toBeCloseTo(0, 5);
    expect(splash.result.shockwaves[1].delay).toBeCloseTo(0.08, 5);
    expect(splash.result.shockwaves[1].maxScale).toBeGreaterThan(
      splash.result.shockwaves[0].maxScale,
    );
    expect(splash.result.shockwaves[0].maxScale).toBeCloseTo(1.5 * 2.2, 5);
    expect(splash.result.shockwaves[0].duration).toBeCloseTo(0.6, 5);

    const death = spawn('death', { scale: 0.4, duration: 0.8, color: '#ff0055' });
    expect(death.result.shockwaves).toHaveLength(1);
    expect(death.result.shockwaves[0].maxScale).toBeCloseTo(1.2, 5);
    expect(death.result.shockwaves[0].duration).toBeCloseTo(0.55, 5);
    expect(death.result.shockwaves[0].intensity).toBeCloseTo(2.8, 5);
    expect(death.result.shockwaves[0].colorHex).toBe('#ff0055');

    const reducedSplash = spawn('splash', { scale: 1.5, reducedMotion: true });
    expect(reducedSplash.result.shockwaves).toHaveLength(1);
  });

  it('is deterministic from effect ids or an injected random source without Math.random', () => {
    const first = spawn('splash', { random: createDeterministicRng(7) });
    const second = spawn('splash', { random: createDeterministicRng(7) });
    const different = spawn('splash', { random: createDeterministicRng(8) });

    expect(readVectors(first.pool, first.pool.position)).toEqual(
      readVectors(second.pool, second.pool.position),
    );
    expect(readVectors(first.pool, first.pool.velocity)).toEqual(
      readVectors(second.pool, second.pool.velocity),
    );
    expect(readVectors(first.pool, first.pool.velocity)).not.toEqual(
      readVectors(different.pool, different.pool.velocity),
    );

    const poolA = new ParticlePool(POOL_SIZE);
    const poolB = new ParticlePool(POOL_SIZE);
    const poolC = new ParticlePool(POOL_SIZE);
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    try {
      const spawnFor = (pool: ParticlePool, effectId: string) =>
        spawnEffectParticles(pool, {
          kind: EffectKind.Death,
          position: DEFAULT_POSITION,
          color: '#ff0055',
          scale: 1,
          effectId,
        });
      spawnFor(poolA, 'fx-seeded');
      spawnFor(poolB, 'fx-seeded');
      spawnFor(poolC, 'fx-other');
      expect(randomSpy).not.toHaveBeenCalled();
    } finally {
      randomSpy.mockRestore();
    }

    expect(readVectors(poolA, poolA.position)).toEqual(readVectors(poolB, poolB.position));
    expect(readVectors(poolA, poolA.velocity)).toEqual(readVectors(poolB, poolB.velocity));
    expect(readVectors(poolA, poolA.velocity)).not.toEqual(readVectors(poolC, poolC.velocity));
  });

  it('normalizes legacy and unknown effect kinds defensively', () => {
    expect(resolveEffectKind('death')).toBe(EffectKind.Death);
    expect(getEffectProfile('explosion')).toBe(EFFECT_PROFILES[EffectKind.Death]);
    expect(getEffectProfile('hit')).toBe(EFFECT_PROFILES[EffectKind.HpHit]);
    expect(getEffectProfile(undefined)).toBe(EFFECT_PROFILES[EffectKind.Death]);
    expect(getEffectProfile('unknown')).toBe(EFFECT_PROFILES[EffectKind.Death]);
    expect(getEffectProfile('toString')).toBe(EFFECT_PROFILES[EffectKind.Death]);

    const legacyExplosion = spawn('explosion', { color: '#abcdef', scale: 0.4, duration: 0.8 });
    expect(legacyExplosion.result.kind).toBe(EffectKind.Death);
    expect(legacyExplosion.result.particleCount).toBe(20);
    expect(legacyExplosion.result.shockwaves).toHaveLength(1);
    expect(legacyExplosion.result.shockwaveColor).toBe('#abcdef');

    const legacyHit = spawn('hit');
    expect(legacyHit.result.kind).toBe(EffectKind.HpHit);
    expect(legacyHit.result.shockwaves).toHaveLength(0);

    const missingKind = spawn(undefined);
    expect(missingKind.result.kind).toBe(EffectKind.Death);
  });
});
