import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { SectorSelectModal } from '../../components/ui/SectorSelectModal';

describe('SectorSelectModal', () => {
  it('renders daily challenge and 3 sector options and dispatches selections', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onSelectDaily = vi.fn();
    const onSelectSector = vi.fn();

    render(
      <SectorSelectModal
        sectorIndex={0}
        seed="ui-seed"
        date="2026-12-19"
        onClose={onClose}
        onSelectDaily={onSelectDaily}
        onSelectSector={onSelectSector}
      />,
    );

    expect(screen.getByText('2026-12-19')).toBeInTheDocument();
    expect(screen.getByText('Daily 2026-12-19')).toBeInTheDocument();

    const deployButtons = screen.getAllByRole('button', { name: /deploy/i });
    expect(deployButtons).toHaveLength(3);

    await user.click(screen.getByRole('button', { name: /launch daily/i }));
    expect(onSelectDaily).toHaveBeenCalledTimes(1);
    expect(onSelectDaily.mock.calls[0][0].seed).toBe('daily-2026-12-19');

    await user.click(deployButtons[0]);
    expect(onSelectSector).toHaveBeenCalledTimes(1);
    expect(onSelectSector.mock.calls[0][0].id).toContain('ui-seed-s1-o1');
  });
});
