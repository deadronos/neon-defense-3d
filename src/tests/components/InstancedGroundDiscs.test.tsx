import { render } from '@testing-library/react';
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { InstancedEnemies } from '../../game/components/Enemies';
import { InstancedTowers } from '../../game/components/InstancedTowers';
import { GROUND_DISC_Y_OFFSET } from '../../game/components/instancing/groundDiscs';
import { ensureInstanceColor } from '../../game/components/instancing/instancedUtils';
import type { InstancedUpdaterOptions } from '../../game/components/instancing/useInstancedUpdater';
import { createInitialRenderState, type RenderState } from '../../game/renderStateUtils';
import { TowerType, type EnemyEntity, type TowerEntity } from '../../types';

const mockState = vi.hoisted(() => ({
  reducedMotion: false,
  enemyOptions: undefined as InstancedUpdaterOptions<EnemyEntity> | undefined,
  towerOptions: undefined as InstancedUpdaterOptions<TowerEntity> | undefined,
  renderState: undefined as unknown as RenderState,
}));

mockState.renderState = createInitialRenderState();

vi.mock('../../game/hooks/usePrefersReducedMotion', () => ({
  usePrefersReducedMotion: () => mockState.reducedMotion,
}));

vi.mock('../../game/components/instancing/useInstancedUpdater', () => ({
  useInstancedUpdater: (
    selector: (state: RenderState) => unknown[],
    options: InstancedUpdaterOptions<never>,
  ) => {
    const sample = selector(mockState.renderState);
    if (sample === mockState.renderState.enemies) {
      mockState.enemyOptions = options as unknown as InstancedUpdaterOptions<EnemyEntity>;
    } else {
      mockState.towerOptions = options as unknown as InstancedUpdaterOptions<TowerEntity>;
    }
    return { setMeshRef: () => undefined };
  },
}));

vi.mock('../../game/gameContexts', () => ({
  useGameUi: () => ({
    selectedEntityId: null,
    gameState: { upgrades: {} },
    setSelectedEntityId: vi.fn(),
  }),
  useRenderState: () => ({ current: mockState.renderState }),
}));

const makeDiscMesh = () => {
  const mesh = new THREE.InstancedMesh(
    new THREE.CircleGeometry(1, 12),
    new THREE.MeshBasicMaterial(),
    4,
  );
  ensureInstanceColor(mesh, 4);
  return mesh;
};

const disposeDiscMesh = (mesh: THREE.InstancedMesh) => {
  mesh.geometry.dispose();
  (mesh.material as THREE.Material).dispose();
};

const readDisc = (mesh: THREE.InstancedMesh) => {
  const matrix = new THREE.Matrix4();
  const scale = new THREE.Vector3();
  const position = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  const color = new THREE.Color();
  mesh.getMatrixAt(0, matrix);
  matrix.decompose(position, quaternion, scale);
  mesh.getColorAt(0, color);
  return {
    position,
    scaleX: scale.x,
    colorSum: color.r + color.g + color.b,
  };
};

const makeEnemy = (overrides: Partial<EnemyEntity> = {}): EnemyEntity => ({
  id: 'e1',
  type: 'Drone',
  config: { speed: 2, hp: 50, shield: 0, reward: 10, color: '#ff0055', scale: 0.4 },
  pathIndex: 0,
  progress: 0,
  position: [1, 0, 2],
  hp: 50,
  shield: 0,
  maxShield: 0,
  frozen: 0,
  abilityCooldown: 0,
  abilityActiveTimer: 0,
  heading: 0,
  ...overrides,
});

const makeTower = (): TowerEntity => ({
  id: 't1',
  type: TowerType.Basic,
  gridPos: [1, 1],
  position: [4, 0.5, 4],
  lastFired: 0,
  targetId: null,
  targetingMode: 'first',
  level: 2,
});

const enemyContext = () => ({
  time: 0,
  delta: 0.016,
  alpha: 0,
  cameraQuaternion: new THREE.Quaternion(),
  renderState: createInitialRenderState(),
});

const towerContext = () => ({
  time: 0,
  delta: 0.016,
  alpha: 0,
  cameraQuaternion: new THREE.Quaternion(),
  renderState: mockState.renderState,
});

beforeEach(() => {
  mockState.reducedMotion = false;
  mockState.enemyOptions = undefined;
  mockState.towerOptions = undefined;
  mockState.renderState = createInitialRenderState();
});

afterEach(() => {
  mockState.reducedMotion = false;
});

describe('ground disc instanced setup', () => {
  it('registers a fixed non-compact groundDisc batch under enemies and updates it', () => {
    const { container, rerender, unmount } = render(<InstancedEnemies effectDensity={1} />);
    expect(container.querySelectorAll('instancedmesh')).toHaveLength(11);
    expect(mockState.enemyOptions?.meshKeys).toContain('groundDisc');
    expect(mockState.enemyOptions?.compactKeys).not.toContain('groundDisc');

    const discMesh = makeDiscMesh();
    const dummy = new THREE.Object3D();
    const context = enemyContext();
    try {
      const enemy = makeEnemy({ hitFlash: 1 });
      mockState.enemyOptions?.updateInstance(0, enemy, dummy, { groundDisc: discMesh }, context);
      const full = readDisc(discMesh);
      expect(full.position.x).toBeCloseTo(1);
      expect(full.position.y).toBeCloseTo(GROUND_DISC_Y_OFFSET);
      expect(full.position.z).toBeCloseTo(2);
      expect(full.scaleX).toBeGreaterThan(0);
      expect(full.colorSum).toBeGreaterThan(0);

      mockState.reducedMotion = true;
      rerender(<InstancedEnemies effectDensity={1} />);
      mockState.enemyOptions?.updateInstance(
        0,
        makeEnemy({ hitFlash: 1 }),
        dummy,
        { groundDisc: discMesh },
        context,
      );
      const reduced = readDisc(discMesh);
      expect(reduced.scaleX).toBeGreaterThan(0);
      expect(reduced.scaleX).toBeLessThan(full.scaleX);
      expect(reduced.colorSum).toBeLessThan(full.colorSum);

      mockState.reducedMotion = false;
      rerender(<InstancedEnemies effectDensity={0.25} />);
      mockState.enemyOptions?.updateInstance(
        0,
        makeEnemy({ hitFlash: 1 }),
        dummy,
        { groundDisc: discMesh },
        context,
      );
      const low = readDisc(discMesh);
      expect(low.scaleX).toBeGreaterThan(0);
      expect(low.scaleX).toBeLessThan(full.scaleX);
      expect(low.colorSum).toBeGreaterThan(0);
      expect(low.colorSum).toBeLessThan(full.colorSum);
    } finally {
      unmount();
      disposeDiscMesh(discMesh);
    }
  });

  it('registers a fixed groundDisc batch under towers, anchored to the ground', () => {
    const { container, rerender, unmount } = render(<InstancedTowers effectDensity={1} />);
    expect(container.querySelectorAll('instancedmesh')).toHaveLength(12);
    expect(mockState.towerOptions?.meshKeys).toContain('groundDisc');
    expect(mockState.towerOptions?.compactKeys).not.toContain('groundDisc');

    const discMesh = makeDiscMesh();
    const dummy = new THREE.Object3D();
    const context = towerContext();
    try {
      const tower = makeTower();
      mockState.towerOptions?.updateInstance(0, tower, dummy, { groundDisc: discMesh }, context);
      mockState.towerOptions?.updateInstance(
        0,
        { ...tower, lastFired: 100 },
        dummy,
        { groundDisc: discMesh },
        context,
      );
      const full = readDisc(discMesh);
      expect(full.position.x).toBeCloseTo(4);
      expect(full.position.y).toBeCloseTo(GROUND_DISC_Y_OFFSET);
      expect(full.position.z).toBeCloseTo(4);
      expect(full.scaleX).toBeGreaterThan(0);
      expect(full.colorSum).toBeGreaterThan(0);

      mockState.reducedMotion = true;
      rerender(<InstancedTowers effectDensity={1} />);
      mockState.towerOptions?.updateInstance(
        0,
        { ...tower, lastFired: 200 },
        dummy,
        { groundDisc: discMesh },
        context,
      );
      const reduced = readDisc(discMesh);
      expect(reduced.scaleX).toBeGreaterThan(0);
      expect(reduced.scaleX).toBeLessThan(full.scaleX);
      expect(reduced.colorSum).toBeLessThan(full.colorSum);
    } finally {
      unmount();
      disposeDiscMesh(discMesh);
    }
  });
});
