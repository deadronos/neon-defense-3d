import type { ThreeEvent } from '@react-three/fiber';
import { useCallback, useEffect, useRef, useMemo } from 'react';
import * as THREE from 'three';

import { TileType } from '../../types';
import type { TowerEntity, TowerType } from '../../types';
import { gridKey } from '../../utils/gridKey';
import { useWorld } from '../gameContexts';
import { TILE_SIZE } from '../maps/mapLayouts';
import { getTileModifierAt } from '../maps/modifiers';
import { canLinkTowers } from '../synergies';
import { getPlacementPreviewStats } from '../utils';

const NEIGHBORS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

type Tile = { x: number; z: number; type: TileType };

const resolvePlacementPreviewRange = (
  selectedTower: TowerType | null,
  tile: Tile,
  towers: readonly TowerEntity[],
  upgrades: Parameters<typeof getPlacementPreviewStats>[4],
  metaUpgrades: Parameters<typeof getPlacementPreviewStats>[5],
  tileModifier: Parameters<typeof getPlacementPreviewStats>[6],
): number => {
  if (!selectedTower) return 0;
  return getPlacementPreviewStats(
    selectedTower,
    tile.x,
    tile.z,
    towers.map((tower) => ({
      id: tower.id,
      type: tower.type,
      gridPosition: tower.gridPos,
    })),
    upgrades,
    metaUpgrades,
    tileModifier,
  ).range;
};

export const useTileHover = () => {
  const {
    upgrades,
    metaUpgrades,
    tileModifiers,
    placeTower,
    isValidPlacement,
    selectedTower,
    gameStatus,
    setSelectedEntityId,
    renderStateRef,
  } = useWorld();

  const previewRef = useRef<THREE.Group>(null);
  const rangeRef = useRef<THREE.Mesh>(null);
  const hoverMeshRef = useRef<THREE.Mesh>(null);
  const invalidMarkerRef = useRef<THREE.Group>(null);
  const hoverValidColor = useMemo(() => new THREE.Color('#00ff00'), []);
  const hoverInvalidColor = useMemo(() => new THREE.Color('#ff0000'), []);
  const hoverDefaultColor = useMemo(() => new THREE.Color('#00f2ff'), []);
  const hoverTargetRef = useRef<{
    x: number;
    z: number;
    active: number;
    color: THREE.Color;
  }>({
    x: -999,
    z: -999,
    active: 0,
    color: hoverDefaultColor,
  });

  const hideHover = useCallback(() => {
    if (previewRef.current) previewRef.current.visible = false;
    if (hoverMeshRef.current) {
      hoverMeshRef.current.visible = false;
    }
  }, []);

  const computePreviewRange = useCallback(
    (tile: Tile) =>
      resolvePlacementPreviewRange(
        selectedTower,
        tile,
        renderStateRef.current.towers,
        upgrades,
        metaUpgrades,
        getTileModifierAt(tileModifiers, tile.x, tile.z),
      ),
    [metaUpgrades, renderStateRef, selectedTower, tileModifiers, upgrades],
  );

  useEffect(() => {
    hideHover();
    if (gameStatus !== 'playing') {
      hoverTargetRef.current.active = 0;
    }
  }, [hideHover, selectedTower, gameStatus]);

  const showHover = useCallback(
    (tile: Tile, valid: boolean) => {
      if (!hoverMeshRef.current) return;
      hoverMeshRef.current.visible = true;
      hoverMeshRef.current.position.set(tile.x * TILE_SIZE, 0.01, tile.z * TILE_SIZE);
      const material = hoverMeshRef.current.material as THREE.MeshBasicMaterial;
      if (invalidMarkerRef.current) invalidMarkerRef.current.visible = !valid;
      material.color.copy(valid ? hoverValidColor : hoverInvalidColor);

      const preview = previewRef.current;
      if (!preview) return;
      preview.visible = valid && !!selectedTower;
      if (!preview.visible || !selectedTower) return;
      preview.position.set(tile.x * TILE_SIZE, 0.05, tile.z * TILE_SIZE);
      const previewRange = computePreviewRange(tile);
      rangeRef.current?.scale.set(previewRange, previewRange, 1);
      for (let index = 0; index < NEIGHBORS.length; index += 1) {
        const [dx, dz] = NEIGHBORS[index];
        const partner = renderStateRef.current.gridOccupancy.get(gridKey(tile.x + dx, tile.z + dz));
        const link = preview.children[index + 1];
        link.visible = !!partner && canLinkTowers(selectedTower, partner.type);
        link.position.set((dx * TILE_SIZE) / 2, 0.025, (dz * TILE_SIZE) / 2);
        link.rotation.y = Math.atan2(dx, dz);
      }
    },
    [computePreviewRange, hoverInvalidColor, hoverValidColor, renderStateRef, selectedTower],
  );

  const handlePointerMove = useCallback(
    (tiles: Tile[]) => (event: ThreeEvent<PointerEvent>) => {
      const instanceId = event.instanceId;
      if (instanceId === undefined) return;
      const tile = tiles.at(instanceId);
      if (tile === undefined) return;
      if (gameStatus === 'playing') {
        const valid = tile.type === TileType.Grass && isValidPlacement(tile.x, tile.z);
        hoverTargetRef.current.x = tile.x * TILE_SIZE;
        hoverTargetRef.current.z = tile.z * TILE_SIZE;
        hoverTargetRef.current.active = 1;
        hoverTargetRef.current.color = selectedTower
          ? valid
            ? hoverValidColor
            : hoverInvalidColor
          : hoverDefaultColor;
        if (selectedTower) {
          showHover(tile, valid);
          return;
        }
      }
      hideHover();
    },
    [
      gameStatus,
      hideHover,
      hoverDefaultColor,
      hoverInvalidColor,
      hoverValidColor,
      isValidPlacement,
      selectedTower,
      showHover,
    ],
  );

  const handlePointerOut = useCallback(() => {
    hoverTargetRef.current.active = 0;
    hideHover();
  }, [hideHover]);

  const handlePointerDown = useCallback(
    (tiles: Tile[]) => (event: ThreeEvent<PointerEvent>) => {
      const instanceId = event.instanceId;
      if (instanceId === undefined) return;
      const tile = tiles.at(instanceId);
      if (tile === undefined) return;
      if (gameStatus !== 'playing') return;

      const key = gridKey(tile.x, tile.z);
      const existingTower = renderStateRef.current.gridOccupancy.get(key);

      if (existingTower) {
        setSelectedEntityId(existingTower.id);
        return;
      }

      if (selectedTower) {
        placeTower(tile.x, tile.z, selectedTower);
        hideHover();
      } else {
        setSelectedEntityId(null);
      }
    },
    [gameStatus, hideHover, placeTower, renderStateRef, selectedTower, setSelectedEntityId],
  );

  return {
    previewRef,
    rangeRef,
    hoverMeshRef,
    invalidMarkerRef,
    handlePointerMove,
    handlePointerOut,
    handlePointerDown,
    hoverValidColor,
    hoverTargetRef,
  };
};
