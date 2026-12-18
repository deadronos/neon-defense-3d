import { useFrame } from '@react-three/fiber';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';

import { TileType } from '../../types';
import { useWorld } from '../gameContexts';
import { createGridGeometry } from '../geometry/grid';
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion';
import { useTileHover } from '../hooks/useTileHover';
import { TILE_SIZE, MAP_WIDTH, MAP_HEIGHT } from '../maps/mapLayouts';
import {
  createTileMaterial,
  createGridMaterial,
  updateTerrainShaderUniforms,
} from '../render/tileShaders';

type Tile = { x: number; z: number; type: TileType };

const TILE_GEOMETRY = new THREE.PlaneGeometry(TILE_SIZE * 0.95, TILE_SIZE * 0.95);
// Expand bounding sphere to ensure checking the bounding sphere doesn't cull instances far from origin
// The map is at most MAP_WIDTH/HEIGHT * TILE_SIZE. A radius of 100 covers everything comfortably.
TILE_GEOMETRY.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 100);
const TILE_ROTATION = new THREE.Euler(-Math.PI / 2, 0, 0);

const TILE_COLORS: Record<TileType, string> = {
  [TileType.Grass]: '#0b1020',
  [TileType.Path]: '#0b3a5a',
  [TileType.Spawn]: '#5a1b1b',
  [TileType.Base]: '#3b1b5a',
};

// eslint-disable-next-line max-lines-per-function
export const World = React.memo(() => {
  const { mapGrid } = useWorld();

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

  // Create shader materials
  const gridMaterial = useMemo(() => createGridMaterial(), []);

  const grassMaterial = useMemo(
    () => createTileMaterial(TILE_COLORS[TileType.Grass], TileType.Grass),
    [],
  );
  const pathMaterial = useMemo(
    () => createTileMaterial(TILE_COLORS[TileType.Path], TileType.Path),
    [],
  );
  const spawnMaterial = useMemo(
    () => createTileMaterial(TILE_COLORS[TileType.Spawn], TileType.Spawn),
    [],
  );
  const baseMaterial = useMemo(
    () => createTileMaterial(TILE_COLORS[TileType.Base], TileType.Base),
    [],
  );

  const terrainMaterials = useMemo(
    () => [gridMaterial, grassMaterial, pathMaterial, spawnMaterial, baseMaterial],
    [gridMaterial, grassMaterial, pathMaterial, spawnMaterial, baseMaterial],
  );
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

    updateTerrainShaderUniforms(terrainMaterials, time, reducedMotion, smoothHover);
  });

  // Cleanup materials on unmount
  useEffect(() => {
    return () => {
      gridMaterial.dispose();
      grassMaterial.dispose();
      pathMaterial.dispose();
      spawnMaterial.dispose();
      baseMaterial.dispose();
    };
  }, [gridMaterial, grassMaterial, pathMaterial, spawnMaterial, baseMaterial]);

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

  const gridGeometry = useMemo(
    () => createGridGeometry(mapGrid[0].length, mapGrid.length, TILE_SIZE),
    [mapGrid],
  );

  useEffect(() => () => gridGeometry.dispose(), [gridGeometry]);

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
  }, [syncInstances, tilesByType]);

  return (
    <group
      position={[
        (-MAP_WIDTH * TILE_SIZE) / 2 + TILE_SIZE / 2,
        0,
        (-MAP_HEIGHT * TILE_SIZE) / 2 + TILE_SIZE / 2,
      ]}
    >
      <instancedMesh
        ref={grassMeshRef}
        args={[TILE_GEOMETRY, grassMaterial, MAP_WIDTH * MAP_HEIGHT]}
        frustumCulled={false}
        onPointerMove={handlePointerMove(tilesByType.grass)}
        onPointerOut={handlePointerOut}
        onPointerDown={handlePointerDown(tilesByType.grass)}
      />

      <instancedMesh
        ref={pathMeshRef}
        args={[TILE_GEOMETRY, pathMaterial, MAP_WIDTH * MAP_HEIGHT]}
        frustumCulled={false}
        onPointerMove={handlePointerMove(tilesByType.path)}
        onPointerOut={handlePointerOut}
        onPointerDown={handlePointerDown(tilesByType.path)}
      />

      <instancedMesh
        ref={spawnMeshRef}
        args={[TILE_GEOMETRY, spawnMaterial, MAP_WIDTH * MAP_HEIGHT]}
        frustumCulled={false}
        onPointerMove={handlePointerMove(tilesByType.spawn)}
        onPointerOut={handlePointerOut}
        onPointerDown={handlePointerDown(tilesByType.spawn)}
      />

      <instancedMesh
        ref={baseMeshRef}
        args={[TILE_GEOMETRY, baseMaterial, MAP_WIDTH * MAP_HEIGHT]}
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
    </group>
  );
});
