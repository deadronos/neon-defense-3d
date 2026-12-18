export interface KillStreakState {
  count: number;
  lastTime: number;
}

export interface KillStreakAnnouncement {
  text: string;
  subtext: string;
}

export interface KillStreakUpdate {
  state: KillStreakState;
  announcement: KillStreakAnnouncement | null;
}

/** Maximum gap in seconds between kills that still extends the same streak. */
export const KILL_STREAK_WINDOW_SECONDS = 1.5;

export const createInitialKillStreakState = (): KillStreakState => ({
  count: 0,
  lastTime: 0,
});

export const resolveKillStreakAnnouncement = (count: number): KillStreakAnnouncement | null => {
  switch (count) {
    case 2:
      return { text: 'DOUBLE KILL', subtext: '' };
    case 3:
      return { text: 'TRIPLE KILL', subtext: '' };
    case 4:
      return { text: 'QUADRA KILL', subtext: '' };
    case 5:
      return { text: 'PENTA KILL', subtext: '' };
    default:
      return count > 5 ? { text: 'RAMPAGE', subtext: `${count} KILLS!` } : null;
  }
};

export const updateKillStreak = (
  state: KillStreakState,
  killsThisTick: number,
  nowSeconds: number,
): KillStreakUpdate => {
  if (killsThisTick <= 0) return { state, announcement: null };
  const timeSinceLast = nowSeconds - state.lastTime;
  const count =
    timeSinceLast < KILL_STREAK_WINDOW_SECONDS ? state.count + killsThisTick : killsThisTick;
  return {
    state: { count, lastTime: nowSeconds },
    announcement: resolveKillStreakAnnouncement(count),
  };
};
