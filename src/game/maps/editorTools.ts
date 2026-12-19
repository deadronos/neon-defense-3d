import type { TileType } from '../../types';

import {
  MAX_CUSTOM_MAP_HEIGHT,
  MAX_CUSTOM_MAP_WIDTH,
  MIN_CUSTOM_MAP_HEIGHT,
  MIN_CUSTOM_MAP_WIDTH,
  cloneMapLayout,
  createEmptyMapLayout,
} from './customMap';

export const SYMMETRY_MODES = ['none', 'horizontal', 'vertical', 'quad'] as const;
export type SymmetryMode = (typeof SYMMETRY_MODES)[number];

export const EDITOR_TOOL_MODES = ['brush', 'fill'] as const;
export type EditorToolMode = (typeof EDITOR_TOOL_MODES)[number];

export interface EditorDimensionPreset {
  readonly id: string;
  readonly label: string;
  readonly width: number;
  readonly height: number;
}

export const EDITOR_DIMENSION_PRESETS: readonly EditorDimensionPreset[] = [
  { id: '10x6', label: '10×6', width: 10, height: 6 },
  { id: '12x8', label: '12×8', width: 12, height: 8 },
  { id: '16x10', label: '16×10', width: 16, height: 10 },
];

export interface MapHistory<T> {
  readonly past: readonly T[];
  readonly present: T;
  readonly future: readonly T[];
  readonly maxEntries: number;
}

const DEFAULT_MAX_HISTORY = 50;

const clampDimension = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, Math.round(value)));

/**
 * Resizes a 2D map layout to `newWidth x newHeight`, preserving overlapping
 * top-left cells and filling newly added space with `TileType.Grass`.
 */
export const resizeMapLayout = (
  layout: readonly (readonly number[])[],
  newWidth: number,
  newHeight: number,
): number[][] => {
  const targetWidth = clampDimension(newWidth, MIN_CUSTOM_MAP_WIDTH, MAX_CUSTOM_MAP_WIDTH);
  const targetHeight = clampDimension(newHeight, MIN_CUSTOM_MAP_HEIGHT, MAX_CUSTOM_MAP_HEIGHT);
  const resized = createEmptyMapLayout(targetWidth, targetHeight);

  const copyHeight = Math.min(layout.length, targetHeight);
  for (let z = 0; z < copyHeight; z += 1) {
    const srcRow = layout[z];
    const copyWidth = Math.min(srcRow.length, targetWidth);
    for (let x = 0; x < copyWidth; x += 1) {
      resized[z][x] = srcRow[x];
    }
  }

  return resized;
};

/**
 * Computes unique in-bounds coordinates mirrored according to `mode`.
 */
export const getSymmetryCoords = (
  x: number,
  z: number,
  width: number,
  height: number,
  mode: SymmetryMode,
): Array<[number, number]> => {
  if (x < 0 || x >= width || z < 0 || z >= height) return [];

  const mirrorX = width - 1 - x;
  const mirrorZ = height - 1 - z;
  const candidates: Array<[number, number]> = [[x, z]];

  if (mode === 'horizontal' || mode === 'quad') {
    candidates.push([mirrorX, z]);
  }
  if (mode === 'vertical' || mode === 'quad') {
    candidates.push([x, mirrorZ]);
  }
  if (mode === 'quad') {
    candidates.push([mirrorX, mirrorZ]);
  }

  const seen = new Set<string>();
  const unique: Array<[number, number]> = [];
  for (const [cx, cz] of candidates) {
    const key = `${cx},${cz}`;
    if (!seen.has(key)) {
      seen.add(key);
      unique.push([cx, cz]);
    }
  }
  return unique;
};

/**
 * Paints `tile` at `(x, z)` and all symmetric counterparts defined by `mode`.
 */
export const paintWithSymmetry = (
  layout: readonly (readonly number[])[],
  x: number,
  z: number,
  tile: TileType,
  mode: SymmetryMode = 'none',
): number[][] => {
  const height = layout.length;
  const width = layout[0]?.length ?? 0;
  const next = cloneMapLayout(layout);
  const coords = getSymmetryCoords(x, z, width, height, mode);

  for (const [cx, cz] of coords) {
    next[cz][cx] = tile;
  }
  return next;
};

/**
 * Performs an iterative 4-connected flood fill starting from `(startX, startZ)`.
 */
export const floodFillTile = (
  layout: readonly (readonly number[])[],
  startX: number,
  startZ: number,
  tile: TileType,
): number[][] => {
  const height = layout.length;
  const width = layout[0]?.length ?? 0;
  if (startZ < 0 || startZ >= height || startX < 0 || startX >= width) {
    return cloneMapLayout(layout);
  }

  const target = layout[startZ][startX];
  if (target === tile) {
    return cloneMapLayout(layout);
  }

  const next = cloneMapLayout(layout);
  const queue: Array<[number, number]> = [[startX, startZ]];
  next[startZ][startX] = tile;
  let head = 0;

  while (head < queue.length) {
    const [cx, cz] = queue[head];
    head += 1;

    const neighbors: ReadonlyArray<readonly [number, number]> = [
      [cx + 1, cz],
      [cx - 1, cz],
      [cx, cz + 1],
      [cx, cz - 1],
    ];
    for (const [nx, nz] of neighbors) {
      if (nz >= 0 && nz < height && nx >= 0 && nx < width && next[nz][nx] === target) {
        next[nz][nx] = tile;
        queue.push([nx, nz]);
      }
    }
  }

  return next;
};

export const createHistory = <T>(
  initial: T,
  maxEntries: number = DEFAULT_MAX_HISTORY,
): MapHistory<T> => ({
  past: [],
  present: initial,
  future: [],
  maxEntries: Math.max(1, maxEntries),
});

export const pushHistory = <T>(history: MapHistory<T>, next: T): MapHistory<T> => {
  const nextPast =
    history.past.length >= history.maxEntries
      ? [...history.past.slice(history.past.length - history.maxEntries + 1), history.present]
      : [...history.past, history.present];
  return {
    past: nextPast,
    present: next,
    future: [],
    maxEntries: history.maxEntries,
  };
};

export const undoHistory = <T>(history: MapHistory<T>): MapHistory<T> => {
  if (history.past.length === 0) return history;
  const previous = history.past[history.past.length - 1];
  return {
    past: history.past.slice(0, -1),
    present: previous,
    future: [history.present, ...history.future],
    maxEntries: history.maxEntries,
  };
};

export const redoHistory = <T>(history: MapHistory<T>): MapHistory<T> => {
  if (history.future.length === 0) return history;
  const [next, ...remainingFuture] = history.future;
  return {
    past: [...history.past, history.present],
    present: next,
    future: remainingFuture,
    maxEntries: history.maxEntries,
  };
};

export const countTileType = (layout: readonly (readonly number[])[], tile: TileType): number => {
  let count = 0;
  for (let z = 0; z < layout.length; z += 1) {
    const row = layout[z];
    for (let x = 0; x < row.length; x += 1) {
      if (row[x] === tile) count += 1;
    }
  }
  return count;
};
