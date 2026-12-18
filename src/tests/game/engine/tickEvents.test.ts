// @vitest-environment node

import { describe, expect, it } from 'vitest';

import { resolveSpatialSfxOptions } from '../../../game/audio/spatialAudio';
import type { EngineEvent } from '../../../game/engine/events';
import { processTickEvents } from '../../../game/engine/tickEvents';
import type { EngineState } from '../../../game/engine/types';

const createState = (): EngineState => ({
  enemies: [
    { id: 'e1', type: 'Drone', pathIndex: 0, progress: 0, hp: 10 },
    { id: 'e2', type: 'Scout', pathIndex: 0, progress: 0.5, hp: 20 },
  ],
  towers: [],
  projectiles: [
    {
      id: 'p1',
      origin: [10, 1, 5],
      targetId: 'e1',
      speed: 2,
      progress: 0,
      damage: 5,
      color: '#ffffff',
    },
  ],
  effects: [{ id: 'fx1', type: 'death', position: [2, 0, 4] }],
  wave: null,
  idCounters: { enemy: 0, tower: 0, projectile: 0, effect: 0 },
  pendingEvents: [],
});

const emptyPositions = (): Map<string, [number, number, number]> => new Map();

describe('engine tickEvents', () => {
  it('returns no cues for empty events', () => {
    const result = processTickEvents(createState(), [], emptyPositions());
    expect(result).toEqual({ sfx: [], kills: 0 });
  });

  it('maps tick events to ordered SFX cues and counts kills', () => {
    const state = createState();
    const events: EngineEvent[] = [
      { type: 'EffectSpawned', effectId: 'fx1' },
      { type: 'ProjectileFired', projectileId: 'p1', towerId: 't1' },
      { type: 'EnemyKilled', enemyId: 'e1', reward: 5 },
      { type: 'WaveStarted', wave: 3 },
      { type: 'LivesLost', amount: 1 },
      { type: 'MoneyAwarded', amount: 5 },
      { type: 'EffectSpawned', effectId: 'missing' },
    ];
    const enemyPositions = new Map<string, [number, number, number]>([['e1', [3, 0, 4]]]);

    const result = processTickEvents(state, events, enemyPositions);

    // intensity = (2 enemies + 1 projectile * 0.5 + 7 events * 1.5) / 30
    const intensity = (2 + 0.5 + 7 * 1.5) / 30;
    expect(result.kills).toBe(1);
    expect(result.sfx.map((cue) => cue.id)).toEqual([
      'impact',
      'shoot',
      'kill',
      'wave',
      'lifeLost',
      'impact',
    ]);
    expect(result.sfx[0].options).toEqual(resolveSpatialSfxOptions([2, 0, 4], intensity));
    expect(result.sfx[1].options).toEqual(resolveSpatialSfxOptions([10, 1, 5], intensity));
    expect(result.sfx[2].options).toEqual(resolveSpatialSfxOptions([3, 0, 4], intensity));
    expect(result.sfx[3].options).toEqual({ intensity });
    expect(result.sfx[4].options).toEqual({ intensity });
    expect(result.sfx[5].options).toEqual(resolveSpatialSfxOptions(undefined, intensity));
  });

  it('counts multiple kills within the same tick', () => {
    const state = createState();
    const events: EngineEvent[] = [
      { type: 'EnemyKilled', enemyId: 'e1', reward: 5 },
      { type: 'EnemyKilled', enemyId: 'e2', reward: 7 },
    ];

    const result = processTickEvents(state, events, emptyPositions());

    expect(result.kills).toBe(2);
    expect(result.sfx.map((cue) => cue.id)).toEqual(['kill', 'kill']);
  });

  it('spatializes shoot SFX from ProjectileFired origin even when projectile already resolved', () => {
    const state = { ...createState(), projectiles: [] };
    const events: EngineEvent[] = [
      { type: 'ProjectileFired', projectileId: 'hitscan-1', towerId: 't1', origin: [6, 2, 4] },
    ];

    const result = processTickEvents(state, events, emptyPositions());

    const intensity = (2 + 1.5) / 30;
    expect(result.sfx).toEqual([
      {
        id: 'shoot',
        options: resolveSpatialSfxOptions([6, 2, 4], intensity),
      },
    ]);
  });
});
