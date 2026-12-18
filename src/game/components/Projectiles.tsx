import React, { useEffect, useState } from 'react';

import type { ProjectileEntity } from '../../types';
import { TowerType } from '../../types';
import { lerp } from '../../utils/math';
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion';
import { createNeonMaterial } from '../render/neonMaterial';

import { TEMP_COLOR } from './instancing/instancedUtils';
import { useInstancedUpdater } from './instancing/useInstancedUpdater';
import {
  PROJECTILE_CAPACITY,
  PROJECTILE_SIGNATURES,
  PROJECTILE_TYPES,
  alignProjectileToTravel,
  createProjectileGeometries,
  resolveEffectAttenuation,
} from './instancing/weaponSignatures';

const PROJECTILE_MESH_KEYS = [...PROJECTILE_TYPES];

export interface InstancedProjectilesProps {
  /** Quality-driven effect density in the [0, 1] range (defaults to full density). */
  effectDensity?: number;
}

export const InstancedProjectiles: React.FC<InstancedProjectilesProps> = ({
  effectDensity = 1,
}) => {
  const reducedMotion = usePrefersReducedMotion();
  const [geometries] = useState(() => createProjectileGeometries());
  const [material] = useState(() => createNeonMaterial({ rimStrength: 0.85, rimPower: 2.0 }));

  useEffect(
    () => () => {
      for (const geometry of Object.values(geometries)) {
        geometry.dispose();
      }
      material.dispose();
    },
    [geometries, material],
  );

  const attenuation = resolveEffectAttenuation(effectDensity, reducedMotion);

  const { setMeshRef } = useInstancedUpdater<ProjectileEntity>((state) => state.projectiles, {
    count: PROJECTILE_CAPACITY,
    meshKeys: PROJECTILE_MESH_KEYS,
    compactKeys: PROJECTILE_TYPES,
    updateInstance: (_i, proj, dummy, meshes, { alpha, renderState }) => {
      const weaponType = proj.weaponType ?? TowerType.Basic;
      const mesh = meshes[weaponType];
      if (mesh == null) return;

      const instanceIndex = mesh.count;
      if (instanceIndex >= PROJECTILE_CAPACITY) return;

      const signature = PROJECTILE_SIGNATURES[weaponType];
      const previous = renderState.previousProjectilePositions.get(proj.id) ?? proj.position;
      const px = lerp(previous[0], proj.position[0], alpha);
      const py = lerp(previous[1], proj.position[1], alpha);
      const pz = lerp(previous[2], proj.position[2], alpha);

      dummy.position.set(px, py, pz);
      alignProjectileToTravel(
        dummy,
        previous,
        proj.position,
        proj.lastTargetPosition,
        signature.orientToTravel,
      );
      const sizeScale = attenuation.sizeScale;
      const zScale = signature.orientToTravel ? attenuation.lengthScale : sizeScale;
      dummy.scale.set(
        signature.scale[0] * sizeScale,
        signature.scale[1] * sizeScale,
        signature.scale[2] * zScale,
      );
      dummy.updateMatrix();

      mesh.setMatrixAt(instanceIndex, dummy.matrix);
      TEMP_COLOR.set(proj.color || '#ff00ff').multiplyScalar(
        signature.intensity * attenuation.intensityScale,
      );
      mesh.setColorAt(instanceIndex, TEMP_COLOR);
      mesh.count = instanceIndex + 1;
    },
  });

  return (
    <>
      {PROJECTILE_TYPES.map((type) => (
        <instancedMesh
          key={type}
          ref={setMeshRef(type)}
          args={[geometries[type], undefined, PROJECTILE_CAPACITY]}
          material={material}
          frustumCulled={false}
        />
      ))}
    </>
  );
};
