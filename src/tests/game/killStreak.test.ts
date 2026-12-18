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
    expect(createInitialKillStreakState()).toEqual({
      count: 0,
      lastTime: 0,
      announcedThreshold: 0,
    });
    expect(KILL_STREAK_WINDOW_SECONDS).toBe(1.5);
  });

  it('accumulates kills inside the streak window', () => {
    const first = updateKillStreak({ count: 1, lastTime: 10, announcedThreshold: 0 }, 1, 11);
    expect(first.state).toEqual({ count: 2, lastTime: 11, announcedThreshold: 2 });
    expect(first.announcement).toEqual({ text: 'DOUBLE KILL', subtext: '' });

    const second = updateKillStreak(first.state, 1, 11.5);
    expect(second.state).toEqual({ count: 3, lastTime: 11.5, announcedThreshold: 3 });
    expect(second.announcement).toEqual({ text: 'TRIPLE KILL', subtext: '' });
  });

  it('resets the streak and announced threshold when the gap reaches the window', () => {
    const result = updateKillStreak({ count: 6, lastTime: 10, announcedThreshold: 6 }, 1, 11.5);
    expect(result.state).toEqual({ count: 1, lastTime: 11.5, announcedThreshold: 0 });
    expect(result.announcement).toBeNull();

    const next = updateKillStreak(result.state, 1, 12.0);
    expect(next.state).toEqual({ count: 2, lastTime: 12.0, announcedThreshold: 2 });
    expect(next.announcement).toEqual({ text: 'DOUBLE KILL', subtext: '' });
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

    const state = { count: 2, lastTime: 1, announcedThreshold: 2 };
    expect(updateKillStreak(state, 0, 2)).toEqual({ state, announcement: null });
  });

  it('resets expired streak state on zero-kill ticks after the window', () => {
    const state = { count: 6, lastTime: 1, announcedThreshold: 6 };
    expect(updateKillStreak(state, 0, 2.5)).toEqual({
      state: { count: 0, lastTime: 1, announcedThreshold: 0 },
      announcement: null,
    });
  });

  it('counts multiple kills in a single tick', () => {
    const result = updateKillStreak(createInitialKillStreakState(), 5, 0);
    expect(result.state).toEqual({ count: 5, lastTime: 0, announcedThreshold: 5 });
    expect(result.announcement).toEqual({ text: 'PENTA KILL', subtext: '' });
  });

  it('announces each threshold once and does not re-fire RAMPAGE on 6th/7th/8th kills', () => {
    let state = createInitialKillStreakState();
    const announcements: Array<string | null> = [];

    for (let kill = 1; kill <= 8; kill += 1) {
      const update = updateKillStreak(state, 1, kill * 0.2);
      state = update.state;
      announcements.push(update.announcement?.text ?? null);
    }

    expect(announcements).toEqual([
      null,
      'DOUBLE KILL',
      'TRIPLE KILL',
      'QUADRA KILL',
      'PENTA KILL',
      'RAMPAGE',
      null,
      null,
    ]);
    expect(state.count).toBe(8);
    expect(state.announcedThreshold).toBe(6);
  });

  it('does not re-fire RAMPAGE when jumping from 4 to 7 and then 8 kills', () => {
    const quad = updateKillStreak({ count: 3, lastTime: 1, announcedThreshold: 3 }, 1, 1.2);
    expect(quad.announcement?.text).toBe('QUADRA KILL');

    const rampage = updateKillStreak(quad.state, 3, 1.4);
    expect(rampage.announcement).toEqual({ text: 'RAMPAGE', subtext: '7 KILLS!' });

    const eighth = updateKillStreak(rampage.state, 1, 1.6);
    expect(eighth.announcement).toBeNull();
    expect(eighth.state.count).toBe(8);
  });
});
