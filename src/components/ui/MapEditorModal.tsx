import React, { useEffect, useMemo, useRef, useState } from 'react';

import {
  cloneMapLayout,
  createEmptyMapLayout,
  deleteCustomMap,
  exportCustomMapJson,
  loadSavedCustomMaps,
  parseCustomMapJson,
  saveCustomMap,
  validateMapLayout,
} from '../../game/maps/customMap';
import type { CustomMapDefinition } from '../../game/maps/customMap';
import { INITIAL_MAP_LAYOUT, MAP_HEIGHT, MAP_WIDTH } from '../../game/maps/mapLayouts';
import { TileType } from '../../types';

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

const GRID_CELLS = Array.from({ length: MAP_HEIGHT * MAP_WIDTH }, (_, index) => {
  const x = index % MAP_WIDTH;
  const z = Math.floor(index / MAP_WIDTH);
  return { x, z, key: `${x}-${z}` };
});

const DEFAULT_MAP_NAME = 'Custom Sector';

// eslint-disable-next-line max-lines-per-function
export const MapEditorModal: React.FC<MapEditorModalProps> = ({
  onClose,
  onPlayMap,
  restoreFocusTo,
}) => {
  const [grid, setGrid] = useState<number[][]>(() => cloneMapLayout(INITIAL_MAP_LAYOUT));
  const [selectedBrush, setSelectedBrush] = useState<TileType>(TileType.Path);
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
  const fileInputRef = useRef<HTMLInputElement>(null);

  const validation = useMemo(() => validateMapLayout(grid), [grid]);

  useEffect(() => {
    if (!isPainting) return;
    const stopPainting = () => setIsPainting(false);
    window.addEventListener('mouseup', stopPainting);
    return () => window.removeEventListener('mouseup', stopPainting);
  }, [isPainting]);

  const paintCell = (x: number, z: number) => {
    setGrid((prev) => {
      if (prev[z]?.[x] === selectedBrush) return prev;
      const next = cloneMapLayout(prev);
      next[z][x] = selectedBrush;
      return next;
    });
    setStatusMessage(null);
  };

  const handleClearGrid = () => {
    setGrid(createEmptyMapLayout());
    setEditingMapId(undefined);
    setStatusMessage(null);
  };

  const handleLoadTemplate = () => {
    setGrid(cloneMapLayout(INITIAL_MAP_LAYOUT));
    setEditingMapId(undefined);
    setStatusMessage(null);
  };

  const handleSaveMap = () => {
    const result = saveCustomMap({ id: editingMapId, name: mapName, layout: grid });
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
    setGrid(cloneMapLayout(entry.layout));
    setMapName(entry.name);
    setEditingMapId(entry.id);
    setImportErrors([]);
    setStatusMessage({
      tone: 'ok',
      text: `Loaded "${entry.name}".`,
    });
  };

  const handleDeleteSavedMap = (id: string) => {
    const next = deleteCustomMap(id);
    setSavedMaps(next);
    if (editingMapId === id) setEditingMapId(undefined);
  };

  const handleCopyJson = async () => {
    const json = exportCustomMapJson(mapName, grid);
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
    const json = exportCustomMapJson(mapName, grid);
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
    const parsed = parseCustomMapJson(raw);
    if (!parsed.ok) {
      setImportErrors(parsed.errors);
      return;
    }
    setGrid(parsed.map.layout);
    setMapName(parsed.map.name);
    setEditingMapId(undefined);
    setImportErrors([]);
    setStatusMessage({
      tone: 'ok',
      text: `Imported "${parsed.map.name}".`,
    });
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

  const handlePlay = () => {
    if (!validation.ok) return;
    onPlayMap(cloneMapLayout(grid));
  };

  return (
    <ModalFrame
      label="Map Editor"
      restoreFocusTo={restoreFocusTo}
      onClose={onClose}
      className="w-11/12 max-w-5xl max-h-[90vh] flex flex-col"
    >
      {/* Header */}
      <div className="p-5 border-b border-cyan-500/25 flex justify-between items-center bg-cyan-950/30">
        <div>
          <h2 className="text-2xl font-bold text-cyan-300 font-orbitron tracking-wider">
            MAP EDITOR
          </h2>
          <p className="text-gray-400 text-xs uppercase tracking-widest">
            {MAP_WIDTH}×{MAP_HEIGHT} Tactical Grid • Paint • Validate • Deploy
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
        {/* Left/Center: Palette + 12x8 Grid + Validation */}
        <div className="lg:col-span-2 flex flex-col gap-4">
          {/* Brush Palette & Quick Grid Actions */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-black/40 border border-cyan-900/50 p-3 rounded">
            <div
              className="flex flex-wrap items-center gap-2"
              role="group"
              aria-label="Tile brushes"
            >
              {PALETTE_OPTIONS.map((option) => {
                const active = selectedBrush === option.type;
                return (
                  <button
                    key={option.type}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedBrush(option.type)}
                    className={`flex items-center gap-2 px-3 py-1.5 rounded text-xs font-bold uppercase tracking-wider border transition-all ${
                      active
                        ? 'border-cyan-300 bg-cyan-950/70 text-white shadow-[0_0_12px_rgba(34,211,238,0.3)]'
                        : 'border-zinc-700 bg-zinc-900/60 text-gray-300 hover:border-cyan-600'
                    }`}
                  >
                    <span className={`w-3.5 h-3.5 rounded-sm border ${option.swatchClass}`} />
                    {option.label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleLoadTemplate}
                className="px-2.5 py-1.5 rounded border border-cyan-800/60 text-cyan-300 hover:border-cyan-400 text-xs font-mono"
              >
                Template
              </button>
              <button
                type="button"
                onClick={handleClearGrid}
                className="px-2.5 py-1.5 rounded border border-rose-800/60 text-rose-300 hover:border-rose-400 text-xs font-mono"
              >
                Clear
              </button>
            </div>
          </div>

          {/* 12x8 Paintable Grid */}
          <div
            className="bg-black/60 border border-cyan-500/30 rounded p-3 select-none"
            onMouseLeave={() => setIsPainting(false)}
          >
            <div
              className="grid gap-1"
              style={{ gridTemplateColumns: `repeat(${MAP_WIDTH}, minmax(0, 1fr))` }}
            >
              {GRID_CELLS.map(({ x, z, key }) => {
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
                      paintCell(x, z);
                    }}
                    onMouseEnter={() => {
                      if (isPainting) paintCell(x, z);
                    }}
                    className={`aspect-square rounded-sm border text-xs flex items-center justify-center transition-colors ${meta.cellClass}`}
                  >
                    {meta.shortLabel}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Validation & Play Bar */}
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

        {/* Right: Save/Load & JSON Export/Import */}
        <div className="flex flex-col gap-4">
          {/* Save Current Map */}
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

          {/* Saved Maps List */}
          <div className="bg-black/40 border border-cyan-900/50 rounded p-4 space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-widest text-cyan-300">
              Saved Maps ({savedMaps.length})
            </h3>
            {savedMaps.length === 0 ? (
              <p className="text-xs text-gray-500">No saved custom maps yet.</p>
            ) : (
              <ul className="space-y-2 max-h-40 overflow-y-auto pr-1">
                {savedMaps.map((entry) => (
                  <li
                    key={entry.id}
                    className="flex items-center justify-between gap-2 bg-zinc-950/80 border border-zinc-800 rounded px-2.5 py-1.5 text-xs"
                  >
                    <span className="truncate text-cyan-100 font-medium">{entry.name}</span>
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

          {/* JSON Export / Import */}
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
              rows={4}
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
