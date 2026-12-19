import type { MutableRefObject } from 'react';

import type {
  EffectEntity,
  EnemyEntity,
  GameState,
  GraphicsQuality,
  ProjectileEntity,
  TowerEntity,
  TargetingMode,
  TowerType,
  TileType,
  UpgradeType,
  Vector2,
  WaveState,
} from '../types';

import type { SectorModifier } from './maps/challenges';
import type { TileModifierEntry } from './maps/mapDefinition';
import type { MetaUpgradeId, MetaUpgradeLevels } from './metaProgression';
import type { SaveV1 } from './persistence';
import type { RenderState } from './renderStateUtils';

export interface GameContextProps {
  gameState: GameState;
  enemies: EnemyEntity[];
  towers: TowerEntity[];
  projectiles: ProjectileEntity[];
  effects: EffectEntity[];
  waveState: WaveState | null;
  step: (deltaSeconds: number, nowSeconds: number) => void;
  removeEffect: (id: string) => void;
  placeTower: (x: number, z: number, type: TowerType) => void;
  startGame: () => void;
  resetGame: () => void;
  selectedTower: TowerType | null;
  setSelectedTower: (t: TowerType | null) => void;
  selectedEntityId: string | null;
  setSelectedEntityId: (id: string | null) => void;
  setTowerTargetingMode?: (id: string, mode: TargetingMode) => void;
  upgradeTower: (id: string) => void;
  sellTower: (id: string) => void;
  isValidPlacement: (x: number, z: number) => boolean;
  mapGrid: TileType[][];
  pathWaypoints: Vector2[];
  startNextSector: () => void;
  purchaseUpgrade: (type: UpgradeType, cost: number) => void;
  purchaseMetaUpgrade: (type: MetaUpgradeId) => void;
  refundMetaUpgrades: () => void;
  setGraphicsQuality: (quality: GraphicsQuality) => void;
  resetCheckpoint: () => { ok: boolean; error?: string };
  factoryReset: () => void;
  applyCheckpointSave: (save: SaveV1) => void;
  exportCheckpointJson: () => { json: string; hasCheckpoint: boolean };
  skipWave: () => void;
  // Roguelite features
  startRogueliteRun: (seed: string) => void;
  nextRoguePhase: (seed: string, layout?: number[][]) => void;
  setCustomMapLayout: (layout: number[][]) => void;
  startCustomMap: (
    layout: number[][],
    options?: { modifiers?: TileModifierEntry[]; themeId?: string },
  ) => void;
  startChallenge?: (params: {
    challengeId: string;
    seed: string;
    layout: number[][];
    modifiers: readonly SectorModifier[];
    tileModifiers?: readonly TileModifierEntry[];
    themeId?: string;
    mapIndex?: number;
  }) => void;
  gameSpeed: number;
  setGameSpeed: (speed: number) => void;
  renderStateRef: MutableRefObject<RenderState>;
  clearAnnouncement: () => void;
  clearBreachAlert?: () => void;
  clearWaveIncomeBanner?: () => void;
}

export type GameUiContextProps = Omit<
  GameContextProps,
  | 'enemies'
  | 'projectiles'
  | 'effects'
  | 'mapGrid'
  | 'pathWaypoints'
  | 'isValidPlacement'
  | 'renderStateRef'
>;

export interface RenderStateContextProps {
  renderStateRef: MutableRefObject<RenderState>;
}

export interface WorldContextProps {
  upgrades?: GameState['upgrades'];
  metaUpgrades?: MetaUpgradeLevels;
  mapGrid: TileType[][];
  currentMapIndex: number;
  tileModifiers?: readonly TileModifierEntry[];
  placeTower: (x: number, z: number, type: TowerType) => void;
  isValidPlacement: (x: number, z: number) => boolean;
  selectedTower: TowerType | null;
  gameStatus: GameState['gameStatus'];
  setSelectedEntityId: (id: string | null) => void;
  renderStateRef: MutableRefObject<RenderState>;
}
