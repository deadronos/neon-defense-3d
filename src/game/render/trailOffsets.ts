import { createSeededRng } from '../engine/rng';

/** Total per-axis jitter applied to a trail spawn, matching the visual spread. */
export const TRAIL_OFFSET_JITTER = 0.2;

export interface TrailOffsetGenerator {
  readonly nextRandom: () => number;
  /** Number of trail particles spawned for this enemy key. */
  spawnSequence: number;
}

export interface TrailOffsetScratch {
  x: number;
  y: number;
  z: number;
}

/**
 * Creates a deterministic random source for one enemy's trail particles.
 * The same enemy id always yields the same offset sequence, and each spawn
 * advances the sequence so successive particles differ.
 */
export const createTrailOffsetGenerator = (enemyId: string): TrailOffsetGenerator => ({
  nextRandom: createSeededRng(`trail:${enemyId}`),
  spawnSequence: 0,
});

/** Returns the existing generator for an enemy or seeds and stores a new one. */
export const resolveTrailOffsetGenerator = (
  generators: Map<string, TrailOffsetGenerator>,
  enemyId: string,
): TrailOffsetGenerator => {
  let generator = generators.get(enemyId);
  if (generator === undefined) {
    generator = createTrailOffsetGenerator(enemyId);
    generators.set(enemyId, generator);
  }
  return generator;
};

/** Writes the next deterministic trail jitter into `out` without allocating. */
export const writeTrailOffset = (
  generator: TrailOffsetGenerator,
  out: TrailOffsetScratch,
): void => {
  out.x = (generator.nextRandom() - 0.5) * TRAIL_OFFSET_JITTER;
  out.y = (generator.nextRandom() - 0.5) * TRAIL_OFFSET_JITTER;
  out.z = (generator.nextRandom() - 0.5) * TRAIL_OFFSET_JITTER;
  generator.spawnSequence += 1;
};
