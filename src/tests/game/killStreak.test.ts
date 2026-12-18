// @vitest-environment node

import { describe, expect, it } from 'vitest';

import {
  KILL_STREAK_WINDOW_SECONDS,
  createInitialKillStreakState,
  resolveKillStreakAnnouncement,
  updateKillStreak,
} from '../../game/killStreak';

describe('killStreak', () => {
  it('starts empty with a 1.5 second window', () => {
    expect(createInitialKillStreakState()).toEqual({ count: 0, lastTime: 0 });
    expect(KILL_STREAK_WINDOW_SECONDS).toBe(1.5);
  });

  it('accumulates kills inside the streak window', () => {
    const first = updateKillStreak({ count: 1, lastTime: 10 }, 1, 11);
    expect(first.state).toEqual({ count: 2, lastTime: 11 });
    expect(first.announcement).toEqual({ text: 'DOUBLE KILL', subtext: '' });

    const second = updateKillStreak(first.state, 1, 11.5);
    expect(second.state).toEqual({ count: 3, lastTime: 11.5 });
    expect(second.announcement).toEqual({ text: 'TRIPLE KILL', subtext: '' });
  });

  it('resets the streak when the gap reaches the window', () => {
    const result = updateKillStreak({ count: 4, lastTime: 10 }, 1, 11.5);
    expect(result.state).toEqual({ count: 1, lastTime: 11.5 });
    expect(result.announcement).toBeNull();
  });

  it.each([
    [2, { text: 'DOUBLE KILL', subtext: '' }],
    [3, { text: 'TRIPLE KILL', subtext: '' }],
    [4, { text: 'QUADRA KILL', subtext: '' }],
    [5, { text: 'PENTA KILL', subtext: '' }],
    [6, { text: 'RAMPAGE', subtext: '6 KILLS!' }],
  ] as const)('resolves the announcement for %i kills', (count, expected) => {
    expect(resolveKillStreakAnnouncement(count)).toEqual(expected);
  });

  it('returns no announcement below the first threshold or for zero kills', () => {
    expect(resolveKillStreakAnnouncement(0)).toBeNull();
    expect(resolveKillStreakAnnouncement(1)).toBeNull();

    const state = { count: 2, lastTime: 1 };
    expect(updateKillStreak(state, 0, 2)).toEqual({ state, announcement: null });
  });

  it('counts multiple kills in a single tick', () => {
    const result = updateKillStreak(createInitialKillStreakState(), 5, 0);
    expect(result.state).toEqual({ count: 5, lastTime: 0 });
    expect(result.announcement).toEqual({ text: 'PENTA KILL', subtext: '' });
  });
});
