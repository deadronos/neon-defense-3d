import { useFrame } from '@react-three/fiber';
import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';

import { useGameSpeed, useRenderState, useUiSelector } from '../gameContexts';
import {
  resolveTrailOffsetGenerator,
  writeTrailOffset,
  type TrailOffsetGenerator,
  type TrailOffsetScratch,
} from '../render/trailOffsets';

import { ensureInstanceColor, TEMP_COLOR } from './instancing/instancedUtils';
import { ParticlePool } from './instancing/ParticlePool';

const spawnIntervalSeconds = 0.05;
const pruneIntervalSeconds = 1;

const pruneStaleTrailEntries = (
  now: number,
  lastPruneTime: number,
  activeEnemyIds: ReadonlySet<string>,
  lastSpawnByEnemyId: Map<string, number>,
  trailOffsetsByEnemyId: Map<string, TrailOffsetGenerator>,
): number => {
  if (now - lastPruneTime < pruneIntervalSeconds) return lastPruneTime;

  for (const id of lastSpawnByEnemyId.keys()) {
    if (!activeEnemyIds.has(id)) {
      lastSpawnByEnemyId.delete(id);
    }
  }
  for (const id of trailOffsetsByEnemyId.keys()) {
    if (!activeEnemyIds.has(id)) {
      trailOffsetsByEnemyId.delete(id);
    }
  }
  return now;
};

export const InstancedTrails: React.FC = () => {
  const gameStatus = useUiSelector((state) => state.ui.gameStatus);
  const gameSpeed = useGameSpeed();
  const renderStateRef = useRenderState();
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const count = 10000;
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const colorHelper = useMemo(() => new THREE.Color(), []);
  const trailOffsetScratch = useMemo<TrailOffsetScratch>(() => ({ x: 0, y: 0, z: 0 }), []);

  const lastSpawnByEnemyIdRef = useRef<Map<string, number>>(new Map());
  const trailOffsetsByEnemyIdRef = useRef<Map<string, TrailOffsetGenerator>>(new Map());
  const activeEnemyIdsRef = useRef<Set<string>>(new Set());
  const lastPruneTimeRef = useRef(0);

  const [pool] = useState(() => new ParticlePool(count));

  useLayoutEffect(() => {
    if (!meshRef.current) return;
    ensureInstanceColor(meshRef.current, count);
    meshRef.current.count = 0;
  }, [count]);

  useFrame((state, delta) => {
    if (!meshRef.current || gameStatus !== 'playing' || gameSpeed === 0) return;

    const now = state.clock.elapsedTime;
    const lastSpawnByEnemyId = lastSpawnByEnemyIdRef.current;
    const trailOffsetsByEnemyId = trailOffsetsByEnemyIdRef.current;
    const activeEnemyIds = activeEnemyIdsRef.current;
    activeEnemyIds.clear();

    const enemies = renderStateRef.current.enemies;

    for (const enemy of enemies) {
      activeEnemyIds.add(enemy.id);
      const last = lastSpawnByEnemyId.get(enemy.id) ?? -Infinity;
      if (now - last < spawnIntervalSeconds) continue;
      lastSpawnByEnemyId.set(enemy.id, now);

      colorHelper.set(enemy.config.color);

      const offsetGenerator = resolveTrailOffsetGenerator(trailOffsetsByEnemyId, enemy.id);
      writeTrailOffset(offsetGenerator, trailOffsetScratch);

      pool.activateParticle(
        enemy.position[0] + trailOffsetScratch.x,
        enemy.position[1] + 0.5 + trailOffsetScratch.y,
        enemy.position[2] + trailOffsetScratch.z,
        0,
        0,
        0,
        colorHelper.r,
        colorHelper.g,
        colorHelper.b,
        0.25,
        0.5,
        enemy.id,
      );
    }

    lastPruneTimeRef.current = pruneStaleTrailEntries(
      now,
      lastPruneTimeRef.current,
      activeEnemyIds,
      lastSpawnByEnemyId,
      trailOffsetsByEnemyId,
    );

    for (let listPos = 0; listPos < pool.activeListSize;) {
      const i = pool.activeList[listPos];

      pool.life[i] -= delta;
      if (pool.life[i] <= 0) {
        pool.deactivateParticle(i);
        continue;
      }

      dummy.position.set(pool.position[i * 3], pool.position[i * 3 + 1], pool.position[i * 3 + 2]);

      const lifeRatio = pool.life[i] / pool.maxLife[i];
      const s = pool.scale[i] * lifeRatio;

      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      meshRef.current.setMatrixAt(listPos, dummy.matrix);

      TEMP_COLOR.setRGB(pool.color[i * 3], pool.color[i * 3 + 1], pool.color[i * 3 + 2]);
      meshRef.current.setColorAt(listPos, TEMP_COLOR);

      listPos++;
    }

    meshRef.current.count = pool.activeListSize;
    if (pool.activeListSize > 0) {
      const { instanceMatrix, instanceColor } = meshRef.current;
      instanceMatrix.clearUpdateRanges();
      instanceMatrix.addUpdateRange(0, pool.activeListSize * instanceMatrix.itemSize);
      instanceMatrix.needsUpdate = true;
      if (instanceColor) {
        instanceColor.clearUpdateRanges();
        instanceColor.addUpdateRange(0, pool.activeListSize * instanceColor.itemSize);
        instanceColor.needsUpdate = true;
      }
    }
  });

  return (
    <instancedMesh ref={meshRef} frustumCulled={false} args={[undefined, undefined, count]}>
      <boxGeometry args={[1, 1, 1]} />
      <meshBasicMaterial
        transparent
        depthWrite={false}
        opacity={0.4}
        toneMapped={false}
        vertexColors
      />
    </instancedMesh>
  );
};
