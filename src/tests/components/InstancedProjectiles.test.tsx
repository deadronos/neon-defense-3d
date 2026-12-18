import { render } from '@testing-library/react';
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ensureInstanceColor } from '../../game/components/instancing/instancedUtils';
import type { InstancedUpdaterOptions } from '../../game/components/instancing/useInstancedUpdater';
import {
  PROJECTILE_CAPACITY,
  PROJECTILE_TYPES,
  createProjectileGeometry,
} from '../../game/components/instancing/weaponSignatures';
import { InstancedProjectiles } from '../../game/components/Projectiles';
import { createInitialRenderState } from '../../game/renderStateUtils';
import { TowerType, type ProjectileEntity } from '../../types';

const mockState = vi.hoisted(() => ({
  reducedMotion: false,
  options: undefined as InstancedUpdaterOptions<ProjectileEntity> | undefined,
}));

vi.mock('../../game/hooks/usePrefersReducedMotion', () => ({
  usePrefersReducedMotion: () => mockState.reducedMotion,
}));

vi.mock('../../game/components/instancing/useInstancedUpdater', () => ({
  useInstancedUpdater: (
    _selector: (state: unknown) => ProjectileEntity[],
    options: InstancedUpdaterOptions<ProjectileEntity>,
  ) => {
    mockState.options = options;
    return { setMeshRef: () => undefined };
  },
}));

const CAPACITY = 8;
type MeshRecord = Record<TowerType, THREE.InstancedMesh>;

const makeMeshes = (): MeshRecord => {
  const meshes = {} as MeshRecord;
  for (const type of PROJECTILE_TYPES) {
    const mesh = new THREE.InstancedMesh(
      createProjectileGeometry(type),
      new THREE.MeshBasicMaterial(),
      CAPACITY,
    );
    ensureInstanceColor(mesh, CAPACITY);
    mesh.count = 0;
    meshes[type] = mesh;
  }
  return meshes;
};

const resetCounts = (meshes: MeshRecord) => {
  for (const mesh of Object.values(meshes)) {
    mesh.count = 0;
  }
};

const disposeMeshes = (meshes: MeshRecord) => {
  for (const mesh of Object.values(meshes)) {
    mesh.geometry.dispose();
    (mesh.material as THREE.Material).dispose();
  }
};

const makeProjectile = (overrides: Partial<ProjectileEntity> = {}): ProjectileEntity => ({
  id: 'p1',
  startPos: [0, 0, 0],
  position: [2, 0, 0],
  targetId: null,
  speed: 10,
  progress: 0.5,
  damage: 1,
  color: '#ffffff',
  ...overrides,
});

const makeContext = (renderState: ReturnType<typeof createInitialRenderState>, alpha = 0) => ({
  time: 0,
  alpha,
  cameraQuaternion: new THREE.Quaternion(),
  renderState,
});

beforeEach(() => {
  mockState.reducedMotion = false;
  mockState.options = undefined;
});

afterEach(() => {
  mockState.reducedMotion = false;
});

describe('InstancedProjectiles per-weapon batches', () => {
  it('renders one fixed compact batch per tower type', () => {
    const { container, unmount } = render(<InstancedProjectiles />);

    expect(mockState.options?.count).toBe(PROJECTILE_CAPACITY);
    expect(mockState.options?.meshKeys).toEqual([...PROJECTILE_TYPES]);
    expect(mockState.options?.compactKeys).toEqual(PROJECTILE_TYPES);
    expect(container.querySelectorAll('instancedmesh')).toHaveLength(PROJECTILE_TYPES.length);

    unmount();
  });

  it('routes projectiles to type batches, falls back to Basic, and interpolates positions', () => {
    render(<InstancedProjectiles />);
    const update = mockState.options?.updateInstance;
    expect(update).toBeDefined();
    const meshes = makeMeshes();
    const renderState = createInitialRenderState();
    const dummy = new THREE.Object3D();
    const matrix = new THREE.Matrix4();
    const position = new THREE.Vector3();
    const quaternion = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const color = new THREE.Color();

    try {
      renderState.previousProjectilePositions.set('legacy', [0, 0, 0]);
      update?.(
        0,
        makeProjectile({ id: 'legacy', position: [2, 0, 0] }),
        dummy,
        meshes,
        makeContext(renderState, 0.5),
      );

      expect(meshes[TowerType.Basic].count).toBe(1);
      expect(meshes[TowerType.Rapid].count).toBe(0);
      meshes[TowerType.Basic].getMatrixAt(0, matrix);
      matrix.decompose(position, quaternion, scale);
      expect(position.x).toBeCloseTo(1);
      expect(scale.x).toBeCloseTo(0.3);
      meshes[TowerType.Basic].getColorAt(0, color);
      expect(color.r).toBeCloseTo(3);

      update?.(
        1,
        makeProjectile({ id: 's1', weaponType: TowerType.Sniper }),
        dummy,
        meshes,
        makeContext(renderState),
      );
      update?.(
        2,
        makeProjectile({ id: 'r1', weaponType: TowerType.Rapid }),
        dummy,
        meshes,
        makeContext(renderState),
      );
      update?.(
        3,
        makeProjectile({ id: 's2', weaponType: TowerType.Sniper }),
        dummy,
        meshes,
        makeContext(renderState),
      );

      expect(meshes[TowerType.Basic].count).toBe(1);
      expect(meshes[TowerType.Sniper].count).toBe(2);
      expect(meshes[TowerType.Rapid].count).toBe(1);
      expect(meshes[TowerType.Cryo].count).toBe(0);
      expect(meshes[TowerType.Missile].count).toBe(0);
    } finally {
      disposeMeshes(meshes);
    }
  });

  it('orients elongated projectiles along travel and keeps orbs upright', () => {
    render(<InstancedProjectiles />);
    const update = mockState.options?.updateInstance;
    const meshes = makeMeshes();
    const renderState = createInitialRenderState();
    const dummy = new THREE.Object3D();
    const matrix = new THREE.Matrix4();
    const position = new THREE.Vector3();
    const quaternion = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const forward = new THREE.Vector3();

    try {
      renderState.previousProjectilePositions.set('s1', [0, 0, 0]);
      update?.(
        0,
        makeProjectile({ id: 's1', weaponType: TowerType.Sniper, position: [4, 0, 0] }),
        dummy,
        meshes,
        makeContext(renderState),
      );
      meshes[TowerType.Sniper].getMatrixAt(0, matrix);
      matrix.decompose(position, quaternion, scale);
      forward.set(0, 0, 1).applyQuaternion(quaternion);
      expect(forward.x).toBeCloseTo(1);
      expect(forward.y).toBeCloseTo(0);
      expect(forward.z).toBeCloseTo(0);

      renderState.previousProjectilePositions.set('b1', [0, 0, 0]);
      update?.(
        1,
        makeProjectile({ id: 'b1', position: [4, 0, 0] }),
        dummy,
        meshes,
        makeContext(renderState),
      );
      meshes[TowerType.Basic].getMatrixAt(0, matrix);
      matrix.decompose(position, quaternion, scale);
      forward.set(0, 0, 1).applyQuaternion(quaternion);
      expect(forward.z).toBeCloseTo(1);

      // Zero travel delta falls back to the last target direction.
      update?.(
        2,
        makeProjectile({
          id: 's2',
          weaponType: TowerType.Sniper,
          position: [1, 0, 1],
          lastTargetPosition: [1, 0, -3],
        }),
        dummy,
        meshes,
        makeContext(renderState),
      );
      meshes[TowerType.Sniper].getMatrixAt(1, matrix);
      matrix.decompose(position, quaternion, scale);
      forward.set(0, 0, 1).applyQuaternion(quaternion);
      expect(forward.z).toBeCloseTo(-1);
    } finally {
      disposeMeshes(meshes);
    }
  });
});

describe('InstancedProjectiles quality attenuation', () => {
  it('attenuates projectile size, length, and glow for low quality and reduced motion', () => {
    const meshes = makeMeshes();
    const renderState = createInitialRenderState();
    const dummy = new THREE.Object3D();
    const matrix = new THREE.Matrix4();
    const position = new THREE.Vector3();
    const quaternion = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const color = new THREE.Color();
    const sniper = makeProjectile({ weaponType: TowerType.Sniper, position: [1, 1, 1] });

    const readSniper = () => {
      resetCounts(meshes);
      mockState.options?.updateInstance(0, sniper, dummy, meshes, makeContext(renderState));
      const mesh = meshes[TowerType.Sniper];
      mesh.getMatrixAt(0, matrix);
      matrix.decompose(position, quaternion, scale);
      mesh.getColorAt(0, color);
      return { count: mesh.count, sx: scale.x, sz: scale.z, r: color.r };
    };

    try {
      const { rerender, unmount } = render(<InstancedProjectiles />);
      const full = readSniper();

      mockState.reducedMotion = true;
      rerender(<InstancedProjectiles />);
      const reduced = readSniper();

      mockState.reducedMotion = false;
      rerender(<InstancedProjectiles effectDensity={0.25} />);
      const lowQuality = readSniper();

      expect(full.count).toBe(1);
      expect(reduced.count).toBe(1);
      expect(lowQuality.count).toBe(1);
      expect(reduced.sz).toBeLessThan(full.sz);
      expect(reduced.r).toBeLessThan(full.r);
      expect(lowQuality.sx).toBeLessThan(full.sx);
      expect(lowQuality.sz).toBeLessThan(full.sz);
      expect(lowQuality.r).toBeLessThan(full.r);
      expect(reduced.sx).toBeCloseTo(full.sx);

      unmount();
    } finally {
      disposeMeshes(meshes);
    }
  });
});
