import { useFrame } from '@react-three/fiber';
import React, { useMemo, useRef } from 'react';
import * as THREE from 'three';

import { useRenderState } from '../gameContexts';
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion';

import { spawnEffectParticles, type RandomSource, type ShockwaveSpawn } from './effects/spawners';
import { ensureInstanceColor, TEMP_COLOR } from './instancing/instancedUtils';
import { ParticlePool } from './instancing/ParticlePool';

const MAX_SHOCKWAVES = 64;
const SHOCKWAVE_ROTATION_X = -Math.PI / 2;
const SHOCKWAVE_Y_OFFSET = 0.08;

interface ShockwaveBuffers {
  life: Float32Array;
  maxLife: Float32Array;
  delay: Float32Array;
  intensity: Float32Array;
  x: Float32Array;
  y: Float32Array;
  z: Float32Array;
  r: Float32Array;
  g: Float32Array;
  b: Float32Array;
  maxScale: Float32Array;
  cursor: number;
}

const syncInstancedBufferRanges = (mesh: THREE.InstancedMesh, count: number) => {
  mesh.count = count;
  if (count <= 0) return;
  const { instanceMatrix, instanceColor } = mesh;
  instanceMatrix.clearUpdateRanges();
  instanceMatrix.addUpdateRange(0, count * instanceMatrix.itemSize);
  instanceMatrix.needsUpdate = true;
  if (instanceColor) {
    instanceColor.clearUpdateRanges();
    instanceColor.addUpdateRange(0, count * instanceColor.itemSize);
    instanceColor.needsUpdate = true;
  }
};

const updateShockwaveRings = (
  shockwaveMesh: THREE.InstancedMesh | null,
  shockwaves: ShockwaveBuffers,
  dummy: THREE.Object3D,
  delta: number,
  reducedMotion: boolean,
) => {
  if (!shockwaveMesh) return;
  let swCount = 0;
  for (let i = 0; i < MAX_SHOCKWAVES; i++) {
    if (shockwaves.life[i] <= 0) continue;

    let step = delta;
    if (shockwaves.delay[i] > 0) {
      const skip = Math.min(step, shockwaves.delay[i]);
      shockwaves.delay[i] -= skip;
      step -= skip;
      if (step <= 0) continue;
    }

    shockwaves.life[i] -= step;
    if (shockwaves.life[i] <= 0) {
      shockwaves.life[i] = 0;
      continue;
    }

    const remaining = shockwaves.life[i] / shockwaves.maxLife[i];
    const progress = 1 - remaining;
    const easeOut = 1 - (1 - progress) * (1 - progress);
    const ringScale = reducedMotion
      ? shockwaves.maxScale[i] * 0.7
      : shockwaves.maxScale[i] * (0.25 + 0.85 * easeOut);

    dummy.position.set(shockwaves.x[i], shockwaves.y[i], shockwaves.z[i]);
    dummy.rotation.set(SHOCKWAVE_ROTATION_X, 0, 0);
    dummy.scale.set(ringScale, ringScale, 1);
    dummy.updateMatrix();
    shockwaveMesh.setMatrixAt(swCount, dummy.matrix);

    const intensity = remaining * shockwaves.intensity[i];
    TEMP_COLOR.setRGB(
      shockwaves.r[i] * intensity,
      shockwaves.g[i] * intensity,
      shockwaves.b[i] * intensity,
    );
    shockwaveMesh.setColorAt(swCount, TEMP_COLOR);
    swCount++;
  }
  syncInstancedBufferRanges(shockwaveMesh, swCount);
};

const enqueueShockwaves = (
  shockwaves: ShockwaveBuffers,
  rings: readonly ShockwaveSpawn[],
  position: readonly [number, number, number],
) => {
  for (const ring of rings) {
    const idx = shockwaves.cursor;
    shockwaves.cursor = (idx + 1) % MAX_SHOCKWAVES;
    shockwaves.life[idx] = ring.duration;
    shockwaves.maxLife[idx] = ring.duration;
    shockwaves.delay[idx] = ring.delay;
    shockwaves.intensity[idx] = ring.intensity;
    shockwaves.x[idx] = position[0];
    shockwaves.y[idx] = position[1] + SHOCKWAVE_Y_OFFSET;
    shockwaves.z[idx] = position[2];
    TEMP_COLOR.set(ring.colorHex);
    shockwaves.r[idx] = TEMP_COLOR.r;
    shockwaves.g[idx] = TEMP_COLOR.g;
    shockwaves.b[idx] = TEMP_COLOR.b;
    shockwaves.maxScale[idx] = ring.maxScale;
  }
};

export const InstancedExplosions: React.FC<{
  remove: (id: string) => void;
  particleDensity?: number;
  /** Optional random source forwarded to effect spawners for deterministic variation. */
  random?: RandomSource;
}> = ({ remove, particleDensity = 1, random }) => {
  const renderStateRef = useRenderState();
  const reducedMotion = usePrefersReducedMotion();
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const shockwaveRef = useRef<THREE.InstancedMesh>(null);
  const count = 2000;
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const processedRef = useRef<Set<string>>(new Set());
  const activeEffectIdsRef = useRef<Set<string>>(new Set());
  const [pool] = React.useState(() => new ParticlePool(count));

  // Pre-allocated SOA buffers for shockwave glow rings (zero per-frame allocations)
  const shockwaves = useMemo<ShockwaveBuffers>(
    () => ({
      life: new Float32Array(MAX_SHOCKWAVES),
      maxLife: new Float32Array(MAX_SHOCKWAVES),
      delay: new Float32Array(MAX_SHOCKWAVES),
      intensity: new Float32Array(MAX_SHOCKWAVES),
      x: new Float32Array(MAX_SHOCKWAVES),
      y: new Float32Array(MAX_SHOCKWAVES),
      z: new Float32Array(MAX_SHOCKWAVES),
      r: new Float32Array(MAX_SHOCKWAVES),
      g: new Float32Array(MAX_SHOCKWAVES),
      b: new Float32Array(MAX_SHOCKWAVES),
      maxScale: new Float32Array(MAX_SHOCKWAVES),
      cursor: 0,
    }),
    [],
  );

  React.useLayoutEffect(() => {
    if (meshRef.current) {
      ensureInstanceColor(meshRef.current, count);
      meshRef.current.count = 0;
    }
    if (shockwaveRef.current) {
      ensureInstanceColor(shockwaveRef.current, MAX_SHOCKWAVES);
      shockwaveRef.current.count = 0;
    }
  }, [count]);

  useFrame((_, delta) => {
    const particleMesh = meshRef.current;
    if (!particleMesh) return;

    const effects = renderStateRef.current.effects;

    for (const effect of effects) {
      if (processedRef.current.has(effect.id)) continue;
      processedRef.current.add(effect.id);
      const result = spawnEffectParticles(pool, {
        kind: effect.type,
        position: effect.position,
        color: effect.color,
        effectId: effect.id,
        duration: effect.duration,
        scale: effect.scale,
        density: particleDensity,
        reducedMotion,
        random,
      });
      enqueueShockwaves(shockwaves, result.shockwaves, effect.position);
    }

    const activeEffectIds = activeEffectIdsRef.current;
    activeEffectIds.clear();

    for (let listPos = 0; listPos < pool.activeListSize;) {
      const i = pool.activeList[listPos];

      pool.life[i] -= delta;

      if (pool.life[i] <= 0) {
        pool.deactivateParticle(i);
        continue;
      }

      pool.position[i * 3] += pool.velocity[i * 3] * delta;
      pool.position[i * 3 + 1] += pool.velocity[i * 3 + 1] * delta;
      pool.position[i * 3 + 2] += pool.velocity[i * 3 + 2] * delta;

      dummy.position.set(pool.position[i * 3], pool.position[i * 3 + 1], pool.position[i * 3 + 2]);
      dummy.rotation.set(0, 0, 0);

      const s = Math.max(0, pool.scale[i] * (pool.life[i] / pool.maxLife[i]));
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();

      particleMesh.setMatrixAt(listPos, dummy.matrix);
      TEMP_COLOR.setRGB(pool.color[i * 3], pool.color[i * 3 + 1], pool.color[i * 3 + 2]);
      particleMesh.setColorAt(listPos, TEMP_COLOR);

      const effectId = pool.associatedEffectId[i];
      if (effectId) activeEffectIds.add(effectId);

      listPos++;
    }

    syncInstancedBufferRanges(particleMesh, pool.activeListSize);
    updateShockwaveRings(shockwaveRef.current, shockwaves, dummy, delta, reducedMotion);

    for (const e of effects) {
      if (processedRef.current.has(e.id) && !activeEffectIds.has(e.id)) {
        remove(e.id);
        processedRef.current.delete(e.id);
      }
    }
  });

  return (
    <group>
      <instancedMesh ref={meshRef} frustumCulled={false} args={[undefined, undefined, count]}>
        <boxGeometry args={[0.5, 0.5, 0.5]} />
        <meshBasicMaterial toneMapped={false} vertexColors />
      </instancedMesh>
      <instancedMesh
        ref={shockwaveRef}
        frustumCulled={false}
        args={[undefined, undefined, MAX_SHOCKWAVES]}
      >
        <ringGeometry args={[0.72, 1.0, 32]} />
        <meshBasicMaterial
          toneMapped={false}
          vertexColors
          transparent
          opacity={0.85}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </instancedMesh>
    </group>
  );
};
