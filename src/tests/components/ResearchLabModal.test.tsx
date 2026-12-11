import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { ResearchLabModal } from '../../components/ResearchLabModal';
import { META_UPGRADES, MetaUpgradeId } from '../../game/metaProgression';

const mockPurchaseMetaUpgrade = vi.fn();
const mockRefundMetaUpgrades = vi.fn();

vi.mock('../../game/gameContexts', () => ({
  useGameUi: () => ({
    gameState: {
      metaProgression: {
        schemaVersion: 1,
        shards: 25,
        totalShardsEarned: 50,
        runsCompleted: 3,
        highestWave: 10,
        upgrades: {
          [MetaUpgradeId.STARTING_CREDITS]: 1,
          [MetaUpgradeId.TOWER_DAMAGE]: 5, // maxed
        },
      },
    },
    purchaseMetaUpgrade: mockPurchaseMetaUpgrade,
    refundMetaUpgrades: mockRefundMetaUpgrades,
  }),
}));

describe('ResearchLabModal', () => {
  it('renders Neon Shards balance, stats, and all 5 meta-upgrades', () => {
    render(<ResearchLabModal onClose={vi.fn()} />);

    expect(screen.getByText('RESEARCH LAB')).toBeInTheDocument();
    expect(screen.getByTestId('meta-shards-balance')).toHaveTextContent('25');
    expect(screen.getByText('Runs: 3')).toBeInTheDocument();
    expect(screen.getByText('Best Wave: 10')).toBeInTheDocument();

    for (const upgrade of META_UPGRADES) {
      expect(screen.getByText(upgrade.name)).toBeInTheDocument();
    }

    expect(screen.getByText('Active: +15 Credits')).toBeInTheDocument();
    expect(screen.getByText('Next: +30 Credits')).toBeInTheDocument();
    expect(screen.getByText('Maxed')).toBeDisabled();
  });

  it('calls purchaseMetaUpgrade when an affordable upgrade is clicked', async () => {
    mockPurchaseMetaUpgrade.mockClear();
    const user = userEvent.setup();
    render(<ResearchLabModal onClose={vi.fn()} />);

    // Reserve Capacitor is at tier 1 -> next cost is 20 Shards (affordable with 25)
    await user.click(screen.getByRole('button', { name: 'Upgrade (20 Shards)' }));
    expect(mockPurchaseMetaUpgrade).toHaveBeenCalledWith(MetaUpgradeId.STARTING_CREDITS);
  });

  it('calls refundMetaUpgrades and onClose when clicked', async () => {
    mockRefundMetaUpgrades.mockClear();
    const onClose = vi.fn();
    const user = userEvent.setup();
    render(<ResearchLabModal onClose={onClose} />);

    await user.click(screen.getByRole('button', { name: /refund upgrades/i }));
    expect(mockRefundMetaUpgrades).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'CLOSE' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
