import { describe, expect, it } from 'vitest';

import { createEmptyMapLayout } from '../../../game/maps/customMap';
import {
  createHistory,
  floodFillTile,
  getSymmetryCoords,
  paintWithSymmetry,
  pushHistory,
  redoHistory,
  resizeMapLayout,
  undoHistory,
} from '../../../game/maps/editorTools';
import { TileType } from '../../../types';

describe('editorTools', () => {
  describe('resizeMapLayout', () => {
    it('expands with grass fill and shrinks while preserving top-left tiles without mutating input', () => {
      const base = createEmptyMapLayout(10, 6);
      base[0][0] = TileType.Spawn;
      base[5][9] = TileType.Base;

      const expanded = resizeMapLayout(base, 16, 10);
      expect(expanded).toHaveLength(10);
      expect(expanded[0]).toHaveLength(16);
      expect(expanded[0][0]).toBe(TileType.Spawn);
      expect(expanded[5][9]).toBe(TileType.Base);
      expect(expanded[9][15]).toBe(TileType.Grass);

      const shrunk = resizeMapLayout(expanded, 8, 4);
      expect(shrunk).toHaveLength(4);
      expect(shrunk[0]).toHaveLength(8);
      expect(shrunk[0][0]).toBe(TileType.Spawn);

      // Clamps out-of-range dimensions
      const clampedMin = resizeMapLayout(base, 2, 1);
      expect(clampedMin).toHaveLength(4);
      expect(clampedMin[0]).toHaveLength(6);

      // Original untouched
      expect(base).toHaveLength(6);
      expect(base[0]).toHaveLength(10);
    });
  });

  describe('paintWithSymmetry', () => {
    it('supports none, horizontal, vertical, and quad symmetry modes', () => {
      const layout = createEmptyMapLayout(6, 4);

      expect(getSymmetryCoords(0, 0, 6, 4, 'none')).toEqual([[0, 0]]);
      expect(getSymmetryCoords(0, 0, 6, 4, 'horizontal')).toEqual([
        [0, 0],
        [5, 0],
      ]);
      expect(getSymmetryCoords(0, 0, 6, 4, 'vertical')).toEqual([
        [0, 0],
        [0, 3],
      ]);
      expect(getSymmetryCoords(0, 0, 6, 4, 'quad')).toEqual([
        [0, 0],
        [5, 0],
        [0, 3],
        [5, 3],
      ]);

      const painted = paintWithSymmetry(layout, 1, 0, TileType.Path, 'quad');
      expect(painted[0][1]).toBe(TileType.Path);
      expect(painted[0][4]).toBe(TileType.Path);
      expect(painted[3][1]).toBe(TileType.Path);
      expect(painted[3][4]).toBe(TileType.Path);
      expect(layout[0][1]).toBe(TileType.Grass);

      // Out-of-bounds is a no-op
      const oob = paintWithSymmetry(layout, -1, 0, TileType.Path, 'quad');
      expect(oob).toEqual(layout);
    });
  });

  describe('floodFillTile', () => {
    it('fills only the connected region matching the start tile', () => {
      const layout = createEmptyMapLayout(6, 4);
      // Wall of Path tiles separating left and right halves
      for (let z = 0; z < 4; z += 1) {
        layout[z][2] = TileType.Path;
      }

      const filled = floodFillTile(layout, 0, 0, TileType.Spawn);
      expect(filled[0][0]).toBe(TileType.Spawn);
      expect(filled[3][1]).toBe(TileType.Spawn);
      expect(filled[0][2]).toBe(TileType.Path);
      expect(filled[0][3]).toBe(TileType.Grass);

      // Same-tile fill is a no-op
      const noop = floodFillTile(filled, 0, 0, TileType.Spawn);
      expect(noop).toEqual(filled);
    });
  });

  describe('history stack', () => {
    it('handles push, undo, redo, branch truncation, and maxEntries cap', () => {
      let h = createHistory(0, 3);
      h = pushHistory(h, 1);
      h = pushHistory(h, 2);
      h = pushHistory(h, 3);
      h = pushHistory(h, 4);

      expect(h.present).toBe(4);
      expect(h.past).toEqual([1, 2, 3]);

      h = undoHistory(h);
      expect(h.present).toBe(3);
      expect(h.future).toEqual([4]);

      h = redoHistory(h);
      expect(h.present).toBe(4);
      expect(h.future).toEqual([]);

      h = undoHistory(h);
      h = pushHistory(h, 99);
      expect(h.present).toBe(99);
      expect(h.future).toEqual([]);
      expect(redoHistory(h).present).toBe(99);
    });
  });
});
