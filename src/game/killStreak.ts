export interface KillStreakState {
  count: number;
  lastTime: number;
  /** Highest streak threshold already announced in the current streak (0, 2..5, or 6 for Rampage). */
  announcedThreshold?: number;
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

const MAX_KILL_STREAK_THRESHOLD = 6;

export const resolveKillStreakThreshold = (count: number): number => {
  if (count < 2) return 0;
  return Math.min(count, MAX_KILL_STREAK_THRESHOLD);
};

export const createInitialKillStreakState = (): KillStreakState => ({
  count: 0,
  lastTime: 0,
  announcedThreshold: 0,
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
  const timeSinceLast = nowSeconds - state.lastTime;
  const withinWindow = timeSinceLast >= 0 && timeSinceLast < KILL_STREAK_WINDOW_SECONDS;

  if (killsThisTick <= 0) {
    if (state.count > 0 && !withinWindow) {
      return {
        state: { count: 0, lastTime: state.lastTime, announcedThreshold: 0 },
        announcement: null,
      };
    }
    return { state, announcement: null };
  }

  const count = withinWindow ? state.count + killsThisTick : killsThisTick;
  const previousThreshold = withinWindow
    ? (state.announcedThreshold ?? resolveKillStreakThreshold(state.count))
    : 0;
  const nextThreshold = resolveKillStreakThreshold(count);
  const crossedThreshold = nextThreshold > previousThreshold;

  return {
    state: {
      count,
      lastTime: nowSeconds,
      announcedThreshold: crossedThreshold ? nextThreshold : previousThreshold,
    },
    announcement: crossedThreshold ? resolveKillStreakAnnouncement(count) : null,
  };
};
