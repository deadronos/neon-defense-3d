import { useFrame } from '@react-three/fiber';
import React, { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';

import { TileModifierType } from '../../types';
import type { TileModifierEntry } from '../maps/mapDefinition';
import { TILE_SIZE } from '../maps/mapLayouts';
import { TILE_MODIFIER_CONFIGS, isTileModifierType } from '../maps/modifiers';

interface TileModifierMarkersProps {
  modifiers?: readonly TileModifierEntry[];
  reducedMotion?: boolean;
}

const MARKER_Y = 0.03;
const HAZARD_MARKER_Y = 0.035;
const MARKER_ROTATION = new THREE.Euler(-Math.PI / 2, 0, 0);

// Hollow square frame for buildable tower buff tiles (Energized, High Ground, Power Node).
const BUFF_MARKER_GEOMETRY = new THREE.RingGeometry(TILE_SIZE * 0.34, TILE_SIZE * 0.44, 4);
BUFF_MARKER_GEOMETRY.rotateZ(Math.PI / 4);
BUFF_MARKER_GEOMETRY.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 100);

// Distinct rotated chevron/diamond warning pad for non-buildable path Hazard tiles.
const HAZARD_MARKER_GEOMETRY = new THREE.RingGeometry(TILE_SIZE * 0.08, TILE_SIZE * 0.24, 4);
HAZARD_MARKER_GEOMETRY.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 100);

export const TileModifierMarkers: React.FC<TileModifierMarkersProps> = React.memo(
  ({ modifiers, reducedMotion = false }) => {
    const buffMeshRef = useRef<THREE.InstancedMesh>(null);
    const hazardMeshRef = useRef<THREE.InstancedMesh>(null);
    const buffMaterialRef = useRef<THREE.MeshBasicMaterial>(null);
    const hazardMaterialRef = useRef<THREE.MeshBasicMaterial>(null);
    const dummy = useMemo(() => new THREE.Object3D(), []);
    const tempColor = useMemo(() => new THREE.Color(), []);

    const { buffModifiers, hazardModifiers } = useMemo(() => {
      if (!modifiers || modifiers.length === 0) {
        return { buffModifiers: [], hazardModifiers: [] };
      }
      const buffs: TileModifierEntry[] = [];
      const hazards: TileModifierEntry[] = [];
      for (const entry of modifiers) {
        if (!isTileModifierType(entry.type)) continue;
        if (entry.type === TileModifierType.Hazard) {
          hazards.push(entry);
        } else {
          buffs.push(entry);
        }
      }
      return { buffModifiers: buffs, hazardModifiers: hazards };
    }, [modifiers]);

    useLayoutEffect(() => {
      const populate = (
        mesh: THREE.InstancedMesh | null,
        entries: readonly TileModifierEntry[],
        y: number,
      ) => {
        if (!mesh) return;
        mesh.count = entries.length;
        for (let i = 0; i < entries.length; i += 1) {
          const entry = entries[i];
          dummy.position.set(entry.x * TILE_SIZE, y, entry.z * TILE_SIZE);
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
      };

      populate(buffMeshRef.current, buffModifiers, MARKER_Y);
      populate(hazardMeshRef.current, hazardModifiers, HAZARD_MARKER_Y);
    }, [buffModifiers, dummy, hazardModifiers, tempColor]);

    useFrame((state) => {
      const t = state.clock.getElapsedTime();
      if (buffMaterialRef.current) {
        buffMaterialRef.current.opacity = reducedMotion ? 0.72 : 0.7 + Math.sin(t * 2.4) * 0.14;
      }
      if (hazardMaterialRef.current) {
        hazardMaterialRef.current.opacity = reducedMotion ? 0.65 : 0.6 + Math.sin(t * 4.2) * 0.22;
      }
    });

    if (buffModifiers.length === 0 && hazardModifiers.length === 0) return null;

    return (
      <>
        {buffModifiers.length > 0 && (
          <instancedMesh
            ref={buffMeshRef}
            args={[BUFF_MARKER_GEOMETRY, undefined, buffModifiers.length]}
            frustumCulled={false}
            raycast={() => null}
          >
            <meshBasicMaterial
              ref={buffMaterialRef}
              transparent
              opacity={0.72}
              toneMapped={false}
              depthWrite={false}
            />
          </instancedMesh>
        )}
        {hazardModifiers.length > 0 && (
          <instancedMesh
            ref={hazardMeshRef}
            args={[HAZARD_MARKER_GEOMETRY, undefined, hazardModifiers.length]}
            frustumCulled={false}
            raycast={() => null}
          >
            <meshBasicMaterial
              ref={hazardMaterialRef}
              transparent
              opacity={0.65}
              toneMapped={false}
              depthWrite={false}
            />
          </instancedMesh>
        )}
      </>
    );
  },
);
