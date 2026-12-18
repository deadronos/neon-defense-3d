import { UpgradeType } from '../../types';
import type { GraphicsQuality, TowerType, UpgradeLevels } from '../../types';
import {
  calculateRunShardReward,
  createInitialMetaProgression,
  getMetaBonuses,
  purchaseMetaUpgrade as applyPurchaseMetaUpgrade,
  recordMetaRunReward,
  refundAllMetaUpgrades,
} from '../metaProgression';
import type { MetaProgressionState, MetaUpgradeId } from '../metaProgression';
import { getResearchCost, MAX_RESEARCH_LEVEL } from '../utils';

import type { EngineEvent } from './events';
import { DEFAULT_RUN_SEED } from './rng';

export const MAX_LIVES = 20;

export interface UiState {
  money: number;
  lives: number;
  wave: number;
  /** Monotonic marker incremented only when a WaveStarted engine event is applied. */
  waveStartedNonce: number;
  /** Last wave number observed in a WaveStarted engine event (diagnostic). */
  lastWaveStartedWave: number;
  gameStatus: 'idle' | 'playing' | 'gameover' | 'victory';
  selectedEntityId: string | null;
  selectedTower: TowerType | null;
  currentMapIndex: number;
  researchPoints: number;
  totalDamageDealt: number;
  totalCurrencyEarned: number;
  graphicsQuality: GraphicsQuality;
  upgrades: UpgradeLevels;
  metaProgression: MetaProgressionState;
  lastRunShardsAwarded: number;
  /**
   * Incremented whenever a major state change (like loading a save) requires
   * a full remount of the game scene components.
   */
  sessionNonce: number;
  announcement: {
    text: string;
    subtext?: string;
    id: number;
  } | null;
  // Procedural
  gameMode: 'CLASSIC' | 'ROGUELITE';
  roguePhase: number;
  roguePhaseCompleted: boolean;
  customMapSeed: string | null;
  customMapLayout: number[][] | null;
  /** Seed for the deterministic run-scoped engine RNG; persisted in checkpoints. */
  runSeed: string;
}

export type UiAction =
  | { type: 'startGame'; seed?: string }
  | { type: 'resetGame' }
  | { type: 'factoryReset' }
  | { type: 'startNextSector'; seed?: string }
  | { type: 'purchaseUpgrade'; upgrade: UpgradeType; cost: number }
  | { type: 'purchaseMetaUpgrade'; upgrade: MetaUpgradeId }
  | { type: 'refundMetaUpgrades' }
  | { type: 'spendMoney'; amount: number }
  | { type: 'grantMoney'; amount: number }
  | { type: 'setGameStatus'; gameStatus: UiState['gameStatus'] }
  | { type: 'setGraphicsQuality'; quality: GraphicsQuality }
  | { type: 'setSelectedTower'; tower: TowerType | null }
  | { type: 'setSelectedEntity'; id: string | null }
  | { type: 'applyEngineEvents'; events: EngineEvent[] }
  | { type: 'setAnnouncement'; announcement: UiState['announcement'] }
  | { type: 'setGameMode'; mode: 'CLASSIC' | 'ROGUELITE' }
  | { type: 'startRogueliteRun'; seed: string }
  | { type: 'nextRoguePhase'; seed: string; layout: number[][] | null }
  | { type: 'setCustomMapLayout'; layout: number[][] }
  | { type: 'startCustomMap'; layout: number[][]; seed?: string };

export const createInitialUiState = (): UiState => ({
  money: 150,
  lives: MAX_LIVES,
  wave: 1,
  waveStartedNonce: 0,
  lastWaveStartedWave: 0,
  gameStatus: 'idle',
  selectedEntityId: null,
  selectedTower: null,
  currentMapIndex: 0,
  researchPoints: 0,
  totalDamageDealt: 0,
  totalCurrencyEarned: 0,
  graphicsQuality: 'high',
  upgrades: {},
  metaProgression: createInitialMetaProgression(),
  lastRunShardsAwarded: 0,
  sessionNonce: 0,
  announcement: null,
  gameMode: 'CLASSIC',
  roguePhase: 1,
  roguePhaseCompleted: false,
  customMapSeed: null,
  customMapLayout: null,
  runSeed: DEFAULT_RUN_SEED,
});

const handleLivesLost = (state: UiState, amount: number): UiState => {
  const lives = Math.max(0, state.lives - amount);
  if (lives > 0 || state.gameStatus !== 'playing') {
    return {
      ...state,
      lives,
      gameStatus: lives <= 0 ? 'gameover' : state.gameStatus,
    };
  }
  const wavesCleared = Math.max(0, state.wave - 1);
  const roguePhasesCleared = state.gameMode === 'ROGUELITE' ? Math.max(0, state.roguePhase - 1) : 0;
  const shardsEarned = calculateRunShardReward({
    wavesCleared,
    isVictory: false,
    gameMode: state.gameMode,
    roguePhasesCleared,
  });
  const highestWave =
    state.gameMode === 'ROGUELITE' ? (state.roguePhase - 1) * 10 + wavesCleared : state.wave;
  return {
    ...state,
    lives,
    gameStatus: 'gameover',
    lastRunShardsAwarded: shardsEarned,
    metaProgression: recordMetaRunReward(state.metaProgression, shardsEarned, highestWave),
  };
};

const handleWaveCompleted = (state: UiState, wave: number): UiState => {
  if (wave <= 0 || wave % 10 !== 0 || state.gameStatus !== 'playing') return state;
  if (state.gameMode === 'ROGUELITE') {
    const shardsEarned = calculateRunShardReward({
      wavesCleared: 10,
      isVictory: false,
      gameMode: 'ROGUELITE',
      roguePhasesCleared: 1,
    });
    return {
      ...state,
      roguePhaseCompleted: true,
      lastRunShardsAwarded: shardsEarned,
      metaProgression: recordMetaRunReward(
        state.metaProgression,
        shardsEarned,
        state.roguePhase * 10,
        false,
      ),
    };
  }
  const earnedRP =
    3 + Math.min(5, Math.floor(state.totalDamageDealt / 5000 + state.totalCurrencyEarned / 2500));
  const shardsEarned = calculateRunShardReward({
    wavesCleared: 10,
    isVictory: true,
    gameMode: 'CLASSIC',
  });
  return {
    ...state,
    gameStatus: 'victory',
    researchPoints: state.researchPoints + earnedRP,
    lastRunShardsAwarded: shardsEarned,
    metaProgression: recordMetaRunReward(state.metaProgression, shardsEarned, wave),
  };
};

const reduceEngineEvent = (state: UiState, event: EngineEvent): UiState => {
  switch (event.type) {
    case 'MoneyAwarded':
      return { ...state, money: state.money + event.amount };
    case 'LivesLost':
      return handleLivesLost(state, event.amount);
    case 'DamageDealt':
      return { ...state, totalDamageDealt: state.totalDamageDealt + event.amount };
    case 'WaveStarted':
      return {
        ...state,
        wave: event.wave,
        lastWaveStartedWave: event.wave,
        waveStartedNonce: state.waveStartedNonce + 1,
      };
    case 'WaveCompleted':
      return handleWaveCompleted(state, event.wave);
    case 'EnemyKilled':
      return {
        ...state,
        money: state.money + event.reward,
        totalCurrencyEarned: state.totalCurrencyEarned + event.reward,
      };
    default:
      return state;
  }
};

const startingMoney = (state: UiState) => {
  const { startingCredits } = getMetaBonuses(state.metaProgression.upgrades);
  return Math.floor(
    (150 + startingCredits) * (1 + (state.upgrades[UpgradeType.GLOBAL_GREED] ?? 0) * 0.05),
  );
};

const startingLives = (state: UiState) =>
  MAX_LIVES + getMetaBonuses(state.metaProgression.upgrades).maxLives;

const resetRunFields = (state: UiState, runSeed: string) => ({
  lives: startingLives(state),
  money: startingMoney(state),
  wave: 1,
  waveStartedNonce: 0,
  lastWaveStartedWave: 0,
  totalDamageDealt: 0,
  totalCurrencyEarned: 0,
  lastRunShardsAwarded: 0,
  selectedEntityId: null,
  selectedTower: null,
  runSeed,
});

// eslint-disable-next-line complexity
export const uiReducer = (state: UiState, action: UiAction): UiState => {
  switch (action.type) {
    case 'startGame':
      return {
        ...state,
        ...resetRunFields(state, action.seed ?? DEFAULT_RUN_SEED),
        gameMode: 'CLASSIC',
        roguePhase: 1,
        roguePhaseCompleted: false,
        customMapSeed: null,
        customMapLayout: null,
        sessionNonce: state.sessionNonce + 1,
        gameStatus: 'playing',
        currentMapIndex: 0,
      };
    case 'resetGame':
      return {
        ...state,
        ...resetRunFields(state, DEFAULT_RUN_SEED),
        gameStatus: 'idle',
        currentMapIndex: 0,
      };
    case 'factoryReset':
      return {
        ...createInitialUiState(),
        graphicsQuality: state.graphicsQuality,
        sessionNonce: state.sessionNonce + 1,
      };
    case 'startNextSector':
      return {
        ...state,
        ...resetRunFields(state, action.seed ?? DEFAULT_RUN_SEED),
        currentMapIndex: state.currentMapIndex + 1,
        sessionNonce: state.sessionNonce + 1,
        gameStatus: 'playing',
      };
    case 'purchaseMetaUpgrade': {
      const nextMeta = applyPurchaseMetaUpgrade(state.metaProgression, action.upgrade);
      return nextMeta === state.metaProgression ? state : { ...state, metaProgression: nextMeta };
    }
    case 'refundMetaUpgrades': {
      const nextMeta = refundAllMetaUpgrades(state.metaProgression);
      return nextMeta === state.metaProgression ? state : { ...state, metaProgression: nextMeta };
    }
    case 'purchaseUpgrade': {
      const currentLevel = state.upgrades[action.upgrade] ?? 0;
      const cost = getResearchCost(currentLevel);
      if (currentLevel >= MAX_RESEARCH_LEVEL || state.researchPoints < cost) return state;
      return {
        ...state,
        researchPoints: state.researchPoints - cost,
        upgrades: {
          ...state.upgrades,
          [action.upgrade]: currentLevel + 1,
        },
      };
    }
    case 'spendMoney':
      return { ...state, money: Math.max(0, state.money - action.amount) };
    case 'grantMoney':
      return { ...state, money: state.money + action.amount };
    case 'setGameStatus':
      return { ...state, gameStatus: action.gameStatus };
    case 'setGraphicsQuality':
      return { ...state, graphicsQuality: action.quality };
    case 'setSelectedTower':
      return { ...state, selectedTower: action.tower };
    case 'setSelectedEntity':
      return { ...state, selectedEntityId: action.id };
    case 'applyEngineEvents':
      return action.events.reduce(reduceEngineEvent, state);
    case 'setAnnouncement':
      return { ...state, announcement: action.announcement };
    case 'setGameMode':
      return { ...state, gameMode: action.mode };
    case 'startRogueliteRun':
      return {
        ...state,
        ...resetRunFields(state, action.seed),
        gameMode: 'ROGUELITE',
        gameStatus: 'playing',
        roguePhase: 1,
        roguePhaseCompleted: false,
        customMapLayout: null,
        sessionNonce: state.sessionNonce + 1,
        currentMapIndex: -1, // -1 signals procedural
        customMapSeed: action.seed,
      };
    case 'nextRoguePhase':
      return {
        ...state,
        roguePhase: state.roguePhase + 1,
        wave: 1,
        waveStartedNonce: 0,
        lastWaveStartedWave: 0,
        totalDamageDealt: 0,
        totalCurrencyEarned: 0,
        lastRunShardsAwarded: 0,
        selectedEntityId: null,
        selectedTower: null,
        announcement: null,
        roguePhaseCompleted: false,
        customMapSeed: action.seed,
        customMapLayout: action.layout,
        runSeed: action.seed,
        sessionNonce: state.sessionNonce + 1,
        gameStatus: 'playing',
      };
    case 'setCustomMapLayout':
      return { ...state, customMapLayout: action.layout };
    case 'startCustomMap':
      return {
        ...state,
        ...resetRunFields(state, action.seed ?? DEFAULT_RUN_SEED),
        gameMode: 'CLASSIC',
        roguePhase: 1,
        roguePhaseCompleted: false,
        customMapSeed: null,
        customMapLayout: action.layout.map((row) => [...row]),
        sessionNonce: state.sessionNonce + 1,
        gameStatus: 'playing',
        currentMapIndex: -1,
      };
    default:
      return state;
  }
};
