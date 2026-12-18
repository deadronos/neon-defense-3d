import { TileType } from '../../types';
import { buildWalkableRoutes } from '../maps/pathfinding';

import type { SaveV1 } from './types';
import { isRecord } from './utils';

const MIN_MAP_DIM = 4;
const MAX_MAP_DIM = 32;

type MapMetadata = Pick<
  SaveV1['ui'],
  'gameMode' | 'roguePhase' | 'customMapSeed' | 'customMapLayout'
>;

const isMapLayout = (layout: unknown): layout is number[][] => {
  if (!Array.isArray(layout) || layout.length < MIN_MAP_DIM || layout.length > MAX_MAP_DIM) {
    return false;
  }
  const width = Array.isArray(layout[0]) ? layout[0].length : 0;
  if (width < MIN_MAP_DIM || width > MAX_MAP_DIM) return false;
  const tiles = new Set<unknown>(Object.values(TileType));
  if (
    !Array.from(layout).every(
      (row: unknown) =>
        Array.isArray(row) &&
        row.length === width &&
        Array.from(row).every((tile) => tiles.has(tile)),
    )
  )
    return false;
  const map = layout as number[][];
  const cells = map.flat();
  const spawnCount = cells.filter((tile) => tile === TileType.Spawn).length;
  return (
    spawnCount >= 1 &&
    spawnCount <= 4 &&
    cells.filter((tile) => tile === TileType.Base).length === 1 &&
    buildWalkableRoutes(map).length === spawnCount
  );
};

export const isValidSectorModifier = (value: unknown): boolean => {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    typeof value.description === 'string' &&
    typeof value.enemySpeedMultiplier === 'number' &&
    Number.isFinite(value.enemySpeedMultiplier) &&
    value.enemySpeedMultiplier > 0 &&
    typeof value.bountyMultiplier === 'number' &&
    Number.isFinite(value.bountyMultiplier) &&
    value.bountyMultiplier > 0 &&
    typeof value.enemyHpMultiplier === 'number' &&
    Number.isFinite(value.enemyHpMultiplier) &&
    value.enemyHpMultiplier > 0
  );
};

export const hasValidMapMetadata = (
  ui: Record<string, unknown>,
): ui is Record<string, unknown> & MapMetadata => {
  const { gameMode, roguePhase, customMapSeed, customMapLayout } = ui;
  return (
    (gameMode === undefined || gameMode === 'CLASSIC' || gameMode === 'ROGUELITE') &&
    (roguePhase === undefined ||
      (typeof roguePhase === 'number' && Number.isSafeInteger(roguePhase) && roguePhase >= 1)) &&
    (customMapSeed == null || typeof customMapSeed === 'string') &&
    (customMapLayout == null || isMapLayout(customMapLayout))
  );
};

// eslint-disable-next-line complexity
const validateUi = (ui: Record<string, unknown>, errors: string[]) => {
  const currentMapIndex = ui.currentMapIndex;
  if (
    typeof currentMapIndex !== 'number' ||
    !Number.isInteger(currentMapIndex) ||
    (currentMapIndex < 0 &&
      !(currentMapIndex === -1 && (ui.gameMode === 'ROGUELITE' || ui.customMapLayout != null)))
  ) {
    errors.push('ui.currentMapIndex must be a nonnegative integer or -1 for Roguelite.');
  }

  if (!hasValidMapMetadata(ui)) errors.push('Invalid procedural map metadata.');

  if (ui.runSeed !== undefined && ui.runSeed !== null && typeof ui.runSeed !== 'string') {
    errors.push('ui.runSeed must be a string.');
  }

  if (
    ui.activeChallengeId !== undefined &&
    ui.activeChallengeId !== null &&
    typeof ui.activeChallengeId !== 'string'
  ) {
    errors.push('ui.activeChallengeId must be a string or null.');
  }

  if (
    ui.activeSectorModifiers !== undefined &&
    (!Array.isArray(ui.activeSectorModifiers) ||
      !ui.activeSectorModifiers.every(isValidSectorModifier))
  ) {
    errors.push('ui.activeSectorModifiers must be an array of valid SectorModifier objects.');
  }

  const money = ui.money;
  if (typeof money !== 'number' || !Number.isInteger(money) || money < 0) {
    errors.push('ui.money must be >= 0.');
  }

  const lives = ui.lives;
  if (typeof lives !== 'number' || !Number.isInteger(lives) || lives < 0) {
    errors.push('ui.lives must be >= 0.');
  }

  const totalEarned = ui.totalEarned;
  if (typeof totalEarned !== 'number' || !Number.isInteger(totalEarned) || totalEarned < 0) {
    errors.push('ui.totalEarned must be >= 0.');
  }

  const totalSpent = ui.totalSpent;
  if (typeof totalSpent !== 'number' || !Number.isInteger(totalSpent) || totalSpent < 0) {
    errors.push('ui.totalSpent must be >= 0.');
  }

  const researchPoints = ui.researchPoints;
  if (
    typeof researchPoints !== 'number' ||
    !Number.isInteger(researchPoints) ||
    researchPoints < 0
  ) {
    errors.push('ui.researchPoints must be >= 0.');
  }

  if (!isRecord(ui.upgrades)) errors.push('ui.upgrades must be an object.');
};

const validateCheckpoint = (checkpoint: Record<string, unknown>, errors: string[]) => {
  const waveToStart = checkpoint.waveToStart;
  if (typeof waveToStart !== 'number' || !Number.isInteger(waveToStart) || waveToStart < 1) {
    errors.push('checkpoint.waveToStart must be an integer >= 1.');
  }

  if (!Array.isArray(checkpoint.towers)) errors.push('checkpoint.towers must be an array.');
};

export const validateSave = (save: unknown): { ok: boolean; errors: string[] } => {
  const errors: string[] = [];

  if (!isRecord(save)) return { ok: false, errors: ['Save must be an object.'] };

  if (save.schemaVersion !== 1) errors.push('Unsupported schemaVersion.');
  if (typeof save.timestamp !== 'string') errors.push('Missing timestamp.');

  const ui = save.ui;
  if (!isRecord(ui)) errors.push('Missing ui section.');
  else validateUi(ui, errors);

  const checkpoint = save.checkpoint;
  if (!isRecord(checkpoint)) errors.push('Missing checkpoint section.');
  else validateCheckpoint(checkpoint, errors);

  return { ok: errors.length === 0, errors };
};
