// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';

import {
  createTrailOffsetGenerator,
  resolveTrailOffsetGenerator,
  TRAIL_OFFSET_JITTER,
  writeTrailOffset,
  type TrailOffsetScratch,
} from '../../../game/render/trailOffsets';

const readOffsets = (enemyId: string, count: number): [number, number, number][] => {
  const generator = createTrailOffsetGenerator(enemyId);
  const out: TrailOffsetScratch = { x: 0, y: 0, z: 0 };
  const offsets: [number, number, number][] = [];
  for (let index = 0; index < count; index += 1) {
    writeTrailOffset(generator, out);
    offsets.push([out.x, out.y, out.z]);
  }
  return offsets;
};

describe('deterministic trail offsets', () => {
  it('produces the same sequence for the same enemy id and differs across ids', () => {
    const first = readOffsets('enemy-1', 6);
    const second = readOffsets('enemy-1', 6);
    const other = readOffsets('enemy-2', 6);

    expect(first).toEqual(second);
    expect(first).not.toEqual(other);
    expect(new Set(first.map(([x, y, z]) => `${x},${y},${z}`)).size).toBe(first.length);
  });

  it('keeps jitter within bounds and advances the spawn sequence', () => {
    const generator = createTrailOffsetGenerator('enemy-seq');
    const out: TrailOffsetScratch = { x: 0, y: 0, z: 0 };
    expect(generator.spawnSequence).toBe(0);

    for (let index = 0; index < 5; index += 1) {
      writeTrailOffset(generator, out);
      for (const component of [out.x, out.y, out.z]) {
        expect(Math.abs(component)).toBeLessThanOrEqual(TRAIL_OFFSET_JITTER / 2 + 1e-9);
      }
      expect(generator.spawnSequence).toBe(index + 1);
    }
  });

  it('does not touch Math.random', () => {
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    try {
      readOffsets('enemy-no-math-random', 4);
      expect(randomSpy).not.toHaveBeenCalled();
    } finally {
      randomSpy.mockRestore();
    }
  });

  it('reuses one seeded generator per enemy id', () => {
    const generators = new Map<string, ReturnType<typeof createTrailOffsetGenerator>>();
    const first = resolveTrailOffsetGenerator(generators, 'enemy-reuse');
    const again = resolveTrailOffsetGenerator(generators, 'enemy-reuse');
    const other = resolveTrailOffsetGenerator(generators, 'enemy-other');

    expect(again).toBe(first);
    expect(other).not.toBe(first);
    expect(generators.size).toBe(2);
  });
});
