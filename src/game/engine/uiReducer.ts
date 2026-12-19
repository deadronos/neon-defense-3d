import { EnemyTypeName, UpgradeType } from '../../types';
import type {
  BreachAlert,
  GraphicsQuality,
  TileModifierEntry,
  TowerType,
  UpgradeLevels,
  WaveIncomeBanner,
  WaveIncomeBreakdown,
} from '../../types';
import type { SectorModifier } from '../maps/challenges';
import {
  createInitialMetaProgression,
  getMetaBonuses,
  purchaseMetaUpgrade as applyPurchaseMetaUpgrade,
  recordMetaRunReward,
  refundAllMetaUpgrades,
} from '../metaProgression';
import type { MetaProgressionState, MetaUpgradeId } from '../metaProgression';
import {
  calculateGameOverHighestWave,
  calculateGameOverShards,
  calculateResearchReward,
  calculateRoguelitePhaseShards,
  calculateSectorEndWave,
  calculateSectorVictoryShards,
  calculateStartingMoney,
  isSectorCompleteWave,
} from '../progression';
import { getResearchCost, MAX_RESEARCH_LEVEL } from '../utils';

import type { EnemyBreach, EngineEvent, WaveBonusBreakdown } from './events';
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
  breachAlert: BreachAlert | null;
  currentWaveKillIncome: number;
  lastWaveIncome: WaveIncomeBreakdown | null;
  waveIncomeBanner: WaveIncomeBanner | null;
  // Procedural
  gameMode: 'CLASSIC' | 'ROGUELITE';
  roguePhase: number;
  roguePhaseCompleted: boolean;
  customMapSeed: string | null;
  customMapLayout: number[][] | null;
  customMapModifiers?: TileModifierEntry[] | null;
  customMapThemeId?: string | null;
  /** Seed for the deterministic run-scoped engine RNG; persisted in checkpoints. */
  runSeed: string;
  /** Active daily challenge or selected sector ID, if any. */
  activeChallengeId?: string | null;
  /** Active sector-wide modifiers for the current run, if any. */
  activeSectorModifiers?: SectorModifier[];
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
  | { type: 'clearBreachAlert' }
  | { type: 'clearWaveIncomeBanner' }
  | { type: 'setGameMode'; mode: 'CLASSIC' | 'ROGUELITE' }
  | { type: 'startRogueliteRun'; seed: string }
  | { type: 'nextRoguePhase'; seed: string; layout: number[][] | null }
  | {
      type: 'setCustomMapLayout';
      layout: number[][];
      modifiers?: TileModifierEntry[] | null;
      themeId?: string | null;
    }
  | {
      type: 'startCustomMap';
      layout: number[][];
      seed?: string;
      modifiers?: TileModifierEntry[] | null;
      themeId?: string | null;
    }
  | {
      type: 'startChallenge';
      challengeId: string;
      seed: string;
      layout: number[][];
      modifiers: readonly SectorModifier[];
      tileModifiers?: TileModifierEntry[] | null;
      themeId?: string | null;
      mapIndex?: number;
    };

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
  breachAlert: null,
  currentWaveKillIncome: 0,
  lastWaveIncome: null,
  waveIncomeBanner: null,
  gameMode: 'CLASSIC',
  roguePhase: 1,
  roguePhaseCompleted: false,
  customMapSeed: null,
  customMapLayout: null,
  customMapModifiers: null,
  customMapThemeId: null,
  runSeed: DEFAULT_RUN_SEED,
  activeChallengeId: null,
  activeSectorModifiers: [],
});

const formatLivesLabel = (amount: number): string => (amount === 1 ? '1 LIFE' : `${amount} LIVES`);

const formatBreachSummary = (breaches: EnemyBreach[]): string => {
  const counts = new Map<EnemyTypeName, number>();
  for (const breach of breaches) {
    counts.set(breach.enemyType, (counts.get(breach.enemyType) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([enemyType, count]) => (count > 1 ? `${count}x ${enemyType}` : enemyType))
    .join(', ');
};

const buildBreachAlert = (
  prevAlert: BreachAlert | null,
  amount: number,
  breaches?: EnemyBreach[],
): BreachAlert | null => {
  if (amount <= 0) return prevAlert;
  const id = (prevAlert?.id ?? 0) + 1;
  const livesText = formatLivesLabel(amount);

  if (!breaches || breaches.length === 0) {
    return {
      id,
      livesLost: amount,
      enemyTypes: [],
      label: `BREACH -${livesText}`,
    };
  }

  const enemyTypes: EnemyTypeName[] = [];
  for (const breach of breaches) {
    if (!enemyTypes.includes(breach.enemyType)) {
      enemyTypes.push(breach.enemyType);
    }
  }

  if (enemyTypes.includes(EnemyTypeName.Titan)) {
    return {
      id,
      livesLost: amount,
      enemyTypes,
      label: `BOSS BREACH -${livesText}`,
      sublabel: breaches.length === 1 ? 'Titan breached the core' : formatBreachSummary(breaches),
    };
  }

  if (breaches.length === 1) {
    return {
      id,
      livesLost: amount,
      enemyTypes,
      label: `${breaches[0].enemyType.toUpperCase()} BREACH -${livesText}`,
    };
  }

  return {
    id,
    livesLost: amount,
    enemyTypes,
    label: `BREACH -${livesText}`,
    sublabel: formatBreachSummary(breaches),
  };
};

const handleLivesLost = (state: UiState, amount: number, breaches?: EnemyBreach[]): UiState => {
  if (amount <= 0) return state;
  const lives = Math.max(0, state.lives - amount);
  const breachAlert = buildBreachAlert(state.breachAlert, amount, breaches);
  if (lives > 0 || state.gameStatus !== 'playing') {
    return {
      ...state,
      lives,
      breachAlert,
      gameStatus: lives <= 0 ? 'gameover' : state.gameStatus,
    };
  }
  const shardsEarned = calculateGameOverShards({
    wave: state.wave,
    gameMode: state.gameMode,
    roguePhase: state.roguePhase,
  });
  const highestWave = calculateGameOverHighestWave({
    wave: state.wave,
    gameMode: state.gameMode,
    roguePhase: state.roguePhase,
  });
  return {
    ...state,
    lives,
    breachAlert,
    gameStatus: 'gameover',
    lastRunShardsAwarded: shardsEarned,
    metaProgression: recordMetaRunReward(state.metaProgression, shardsEarned, highestWave),
  };
};

const applyWaveBonus = (state: UiState, wave: number, bonus: WaveBonusBreakdown): UiState => {
  const clearBonus = Math.max(0, bonus.clearBonus);
  const noLeakBonus = Math.max(0, bonus.noLeakBonus);
  const interestBonus = Math.max(0, bonus.interestBonus);
  const totalBonus = Math.max(0, bonus.totalBonus);
  const killIncome = state.currentWaveKillIncome;
  const breakdown: WaveIncomeBreakdown = {
    wave,
    killIncome,
    clearBonus,
    noLeakBonus,
    interestBonus,
    totalIncome: killIncome + totalBonus,
  };
  const nextBannerId = (state.waveIncomeBanner?.id ?? 0) + 1;

  return {
    ...state,
    money: state.money + totalBonus,
    totalCurrencyEarned: state.totalCurrencyEarned + totalBonus,
    currentWaveKillIncome: 0,
    lastWaveIncome: breakdown,
    waveIncomeBanner: { ...breakdown, id: nextBannerId },
  };
};

const hasWaveBonusPayload = (event: Extract<EngineEvent, { type: 'WaveCompleted' }>): boolean =>
  event.clearBonus !== undefined ||
  event.noLeakBonus !== undefined ||
  event.interestBonus !== undefined ||
  event.totalBonus !== undefined;

const handleWaveCompleted = (
  state: UiState,
  event: Extract<EngineEvent, { type: 'WaveCompleted' }>,
): UiState => {
  let workingState = state;
  if (hasWaveBonusPayload(event)) {
    const clearBonus = event.clearBonus ?? 0;
    const noLeakBonus = event.noLeakBonus ?? 0;
    const interestBonus = event.interestBonus ?? 0;
    const totalBonus = event.totalBonus ?? clearBonus + noLeakBonus + interestBonus;
    workingState = applyWaveBonus(workingState, event.wave, {
      clearBonus,
      noLeakBonus,
      interestBonus,
      totalBonus,
    });
  }

  if (!isSectorCompleteWave(event.wave) || workingState.gameStatus !== 'playing') {
    return workingState;
  }
  if (workingState.gameMode === 'ROGUELITE') {
    const shardsEarned = calculateRoguelitePhaseShards();
    return {
      ...workingState,
      roguePhaseCompleted: true,
      lastRunShardsAwarded: shardsEarned,
      metaProgression: recordMetaRunReward(
        workingState.metaProgression,
        shardsEarned,
        calculateSectorEndWave(workingState.roguePhase),
        false,
      ),
    };
  }
  const earnedRP = calculateResearchReward({
    totalDamageDealt: workingState.totalDamageDealt,
    totalCurrencyEarned: workingState.totalCurrencyEarned,
  });
  const shardsEarned = calculateSectorVictoryShards();
  return {
    ...workingState,
    gameStatus: 'victory',
    researchPoints: workingState.researchPoints + earnedRP,
    lastRunShardsAwarded: shardsEarned,
    metaProgression: recordMetaRunReward(workingState.metaProgression, shardsEarned, event.wave),
  };
};

const reduceEngineEvent = (state: UiState, event: EngineEvent): UiState => {
  switch (event.type) {
    case 'MoneyAwarded':
      return { ...state, money: state.money + event.amount };
    case 'LivesLost':
      return handleLivesLost(state, event.amount, event.breaches);
    case 'DamageDealt':
      return { ...state, totalDamageDealt: state.totalDamageDealt + event.amount };
    case 'WaveStarted':
      return {
        ...state,
        wave: event.wave,
        lastWaveStartedWave: event.wave,
        waveStartedNonce: state.waveStartedNonce + 1,
        currentWaveKillIncome: 0,
      };
    case 'WaveBonusAwarded':
      return applyWaveBonus(state, event.wave, event);
    case 'WaveCompleted':
      return handleWaveCompleted(state, event);
    case 'EnemyKilled':
      return {
        ...state,
        money: state.money + event.reward,
        totalCurrencyEarned: state.totalCurrencyEarned + event.reward,
        currentWaveKillIncome: state.currentWaveKillIncome + event.reward,
      };
    default:
      return state;
  }
};

const startingMoney = (state: UiState) => {
  const { startingCredits } = getMetaBonuses(state.metaProgression.upgrades);
  return calculateStartingMoney(state.upgrades[UpgradeType.GLOBAL_GREED] ?? 0, startingCredits);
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
  announcement: null,
  breachAlert: null,
  currentWaveKillIncome: 0,
  lastWaveIncome: null,
  waveIncomeBanner: null,
  runSeed,
  activeChallengeId: null,
  activeSectorModifiers: [],
  customMapModifiers: null,
  customMapThemeId: null,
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
    case 'clearBreachAlert':
      return state.breachAlert === null ? state : { ...state, breachAlert: null };
    case 'clearWaveIncomeBanner':
      return state.waveIncomeBanner === null ? state : { ...state, waveIncomeBanner: null };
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
        breachAlert: null,
        currentWaveKillIncome: 0,
        lastWaveIncome: null,
        waveIncomeBanner: null,
        roguePhaseCompleted: false,
        customMapSeed: action.seed,
        customMapLayout: action.layout,
        runSeed: action.seed,
        sessionNonce: state.sessionNonce + 1,
        gameStatus: 'playing',
      };
    case 'setCustomMapLayout':
      return {
        ...state,
        customMapLayout: action.layout,
        customMapModifiers:
          action.modifiers !== undefined ? action.modifiers : state.customMapModifiers,
        customMapThemeId: action.themeId !== undefined ? action.themeId : state.customMapThemeId,
      };
    case 'startCustomMap':
      return {
        ...state,
        ...resetRunFields(state, action.seed ?? DEFAULT_RUN_SEED),
        gameMode: 'CLASSIC',
        roguePhase: 1,
        roguePhaseCompleted: false,
        customMapSeed: null,
        customMapLayout: action.layout.map((row) => [...row]),
        customMapModifiers: action.modifiers ? action.modifiers.map((mod) => ({ ...mod })) : null,
        customMapThemeId: action.themeId ?? null,
        sessionNonce: state.sessionNonce + 1,
        gameStatus: 'playing',
        currentMapIndex: -1,
      };
    case 'startChallenge':
      return {
        ...state,
        ...resetRunFields(state, action.seed),
        gameMode: 'CLASSIC',
        roguePhase: 1,
        roguePhaseCompleted: false,
        customMapSeed: action.seed,
        customMapLayout: action.layout.map((row) => [...row]),
        customMapModifiers: action.tileModifiers
          ? action.tileModifiers.map((mod) => ({ ...mod }))
          : null,
        customMapThemeId: action.themeId ?? null,
        activeChallengeId: action.challengeId,
        activeSectorModifiers: [...action.modifiers],
        sessionNonce: state.sessionNonce + 1,
        gameStatus: 'playing',
        currentMapIndex: action.mapIndex ?? -1,
      };
    default:
      return state;
  }
};
