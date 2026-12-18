import { render } from '@testing-library/react';
import * as THREE from 'three';
import { beforeEach, expect, it, vi } from 'vitest';

import { InstancedTowers } from '../../game/components/InstancedTowers';
import type { InstancedUpdaterOptions } from '../../game/components/instancing/useInstancedUpdater';
import { MUZZLE_SIGNATURES } from '../../game/components/instancing/weaponSignatures';
import { TOWER_CONFIGS } from '../../game/config/towerConfigs';
import type { EngineEnemy, EngineTower } from '../../game/engine/types';
import { createInitialRenderState, syncRenderState } from '../../game/renderStateUtils';
import { createInitialRuntimeState } from '../../game/stores/runtimeReducer';
import { SynergyType, TowerType, type TowerEntity } from '../../types';

const mockState = vi.hoisted(() => ({
  reducedMotion: false,
  options: undefined as InstancedUpdaterOptions<TowerEntity> | undefined,
}));

const renderState = createInitialRenderState();

vi.mock('../../game/components/instancing/useInstancedUpdater', () => ({
  useInstancedUpdater: (
    _select: (state: typeof renderState) => TowerEntity[],
    options: InstancedUpdaterOptions<TowerEntity>,
  ) => {
    mockState.options = options;
    return { setMeshRef: () => undefined };
  },
}));

vi.mock('../../game/gameContexts', () => ({
  useGameUi: () => ({ selectedEntityId: 'sniper', gameState: { upgrades: {} } }),
  useRenderState: () => ({ current: renderState }),
}));

vi.mock('../../game/hooks/usePrefersReducedMotion', () => ({
  usePrefersReducedMotion: () => mockState.reducedMotion,
}));

beforeEach(() => {
  mockState.reducedMotion = false;
  mockState.options = undefined;
  Object.assign(renderState, createInitialRenderState());
});

const syncTargetEnemy = () => {
  const enemy: EngineEnemy = { id: 'e1', type: 'Drone', pathIndex: 0, progress: 0, hp: 100 };
  syncRenderState(
    { ...createInitialRuntimeState().engine, enemies: [enemy], towers: [] },
    renderState,
    {
      enemyTypeMap: new Map(),
      pathWaypoints: [
        [7, 1],
        [7, 1],
      ],
      tileSize: 2,
    },
  );
};

const makeTower = (overrides: Partial<TowerEntity> & Pick<TowerEntity, 'id'>): TowerEntity => ({
  type: TowerType.Sniper,
  gridPos: [6, 1],
  position: [12, 0.5, 2],
  lastFired: 0,
  targetId: 'e1',
  targetingMode: 'first',
  level: 1,
  ...overrides,
});

const makeMuzzleMesh = () =>
  new THREE.InstancedMesh(new THREE.OctahedronGeometry(), new THREE.MeshBasicMaterial(), 4);

const makeTurretMesh = () =>
  new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 4);

const disposeMesh = (mesh: THREE.InstancedMesh) => {
  mesh.geometry.dispose();
  (mesh.material as THREE.Material).dispose();
};

const readTransform = (mesh: THREE.InstancedMesh, matrix: THREE.Matrix4) => {
  const position = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  mesh.getMatrixAt(0, matrix);
  matrix.decompose(position, quaternion, scale);
  // Matrix4.decompose reports unit scale for singular (zeroed) matrices.
  scale.setFromMatrixScale(matrix);
  return { position, quaternion, scale };
};

it('updates the selected tower range when engine synergies are added or removed', () => {
  const tower: EngineTower = {
    id: 'sniper',
    type: TowerType.Sniper,
    gridPosition: [0, 0],
    level: 1,
    lastFired: 0,
  };
  const engine = createInitialRuntimeState().engine;
  const range = new THREE.InstancedMesh(undefined, undefined, 1);
  const dummy = new THREE.Object3D();
  const matrix = new THREE.Matrix4();
  const scale = new THREE.Vector3();
  const context = { time: 0, alpha: 0, cameraQuaternion: new THREE.Quaternion(), renderState };

  render(<InstancedTowers />);
  function drawRadius(activeSynergies: EngineTower['activeSynergies']) {
    syncRenderState({ ...engine, towers: [{ ...tower, activeSynergies }] }, renderState, {
      enemyTypeMap: new Map(),
      pathWaypoints: [],
      tileSize: 2,
    });
    const updateInstance = mockState.options?.updateInstance;
    updateInstance?.(0, renderState.towers[0], dummy, { range }, context);
    range.getMatrixAt(0, matrix);
    return scale.setFromMatrixScale(matrix).x;
  }

  expect(mockState.options?.meshKeys).toContain('muzzle');

  const baseRange = TOWER_CONFIGS[TowerType.Sniper].range;
  expect(drawRadius([])).toBeCloseTo(baseRange);
  expect(drawRadius([{ type: SynergyType.TRIANGULATION, partnerId: 'partner' }])).toBeCloseTo(
    baseRange * 1.2,
  );
  expect(drawRadius([])).toBeCloseTo(baseRange);
});

it('activates an oriented muzzle flash on fire, decays it to zero, and resets when idle', () => {
  render(<InstancedTowers />);
  syncTargetEnemy();
  const update = mockState.options?.updateInstance;
  expect(update).toBeDefined();

  const muzzle = makeMuzzleMesh();
  const dummy = new THREE.Object3D();
  const matrix = new THREE.Matrix4();
  const context = {
    time: 1,
    delta: 0.016,
    alpha: 0,
    cameraQuaternion: new THREE.Quaternion(),
    renderState,
  };
  const tower = makeTower({ id: 'sniper-1' });
  const signature = MUZZLE_SIGNATURES[TowerType.Sniper];

  try {
    // First frame establishes the lastFired baseline: no flash yet.
    update?.(0, tower, dummy, { muzzle }, context);
    expect(readTransform(muzzle, matrix).scale.x).toBe(0);

    // Advancing lastFired triggers a peak flash positioned at the turret muzzle.
    const fired = { ...tower, lastFired: 500 };
    update?.(0, fired, dummy, { muzzle }, context);
    const active = readTransform(muzzle, matrix);
    expect(active.position.x).toBeCloseTo(tower.position[0] + signature.offset);
    expect(active.position.y).toBeCloseTo(tower.position[1] + 0.8);
    expect(active.position.z).toBeCloseTo(tower.position[2]);
    expect(active.scale.x).toBeCloseTo(signature.scale[0]);
    expect(active.scale.z).toBeCloseTo(signature.scale[2]);
    const muzzleColor = new THREE.Color();
    muzzle.getColorAt(0, muzzleColor);
    const baseColor = new THREE.Color(TOWER_CONFIGS[TowerType.Sniper].color);
    expect(muzzleColor.r + muzzleColor.g + muzzleColor.b).toBeGreaterThan(
      (baseColor.r + baseColor.g + baseColor.b) * 4,
    );

    // Pulse decays over subsequent frames.
    update?.(0, fired, dummy, { muzzle }, { ...context, delta: 0.5 });
    const decayed = readTransform(muzzle, matrix);
    expect(decayed.scale.x).toBeGreaterThan(0);
    expect(decayed.scale.x).toBeLessThan(signature.scale[0]);

    // Once the pulse is fully decayed the instance matrix is zeroed.
    update?.(0, fired, dummy, { muzzle }, { ...context, delta: 0.5 });
    expect(readTransform(muzzle, matrix).scale.x).toBe(0);
  } finally {
    disposeMesh(muzzle);
  }
});

it('emphasizes muzzle shape and recoil per tower type', () => {
  render(<InstancedTowers />);
  syncTargetEnemy();
  const muzzle = makeMuzzleMesh();
  const turret = makeTurretMesh();
  const dummy = new THREE.Object3D();
  const matrix = new THREE.Matrix4();
  const context = {
    time: 1,
    delta: 0.016,
    alpha: 0,
    cameraQuaternion: new THREE.Quaternion(),
    renderState,
  };

  const readFire = (id: string, type: TowerType) => {
    const update = mockState.options?.updateInstance;
    const tower = makeTower({ id, type });
    const fired = { ...tower, lastFired: 100 };
    turret.count = 0;
    update?.(0, tower, dummy, { muzzle, [type]: turret }, context);
    turret.count = 0;
    update?.(0, fired, dummy, { muzzle, [type]: turret }, context);
    const muzzleScale = readTransform(muzzle, matrix).scale;
    const turretScale = readTransform(turret, matrix).scale;
    return { muzzleX: muzzleScale.x, muzzleZ: muzzleScale.z, turretX: turretScale.x };
  };

  try {
    const basic = readFire('basic-1', TowerType.Basic);
    const sniper = readFire('sniper-1', TowerType.Sniper);
    const missile = readFire('missile-1', TowerType.Missile);

    expect(sniper.muzzleZ / sniper.muzzleX).toBeGreaterThan(basic.muzzleZ / basic.muzzleX);
    expect(sniper.turretX).toBeGreaterThan(basic.turretX);
    expect(missile.turretX).toBeGreaterThan(sniper.turretX);
  } finally {
    disposeMesh(muzzle);
    disposeMesh(turret);
  }
});

it('attenuates muzzle and pulse feedback for low quality and suppresses it under reduced motion', () => {
  syncTargetEnemy();
  const muzzle = makeMuzzleMesh();
  const turret = makeTurretMesh();
  const dummy = new THREE.Object3D();
  const matrix = new THREE.Matrix4();
  const context = {
    time: 1,
    delta: 0.016,
    alpha: 0,
    cameraQuaternion: new THREE.Quaternion(),
    renderState,
  };

  const fire = (id: string) => {
    const update = mockState.options?.updateInstance;
    const tower = makeTower({ id });
    const fired = { ...tower, lastFired: 100 };
    turret.count = 0;
    update?.(0, tower, dummy, { muzzle, [TowerType.Sniper]: turret }, context);
    turret.count = 0;
    update?.(0, fired, dummy, { muzzle, [TowerType.Sniper]: turret }, context);
    const muzzleColor = new THREE.Color();
    muzzle.getColorAt(0, muzzleColor);
    return {
      muzzleScale: readTransform(muzzle, matrix).scale.x,
      muzzleColorSum: muzzleColor.r + muzzleColor.g + muzzleColor.b,
      turretScale: readTransform(turret, matrix).scale.x,
    };
  };

  try {
    const { rerender, unmount } = render(<InstancedTowers />);
    const full = fire('quality-full');
    rerender(<InstancedTowers effectDensity={0.25} />);
    const low = fire('quality-low');
    mockState.reducedMotion = true;
    rerender(<InstancedTowers effectDensity={1} />);
    const reduced = fire('quality-reduced');

    expect(full.muzzleScale).toBeGreaterThan(0);
    expect(low.muzzleScale).toBeGreaterThan(0);
    expect(low.muzzleScale).toBeLessThan(full.muzzleScale);
    expect(low.muzzleColorSum).toBeLessThan(full.muzzleColorSum);
    expect(low.turretScale).toBeLessThan(full.turretScale);
    expect(reduced.turretScale).toBeGreaterThan(0);
    expect(reduced.turretScale).toBeLessThan(full.turretScale);
    expect(reduced.muzzleScale).toBe(0);

    unmount();
  } finally {
    disposeMesh(muzzle);
    disposeMesh(turret);
  }
});
