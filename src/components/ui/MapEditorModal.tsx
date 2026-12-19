import React, { useEffect, useMemo, useRef, useState } from 'react';

import {
  cloneMapLayout,
  cloneTileModifiers,
  createEmptyMapLayout,
  deleteCustomMap,
  exportCustomMapJson,
  loadSavedCustomMaps,
  parseCustomMapJson,
  saveCustomMap,
  validateMapLayout,
} from '../../game/maps/customMap';
import type { CustomMapDefinition } from '../../game/maps/customMap';
import {
  EDITOR_DIMENSION_PRESETS,
  EDITOR_TOOL_MODES,
  SYMMETRY_MODES,
  createHistory,
  floodFillTile,
  paintWithSymmetry,
  pushHistory,
  redoHistory,
  resizeMapLayout,
  undoHistory,
} from '../../game/maps/editorTools';
import type { EditorToolMode, MapHistory, SymmetryMode } from '../../game/maps/editorTools';
import { INITIAL_MAP_LAYOUT } from '../../game/maps/mapLayouts';
import { decodeMapShareCode, encodeMapShareCode } from '../../game/maps/shareCode';
import { MAP_THEMES } from '../../game/render/mapThemes';
import { TileType } from '../../types';
import type { TileModifier } from '../../types';

import { ModalFrame } from './ModalFrame';

export interface MapEditorModalProps {
  onClose: () => void;
  onPlayMap: (layout: number[][]) => void;
  restoreFocusTo?: Element | null;
}

interface PaletteOption {
  type: TileType;
  label: string;
  shortLabel: string;
  cellClass: string;
  swatchClass: string;
}

const PALETTE_OPTIONS: readonly PaletteOption[] = [
  {
    type: TileType.Grass,
    label: 'Buildable',
    shortLabel: '',
    cellClass: 'bg-[#0b1020] border-cyan-900/50 hover:border-cyan-400 text-cyan-700',
    swatchClass: 'bg-[#0b1020] border-cyan-500/50',
  },
  {
    type: TileType.Path,
    label: 'Path',
    shortLabel: '•',
    cellClass: 'bg-[#0b3a5a] border-cyan-400/70 hover:border-cyan-200 text-cyan-200',
    swatchClass: 'bg-[#0b3a5a] border-cyan-400',
  },
  {
    type: TileType.Spawn,
    label: 'Spawn',
    shortLabel: 'S',
    cellClass: 'bg-[#5a1b1b] border-rose-400 hover:border-rose-200 text-rose-100 font-black',
    swatchClass: 'bg-[#5a1b1b] border-rose-400',
  },
  {
    type: TileType.Base,
    label: 'Base',
    shortLabel: 'B',
    cellClass: 'bg-[#3b1b5a] border-purple-400 hover:border-purple-200 text-purple-100 font-black',
    swatchClass: 'bg-[#3b1b5a] border-purple-400',
  },
];

const PALETTE_BY_TYPE = new Map<TileType, PaletteOption>(
  PALETTE_OPTIONS.map((option) => [option.type, option]),
);

const DEFAULT_MAP_NAME = 'Custom Sector';
const DEFAULT_THEME_ID = MAP_THEMES[0].id;

const SYMMETRY_LABELS: Readonly<Record<SymmetryMode, string>> = {
  none: 'None',
  horizontal: 'Horiz',
  vertical: 'Vert',
  quad: 'Quad',
};

const TOOL_LABELS: Readonly<Record<EditorToolMode, string>> = {
  brush: 'Brush',
  fill: 'Fill',
};

const layoutsEqual = (
  a: readonly (readonly number[])[],
  b: readonly (readonly number[])[],
): boolean => {
  if (a.length !== b.length) return false;
  for (let z = 0; z < a.length; z += 1) {
    if (a[z].length !== b[z].length) return false;
    for (let x = 0; x < a[z].length; x += 1) {
      if (a[z][x] !== b[z][x]) return false;
    }
  }
  return true;
};

const filterModifiersInBounds = (
  modifiers: readonly TileModifier[],
  width: number,
  height: number,
): TileModifier[] =>
  modifiers.filter((mod) => mod.x >= 0 && mod.x < width && mod.z >= 0 && mod.z < height);

interface ToolbarProps {
  selectedBrush: TileType;
  toolMode: EditorToolMode;
  symmetryMode: SymmetryMode;
  width: number;
  height: number;
  themeId: string;
  canUndo: boolean;
  canRedo: boolean;
  onSelectBrush: (tile: TileType) => void;
  onSelectTool: (mode: EditorToolMode) => void;
  onSelectSymmetry: (mode: SymmetryMode) => void;
  onResize: (width: number, height: number) => void;
  onSelectTheme: (themeId: string) => void;
  onUndo: () => void;
  onRedo: () => void;
  onLoadTemplate: () => void;
  onClearGrid: () => void;
}

const EditorToolbar: React.FC<ToolbarProps> = ({
  selectedBrush,
  toolMode,
  symmetryMode,
  width,
  height,
  themeId,
  canUndo,
  canRedo,
  onSelectBrush,
  onSelectTool,
  onSelectSymmetry,
  onResize,
  onSelectTheme,
  onUndo,
  onRedo,
  onLoadTemplate,
  onClearGrid,
}) => (
  <div className="bg-black/40 border border-cyan-900/50 p-3 rounded space-y-2.5">
    {/* Row 1: Tile Brushes + Grid Actions */}
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Tile brushes">
        {PALETTE_OPTIONS.map((option) => {
          const active = selectedBrush === option.type;
          return (
            <button
              key={option.type}
              type="button"
              aria-pressed={active}
              onClick={() => onSelectBrush(option.type)}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-bold uppercase tracking-wider border transition-all ${
                active
                  ? 'border-cyan-300 bg-cyan-950/70 text-white shadow-[0_0_12px_rgba(34,211,238,0.3)]'
                  : 'border-zinc-700 bg-zinc-900/60 text-gray-300 hover:border-cyan-600'
              }`}
            >
              <span className={`w-3 h-3 rounded-sm border ${option.swatchClass}`} />
              {option.label}
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          aria-label="Undo"
          disabled={!canUndo}
          onClick={onUndo}
          className="px-2 py-1 rounded border border-zinc-700 text-gray-200 hover:border-cyan-400 disabled:opacity-40 text-xs font-mono"
        >
          Undo
        </button>
        <button
          type="button"
          aria-label="Redo"
          disabled={!canRedo}
          onClick={onRedo}
          className="px-2 py-1 rounded border border-zinc-700 text-gray-200 hover:border-cyan-400 disabled:opacity-40 text-xs font-mono"
        >
          Redo
        </button>
        <button
          type="button"
          onClick={onLoadTemplate}
          className="px-2.5 py-1 rounded border border-cyan-800/60 text-cyan-300 hover:border-cyan-400 text-xs font-mono"
        >
          Template
        </button>
        <button
          type="button"
          onClick={onClearGrid}
          className="px-2.5 py-1 rounded border border-rose-800/60 text-rose-300 hover:border-rose-400 text-xs font-mono"
        >
          Clear
        </button>
      </div>
    </div>

    {/* Row 2: Tool mode, Symmetry, Dimensions, Theme */}
    <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-cyan-900/40 text-xs">
      <div className="flex items-center gap-1" role="group" aria-label="Drawing tools">
        <span className="text-gray-400 text-[11px] uppercase mr-1">Tool</span>
        {EDITOR_TOOL_MODES.map((mode) => (
          <button
            key={mode}
            type="button"
            aria-pressed={toolMode === mode}
            onClick={() => onSelectTool(mode)}
            className={`px-2 py-1 rounded border text-[11px] font-mono ${
              toolMode === mode
                ? 'border-cyan-300 bg-cyan-950/70 text-white'
                : 'border-zinc-700 bg-zinc-900/50 text-gray-300 hover:border-cyan-600'
            }`}
          >
            {TOOL_LABELS[mode]}
          </button>
        ))}
      </div>

      <div className="flex items-center gap-1" role="group" aria-label="Symmetry mode">
        <span className="text-gray-400 text-[11px] uppercase mr-1">Sym</span>
        {SYMMETRY_MODES.map((mode) => (
          <button
            key={mode}
            type="button"
            aria-pressed={symmetryMode === mode}
            onClick={() => onSelectSymmetry(mode)}
            className={`px-2 py-1 rounded border text-[11px] font-mono ${
              symmetryMode === mode
                ? 'border-purple-300 bg-purple-950/70 text-white'
                : 'border-zinc-700 bg-zinc-900/50 text-gray-300 hover:border-purple-500'
            }`}
          >
            {SYMMETRY_LABELS[mode]}
          </button>
        ))}
      </div>

      <div className="flex items-center gap-1" role="group" aria-label="Map dimensions">
        <span className="text-gray-400 text-[11px] uppercase mr-1">Size</span>
        {EDITOR_DIMENSION_PRESETS.map((preset) => {
          const active = width === preset.width && height === preset.height;
          return (
            <button
              key={preset.id}
              type="button"
              aria-pressed={active}
              onClick={() => onResize(preset.width, preset.height)}
              className={`px-2 py-1 rounded border text-[11px] font-mono ${
                active
                  ? 'border-emerald-300 bg-emerald-950/60 text-white'
                  : 'border-zinc-700 bg-zinc-900/50 text-gray-300 hover:border-emerald-500'
              }`}
            >
              {preset.label}
            </button>
          );
        })}
      </div>

      <label className="flex items-center gap-1.5 ml-auto">
        <span className="text-gray-400 text-[11px] uppercase">Theme</span>
        <select
          aria-label="Map theme"
          value={themeId}
          onChange={(e) => onSelectTheme(e.target.value)}
          className="bg-zinc-950 border border-cyan-800/70 rounded px-2 py-1 text-[11px] text-cyan-100 focus:border-cyan-400 outline-none"
        >
          {MAP_THEMES.map((theme) => (
            <option key={theme.id} value={theme.id}>
              {theme.label}
            </option>
          ))}
        </select>
      </label>
    </div>
  </div>
);

interface ShareCodePanelProps {
  shareCodeText: string;
  shareCodeError: string | null;
  onChangeText: (value: string) => void;
  onCopyCode: () => void;
  onImportCode: () => void;
}

const ShareCodePanel: React.FC<ShareCodePanelProps> = ({
  shareCodeText,
  shareCodeError,
  onChangeText,
  onCopyCode,
  onImportCode,
}) => (
  <div className="bg-black/40 border border-cyan-900/50 rounded p-4 space-y-2.5">
    <div className="flex items-center justify-between">
      <h3 className="text-xs font-bold uppercase tracking-widest text-cyan-300">Share Code</h3>
      <button
        type="button"
        onClick={onCopyCode}
        className="px-2 py-1 rounded border border-cyan-800 text-cyan-300 hover:border-cyan-400 text-[11px] font-mono"
      >
        Copy Code
      </button>
    </div>
    <input
      type="text"
      aria-label="Map share code"
      value={shareCodeText}
      onChange={(e) => onChangeText(e.target.value)}
      placeholder="ND3D2:..."
      className="w-full bg-zinc-950 border border-zinc-800 rounded px-2.5 py-1.5 text-[11px] font-mono text-cyan-100 focus:border-cyan-400 outline-none"
    />
    {shareCodeError ? <p className="text-xs text-rose-300">{shareCodeError}</p> : null}
    <button
      type="button"
      onClick={onImportCode}
      disabled={!shareCodeText.trim()}
      className="w-full py-1.5 rounded bg-cyan-500/15 border border-cyan-400/50 hover:bg-cyan-500/25 disabled:opacity-40 text-cyan-100 text-xs font-bold uppercase"
    >
      Import Code
    </button>
  </div>
);

export const MapEditorModal: React.FC<MapEditorModalProps> = ({
  onClose,
  onPlayMap,
  restoreFocusTo,
}) => {
  const [history, setHistory] = useState<MapHistory<number[][]>>(() =>
    createHistory(cloneMapLayout(INITIAL_MAP_LAYOUT)),
  );
  const grid = history.present;
  const height = grid.length;
  const width = grid[0]?.length ?? 0;

  const [selectedBrush, setSelectedBrush] = useState<TileType>(TileType.Path);
  const [toolMode, setToolMode] = useState<EditorToolMode>('brush');
  const [symmetryMode, setSymmetryMode] = useState<SymmetryMode>('none');
  const [themeId, setThemeId] = useState<string>(DEFAULT_THEME_ID);
  const [modifiers, setModifiers] = useState<TileModifier[]>([]);

  const [mapName, setMapName] = useState<string>(DEFAULT_MAP_NAME);
  const [editingMapId, setEditingMapId] = useState<string | undefined>(undefined);
  const [savedMaps, setSavedMaps] = useState<CustomMapDefinition[]>(() => loadSavedCustomMaps());
  const [isPainting, setIsPainting] = useState(false);

  const [statusMessage, setStatusMessage] = useState<{
    tone: 'ok' | 'error';
    text: string;
  } | null>(null);
  const [importText, setImportText] = useState('');
  const [importErrors, setImportErrors] = useState<string[]>([]);
  const [shareCodeText, setShareCodeText] = useState('');
  const [shareCodeError, setShareCodeError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const validation = useMemo(
    () => validateMapLayout(grid, { allowDynamicDimensions: true, modifiers }),
    [grid, modifiers],
  );

  const gridCells = useMemo(
    () =>
      Array.from({ length: height * width }, (_, index) => {
        const x = index % width;
        const z = Math.floor(index / width);
        return { x, z, key: `${x}-${z}` };
      }),
    [width, height],
  );

  useEffect(() => {
    if (!isPainting) return;
    const stopPainting = () => setIsPainting(false);
    window.addEventListener('mouseup', stopPainting);
    return () => window.removeEventListener('mouseup', stopPainting);
  }, [isPainting]);

  const commitLayout = (next: number[][]) => {
    setHistory((prev) => (layoutsEqual(prev.present, next) ? prev : pushHistory(prev, next)));
    setStatusMessage(null);
  };

  const applyToolAtCell = (x: number, z: number, isDrag: boolean) => {
    if (toolMode === 'fill' && isDrag) return;
    const next =
      toolMode === 'fill'
        ? floodFillTile(grid, x, z, selectedBrush)
        : paintWithSymmetry(grid, x, z, selectedBrush, symmetryMode);
    commitLayout(next);
  };

  const handleResize = (newWidth: number, newHeight: number) => {
    if (newWidth === width && newHeight === height) return;
    const resized = resizeMapLayout(grid, newWidth, newHeight);
    commitLayout(resized);
    setModifiers((prev) => filterModifiersInBounds(prev, newWidth, newHeight));
  };

  const handleClearGrid = () => {
    commitLayout(createEmptyMapLayout(width, height));
    setModifiers([]);
    setEditingMapId(undefined);
  };

  const handleLoadTemplate = () => {
    commitLayout(cloneMapLayout(INITIAL_MAP_LAYOUT));
    setModifiers([]);
    setEditingMapId(undefined);
  };

  const handleSaveMap = () => {
    const result = saveCustomMap({
      id: editingMapId,
      name: mapName,
      layout: grid,
      themeId,
      modifiers,
    });
    setSavedMaps(result.maps);
    if (!result.ok || !result.saved) {
      setStatusMessage({
        tone: 'error',
        text: result.errors?.[0] ?? 'Unable to save map.',
      });
      return;
    }
    setEditingMapId(result.saved.id);
    setMapName(result.saved.name);
    setStatusMessage({
      tone: 'ok',
      text: `Saved "${result.saved.name}" to local storage.`,
    });
  };

  const handleLoadSavedMap = (entry: CustomMapDefinition) => {
    setHistory(createHistory(cloneMapLayout(entry.layout)));
    setMapName(entry.name);
    setThemeId(entry.themeId ?? DEFAULT_THEME_ID);
    setModifiers(cloneTileModifiers(entry.modifiers));
    setEditingMapId(entry.id);
    setImportErrors([]);
    setShareCodeError(null);
    setStatusMessage({ tone: 'ok', text: `Loaded "${entry.name}".` });
  };

  const handleDeleteSavedMap = (id: string) => {
    const next = deleteCustomMap(id);
    setSavedMaps(next);
    if (editingMapId === id) setEditingMapId(undefined);
  };

  const handleCopyJson = async () => {
    const json = exportCustomMapJson(mapName, grid, { themeId, modifiers });
    setImportText(json);
    setImportErrors([]);
    try {
      await navigator.clipboard.writeText(json);
      setStatusMessage({ tone: 'ok', text: 'Copied map JSON to clipboard.' });
    } catch {
      setStatusMessage({
        tone: 'ok',
        text: 'Generated map JSON in the box below (clipboard unavailable).',
      });
    }
  };

  const handleDownloadJson = () => {
    const json = exportCustomMapJson(mapName, grid, { themeId, modifiers });
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const safeName = (mapName.trim() || 'custom-map').toLowerCase().replace(/[^a-z0-9-_]+/g, '-');
    link.href = url;
    link.download = `${safeName}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const applyImportedJson = (raw: string) => {
    const parsed = parseCustomMapJson(raw, { allowDynamicDimensions: true });
    if (!parsed.ok) {
      setImportErrors(parsed.errors);
      return;
    }
    setHistory(createHistory(parsed.map.layout));
    setMapName(parsed.map.name);
    setThemeId(parsed.map.themeId ?? DEFAULT_THEME_ID);
    setModifiers(cloneTileModifiers(parsed.map.modifiers));
    setEditingMapId(undefined);
    setImportErrors([]);
    const suffix =
      parsed.map.migratedFromVersion !== undefined
        ? ` (migrated from v${parsed.map.migratedFromVersion})`
        : '';
    setStatusMessage({ tone: 'ok', text: `Imported "${parsed.map.name}"${suffix}.` });
  };

  const handleImportFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const content = await file.text();
      setImportText(content);
      applyImportedJson(content);
    } catch {
      setImportErrors(['Failed to read selected JSON file.']);
    }
  };

  const handleCopyShareCode = async () => {
    const code = encodeMapShareCode({
      name: mapName,
      width,
      height,
      layout: grid,
      themeId,
      modifiers,
    });
    setShareCodeText(code);
    setShareCodeError(null);
    try {
      await navigator.clipboard.writeText(code);
      setStatusMessage({ tone: 'ok', text: 'Copied share code to clipboard.' });
    } catch {
      setStatusMessage({ tone: 'ok', text: 'Generated share code (clipboard unavailable).' });
    }
  };

  const handleImportShareCode = () => {
    const decoded = decodeMapShareCode(shareCodeText);
    if (!decoded.ok) {
      setShareCodeError(decoded.error);
      return;
    }
    setHistory(createHistory(decoded.map.layout));
    setMapName(decoded.map.name);
    setThemeId(decoded.map.themeId ?? DEFAULT_THEME_ID);
    setModifiers(cloneTileModifiers(decoded.map.modifiers));
    setEditingMapId(undefined);
    setShareCodeError(null);
    setStatusMessage({ tone: 'ok', text: `Imported share code "${decoded.map.name}".` });
  };

  const handlePlay = () => {
    if (!validation.ok) return;
    onPlayMap(cloneMapLayout(grid));
  };

  return (
    <ModalFrame
      label="Map Editor"
      restoreFocusTo={restoreFocusTo}
      onClose={onClose}
      className="w-11/12 max-w-6xl max-h-[90vh] flex flex-col"
    >
      {/* Header */}
      <div className="p-5 border-b border-cyan-500/25 flex justify-between items-center bg-cyan-950/30">
        <div>
          <h2 className="text-2xl font-bold text-cyan-300 font-orbitron tracking-wider">
            MAP EDITOR
          </h2>
          <p className="text-gray-400 text-xs uppercase tracking-widest">
            {width}×{height} Tactical Grid • Paint • Validate • Deploy
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close map editor"
          className="bg-black/40 border border-cyan-500/25 hover:border-cyan-300 text-white px-3 py-2 rounded font-mono text-xs"
        >
          Close
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-5 grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 flex flex-col gap-4">
          <EditorToolbar
            selectedBrush={selectedBrush}
            toolMode={toolMode}
            symmetryMode={symmetryMode}
            width={width}
            height={height}
            themeId={themeId}
            canUndo={history.past.length > 0}
            canRedo={history.future.length > 0}
            onSelectBrush={setSelectedBrush}
            onSelectTool={setToolMode}
            onSelectSymmetry={setSymmetryMode}
            onResize={handleResize}
            onSelectTheme={setThemeId}
            onUndo={() => setHistory((prev) => undoHistory(prev))}
            onRedo={() => setHistory((prev) => redoHistory(prev))}
            onLoadTemplate={handleLoadTemplate}
            onClearGrid={handleClearGrid}
          />

          {/* Dynamic Paintable Grid */}
          <div
            className="bg-black/60 border border-cyan-500/30 rounded p-3 select-none"
            onMouseLeave={() => setIsPainting(false)}
          >
            <div
              className="grid gap-1"
              style={{ gridTemplateColumns: `repeat(${width}, minmax(0, 1fr))` }}
            >
              {gridCells.map(({ x, z, key }) => {
                const tileType = (grid[z]?.[x] ?? TileType.Grass) as TileType;
                const meta = PALETTE_BY_TYPE.get(tileType) ?? PALETTE_OPTIONS[0];
                return (
                  <button
                    key={key}
                    type="button"
                    data-testid={`editor-tile-${x}-${z}`}
                    aria-label={`Tile ${x},${z}: ${meta.label}`}
                    onMouseDown={() => {
                      setIsPainting(true);
                      applyToolAtCell(x, z, false);
                    }}
                    onMouseEnter={() => {
                      if (isPainting) applyToolAtCell(x, z, true);
                    }}
                    className={`aspect-square rounded-sm border text-xs flex items-center justify-center transition-colors ${meta.cellClass}`}
                  >
                    {meta.shortLabel}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Validation & Warnings Bar */}
          <div
            className={`p-3 rounded border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
              validation.ok
                ? 'bg-emerald-950/30 border-emerald-500/40 text-emerald-200'
                : 'bg-rose-950/30 border-rose-500/40 text-rose-200'
            }`}
          >
            <div className="text-xs space-y-1">
              {validation.ok ? (
                <div className="font-bold tracking-wider uppercase">
                  Valid Layout • Path Length: {validation.pathLength} tiles
                </div>
              ) : (
                <>
                  <div className="font-bold tracking-wider uppercase">Invalid Map Layout</div>
                  <ul className="list-disc list-inside space-y-0.5 text-rose-300">
                    {validation.errors.map((err) => (
                      <li key={err}>{err}</li>
                    ))}
                  </ul>
                </>
              )}
              {validation.warnings.length > 0 ? (
                <ul
                  className="list-disc list-inside space-y-0.5 text-amber-300"
                  aria-label="Map warnings"
                >
                  {validation.warnings.map((warning) => (
                    <li key={warning}>{warning}</li>
                  ))}
                </ul>
              ) : null}
            </div>

            <button
              type="button"
              disabled={!validation.ok}
              onClick={handlePlay}
              className={`px-6 py-2.5 rounded font-bold tracking-widest uppercase text-sm transition-all shrink-0 ${
                validation.ok
                  ? 'bg-cyan-400 hover:bg-cyan-300 text-black shadow-[0_0_20px_rgba(34,211,238,0.45)]'
                  : 'bg-zinc-800 text-zinc-500 cursor-not-allowed'
              }`}
            >
              Play Map
            </button>
          </div>
        </div>

        {/* Right Sidebar */}
        <div className="flex flex-col gap-4">
          <div className="bg-black/40 border border-cyan-900/50 rounded p-4 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-widest text-cyan-300">
              Save Custom Map
            </h3>
            <div className="flex gap-2">
              <input
                type="text"
                aria-label="Map name"
                value={mapName}
                onChange={(e) => setMapName(e.target.value)}
                placeholder="Map name"
                className="flex-1 bg-zinc-950 border border-cyan-800/70 rounded px-3 py-1.5 text-xs text-cyan-100 focus:border-cyan-400 outline-none"
              />
              <button
                type="button"
                onClick={handleSaveMap}
                className="px-3 py-1.5 rounded bg-cyan-500/20 border border-cyan-400/60 hover:bg-cyan-500/30 text-cyan-100 text-xs font-bold uppercase"
              >
                Save
              </button>
            </div>
            {statusMessage ? (
              <p
                role="status"
                className={`text-xs ${
                  statusMessage.tone === 'ok' ? 'text-emerald-300' : 'text-rose-300'
                }`}
              >
                {statusMessage.text}
              </p>
            ) : null}
          </div>

          <div className="bg-black/40 border border-cyan-900/50 rounded p-4 space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-widest text-cyan-300">
              Saved Maps ({savedMaps.length})
            </h3>
            {savedMaps.length === 0 ? (
              <p className="text-xs text-gray-500">No saved custom maps yet.</p>
            ) : (
              <ul className="space-y-2 max-h-36 overflow-y-auto pr-1">
                {savedMaps.map((entry) => (
                  <li
                    key={entry.id}
                    className="flex items-center justify-between gap-2 bg-zinc-950/80 border border-zinc-800 rounded px-2.5 py-1.5 text-xs"
                  >
                    <span className="truncate text-cyan-100 font-medium">
                      {entry.name}{' '}
                      <span className="text-zinc-500 font-mono text-[10px]">
                        {entry.width}×{entry.height}
                      </span>
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleLoadSavedMap(entry)}
                        className="px-2 py-0.5 rounded border border-cyan-700 text-cyan-300 hover:border-cyan-400"
                      >
                        Load
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${entry.name}`}
                        onClick={() => handleDeleteSavedMap(entry.id)}
                        className="px-2 py-0.5 rounded border border-rose-800 text-rose-300 hover:border-rose-400"
                      >
                        Del
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <ShareCodePanel
            shareCodeText={shareCodeText}
            shareCodeError={shareCodeError}
            onChangeText={(value) => {
              setShareCodeText(value);
              if (shareCodeError) setShareCodeError(null);
            }}
            onCopyCode={() => {
              void handleCopyShareCode();
            }}
            onImportCode={handleImportShareCode}
          />

          <div className="bg-black/40 border border-cyan-900/50 rounded p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-widest text-cyan-300">
                JSON Export / Import
              </h3>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    void handleCopyJson();
                  }}
                  className="px-2 py-1 rounded border border-cyan-800 text-cyan-300 hover:border-cyan-400 text-[11px] font-mono"
                >
                  Copy JSON
                </button>
                <button
                  type="button"
                  onClick={handleDownloadJson}
                  className="px-2 py-1 rounded border border-cyan-800 text-cyan-300 hover:border-cyan-400 text-[11px] font-mono"
                >
                  Download
                </button>
              </div>
            </div>

            <textarea
              aria-label="Map JSON"
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder="Paste custom map JSON here..."
              rows={3}
              className="w-full bg-zinc-950 border border-zinc-800 rounded p-2 text-[11px] font-mono text-cyan-100 focus:border-cyan-400 outline-none"
            />

            {importErrors.length > 0 ? (
              <ul className="list-disc list-inside text-xs text-rose-300 space-y-0.5">
                {importErrors.map((err) => (
                  <li key={err}>{err}</li>
                ))}
              </ul>
            ) : null}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => applyImportedJson(importText)}
                disabled={!importText.trim()}
                className="flex-1 py-1.5 rounded bg-purple-500/20 border border-purple-400/60 hover:bg-purple-500/30 disabled:opacity-40 text-purple-100 text-xs font-bold uppercase"
              >
                Import JSON
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-3 py-1.5 rounded border border-zinc-700 hover:border-cyan-500 text-gray-300 text-xs"
              >
                File
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                aria-label="Import map JSON file"
                onChange={(e) => {
                  void handleImportFile(e);
                }}
                className="hidden"
              />
            </div>
          </div>
        </div>
      </div>
    </ModalFrame>
  );
};
