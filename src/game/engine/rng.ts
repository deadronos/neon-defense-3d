/**
 * Simple deterministic RNG for engine tests. Uses a linear congruential generator.
 */
export const createDeterministicRng = (seed: number) => {
  let current = seed >>> 0;
  return () => {
    current = (current * 1664525 + 1013904223) % 4294967296;
    return current / 4294967296;
  };
};

export const DEFAULT_RUN_SEED = 'run-default';

const hashSeed = (seed: string): number => {
  let hash = 0;
  for (let index = 0; index < seed.length; index += 1) {
    hash = (hash + seed.charCodeAt(index)) | 0;
    hash = Math.imul(hash ^ (hash >>> 15), 0x1acb72cc);
  }
  return hash;
};

/**
 * Seeded Mulberry32 PRNG returning floats in [0, 1). The same seed string
 * always produces the same sequence, which keeps run simulation replayable.
 */
export const createSeededRng = (seed: string): (() => number) => {
  let state = hashSeed(seed);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

export const generateRunSeed = (): string => {
  const first = Math.floor(Math.random() * 0xffffffff).toString(36);
  const second = Math.floor(Math.random() * 0xffffffff).toString(36);
  return `run-${first}-${second}`;
};
