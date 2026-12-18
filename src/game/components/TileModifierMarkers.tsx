import { useFrame } from '@react-three/fiber';
import React, { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';

import type { TileModifierEntry } from '../maps/mapDefinition';
import { TILE_SIZE } from '../maps/mapLayouts';
import { TILE_MODIFIER_CONFIGS, isTileModifierType } from '../maps/modifiers';

interface TileModifierMarkersProps {
  modifiers?: readonly TileModifierEntry[];
  reducedMotion?: boolean;
}

const MARKER_Y = 0.03;
const MARKER_ROTATION = new THREE.Euler(-Math.PI / 2, 0, 0);
const MARKER_GEOMETRY = new THREE.RingGeometry(TILE_SIZE * 0.28, TILE_SIZE * 0.42, 4);
MARKER_GEOMETRY.rotateZ(Math.PI / 4);
MARKER_GEOMETRY.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 100);

export const TileModifierMarkers: React.FC<TileModifierMarkersProps> = React.memo(
  ({ modifiers, reducedMotion = false }) => {
    const meshRef = useRef<THREE.InstancedMesh>(null);
    const materialRef = useRef<THREE.MeshBasicMaterial>(null);
    const dummy = useMemo(() => new THREE.Object3D(), []);
    const tempColor = useMemo(() => new THREE.Color(), []);

    const validModifiers = useMemo(() => {
      if (!modifiers || modifiers.length === 0) return [];
      return modifiers.filter((entry) => isTileModifierType(entry.type));
    }, [modifiers]);

    useLayoutEffect(() => {
      const mesh = meshRef.current;
      if (!mesh) return;
      mesh.count = validModifiers.length;
      for (let i = 0; i < validModifiers.length; i += 1) {
        const entry = validModifiers[i];
        dummy.position.set(entry.x * TILE_SIZE, MARKER_Y, entry.z * TILE_SIZE);
        dummy.rotation.copy(MARKER_ROTATION);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        if (isTileModifierType(entry.type)) {
          tempColor.set(TILE_MODIFIER_CONFIGS[entry.type].color);
          mesh.setColorAt(i, tempColor);
        }
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }, [dummy, tempColor, validModifiers]);

    useFrame((state) => {
      const material = materialRef.current;
      if (!material) return;
      if (reducedMotion) {
        material.opacity = 0.72;
        return;
      }
      const pulse = Math.sin(state.clock.getElapsedTime() * 2.4) * 0.14;
      material.opacity = 0.7 + pulse;
    });

    if (validModifiers.length === 0) return null;

    return (
      <instancedMesh
        ref={meshRef}
        args={[MARKER_GEOMETRY, undefined, validModifiers.length]}
        frustumCulled={false}
        raycast={() => null}
      >
        <meshBasicMaterial
          ref={materialRef}
          transparent
          opacity={0.72}
          toneMapped={false}
          depthWrite={false}
        />
      </instancedMesh>
    );
  },
);
