import { useFrame } from '@react-three/fiber';
import React, { useMemo, useRef } from 'react';
import * as THREE from 'three';

import type { TowerEntity } from '../../types';
import { useRenderState } from '../gameContexts';
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion';
import {
  buildSynergyLinkBuffers,
  createSynergyLinkMaterialParams,
  sameSynergyTopology,
  SYNERGY_LINK_MATERIAL_DEFAULTS,
} from '../render/synergyLinks';

const applyGeometry = (
  geometry: THREE.BufferGeometry,
  towers: readonly TowerEntity[],
  selectedEntityId: string | null,
): void => {
  const { positions, colors, progress, selected } = buildSynergyLinkBuffers(
    towers,
    selectedEntityId,
  );
  // Release the existing GPU attributes before replacing them.
  geometry.dispose();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('aProgress', new THREE.Float32BufferAttribute(progress, 1));
  geometry.setAttribute('aSelected', new THREE.Float32BufferAttribute(selected, 1));
  geometry.computeBoundingSphere();
};

export interface SynergyLinksProps {
  selectedEntityId?: string | null;
}

export const SynergyLinks: React.FC<SynergyLinksProps> = ({ selectedEntityId = null }) => {
  const renderStateRef = useRenderState();
  const reducedMotion = usePrefersReducedMotion();
  const geometryRef = useRef<THREE.BufferGeometry>(null);
  const materialRef = useRef<THREE.ShaderMaterial>(null);
  const previousTowersRef = useRef<readonly TowerEntity[]>([]);
  const previousSelectionRef = useRef<string | null>(selectedEntityId);
  const materialArgs = useMemo<[THREE.ShaderMaterialParameters]>(
    () => [createSynergyLinkMaterialParams()],
    [],
  );

  useFrame(({ clock }) => {
    const geometry = geometryRef.current;
    if (!geometry) return;

    const towers = renderStateRef.current.towers;
    const previousTowers = previousTowersRef.current;
    const topologyChanged =
      towers !== previousTowers && !sameSynergyTopology(previousTowers, towers);
    const selectionChanged = selectedEntityId !== previousSelectionRef.current;
    if (topologyChanged || selectionChanged) {
      applyGeometry(geometry, towers, selectedEntityId);
      previousSelectionRef.current = selectedEntityId;
    }
    previousTowersRef.current = towers;

    const material = materialRef.current;
    if (!material) return;
    const { uniforms } = material;
    uniforms.uTime.value = reducedMotion ? 0 : clock.elapsedTime;
    uniforms.uPulseStrength.value = reducedMotion
      ? 0
      : SYNERGY_LINK_MATERIAL_DEFAULTS.pulseStrength;
  });

  return (
    <lineSegments>
      <bufferGeometry ref={geometryRef} />
      <shaderMaterial ref={materialRef} args={materialArgs} />
    </lineSegments>
  );
};
