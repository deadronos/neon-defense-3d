import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';

import type { EnemyEntity } from '../../types';
import { lerp } from '../../utils/math';
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion';
import { interpolateHeading } from '../render/enemyFacing';
import { HEALTH_BAR_KEYS, HEALTH_BAR_LAYERS } from '../render/healthBars';
import { createGroundDiscMaterial, createNeonMaterial } from '../render/neonMaterial';

import { resolveGroundDiscAttenuation, updateGroundDisc } from './instancing/groundDiscs';
import { TEMP_COLOR, ZERO_MATRIX } from './instancing/instancedUtils';
import { useInstancedUpdater } from './instancing/useInstancedUpdater';

const FLASH_COLOR = new THREE.Color('#ffffff');
const HIT_FLASH_DECAY_RATE = 6.0;
const FIN_FORWARD_OFFSET = 0.95;
const FIN_COLOR_INTENSITY = 3.4;
const GROUND_DISC_RADIUS_FACTOR = 1.9;

const BODY_TYPES = ['Drone', 'Scout', 'Heavy', 'Titan'] as const;
const ENEMY_MESH_KEYS = [...BODY_TYPES, ...HEALTH_BAR_KEYS, 'shield', 'ring', 'fin', 'groundDisc'];
const COMPACT_KEYS = [...BODY_TYPES, ...HEALTH_BAR_KEYS];

const resolveEnemyBaseColor = (enemy: EnemyEntity): string => {
  if (enemy.abilityActiveTimer > 0) return '#ffffff';
  if (enemy.frozen > 0) return '#00ffff';
  return enemy.config.color;
};

const resolveRenderHeading = (
  enemy: EnemyEntity,
  renderState: { previousEnemyHeadings: Map<string, number> },
  alpha: number,
): number => {
  const currentHeading = enemy.heading ?? 0;
  return interpolateHeading(
    renderState.previousEnemyHeadings.get(enemy.id) ?? currentHeading,
    currentHeading,
    alpha,
  );
};

const resolveBodyMesh = (
  meshes: Record<string, THREE.InstancedMesh | undefined>,
  type: EnemyEntity['type'],
): THREE.InstancedMesh | undefined => meshes[type ?? 'Drone'] ?? meshes.Drone;

const EnemyGeometry = ({ type }: { type: (typeof BODY_TYPES)[number] }) => {
  switch (type) {
    case 'Scout':
      return <coneGeometry args={[0.55, 1.85, 4]} />;
    case 'Heavy':
      return <boxGeometry args={[1.6, 1.35, 1.5]} />;
    case 'Titan':
      return <icosahedronGeometry args={[1.15, 0]} />;
    case 'Drone':
      return <dodecahedronGeometry args={[1, 0]} />;
  }
};

const writeHealthBars = (
  enemy: EnemyEntity,
  dummy: THREE.Object3D,
  meshes: Record<string, THREE.InstancedMesh | undefined>,
  cameraQuaternion: THREE.Quaternion,
  px: number,
  py: number,
  pz: number,
  scale: number,
) => {
  const hp = Math.max(0, Math.min(1, enemy.hp / Math.max(1, enemy.maxHp ?? enemy.config.hp)));
  const shield = enemy.maxShield > 0 ? Math.max(0, Math.min(1, enemy.shield / enemy.maxShield)) : 0;
  if (hp < 1 || enemy.maxShield > 0) {
    const width = Math.max(0.65, scale * 2);
    dummy.quaternion.copy(cameraQuaternion);
    for (const layer of HEALTH_BAR_LAYERS) {
      const mesh = meshes[layer.key];
      if (!mesh) continue;
      const fill = layer.key === 'barHp' ? hp : layer.key === 'barShield' ? shield : 1;
      if (fill === 0) continue;
      dummy.position.set(px, py, pz);
      dummy.translateX((-width * (1 - fill)) / 2);
      dummy.translateY(layer.key === 'barShield' ? 0.12 : 0);
      dummy.translateZ(layer.key === 'barTrack' ? 0 : 0.01);
      dummy.scale.set(width * fill, layer.key === 'barTrack' ? 0.09 : 0.055, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(mesh.count++, dummy.matrix);
    }
  }
};

const updateEnemyRing = (
  index: number,
  enemy: EnemyEntity,
  dummy: THREE.Object3D,
  ringMesh: THREE.InstancedMesh | undefined,
  px: number,
  py: number,
  pz: number,
  scale: number,
  time: number,
  hitFlash: number,
  reducedMotion: boolean,
) => {
  if (ringMesh == null) return;
  const ringPulse = reducedMotion ? 1 : 1 + hitFlash * 0.45;
  dummy.position.set(px, py + scale + 0.1, pz);
  dummy.scale.set(scale * 2.0 * ringPulse, scale * 2.0 * ringPulse, scale * 2.0 * ringPulse);
  const spinTime = reducedMotion ? 0 : time;
  dummy.rotation.set(spinTime * 2, spinTime, 0);
  dummy.updateMatrix();
  ringMesh.setMatrixAt(index, dummy.matrix);

  TEMP_COLOR.set(enemy.config.color).multiplyScalar(0.6 + hitFlash * 2.2);
  if (hitFlash > 0) {
    TEMP_COLOR.lerp(FLASH_COLOR, hitFlash * 0.5);
  }
  ringMesh.setColorAt(index, TEMP_COLOR);
};

const updateEnemyFin = (
  index: number,
  enemy: EnemyEntity,
  dummy: THREE.Object3D,
  finMesh: THREE.InstancedMesh | undefined,
  px: number,
  centerY: number,
  pz: number,
  scale: number,
  pulseScale: number,
  heading: number,
  hitFlash: number,
) => {
  if (finMesh == null) return;
  const offset = scale * FIN_FORWARD_OFFSET;
  dummy.position.set(px + Math.sin(heading) * offset, centerY, pz + Math.cos(heading) * offset);
  dummy.rotation.set(0, heading, 0);
  const finScale = scale * pulseScale;
  dummy.scale.set(finScale, finScale, finScale);
  dummy.updateMatrix();
  finMesh.setMatrixAt(index, dummy.matrix);

  TEMP_COLOR.set(resolveEnemyBaseColor(enemy)).multiplyScalar(FIN_COLOR_INTENSITY);
  if (hitFlash > 0) {
    TEMP_COLOR.lerp(FLASH_COLOR, Math.min(1, hitFlash * 0.85)).multiplyScalar(1 + hitFlash * 0.4);
  }
  finMesh.setColorAt(index, TEMP_COLOR);
};

const updateEnemyBody = (
  enemy: EnemyEntity,
  dummy: THREE.Object3D,
  body: THREE.InstancedMesh | undefined,
  px: number,
  centerY: number,
  pz: number,
  scale: number,
  pulseScale: number,
  heading: number,
  hitFlash: number,
) => {
  if (body === undefined) return;
  const bodyIndex = body.count++;
  dummy.position.set(px, centerY, pz);
  dummy.rotation.set(0, heading, 0);
  dummy.scale.set(scale * pulseScale, scale * pulseScale, scale * pulseScale);
  dummy.updateMatrix();
  body.setMatrixAt(bodyIndex, dummy.matrix);

  TEMP_COLOR.set(resolveEnemyBaseColor(enemy)).multiplyScalar(2.5);
  if (hitFlash > 0) {
    TEMP_COLOR.lerp(FLASH_COLOR, Math.min(1, hitFlash * 0.85)).multiplyScalar(1 + hitFlash * 0.75);
  }
  body.setColorAt(bodyIndex, TEMP_COLOR);
};

const updateEnemyShield = (
  index: number,
  enemy: EnemyEntity,
  dummy: THREE.Object3D,
  shieldMesh: THREE.InstancedMesh | undefined,
  px: number,
  centerY: number,
  pz: number,
  scale: number,
) => {
  if (shieldMesh == null) return;
  if (enemy.shield > 0) {
    dummy.position.set(px, centerY, pz);
    dummy.scale.set(scale * 1.5, scale * 1.5, scale * 1.5);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    shieldMesh.setMatrixAt(index, dummy.matrix);

    TEMP_COLOR.set('#00ffff');
    shieldMesh.setColorAt(index, TEMP_COLOR);
  } else {
    shieldMesh.setMatrixAt(index, ZERO_MATRIX);
  }
};

interface HealthBarMeshesProps {
  setMeshRef: (key: string) => (mesh: THREE.InstancedMesh | null) => void;
}

const HealthBarMeshes: React.FC<HealthBarMeshesProps> = ({ setMeshRef }) => (
  <>
    {HEALTH_BAR_LAYERS.map((layer) => (
      <instancedMesh
        key={layer.key}
        ref={setMeshRef(layer.key)}
        args={[undefined, undefined, 1000]}
        frustumCulled={false}
        renderOrder={layer.renderOrder}
      >
        <planeGeometry />
        <meshBasicMaterial
          color={layer.color}
          toneMapped={false}
          transparent={layer.transparent}
          depthTest={layer.depthTest}
          depthWrite={layer.depthWrite}
          opacity={layer.opacity}
          blending={layer.additive ? THREE.AdditiveBlending : THREE.NormalBlending}
        />
      </instancedMesh>
    ))}
  </>
);

export interface InstancedEnemiesProps {
  /** Quality-driven effect density in the [0, 1] range (defaults to full density). */
  effectDensity?: number;
}

const useEnemyResources = (effectDensity: number, reducedMotion: boolean) => {
  const finGeometry = useMemo(() => new THREE.ConeGeometry(0.32, 1.15, 4).rotateX(Math.PI / 2), []);
  const materials = useMemo(
    () => ({
      body: createNeonMaterial(),
      shield: createNeonMaterial({
        transparent: true,
        opacity: 0.3,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        rimStrength: 0.85,
      }),
      groundDisc: createGroundDiscMaterial(),
    }),
    [],
  );
  const groundDiscAttenuation = useMemo(
    () => resolveGroundDiscAttenuation(effectDensity, reducedMotion),
    [effectDensity, reducedMotion],
  );

  useEffect(
    () => () => {
      finGeometry.dispose();
      materials.body.dispose();
      materials.shield.dispose();
      materials.groundDisc.dispose();
    },
    [finGeometry, materials],
  );

  return { finGeometry, materials, groundDiscAttenuation };
};

export const InstancedEnemies: React.FC<InstancedEnemiesProps> = ({ effectDensity = 1 }) => {
  const reducedMotion = usePrefersReducedMotion();
  const { finGeometry, materials, groundDiscAttenuation } = useEnemyResources(
    effectDensity,
    reducedMotion,
  );

  const { setMeshRef } = useInstancedUpdater<EnemyEntity>((state) => state.enemies, {
    count: 1000,
    meshKeys: ENEMY_MESH_KEYS,
    compactKeys: COMPACT_KEYS,
    updateInstance: (
      i,
      enemy,
      dummy,
      meshes,
      { time, delta, alpha, renderState, cameraQuaternion },
    ) => {
      const prev = renderState.previousEnemyPositions.get(enemy.id) ?? enemy.position;
      const px = lerp(prev[0], enemy.position[0], alpha);
      const py = lerp(prev[1], enemy.position[1], alpha);
      const pz = lerp(prev[2], enemy.position[2], alpha);
      const scale = enemy.config.scale ?? 0.4;

      const hitFlash = enemy.hitFlash ?? 0;
      if (hitFlash > 0) {
        enemy.hitFlash = Math.max(0, hitFlash - (delta ?? 0.016) * HIT_FLASH_DECAY_RATE);
      }
      const pulseScale = reducedMotion ? 1 : 1 + hitFlash * 0.24;
      const heading = resolveRenderHeading(enemy, renderState, alpha);
      const centerY = py + scale + 0.1;

      // 1. Body Mesh
      updateEnemyBody(
        enemy,
        dummy,
        resolveBodyMesh(meshes, enemy.type),
        px,
        centerY,
        pz,
        scale,
        pulseScale,
        heading,
        hitFlash,
      );

      updateEnemyFin(
        i,
        enemy,
        dummy,
        meshes.fin,
        px,
        centerY,
        pz,
        scale,
        pulseScale,
        heading,
        hitFlash,
      );

      writeHealthBars(
        enemy,
        dummy,
        meshes,
        cameraQuaternion,
        px,
        py + scale * 2.6 + 0.22,
        pz,
        scale,
      );

      // 2. Shield Mesh
      updateEnemyShield(i, enemy, dummy, meshes.shield, px, centerY, pz, scale);

      // 3. Ring Mesh
      updateEnemyRing(
        i,
        enemy,
        dummy,
        meshes.ring,
        px,
        py,
        pz,
        scale,
        time,
        hitFlash,
        reducedMotion,
      );

      // 4. Ground glow disc
      updateGroundDisc(
        i,
        meshes.groundDisc,
        dummy,
        px,
        py,
        pz,
        scale * GROUND_DISC_RADIUS_FACTOR,
        resolveEnemyBaseColor(enemy),
        reducedMotion ? 1 : 1 + hitFlash * 0.28,
        groundDiscAttenuation,
      );
    },
  });

  return (
    <group>
      {BODY_TYPES.map((type) => (
        <instancedMesh
          key={type}
          ref={setMeshRef(type)}
          args={[undefined, undefined, 1000]}
          material={materials.body}
          frustumCulled={false}
        >
          <EnemyGeometry type={type} />
        </instancedMesh>
      ))}
      <HealthBarMeshes setMeshRef={setMeshRef} />

      <instancedMesh
        ref={setMeshRef('shield')}
        args={[undefined, undefined, 1000]}
        material={materials.shield}
        frustumCulled={false}
      >
        <sphereGeometry args={[1, 16, 16]} />
      </instancedMesh>

      <instancedMesh
        ref={setMeshRef('fin')}
        args={[finGeometry, undefined, 1000]}
        material={materials.body}
        frustumCulled={false}
      />

      <instancedMesh
        ref={setMeshRef('ring')}
        args={[undefined, undefined, 1000]}
        material={materials.body}
        frustumCulled={false}
      >
        <torusGeometry args={[0.7, 0.05, 8, 32]} />
      </instancedMesh>

      <instancedMesh
        ref={setMeshRef('groundDisc')}
        args={[undefined, undefined, 1000]}
        material={materials.groundDisc}
        raycast={() => null}
        frustumCulled={false}
      >
        <circleGeometry args={[1, 24]} />
      </instancedMesh>
    </group>
  );
};
