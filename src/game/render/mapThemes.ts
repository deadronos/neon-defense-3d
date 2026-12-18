export const MAP_PATTERN_IDS = ['circuit', 'hex', 'diagonal', 'ripple'] as const;
export type MapPatternId = (typeof MAP_PATTERN_IDS)[number];

export interface MapTerrainPalette {
  readonly grass: string;
  readonly path: string;
  readonly spawn: string;
  readonly base: string;
  readonly grid: string;
}

export interface MapVisualTheme {
  readonly id: string;
  readonly label: string;
  readonly pattern: MapPatternId;
  /** Numeric pattern index fed to the shared terrain shaders as `uPattern`. */
  readonly patternIndex: number;
  readonly palette: MapTerrainPalette;
}

const defineTheme = (
  id: string,
  label: string,
  pattern: MapPatternId,
  palette: MapTerrainPalette,
): MapVisualTheme => ({
  id,
  label,
  pattern,
  patternIndex: MAP_PATTERN_IDS.indexOf(pattern),
  palette,
});

/**
 * Distinct neon terrain palettes and layout patterns. Classic maps rotate
 * through these by map index while custom/procedural maps pick one from a
 * deterministic hash of their grid content.
 */
export const MAP_THEMES: readonly MapVisualTheme[] = [
  defineTheme('synthwave-sunset', 'Synthwave Sunset', 'circuit', {
    grass: '#140b24',
    path: '#0d3b66',
    spawn: '#5b1735',
    base: '#3a1a6e',
    grid: '#39e6ff',
  }),
  defineTheme('ion-reef', 'Ion Reef', 'hex', {
    grass: '#041c1c',
    path: '#0b5563',
    spawn: '#7a2050',
    base: '#1e3a8a',
    grid: '#5ffbf1',
  }),
  defineTheme('crimson-grid', 'Crimson Grid', 'diagonal', {
    grass: '#1b0a14',
    path: '#5a1d3a',
    spawn: '#6b1020',
    base: '#4a1d6b',
    grid: '#ff5fa2',
  }),
  defineTheme('verdant-circuit', 'Verdant Circuit', 'ripple', {
    grass: '#071a12',
    path: '#0f4d3a',
    spawn: '#4a1f12',
    base: '#1d3f7a',
    grid: '#7dffb2',
  }),
];

const FNV_OFFSET_BASIS = 0x811c9dc5;
const FNV_PRIME = 0x01000193;
const ROW_SALT = 0x9e37;

/** Deterministic 32-bit FNV-1a hash of grid dimensions and tile content. */
export const hashMapGrid = (mapGrid: readonly (readonly number[])[]): number => {
  let hash = FNV_OFFSET_BASIS;
  hash = Math.imul(hash ^ mapGrid.length, FNV_PRIME);
  for (const row of mapGrid) {
    hash = Math.imul(hash ^ (row.length + ROW_SALT), FNV_PRIME);
    for (const cell of row) {
      hash ^= (cell + 1) & 0xffff;
      hash = Math.imul(hash, FNV_PRIME);
    }
  }
  return hash >>> 0;
};

/**
 * Resolves the terrain theme for the active map. Classic maps (non-negative
 * map indexes) rotate through the theme list; custom/procedural maps
 * (index -1 or otherwise invalid) hash their grid content so the same layout
 * always renders with the same theme.
 */
export const resolveMapVisualTheme = (
  currentMapIndex: number,
  mapGrid: readonly (readonly number[])[],
): MapVisualTheme => {
  if (Number.isFinite(currentMapIndex) && currentMapIndex >= 0) {
    const classicIndex = Math.floor(currentMapIndex) % MAP_THEMES.length;
    return MAP_THEMES[classicIndex];
  }
  return MAP_THEMES[hashMapGrid(mapGrid) % MAP_THEMES.length];
};
