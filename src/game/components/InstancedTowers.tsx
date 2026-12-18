import type { ThreeEvent } from '@react-three/fiber';
import React, { useEffect, useMemo, useState, useRef } from 'react';
import * as THREE from 'three';

import { TowerType } from '../../types';
import type { TowerEntity } from '../../types';
import { lerp } from '../../utils/math';
import { TOWER_CONFIGS } from '../config/towerConfigs';
import type { GameUiContextProps } from '../contextTypes';
import { useGameUi, useRenderState } from '../gameContexts';
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion';
import { createGroundDiscMaterial, createNeonMaterial } from '../render/neonMaterial';
import { resolveSynergyAccent } from '../render/synergyPalette';
import type { RenderState } from '../renderStateUtils';
import { getTowerStats } from '../utils';

import { createComplexTowerBase, createTurretGeometry } from './instancing/geometryUtils';
import { resolveGroundDiscAttenuation, updateGroundDisc } from './instancing/groundDiscs';
import { TEMP_COLOR, ZERO_MATRIX } from './instancing/instancedUtils';
import { useInstancedUpdater } from './instancing/useInstancedUpdater';
import {
  MUZZLE_SIGNATURES,
  resolveEffectAttenuation,
  type EffectAttenuation,
} from './instancing/weaponSignatures';

const TURRET_TYPES = Object.values(TowerType);
const TOWER_MESH_KEYS = [
  'base',
  ...TURRET_TYPES,
  'ring',
  'tierRing',
  'synergyRing',
  'range',
  'muzzle',
  'groundDisc',
];
const FIRE_PULSE_DECAY_RATE = 5.0;
const TURRET_CENTER_Y = 0.8;
const TOWER_GROUND_OFFSET_Y = 0.5;
const GROUND_DISC_BASE_RADIUS = 1.25;
const TIER_RING_Y_OFFSET = -0.3;
const TIER_RING_BASE_SCALE = 0.92;
const TIER_RING_LEVEL_SCALE = 0.07;
const TIER_RING_BASE_BRIGHTNESS = 1.05;
const TIER_RING_LEVEL_BRIGHTNESS = 0.18;
const SYNERGY_RING_Y_OFFSET = -0.36;
const SYNERGY_RING_LEVEL_SCALE = 0.04;

const getCachedColor = (cache: Map<string, THREE.Color>, colorStr: string): THREE.Color => {
  let color = cache.get(colorStr);
  if (!color) {
    color = new THREE.Color(colorStr);
    cache.set(colorStr, color);
  }
  return color;
};

const updateTowerBase = (
  index: number,
  tower: TowerEntity,
  dummy: THREE.Object3D,
  baseMesh: THREE.InstancedMesh | undefined,
  colorObj: THREE.Color,
  selectedEntityId: string | null,
  firePulse: number,
  pulseStrength: number,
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
    TEMP_COLOR.copy(colorObj).multiplyScalar(1.0 + firePulse * 1.1 * pulseStrength);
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
  pulseStrength: number,
) => {
  if (ringMesh == null) return;
  const level = Math.max(1, tower.level);
  const levelScale = 1 + (level - 1) * 0.06;
  dummy.position.set(tower.position[0], tower.position[1], tower.position[2]);
  dummy.position.y += TURRET_CENTER_Y;

  if (reducedMotion) {
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(levelScale, levelScale, levelScale);
  } else {
    dummy.rotation.set(Math.sin(time + index) * 0.2, time, 0);
    const ringPulse = 1 + firePulse * 0.45 * pulseStrength;
    const ringScale = (1.0 + Math.sin(time * 2 + index) * 0.1) * ringPulse * levelScale;
    dummy.scale.set(ringScale, ringScale, ringScale);
  }

  dummy.updateMatrix();
  ringMesh.setMatrixAt(index, dummy.matrix);

  const levelGlow = 0.75 + (level - 1) * 0.12;
  TEMP_COLOR.copy(colorObj).multiplyScalar(levelGlow + firePulse * 2.5 * pulseStrength);
  ringMesh.setColorAt(index, TEMP_COLOR);
};

const updateTowerTierRing = (
  index: number,
  tower: TowerEntity,
  dummy: THREE.Object3D,
  tierRingMesh: THREE.InstancedMesh | undefined,
  colorObj: THREE.Color,
) => {
  if (tierRingMesh == null) return;
  const level = Math.max(1, tower.level);
  const scale = TIER_RING_BASE_SCALE + (level - 1) * TIER_RING_LEVEL_SCALE;
  dummy.position.set(tower.position[0], tower.position[1] + TIER_RING_Y_OFFSET, tower.position[2]);
  dummy.rotation.set(Math.PI / 2, 0, 0);
  dummy.scale.set(scale, scale, scale);
  dummy.updateMatrix();
  tierRingMesh.setMatrixAt(index, dummy.matrix);

  TEMP_COLOR.copy(colorObj).multiplyScalar(
    TIER_RING_BASE_BRIGHTNESS + (level - 1) * TIER_RING_LEVEL_BRIGHTNESS,
  );
  tierRingMesh.setColorAt(index, TEMP_COLOR);
};

const updateTowerSynergyRing = (
  index: number,
  tower: TowerEntity,
  dummy: THREE.Object3D,
  synergyRingMesh: THREE.InstancedMesh | undefined,
  colorCache: Map<string, THREE.Color>,
  time: number,
  reducedMotion: boolean,
) => {
  if (synergyRingMesh == null) return;
  const accent = resolveSynergyAccent(tower.activeSynergies);
  if (!accent) {
    synergyRingMesh.setMatrixAt(index, ZERO_MATRIX);
    return;
  }

  const level = Math.max(1, tower.level);
  const pulse = reducedMotion ? 1 : 1 + Math.sin(time * 3 + index * 0.9) * 0.06;
  const scale = (1 + (level - 1) * SYNERGY_RING_LEVEL_SCALE) * pulse;
  dummy.position.set(
    tower.position[0],
    tower.position[1] + SYNERGY_RING_Y_OFFSET,
    tower.position[2],
  );
  dummy.rotation.set(Math.PI / 2, 0, 0);
  dummy.scale.set(scale, scale, scale);
  dummy.updateMatrix();
  synergyRingMesh.setMatrixAt(index, dummy.matrix);

  TEMP_COLOR.copy(getCachedColor(colorCache, accent.hex)).multiplyScalar(accent.intensity);
  synergyRingMesh.setColorAt(index, TEMP_COLOR);
};

const advanceTowerPulse = (
  tower: TowerEntity,
  lastFiredById: Map<string, number>,
  firePulseById: Map<string, number>,
  delta: number,
): number => {
  const prevLastFired = lastFiredById.get(tower.id);
  let firePulse = firePulseById.get(tower.id) ?? 0;
  if (prevLastFired !== undefined && tower.lastFired !== prevLastFired) {
    firePulse = 1;
  }
  lastFiredById.set(tower.id, tower.lastFired);
  firePulseById.set(
    tower.id,
    firePulse > 0 ? Math.max(0, firePulse - delta * FIRE_PULSE_DECAY_RATE) : 0,
  );
  return firePulse;
};

const resolveTowerAimAngle = (
  tower: TowerEntity,
  renderState: RenderState,
  alpha: number,
  time: number,
): number => {
  const target = renderState.enemiesById.get(tower.targetId ?? '');
  if (!target) return time * 0.35;
  const previous = renderState.previousEnemyPositions.get(target.id) ?? target.position;
  return Math.atan2(
    lerp(previous[0], target.position[0], alpha) - tower.position[0],
    lerp(previous[2], target.position[2], alpha) - tower.position[2],
  );
};

const updateTowerRange = (
  index: number,
  tower: TowerEntity,
  dummy: THREE.Object3D,
  rangeMesh: THREE.InstancedMesh | undefined,
  selectedEntityId: string | null,
  gameState: GameUiContextProps['gameState'],
) => {
  if (rangeMesh == null) return;
  rangeMesh.setMatrixAt(index, ZERO_MATRIX);
  if (tower.id !== selectedEntityId) return;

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
  rangeMesh.setMatrixAt(index, dummy.matrix);
  TEMP_COLOR.set('#00ffff');
  rangeMesh.setColorAt(index, TEMP_COLOR);
};

const updateTowerMuzzle = (
  index: number,
  tower: TowerEntity,
  dummy: THREE.Object3D,
  muzzleMesh: THREE.InstancedMesh | undefined,
  colorObj: THREE.Color,
  angle: number,
  firePulse: number,
  reducedMotion: boolean,
  attenuation: EffectAttenuation,
) => {
  if (muzzleMesh == null) return;
  if (reducedMotion || firePulse <= 0) {
    muzzleMesh.setMatrixAt(index, ZERO_MATRIX);
    return;
  }

  const signature = MUZZLE_SIGNATURES[tower.type];
  const pulseScale = 0.45 + 0.55 * firePulse;
  const scale = signature.scale;
  dummy.position.set(
    tower.position[0] + Math.sin(angle) * signature.offset,
    tower.position[1] + TURRET_CENTER_Y,
    tower.position[2] + Math.cos(angle) * signature.offset,
  );
  dummy.rotation.set(0, angle, 0);
  dummy.scale.set(
    scale[0] * attenuation.sizeScale * pulseScale,
    scale[1] * attenuation.sizeScale * pulseScale,
    scale[2] * attenuation.sizeScale * pulseScale,
  );
  dummy.updateMatrix();
  muzzleMesh.setMatrixAt(index, dummy.matrix);

  TEMP_COLOR.copy(colorObj).multiplyScalar(
    signature.intensity * (0.4 + 1.6 * firePulse) * attenuation.intensityScale,
  );
  muzzleMesh.setColorAt(index, TEMP_COLOR);
};

export interface InstancedTowersProps {
  /** Quality-driven effect density in the [0, 1] range (defaults to full density). */
  effectDensity?: number;
}

export const InstancedTowers: React.FC<InstancedTowersProps> = ({ effectDensity = 1 }) => {
  const { setSelectedEntityId, selectedEntityId, gameState } = useGameUi();
  const reducedMotion = usePrefersReducedMotion();
  const attenuation = resolveEffectAttenuation(effectDensity, reducedMotion);
  const groundDiscAttenuation = useMemo(
    () => resolveGroundDiscAttenuation(effectDensity, reducedMotion),
    [effectDensity, reducedMotion],
  );
  const pulseStrength = reducedMotion ? 0 : attenuation.sizeScale;
  const [geometry, setGeometry] = useState<{
    base: THREE.BufferGeometry;
    turrets: THREE.BufferGeometry[];
  } | null>(null);
  const materials = useMemo(
    () => ({
      solid: createNeonMaterial(),
      glow: createNeonMaterial({ depthWrite: false, rimStrength: 0.8 }),
      groundDisc: createGroundDiscMaterial(),
    }),
    [],
  );

  const colorCache = useRef<Map<string, THREE.Color>>(new Map());
  const lastFiredByIdRef = useRef<Map<string, number>>(new Map());
  const firePulseByIdRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    const base = createComplexTowerBase();
    const turrets = TURRET_TYPES.map(createTurretGeometry);
    setGeometry({ base, turrets });
    return () => {
      base.dispose();
      for (const turret of turrets) turret.dispose();
    };
  }, []);

  useEffect(
    () => () => {
      materials.solid.dispose();
      materials.glow.dispose();
      materials.groundDisc.dispose();
    },
    [materials],
  );

  const { setMeshRef } = useInstancedUpdater<TowerEntity>((state) => state.towers, {
    count: 100,
    meshKeys: TOWER_MESH_KEYS,
    compactKeys: TURRET_TYPES,
    updateInstance: (i, tower, dummy, meshes, { time, delta, alpha, renderState }) => {
      const baseColor = TOWER_CONFIGS[tower.type].color;
      const colorObj = getCachedColor(colorCache.current, baseColor);

      const firePulse = advanceTowerPulse(
        tower,
        lastFiredByIdRef.current,
        firePulseByIdRef.current,
        delta ?? 0.016,
      );

      // Base
      updateTowerBase(
        i,
        tower,
        dummy,
        meshes.base,
        colorObj,
        selectedEntityId,
        firePulse,
        pulseStrength,
      );

      const angle = resolveTowerAimAngle(tower, renderState, alpha, time);

      // Turret
      const turret = meshes[tower.type];
      if (turret) {
        const turretIndex = turret.count++;
        dummy.position.set(tower.position[0], tower.position[1], tower.position[2]);
        dummy.position.y += TURRET_CENTER_Y;
        const recoil = MUZZLE_SIGNATURES[tower.type].recoil;
        const recoilScale = reducedMotion ? 1 : 1 + firePulse * recoil * attenuation.sizeScale;
        const scale = (0.5 + tower.level * 0.1) * recoilScale;
        dummy.scale.set(scale, scale, scale);
        dummy.rotation.set(0, angle, 0);
        dummy.updateMatrix();
        turret.setMatrixAt(turretIndex, dummy.matrix);

        TEMP_COLOR.copy(colorObj).multiplyScalar(2.5 + firePulse * 3.0 * pulseStrength);
        turret.setColorAt(turretIndex, TEMP_COLOR);
      }

      // Ring
      updateTowerRing(
        i,
        tower,
        dummy,
        meshes.ring,
        colorObj,
        time,
        firePulse,
        reducedMotion,
        pulseStrength,
      );

      // Tier and synergy accents
      updateTowerTierRing(i, tower, dummy, meshes.tierRing, colorObj);
      updateTowerSynergyRing(
        i,
        tower,
        dummy,
        meshes.synergyRing,
        colorCache.current,
        time,
        reducedMotion,
      );

      // Range
      updateTowerRange(i, tower, dummy, meshes.range, selectedEntityId, gameState);

      // Muzzle flash (zero matrix when idle, suppressed under reduced motion)
      updateTowerMuzzle(
        i,
        tower,
        dummy,
        meshes.muzzle,
        colorObj,
        angle,
        firePulse,
        reducedMotion,
        attenuation,
      );

      // Ground glow disc
      updateGroundDisc(
        i,
        meshes.groundDisc,
        dummy,
        tower.position[0],
        Math.max(0, tower.position[1] - TOWER_GROUND_OFFSET_Y),
        tower.position[2],
        GROUND_DISC_BASE_RADIUS + tower.level * 0.08,
        colorObj,
        reducedMotion ? 1 : 1 + firePulse * 0.22 * attenuation.sizeScale,
        groundDiscAttenuation,
      );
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
        material={materials.solid}
        onPointerDown={handlePointerDown}
        frustumCulled={false}
      />

      {TURRET_TYPES.map((type, index) => (
        <instancedMesh
          key={type}
          ref={setMeshRef(type)}
          args={[geometry.turrets[index], undefined, 100]}
          material={materials.solid}
          raycast={() => null}
          frustumCulled={false}
        />
      ))}

      <instancedMesh
        ref={setMeshRef('ring')}
        args={[undefined, undefined, 100]}
        material={materials.solid}
        raycast={() => null}
        frustumCulled={false}
      >
        <torusGeometry args={[0.6, 0.05, 8, 32]} />
      </instancedMesh>

      <instancedMesh
        ref={setMeshRef('tierRing')}
        args={[undefined, undefined, 100]}
        material={materials.solid}
        raycast={() => null}
        frustumCulled={false}
      >
        <torusGeometry args={[0.72, 0.04, 8, 32]} />
      </instancedMesh>

      <instancedMesh
        ref={setMeshRef('synergyRing')}
        args={[undefined, undefined, 100]}
        material={materials.glow}
        raycast={() => null}
        frustumCulled={false}
      >
        <torusGeometry args={[0.9, 0.035, 8, 40]} />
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

      <instancedMesh
        ref={setMeshRef('muzzle')}
        args={[undefined, undefined, 100]}
        material={materials.glow}
        raycast={() => null}
        frustumCulled={false}
      >
        <octahedronGeometry args={[0.5, 0]} />
      </instancedMesh>

      <instancedMesh
        ref={setMeshRef('groundDisc')}
        args={[undefined, undefined, 100]}
        material={materials.groundDisc}
        raycast={() => null}
        frustumCulled={false}
      >
        <circleGeometry args={[1, 24]} />
      </instancedMesh>
    </group>
  );
};
