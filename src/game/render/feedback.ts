import { TileType } from '../../types';
import type { EngineEvent } from '../engine/events';

export type FeedbackCueKind = 'baseHit' | 'bossSpawn' | 'waveWarning';

export interface FeedbackCue {
  kind: FeedbackCueKind;
}

/** Minimal host shape so queue helpers stay decoupled from RenderState. */
export interface FeedbackQueueHost {
  pendingFeedback: FeedbackCue[];
}

/** Maximum queued cues; oldest cues are dropped first to keep feedback fresh. */
export const MAX_PENDING_FEEDBACK = 16;

/** Duration of the spawn-tile warning ping, in seconds. */
export const WAVE_WARNING_DURATION = 1.25;

export interface FeedbackVisualState {
  /** Current camera shake envelope in [0, 1]. */
  shake: number;
  /** Current bloom pulse envelope in [0, 1]. */
  bloomPulse: number;
  /** Current chromatic aberration pulse envelope in [0, 1]. */
  chromaPulse: number;
  /** Remaining time of the spawn-tile warning ping, in seconds. */
  warningRemaining: number;
  /** Duration of the current warning ping, in seconds. */
  warningDuration: number;
  /** Quality-scaled strength of the active warning ping in [0, 1]. */
  warningIntensity: number;
}

const EMPTY_FEEDBACK_CUES: readonly FeedbackCue[] = [];

const SHAKE_DECAY_RATE = 7;
const PULSE_DECAY_RATE = 4.5;
const PULSE_EPSILON = 0.001;

interface FeedbackCueTargets {
  shake: number;
  bloomPulse: number;
  chromaPulse: number;
  warning: boolean;
}

const CUE_TARGETS: Record<FeedbackCueKind, FeedbackCueTargets> = {
  baseHit: { shake: 1, bloomPulse: 0.35, chromaPulse: 0.85, warning: false },
  bossSpawn: { shake: 0.55, bloomPulse: 0.9, chromaPulse: 0.4, warning: false },
  waveWarning: { shake: 0, bloomPulse: 0.45, chromaPulse: 0.25, warning: true },
};

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

const decayPulse = (value: number, rate: number, deltaSeconds: number): number => {
  if (value <= 0) return 0;
  const next = value * Math.exp(-rate * deltaSeconds);
  return next < PULSE_EPSILON ? 0 : next;
};

export const createInitialFeedbackVisualState = (): FeedbackVisualState => ({
  shake: 0,
  bloomPulse: 0,
  chromaPulse: 0,
  warningRemaining: 0,
  warningDuration: WAVE_WARNING_DURATION,
  warningIntensity: 0,
});

/** Maps engine tick events to ordered feedback cues. Ignores unrelated events. */
export const collectFeedbackCues = (events: readonly EngineEvent[]): FeedbackCue[] => {
  const cues: FeedbackCue[] = [];
  for (const event of events) {
    switch (event.type) {
      case 'LivesLost':
        cues.push({ kind: 'baseHit' });
        break;
      case 'BossSpawned':
        cues.push({ kind: 'bossSpawn' });
        break;
      case 'WaveStarted':
        cues.push({ kind: 'waveWarning' });
        break;
      default:
        break;
    }
  }
  return cues;
};

/** Appends cues to a bounded queue, dropping the oldest cues on overflow. */
export const enqueueFeedbackCues = (
  host: FeedbackQueueHost,
  cues: readonly FeedbackCue[],
  maxPending: number = MAX_PENDING_FEEDBACK,
): void => {
  if (cues.length === 0) return;
  const queue = host.pendingFeedback;
  if (maxPending <= 0) {
    queue.length = 0;
    return;
  }
  for (let index = 0; index < cues.length; index += 1) {
    queue.push(cues[index]);
  }
  const overflow = queue.length - maxPending;
  if (overflow > 0) {
    queue.splice(0, overflow);
  }
};

/** Drains queued cues. Returns a shared empty array when the queue is idle. */
export const consumeFeedbackCues = (host: FeedbackQueueHost): readonly FeedbackCue[] => {
  const queue = host.pendingFeedback;
  if (queue.length === 0) return EMPTY_FEEDBACK_CUES;
  host.pendingFeedback = [];
  return queue;
};

/** Applies a cue scaled by the quality profile intensity. Returns false when disabled. */
export const applyFeedbackCue = (
  state: FeedbackVisualState,
  cue: FeedbackCue,
  intensity: number,
): boolean => {
  if (!Number.isFinite(intensity) || intensity <= 0) return false;
  const scale = clamp(intensity, 0, 1);
  const targets = CUE_TARGETS[cue.kind];
  state.shake = Math.max(state.shake, targets.shake * scale);
  state.bloomPulse = Math.max(state.bloomPulse, targets.bloomPulse * scale);
  state.chromaPulse = Math.max(state.chromaPulse, targets.chromaPulse * scale);
  if (targets.warning) {
    state.warningRemaining = WAVE_WARNING_DURATION;
    state.warningDuration = WAVE_WARNING_DURATION;
    state.warningIntensity = scale;
  }
  return true;
};

export const applyFeedbackCues = (
  state: FeedbackVisualState,
  cues: readonly FeedbackCue[],
  intensity: number,
): void => {
  for (let index = 0; index < cues.length; index += 1) {
    applyFeedbackCue(state, cues[index], intensity);
  }
};

/** Advances envelope decay and warning ping timers by deltaSeconds. */
export const decayFeedbackVisualState = (
  state: FeedbackVisualState,
  deltaSeconds: number,
): void => {
  if (!Number.isFinite(deltaSeconds) || deltaSeconds <= 0) return;
  state.shake = decayPulse(state.shake, SHAKE_DECAY_RATE, deltaSeconds);
  state.bloomPulse = decayPulse(state.bloomPulse, PULSE_DECAY_RATE, deltaSeconds);
  state.chromaPulse = decayPulse(state.chromaPulse, PULSE_DECAY_RATE, deltaSeconds);
  if (state.warningRemaining > 0) {
    state.warningRemaining = Math.max(0, state.warningRemaining - deltaSeconds);
    if (state.warningRemaining === 0) {
      state.warningIntensity = 0;
    }
  }
};

/** Snaps all feedback off, e.g. when reduced motion or disabled quality is active. */
export const resetFeedbackVisualState = (state: FeedbackVisualState): void => {
  state.shake = 0;
  state.bloomPulse = 0;
  state.chromaPulse = 0;
  state.warningRemaining = 0;
  state.warningIntensity = 0;
};

/** Normalized progress (0 start, 1 finished/off) for the spawn-tile warning ping. */
export const getWarningPingProgress = (state: FeedbackVisualState): number => {
  if (state.warningRemaining <= 0 || state.warningDuration <= 0) return 1;
  return clamp(1 - state.warningRemaining / state.warningDuration, 0, 1);
};

/** Finds the spawn tile in a map grid; falls back to [0, 0] if none exists. */
export const findSpawnTile = (
  mapGrid: readonly (readonly TileType[])[],
): readonly [number, number] => {
  for (let z = 0; z < mapGrid.length; z += 1) {
    const row = mapGrid[z];
    for (let x = 0; x < row.length; x += 1) {
      if (row[x] === TileType.Spawn) return [x, z];
    }
  }
  return [0, 0];
};
