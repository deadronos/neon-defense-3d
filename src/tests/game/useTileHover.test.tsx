import type { ThreeEvent } from '@react-three/fiber';
import { act, renderHook } from '@testing-library/react';
import * as THREE from 'three';
import { beforeEach, expect, it, vi } from 'vitest';

import { TOWER_CONFIGS } from '../../game/config/towerConfigs';
import type { WorldContextProps } from '../../game/contextTypes';
import { useTileHover } from '../../game/hooks/useTileHover';
import { MetaUpgradeId } from '../../game/metaProgression';
import { createInitialRenderState, type RenderState } from '../../game/renderStateUtils';
import { TileType, TowerType, UpgradeType, type TowerEntity } from '../../types';
import { gridKey } from '../../utils/gridKey';

const mockState = vi.hoisted(() => ({
  world: undefined as unknown as WorldContextProps,
}));

vi.mock('../../game/gameContexts', () => ({
  useWorld: () => mockState.world,
}));

let renderState: RenderState;

beforeEach(() => {
  renderState = createInitialRenderState();
  mockState.world = {
    upgrades: { [UpgradeType.GLOBAL_RANGE]: 2 },
    metaUpgrades: { [MetaUpgradeId.TOWER_RANGE]: 1 },
    mapGrid: [],
    currentMapIndex: 0,
    placeTower: vi.fn(),
    isValidPlacement: vi.fn(() => true),
    selectedTower: TowerType.Sniper,
    gameStatus: 'playing',
    setSelectedEntityId: vi.fn(),
    renderStateRef: { current: renderState },
  };
});

const makePartner = (): TowerEntity => ({
  id: 'ally',
  type: TowerType.Sniper,
  gridPos: [2, 1],
  position: [4, 0.5, 2],
  lastFired: 0,
  targetId: null,
  level: 1,
});

it('updates placement range with prospective synergies, upgrades, and meta bonuses', () => {
  const { result } = renderHook(() => useTileHover());
  const preview = new THREE.Group();
  for (let index = 0; index < 5; index += 1) preview.add(new THREE.Group());
  const range = new THREE.Mesh(new THREE.RingGeometry(), new THREE.MeshBasicMaterial());
  const hover = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial());
  const invalidMarker = new THREE.Group();
  result.current.previewRef.current = preview;
  result.current.rangeRef.current = range;
  result.current.hoverMeshRef.current = hover;
  result.current.invalidMarkerRef.current = invalidMarker;

  const tile = { x: 1, z: 1, type: TileType.Grass };
  const event = { instanceId: 0 } as unknown as ThreeEvent<PointerEvent>;
  const baseRange = TOWER_CONFIGS[TowerType.Sniper].range;

  act(() => {
    result.current.handlePointerMove([tile])(event);
  });
  expect(preview.visible).toBe(true);
  expect(range.scale.x).toBeCloseTo(baseRange * 1.13);

  const partner = makePartner();
  renderState.towers = [partner];
  renderState.gridOccupancy.set(gridKey(2, 1), partner);

  act(() => {
    result.current.handlePointerMove([tile])(event);
  });
  // Triangulation adds +20% range on top of global (+10%) and meta (+3%) bonuses.
  expect(range.scale.x).toBeCloseTo(baseRange * 1.33);
});
