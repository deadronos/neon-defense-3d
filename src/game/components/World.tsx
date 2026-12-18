import { useFrame } from '@react-three/fiber';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';

import { TileType } from '../../types';
import { gridKey } from '../../utils/gridKey';
import { useWorld } from '../gameContexts';
import { createGridGeometry } from '../geometry/grid';
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion';
import { useTileHover } from '../hooks/useTileHover';
import {
  DEFAULT_MAP_HEIGHT,
  DEFAULT_MAP_WIDTH,
  computeMapOriginOffset,
  getLayoutDimensions,
} from '../maps/mapDefinition';
import { TILE_SIZE } from '../maps/mapLayouts';
import { resolveMapVisualTheme } from '../render/mapThemes';
import { computePathProgressByTile } from '../render/pathFlow';
import {
  createTerrainMaterials,
  disposeTerrainMaterials,
  updateTerrainShaderUniforms,
} from '../render/tileShaders';

import { TileModifierMarkers } from './TileModifierMarkers';

type Tile = { x: number; z: number; type: TileType };

const PATH_PROGRESS_ATTRIBUTE = 'aPathProgress';

const TILE_GEOMETRY = new THREE.PlaneGeometry(TILE_SIZE * 0.95, TILE_SIZE * 0.95);
// Expand bounding sphere to ensure checking the bounding sphere doesn't cull instances far from origin.
// A radius of 100 covers supported map sizes (up to 24x16 * TILE_SIZE) comfortably.
TILE_GEOMETRY.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 100);
const TILE_ROTATION = new THREE.Euler(-Math.PI / 2, 0, 0);

// eslint-disable-next-line max-lines-per-function
export const World = React.memo(() => {
  const { mapGrid, currentMapIndex, tileModifiers } = useWorld();

  const grassMeshRef = useRef<THREE.InstancedMesh>(null);
  const pathMeshRef = useRef<THREE.InstancedMesh>(null);
  const spawnMeshRef = useRef<THREE.InstancedMesh>(null);
  const baseMeshRef = useRef<THREE.InstancedMesh>(null);

  const dummy = useMemo(() => new THREE.Object3D(), []);

  // Use the extracted hook for hover and interaction logic
  const {
    hoverMeshRef,
    previewRef,
    rangeRef,
    invalidMarkerRef,
    handlePointerMove,
    handlePointerOut,
    handlePointerDown,
    hoverValidColor,
    hoverTargetRef,
  } = useTileHover();

  const reducedMotion = usePrefersReducedMotion();

  const theme = useMemo(
    () => resolveMapVisualTheme(currentMapIndex, mapGrid),
    [currentMapIndex, mapGrid],
  );

  // Rebuild terrain materials whenever the resolved map theme changes.
  const terrainMaterials = useMemo(() => createTerrainMaterials(theme), [theme]);
  const {
    grid: gridMaterial,
    grass: grassMaterial,
    path: pathMaterial,
    spawn: spawnMaterial,
    base: baseMaterial,
  } = terrainMaterials;

  const smoothHoverRef = useRef({
    x: -999,
    z: -999,
    active: 0,
    color: new THREE.Color('#00f2ff'),
  });

  // Update uniforms for animation & reactive terrain highlights (zero allocations)
  useFrame((state, delta) => {
    const time = state.clock.getElapsedTime();
    const targetHover = hoverTargetRef.current;
    const smoothHover = smoothHoverRef.current;

    if (targetHover.active > 0) {
      smoothHover.x = targetHover.x;
      smoothHover.z = targetHover.z;
      smoothHover.color.copy(targetHover.color);
    }
    const lerpRate = reducedMotion ? 1 : Math.min(1, delta * 12);
    smoothHover.active += (targetHover.active - smoothHover.active) * lerpRate;

    updateTerrainShaderUniforms(terrainMaterials.all, time, reducedMotion, smoothHover);
  });

  // Cleanup the active material set on theme change or unmount.
  useEffect(() => () => disposeTerrainMaterials(terrainMaterials), [terrainMaterials]);

  const tilesByType = useMemo(() => {
    const grass: Tile[] = [];
    const path: Tile[] = [];
    const spawn: Tile[] = [];
    const base: Tile[] = [];

    for (const [z, row] of mapGrid.entries()) {
      for (const [x, type] of row.entries()) {
        const tile = { x, z, type };
        switch (type) {
          case TileType.Path:
            path.push(tile);
            break;
          case TileType.Spawn:
            spawn.push(tile);
            break;
          case TileType.Base:
            base.push(tile);
            break;
          case TileType.Grass:
          default:
            grass.push(tile);
            break;
        }
      }
    }

    return { grass, path, spawn, base };
  }, [mapGrid]);

  const { width: rawWidth, height: rawHeight } = getLayoutDimensions(mapGrid);
  const mapWidth = rawWidth > 0 ? rawWidth : DEFAULT_MAP_WIDTH;
  const mapHeight = rawHeight > 0 ? rawHeight : DEFAULT_MAP_HEIGHT;
  const tileCapacity = Math.max(1, mapWidth * mapHeight);
  const [originOffsetX, originOffsetZ] = computeMapOriginOffset(mapWidth, mapHeight, TILE_SIZE);

  const gridGeometry = useMemo(
    () => createGridGeometry(mapWidth, mapHeight, TILE_SIZE),
    [mapWidth, mapHeight],
  );

  useEffect(() => () => gridGeometry.dispose(), [gridGeometry]);

  // Clone the shared tile geometry so per-map path progress data stays owned by this component.
  const { tileGeometry, pathProgressAttribute } = useMemo(() => {
    const geometry = TILE_GEOMETRY.clone();
    const attribute = new THREE.InstancedBufferAttribute(new Float32Array(tileCapacity), 1);
    attribute.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute(PATH_PROGRESS_ATTRIBUTE, attribute);
    return { tileGeometry: geometry, pathProgressAttribute: attribute };
  }, [tileCapacity]);

  useEffect(() => () => tileGeometry.dispose(), [tileGeometry]);

  const pathProgressByTile = useMemo(() => computePathProgressByTile(mapGrid), [mapGrid]);

  const syncInstances = useCallback(
    (mesh: THREE.InstancedMesh | null, tiles: Tile[]) => {
      if (!mesh) return;
      mesh.count = tiles.length;
      for (let i = 0; i < tiles.length; i += 1) {
        const tile = tiles[i];
        dummy.position.set(tile.x * TILE_SIZE, 0, tile.z * TILE_SIZE);
        dummy.rotation.copy(TILE_ROTATION);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    },
    [dummy],
  );

  useLayoutEffect(() => {
    syncInstances(grassMeshRef.current, tilesByType.grass);
    syncInstances(pathMeshRef.current, tilesByType.path);
    syncInstances(spawnMeshRef.current, tilesByType.spawn);
    syncInstances(baseMeshRef.current, tilesByType.base);

    const pathTiles = tilesByType.path;
    for (let index = 0; index < pathTiles.length; index += 1) {
      const tile = pathTiles[index];
      pathProgressAttribute.setX(index, pathProgressByTile.get(gridKey(tile.x, tile.z)) ?? 0);
    }
    pathProgressAttribute.needsUpdate = true;
  }, [syncInstances, tilesByType, pathProgressByTile, pathProgressAttribute, terrainMaterials]);

  return (
    <group position={[originOffsetX, 0, originOffsetZ]}>
      <instancedMesh
        key={`grass-${tileCapacity}`}
        ref={grassMeshRef}
        args={[tileGeometry, undefined, tileCapacity]}
        material={grassMaterial}
        frustumCulled={false}
        onPointerMove={handlePointerMove(tilesByType.grass)}
        onPointerOut={handlePointerOut}
        onPointerDown={handlePointerDown(tilesByType.grass)}
      />

      <instancedMesh
        key={`path-${tileCapacity}`}
        ref={pathMeshRef}
        args={[tileGeometry, undefined, tileCapacity]}
        material={pathMaterial}
        frustumCulled={false}
        onPointerMove={handlePointerMove(tilesByType.path)}
        onPointerOut={handlePointerOut}
        onPointerDown={handlePointerDown(tilesByType.path)}
      />

      <instancedMesh
        key={`spawn-${tileCapacity}`}
        ref={spawnMeshRef}
        args={[tileGeometry, undefined, tileCapacity]}
        material={spawnMaterial}
        frustumCulled={false}
        onPointerMove={handlePointerMove(tilesByType.spawn)}
        onPointerOut={handlePointerOut}
        onPointerDown={handlePointerDown(tilesByType.spawn)}
      />

      <instancedMesh
        key={`base-${tileCapacity}`}
        ref={baseMeshRef}
        args={[tileGeometry, undefined, tileCapacity]}
        material={baseMaterial}
        frustumCulled={false}
        onPointerMove={handlePointerMove(tilesByType.base)}
        onPointerOut={handlePointerOut}
        onPointerDown={handlePointerDown(tilesByType.base)}
      />

      <mesh
        ref={hoverMeshRef}
        visible={false}
        position={[0, 0.01, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
      >
        <planeGeometry args={[TILE_SIZE * 0.95, TILE_SIZE * 0.95]} />
        <meshBasicMaterial color={hoverValidColor} transparent opacity={0.35} toneMapped={false} />
        <group ref={invalidMarkerRef} visible={false} position={[0, 0, 0.02]}>
          {[-Math.PI / 4, Math.PI / 4].map((angle) => (
            <mesh key={angle} rotation={[0, 0, angle]}>
              <planeGeometry args={[TILE_SIZE * 0.72, TILE_SIZE * 0.08]} />
              <meshBasicMaterial color="#fff1f2" toneMapped={false} />
            </mesh>
          ))}
        </group>
      </mesh>

      <group ref={previewRef} visible={false}>
        <mesh ref={rangeRef} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
          <ringGeometry args={[0.985, 1, 64]} />
          <meshBasicMaterial color="#8efcff" opacity={0.65} transparent depthWrite={false} />
        </mesh>
        {['east', 'west', 'south', 'north'].map((direction) => (
          <mesh key={direction} raycast={() => null}>
            <boxGeometry args={[0.08, 0.025, TILE_SIZE]} />
            <meshBasicMaterial color="#ffbd66" opacity={0.8} transparent depthWrite={false} />
          </mesh>
        ))}
      </group>
      <lineSegments position={[0, 0.02, 0]} geometry={gridGeometry} material={gridMaterial} />
      <TileModifierMarkers modifiers={tileModifiers} reducedMotion={reducedMotion} />
    </group>
  );
});
