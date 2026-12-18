// @vitest-environment node

import { describe, expect, it } from 'vitest';

import type { EngineEvent } from '../../../game/engine/events';
import {
  MAX_PENDING_FEEDBACK,
  WAVE_WARNING_DURATION,
  applyFeedbackCue,
  applyFeedbackCues,
  collectFeedbackCues,
  consumeFeedbackCues,
  createInitialFeedbackVisualState,
  decayFeedbackVisualState,
  enqueueFeedbackCues,
  findSpawnTile,
  getWarningPingProgress,
  resetFeedbackVisualState,
  type FeedbackCue,
  type FeedbackQueueHost,
} from '../../../game/render/feedback';
import { TileType } from '../../../types';

const createHost = (): FeedbackQueueHost => ({ pendingFeedback: [] });

describe('collectFeedbackCues', () => {
  it('maps lives, boss, and wave events to cues in order while ignoring others', () => {
    const events: EngineEvent[] = [
      { type: 'MoneyAwarded', amount: 5 },
      { type: 'LivesLost', amount: 1 },
      { type: 'ProjectileFired', projectileId: 'p1', towerId: 't1' },
      { type: 'BossSpawned', enemyId: 'e9', wave: 5 },
      { type: 'EffectSpawned', effectId: 'fx1' },
      { type: 'WaveStarted', wave: 6 },
    ];

    expect(collectFeedbackCues(events)).toEqual([
      { kind: 'baseHit' },
      { kind: 'bossSpawn' },
      { kind: 'waveWarning' },
    ]);
    expect(collectFeedbackCues([])).toEqual([]);
  });
});

describe('feedback cue queue', () => {
  it('enqueues bounded cues and consumes them once', () => {
    const host = createHost();
    enqueueFeedbackCues(host, [{ kind: 'baseHit' }, { kind: 'waveWarning' }]);
    expect(host.pendingFeedback.map((cue) => cue.kind)).toEqual(['baseHit', 'waveWarning']);

    const consumed = consumeFeedbackCues(host);
    expect(consumed.map((cue) => cue.kind)).toEqual(['baseHit', 'waveWarning']);
    expect(host.pendingFeedback).toHaveLength(0);
    expect(consumeFeedbackCues(host)).toHaveLength(0);
  });

  it('drops the oldest cues on overflow and clears when maxPending is zero', () => {
    const host = createHost();
    enqueueFeedbackCues(host, [{ kind: 'baseHit' }, { kind: 'baseHit' }], 2);
    enqueueFeedbackCues(host, [{ kind: 'waveWarning' }], 2);
    expect(host.pendingFeedback.map((cue) => cue.kind)).toEqual(['baseHit', 'waveWarning']);

    const overflow: FeedbackCue[] = Array.from({ length: MAX_PENDING_FEEDBACK + 3 }, () => ({
      kind: 'bossSpawn' as const,
    }));
    enqueueFeedbackCues(host, overflow);
    expect(host.pendingFeedback).toHaveLength(MAX_PENDING_FEEDBACK);
    expect(host.pendingFeedback.at(-1)).toEqual({ kind: 'bossSpawn' });

    enqueueFeedbackCues(host, [{ kind: 'baseHit' }], 0);
    expect(host.pendingFeedback).toHaveLength(0);
  });
});

describe('feedback visual state', () => {
  it('scales cue envelopes by quality intensity and honors disabled intensity', () => {
    const full = createInitialFeedbackVisualState();
    expect(full.shake).toBe(0);
    expect(full.bloomPulse).toBe(0);
    expect(full.chromaPulse).toBe(0);
    expect(full.warningRemaining).toBe(0);

    expect(applyFeedbackCue(full, { kind: 'baseHit' }, 1)).toBe(true);
    expect(full.shake).toBe(1);
    expect(full.bloomPulse).toBeCloseTo(0.35);
    expect(full.chromaPulse).toBeCloseTo(0.85);

    const half = createInitialFeedbackVisualState();
    applyFeedbackCues(half, [{ kind: 'baseHit' }], 0.5);
    expect(half.shake).toBe(0.5);
    expect(half.bloomPulse).toBeCloseTo(0.175);
    expect(half.chromaPulse).toBeCloseTo(0.425);

    const disabled = createInitialFeedbackVisualState();
    expect(applyFeedbackCue(disabled, { kind: 'baseHit' }, 0)).toBe(false);
    expect(applyFeedbackCue(disabled, { kind: 'waveWarning' }, Number.NaN)).toBe(false);
    expect(disabled).toEqual(createInitialFeedbackVisualState());
  });

  it('uses max envelopes so overlapping cues do not stack beyond 1', () => {
    const state = createInitialFeedbackVisualState();
    applyFeedbackCue(state, { kind: 'baseHit' }, 1);
    applyFeedbackCue(state, { kind: 'bossSpawn' }, 1);
    expect(state.shake).toBe(1);
    expect(state.bloomPulse).toBeCloseTo(0.9);
    expect(state.chromaPulse).toBeCloseTo(0.85);
  });

  it('decays envelopes to zero and ignores invalid deltas', () => {
    const state = createInitialFeedbackVisualState();
    applyFeedbackCue(state, { kind: 'baseHit' }, 1);

    decayFeedbackVisualState(state, 0);
    decayFeedbackVisualState(state, -1);
    decayFeedbackVisualState(state, Number.NaN);
    expect(state.shake).toBe(1);
    expect(state.bloomPulse).toBeCloseTo(0.35);

    decayFeedbackVisualState(state, 0.1);
    const afterFirst = { ...state };
    expect(afterFirst.shake).toBeGreaterThan(0);
    expect(afterFirst.shake).toBeLessThan(1);
    expect(afterFirst.bloomPulse).toBeGreaterThan(0);
    expect(afterFirst.bloomPulse).toBeLessThan(0.35);

    decayFeedbackVisualState(state, 0.1);
    expect(state.shake).toBeLessThan(afterFirst.shake);
    expect(state.bloomPulse).toBeLessThan(afterFirst.bloomPulse);
    expect(state.chromaPulse).toBeLessThan(afterFirst.chromaPulse);

    decayFeedbackVisualState(state, 5);
    expect(state.shake).toBe(0);
    expect(state.bloomPulse).toBe(0);
    expect(state.chromaPulse).toBe(0);
  });

  it('times the wave warning ping from start to expiry and resets on demand', () => {
    const state = createInitialFeedbackVisualState();
    applyFeedbackCue(state, { kind: 'waveWarning' }, 0.5);
    expect(state.warningRemaining).toBe(WAVE_WARNING_DURATION);
    expect(state.warningDuration).toBe(WAVE_WARNING_DURATION);
    expect(state.warningIntensity).toBe(0.5);
    expect(state.shake).toBe(0);
    expect(getWarningPingProgress(state)).toBe(0);

    decayFeedbackVisualState(state, WAVE_WARNING_DURATION / 2);
    expect(state.warningRemaining).toBeCloseTo(WAVE_WARNING_DURATION / 2);
    expect(getWarningPingProgress(state)).toBeCloseTo(0.5);

    decayFeedbackVisualState(state, WAVE_WARNING_DURATION);
    expect(state.warningRemaining).toBe(0);
    expect(state.warningIntensity).toBe(0);
    expect(getWarningPingProgress(state)).toBe(1);

    applyFeedbackCue(state, { kind: 'baseHit' }, 1);
    expect(state.shake).toBe(1);
    resetFeedbackVisualState(state);
    expect(state).toEqual(createInitialFeedbackVisualState());
  });
});

describe('findSpawnTile', () => {
  it('locates the spawn tile and falls back when absent', () => {
    const grid: TileType[][] = [
      [TileType.Grass, TileType.Grass, TileType.Grass],
      [TileType.Path, TileType.Spawn, TileType.Base],
    ];
    expect(findSpawnTile(grid)).toEqual([1, 1]);
    expect(findSpawnTile([[TileType.Grass, TileType.Path]])).toEqual([0, 0]);
  });
});
