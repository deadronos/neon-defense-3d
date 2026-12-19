import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { MapEditorModal } from '../../components/ui/MapEditorModal';
import { exportCustomMapJson } from '../../game/maps/customMap';
import { INITIAL_MAP_LAYOUT, MAP_HEIGHT, MAP_WIDTH } from '../../game/maps/mapLayouts';
import { encodeMapShareCode } from '../../game/maps/shareCode';
import { TileType } from '../../types';

describe('MapEditorModal', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('renders a 12x8 tile grid and allows painting a valid custom map from scratch', async () => {
    const user = userEvent.setup();
    const onPlayMap = vi.fn();
    const onClose = vi.fn();

    render(<MapEditorModal onClose={onClose} onPlayMap={onPlayMap} />);

    const tiles = screen.getAllByTestId(/^editor-tile-/);
    expect(tiles).toHaveLength(MAP_WIDTH * MAP_HEIGHT);

    // Clear the template grid -> should show invalid spawn & base errors
    await user.click(screen.getByRole('button', { name: /^clear$/i }));
    expect(screen.getByText(/invalid map layout/i)).toBeInTheDocument();
    expect(screen.getByText(/at least 1 spawn tile \(found 0\)/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /play map/i })).toBeDisabled();

    // Paint Spawn at (0,0), Path at (1,0), Base at (2,0)
    await user.click(screen.getByRole('button', { name: /^spawn$/i }));
    await user.click(screen.getByTestId('editor-tile-0-0'));

    await user.click(screen.getByRole('button', { name: /^base$/i }));
    await user.click(screen.getByTestId('editor-tile-2-0'));

    // Disconnected until path is painted
    expect(screen.getByText(/no valid connected path/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /play map/i })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: /^path$/i }));
    await user.click(screen.getByTestId('editor-tile-1-0'));

    expect(screen.getByText(/valid layout/i)).toBeInTheDocument();
    const playBtn = screen.getByRole('button', { name: /play map/i });
    expect(playBtn).toBeEnabled();

    await user.click(playBtn);
    expect(onPlayMap).toHaveBeenCalledTimes(1);
    const launchedLayout = onPlayMap.mock.calls[0][0] as number[][];
    expect(launchedLayout[0][0]).toBe(TileType.Spawn);
    expect(launchedLayout[0][1]).toBe(TileType.Path);
    expect(launchedLayout[0][2]).toBe(TileType.Base);
  });

  it('saves, loads, and deletes custom maps in localStorage', async () => {
    const user = userEvent.setup();
    render(<MapEditorModal onClose={vi.fn()} onPlayMap={vi.fn()} />);

    const nameInput = screen.getByLabelText(/map name/i);
    await user.clear(nameInput);
    await user.type(nameInput, 'Test Citadel');

    await user.click(screen.getByRole('button', { name: /^save$/i }));
    expect(screen.getByText(/saved "test citadel"/i)).toBeInTheDocument();
    expect(screen.getByText('Saved Maps (1)')).toBeInTheDocument();

    // Clear grid, then load back from saved list
    await user.click(screen.getByRole('button', { name: /^clear$/i }));
    expect(screen.getByText(/invalid map layout/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^load$/i }));
    expect(screen.getByText(/valid layout/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /delete test citadel/i }));
    expect(screen.getByText('Saved Maps (0)')).toBeInTheDocument();
  });

  it('validates imported JSON and imports valid custom map JSON', async () => {
    const user = userEvent.setup();
    render(<MapEditorModal onClose={vi.fn()} onPlayMap={vi.fn()} />);

    const textarea = screen.getByRole('textbox', { name: /map json/i });
    await user.type(textarea, '{{bad-json');
    await user.click(screen.getByRole('button', { name: /import json/i }));
    expect(screen.getByText(/invalid json syntax/i)).toBeInTheDocument();

    const validJson = exportCustomMapJson('Imported Arena', INITIAL_MAP_LAYOUT);
    await user.clear(textarea);
    await user.click(textarea);
    await user.paste(validJson);
    await user.click(screen.getByRole('button', { name: /import json/i }));

    expect(screen.getByText(/imported "imported arena"/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/map name/i)).toHaveValue('Imported Arena');
  });

  it('supports dimension presets, theme picker, symmetry, fill, undo/redo, and validation warnings', async () => {
    const user = userEvent.setup();
    render(<MapEditorModal onClose={vi.fn()} onPlayMap={vi.fn()} />);

    // Resize to 10x6
    await user.click(screen.getByRole('button', { name: '10×6' }));
    expect(screen.getAllByTestId(/^editor-tile-/)).toHaveLength(60);

    // Theme picker updates value
    const themeSelect = screen.getByLabelText(/map theme/i);
    await user.selectOptions(themeSelect, 'ion-reef');
    expect(themeSelect).toHaveValue('ion-reef');

    // Clear, select Spawn + Quad symmetry, paint corner -> mirrors to all 4 corners
    await user.click(screen.getByRole('button', { name: /^clear$/i }));
    await user.click(screen.getByRole('button', { name: /^quad$/i }));
    await user.click(screen.getByRole('button', { name: /^spawn$/i }));
    await user.click(screen.getByTestId('editor-tile-0-0'));
    expect(screen.getByTestId('editor-tile-9-5')).toHaveTextContent('S');

    // Undo reverts the quad paint
    await user.click(screen.getByRole('button', { name: /^undo$/i }));
    expect(screen.getByTestId('editor-tile-9-5')).toHaveTextContent('');

    // Redo reapplies it
    await user.click(screen.getByRole('button', { name: /^redo$/i }));
    expect(screen.getByTestId('editor-tile-9-5')).toHaveTextContent('S');

    // Paint short valid path -> shows non-blocking warning
    await user.click(screen.getByRole('button', { name: /^clear$/i }));
    await user.click(screen.getByRole('button', { name: /^none$/i }));
    await user.click(screen.getByRole('button', { name: /^spawn$/i }));
    await user.click(screen.getByTestId('editor-tile-0-0'));
    await user.click(screen.getByRole('button', { name: /^path$/i }));
    await user.click(screen.getByTestId('editor-tile-1-0'));
    await user.click(screen.getByRole('button', { name: /^base$/i }));
    await user.click(screen.getByTestId('editor-tile-2-0'));
    expect(screen.getByLabelText(/map warnings/i)).toHaveTextContent(/short path/i);
  });

  it('exports and imports share codes and reports malformed codes', async () => {
    const user = userEvent.setup();
    render(<MapEditorModal onClose={vi.fn()} onPlayMap={vi.fn()} />);

    const codeInput = screen.getByLabelText(/map share code/i);
    await user.type(codeInput, 'INVALID_CODE');
    await user.click(screen.getByRole('button', { name: /import code/i }));
    expect(screen.getByText(/must start with/i)).toBeInTheDocument();

    const validCode = encodeMapShareCode({
      name: 'Shared Sector',
      width: MAP_WIDTH,
      height: MAP_HEIGHT,
      layout: INITIAL_MAP_LAYOUT,
      themeId: 'crimson-grid',
    });
    await user.clear(codeInput);
    await user.click(codeInput);
    await user.paste(validCode);
    await user.click(screen.getByRole('button', { name: /import code/i }));

    expect(screen.getByText(/imported share code "shared sector"/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/map name/i)).toHaveValue('Shared Sector');
    expect(screen.getByLabelText(/map theme/i)).toHaveValue('crimson-grid');
  });
});
