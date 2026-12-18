// @vitest-environment node

import { describe, expect, it } from 'vitest';

import { MAP_LAYOUTS } from '../../../game/maps/mapLayouts';
import {
  MAP_PATTERN_IDS,
  MAP_THEMES,
  hashMapGrid,
  resolveMapVisualTheme,
} from '../../../game/render/mapThemes';

const CUSTOM_GRID_A = [
  [0, 0, 0, 0, 0, 0],
  [2, 1, 1, 1, 1, 0],
  [0, 0, 0, 0, 1, 0],
  [0, 3, 1, 1, 1, 0],
  [0, 0, 0, 0, 0, 0],
];

const CUSTOM_GRID_B = [
  [0, 0, 0, 0, 0, 0],
  [0, 1, 1, 1, 1, 2],
  [0, 1, 0, 0, 0, 0],
  [0, 1, 1, 1, 3, 0],
  [0, 0, 0, 0, 0, 0],
];

describe('map visual themes', () => {
  it('defines at least three distinct neon palettes and patterns', () => {
    expect(MAP_THEMES.length).toBeGreaterThanOrEqual(3);
    expect(new Set(MAP_THEMES.map((theme) => theme.id)).size).toBe(MAP_THEMES.length);
    expect(new Set(MAP_THEMES.map((theme) => theme.pattern)).size).toBe(MAP_THEMES.length);
    expect(new Set(MAP_THEMES.map((theme) => theme.palette.grass)).size).toBe(MAP_THEMES.length);
    expect(new Set(MAP_THEMES.map((theme) => theme.palette.path)).size).toBe(MAP_THEMES.length);
    expect(new Set(MAP_THEMES.map((theme) => theme.palette.grid)).size).toBe(MAP_THEMES.length);

    for (const theme of MAP_THEMES) {
      expect(MAP_PATTERN_IDS).toContain(theme.pattern);
      expect(theme.patternIndex).toBe(MAP_PATTERN_IDS.indexOf(theme.pattern));
      for (const value of Object.values(theme.palette)) {
        expect(value).toMatch(/^#[0-9a-f]{6}$/i);
      }
    }
  });

  it('rotates distinct themes across classic maps by index', () => {
    const themes = MAP_LAYOUTS.map((layout, index) =>
      resolveMapVisualTheme(index, layout as readonly (readonly number[])[]),
    );
    expect(new Set(themes.map((theme) => theme.id)).size).toBe(MAP_LAYOUTS.length);
    expect(new Set(themes.map((theme) => theme.pattern)).size).toBe(MAP_LAYOUTS.length);
    expect(resolveMapVisualTheme(0, [])).toBe(MAP_THEMES[0]);
    expect(resolveMapVisualTheme(MAP_THEMES.length, [])).toBe(MAP_THEMES[0]);
  });

  it('derives a deterministic theme from custom/procedural grid content', () => {
    const themeA = resolveMapVisualTheme(-1, CUSTOM_GRID_A);
    const themeAResolved = resolveMapVisualTheme(-1, CUSTOM_GRID_A);
    const themeB = resolveMapVisualTheme(-1, CUSTOM_GRID_B);

    expect(themeA).toEqual(themeAResolved);
    expect(themeA).toBe(themeAResolved);
    expect(hashMapGrid(CUSTOM_GRID_A)).not.toBe(hashMapGrid(CUSTOM_GRID_B));
    expect(themeA.id).toBe(MAP_THEMES[hashMapGrid(CUSTOM_GRID_A) % MAP_THEMES.length].id);
    expect(themeB.id).toBe(MAP_THEMES[hashMapGrid(CUSTOM_GRID_B) % MAP_THEMES.length].id);
    expect(themeA.id).not.toBe(themeB.id);
  });

  it('treats non-finite map indexes as custom grids', () => {
    const fromNegative = resolveMapVisualTheme(-1, CUSTOM_GRID_A);
    expect(resolveMapVisualTheme(Number.NaN, CUSTOM_GRID_A)).toBe(fromNegative);
    expect(resolveMapVisualTheme(Number.POSITIVE_INFINITY, CUSTOM_GRID_A)).toBe(fromNegative);
  });
});
