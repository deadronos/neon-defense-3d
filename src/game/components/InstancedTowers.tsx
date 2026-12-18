import type { ThreeEvent } from '@react-three/fiber';
import React, { useEffect, useState, useRef } from 'react';
import * as THREE from 'three';

import { TowerType } from '../../types';
import type { TowerEntity } from '../../types';
import { lerp } from '../../utils/math';
import { TOWER_CONFIGS } from '../config/towerConfigs';
import { useGameUi, useRenderState } from '../gameContexts';
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion';
import { getTowerStats } from '../utils';

import { createComplexTowerBase, createTurretGeometry } from './instancing/geometryUtils';
import { TEMP_COLOR, ZERO_MATRIX } from './instancing/instancedUtils';
import { useInstancedUpdater } from './instancing/useInstancedUpdater';

const TURRET_TYPES = Object.values(TowerType);
const TOWER_MESH_KEYS = ['base', ...TURRET_TYPES, 'ring', 'range'];
const FIRE_PULSE_DECAY_RATE = 5.0;

const updateTowerBase = (
  index: number,
  tower: TowerEntity,
  dummy: THREE.Object3D,
  baseMesh: THREE.InstancedMesh | undefined,
  colorObj: THREE.Color,
  selectedEntityId: string | null,
  firePulse: number,
) => {
  if (baseMesh == null) return;
  dummy.position.set(tower.position[0], tower.position[1], tower.position[2]);
  dummy.rotation.set(0, 0, 0);
  dummy.scale.set(1, 1, 1);
  dummy.updateMatrix();
  baseMesh.setMatrixAt(index, dummy.matrix);

  if (tower.id === selectedEntityId) {
    TEMP_COLOR.set('#ffffff');
  } else {
    TEMP_COLOR.copy(colorObj).multiplyScalar(1.0 + firePulse * 1.1);
  }
  baseMesh.setColorAt(index, TEMP_COLOR);
};

const updateTowerRing = (
  index: number,
  tower: TowerEntity,
  dummy: THREE.Object3D,
  ringMesh: THREE.InstancedMesh | undefined,
  colorObj: THREE.Color,
  time: number,
  firePulse: number,
  reducedMotion: boolean,
) => {
  if (ringMesh == null) return;
  dummy.position.set(tower.position[0], tower.position[1], tower.position[2]);
  dummy.position.y += 0.8;

  dummy.rotation.set(Math.sin(time + index) * 0.2, time, 0);
  const ringPulse = reducedMotion ? 1 : 1 + firePulse * 0.45;
  const ringScale = (1.0 + Math.sin(time * 2 + index) * 0.1) * ringPulse;
  dummy.scale.set(ringScale, ringScale, ringScale);

  dummy.updateMatrix();
  ringMesh.setMatrixAt(index, dummy.matrix);

  TEMP_COLOR.copy(colorObj).multiplyScalar(0.8 + firePulse * 2.5);
  ringMesh.setColorAt(index, TEMP_COLOR);
};

export const InstancedTowers: React.FC = () => {
  const { setSelectedEntityId, selectedEntityId, gameState } = useGameUi();
  const reducedMotion = usePrefersReducedMotion();
  const [geometry, setGeometry] = useState<{
    base: THREE.BufferGeometry;
    turrets: THREE.BufferGeometry[];
  } | null>(null);

  const colorCache = useRef<Map<string, THREE.Color>>(new Map());
  const lastFiredByIdRef = useRef<Map<string, number>>(new Map());
  const firePulseByIdRef = useRef<Map<string, number>>(new Map());

  const getCachedColor = (colorStr: string) => {
    if (!colorCache.current.has(colorStr)) {
      colorCache.current.set(colorStr, new THREE.Color(colorStr));
    }
    return colorCache.current.get(colorStr)!;
  };

  useEffect(() => {
    const base = createComplexTowerBase();
    const turrets = TURRET_TYPES.map(createTurretGeometry);
    setGeometry({ base, turrets });
    return () => {
      base.dispose();
      for (const turret of turrets) turret.dispose();
    };
  }, []);

  const { setMeshRef } = useInstancedUpdater<TowerEntity>((state) => state.towers, {
    count: 100,
    meshKeys: TOWER_MESH_KEYS,
    compactKeys: TURRET_TYPES,
    updateInstance: (i, tower, dummy, meshes, { time, delta, alpha, renderState }) => {
      const baseColor = TOWER_CONFIGS[tower.type].color;
      const colorObj = getCachedColor(baseColor);

      const prevLastFired = lastFiredByIdRef.current.get(tower.id);
      let firePulse = firePulseByIdRef.current.get(tower.id) ?? 0;
      if (prevLastFired !== undefined && tower.lastFired !== prevLastFired) {
        firePulse = 1;
      }
      lastFiredByIdRef.current.set(tower.id, tower.lastFired);
      const nextPulse =
        firePulse > 0 ? Math.max(0, firePulse - (delta ?? 0.016) * FIRE_PULSE_DECAY_RATE) : 0;
      firePulseByIdRef.current.set(tower.id, nextPulse);

      // Base
      updateTowerBase(i, tower, dummy, meshes.base, colorObj, selectedEntityId, firePulse);

      // Turret
      const turret = meshes[tower.type];
      if (turret) {
        const turretIndex = turret.count++;
        dummy.position.set(tower.position[0], tower.position[1], tower.position[2]);
        dummy.position.y += 0.8;
        const recoilScale = reducedMotion ? 1 : 1 + firePulse * 0.22;
        const scale = (0.5 + tower.level * 0.1) * recoilScale;
        dummy.scale.set(scale, scale, scale);
        const target = renderState.enemiesById.get(tower.targetId ?? '');
        const previous = target
          ? (renderState.previousEnemyPositions.get(target.id) ?? target.position)
          : undefined;
        const angle =
          target && previous
            ? Math.atan2(
                lerp(previous[0], target.position[0], alpha) - tower.position[0],
                lerp(previous[2], target.position[2], alpha) - tower.position[2],
              )
            : time * 0.35;
        dummy.rotation.set(0, angle, 0);
        dummy.updateMatrix();
        turret.setMatrixAt(turretIndex, dummy.matrix);

        TEMP_COLOR.copy(colorObj).multiplyScalar(2.5 + firePulse * 3.0);
        turret.setColorAt(turretIndex, TEMP_COLOR);
      }

      // Ring
      updateTowerRing(i, tower, dummy, meshes.ring, colorObj, time, firePulse, reducedMotion);

      // Range
      if (meshes.range != null) {
        const rangeMesh = meshes.range;
        // default to empty matrix
        rangeMesh.setMatrixAt(i, ZERO_MATRIX);

        if (tower.id === selectedEntityId) {
          const stats = getTowerStats(tower.type, tower.level, {
            upgrades: gameState.upgrades,
            metaUpgrades: gameState.metaProgression?.upgrades,
            activeSynergies: tower.activeSynergies,
          });
          dummy.position.set(tower.position[0], tower.position[1], tower.position[2]);
          dummy.position.y += 0.1;
          dummy.rotation.set(Math.PI / 2, 0, 0);
          dummy.scale.set(stats.range, stats.range, 1);
          dummy.updateMatrix();
          rangeMesh.setMatrixAt(i, dummy.matrix);
          TEMP_COLOR.set('#00ffff');
          rangeMesh.setColorAt(i, TEMP_COLOR);
        }
      }
    },
  });

  const renderStateRef = useRenderState();

  const handlePointerDown = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    if (e.instanceId === undefined) return;
    const towers = renderStateRef.current.towers;
    const tower = towers[e.instanceId];
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    if (tower === undefined) return;
    setSelectedEntityId(tower.id);
  };

  if (!geometry) return null;

  return (
    <group>
      <instancedMesh
        ref={setMeshRef('base')}
        args={[geometry.base, undefined, 100]}
        onPointerDown={handlePointerDown}
        frustumCulled={false}
      >
        <meshBasicMaterial vertexColors toneMapped={false} />
      </instancedMesh>

      {TURRET_TYPES.map((type, index) => (
        <instancedMesh
          key={type}
          ref={setMeshRef(type)}
          args={[geometry.turrets[index], undefined, 100]}
          raycast={() => null}
          frustumCulled={false}
        >
          <meshBasicMaterial vertexColors toneMapped={false} />
        </instancedMesh>
      ))}

      <instancedMesh
        ref={setMeshRef('ring')}
        args={[undefined, undefined, 100]}
        raycast={() => null}
        frustumCulled={false}
      >
        <torusGeometry args={[0.6, 0.05, 8, 32]} />
        <meshBasicMaterial vertexColors toneMapped={false} />
      </instancedMesh>

      <instancedMesh
        ref={setMeshRef('range')}
        args={[undefined, undefined, 100]}
        raycast={() => null}
        frustumCulled={false}
      >
        <torusGeometry args={[1, 0.05, 8, 64]} />
        <meshBasicMaterial color="#00ffff" transparent opacity={0.3} depthWrite={false} />
      </instancedMesh>
    </group>
  );
};
