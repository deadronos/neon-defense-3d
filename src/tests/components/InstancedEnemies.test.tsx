import { render } from '@testing-library/react';
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { InstancedEnemies } from '../../game/components/Enemies';
import type { InstancedUpdaterOptions } from '../../game/components/instancing/useInstancedUpdater';
import { createInitialRenderState, type RenderState } from '../../game/renderStateUtils';
import type { EnemyEntity } from '../../types';

const mockState = vi.hoisted(() => ({
  reducedMotion: false,
  options: undefined as InstancedUpdaterOptions<EnemyEntity> | undefined,
}));

vi.mock('../../game/hooks/usePrefersReducedMotion', () => ({
  usePrefersReducedMotion: () => mockState.reducedMotion,
}));

vi.mock('../../game/components/instancing/useInstancedUpdater', () => ({
  useInstancedUpdater: (
    _selector: (state: RenderState) => EnemyEntity[],
    options: InstancedUpdaterOptions<EnemyEntity>,
  ) => {
    mockState.options = options;
    return { setMeshRef: () => undefined };
  },
}));

const CAPACITY = 8;

const makeMesh = () =>
  new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), CAPACITY);

const createEnemyMeshes = () => {
  const droneMesh = makeMesh();
  const finMesh = makeMesh();
  const ringMesh = makeMesh();
  droneMesh.count = 0;
  finMesh.count = 0;
  ringMesh.count = 0;
  const meshes: Record<string, THREE.InstancedMesh | undefined> = {
    Drone: droneMesh,
    fin: finMesh,
    ring: ringMesh,
  };
  return { droneMesh, finMesh, ringMesh, meshes };
};

const disposeEnemyMeshes = (meshes: Record<string, THREE.InstancedMesh | undefined>) => {
  for (const mesh of Object.values(meshes)) {
    if (mesh === undefined) continue;
    mesh.geometry.dispose();
    (mesh.material as THREE.Material).dispose();
  }
};

const makeEnemy = (overrides: Partial<EnemyEntity> = {}): EnemyEntity => ({
  id: 'e1',
  type: 'Drone',
  config: { speed: 2, hp: 50, shield: 0, reward: 10, color: '#ff0055', scale: 0.4 },
  pathIndex: 0,
  progress: 0,
  position: [0, 0, 0],
  hp: 50,
  shield: 0,
  maxShield: 0,
  frozen: 0,
  abilityCooldown: 0,
  abilityActiveTimer: 0,
  heading: 0,
  ...overrides,
});

const makeContext = (renderState: RenderState, alpha: number, time = 0) => ({
  time,
  delta: 0.016,
  alpha,
  cameraQuaternion: new THREE.Quaternion(),
  renderState,
});

const readForward = (mesh: THREE.InstancedMesh, index: number) => {
  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  mesh.getMatrixAt(index, matrix);
  matrix.decompose(position, quaternion, scale);
  return { position, forward: new THREE.Vector3(0, 0, 1).applyQuaternion(quaternion) };
};

beforeEach(() => {
  mockState.reducedMotion = false;
  mockState.options = undefined;
});

afterEach(() => {
  mockState.reducedMotion = false;
});

describe('InstancedEnemies facing', () => {
  it('rotates body and forward fin toward the interpolated heading', () => {
    const { unmount } = render(<InstancedEnemies />);
    const update = mockState.options?.updateInstance;
    if (!update) throw new Error('Expected enemy updater');

    const renderState = createInitialRenderState();
    renderState.previousEnemyHeadings.set('e1', 0);
    const enemy = makeEnemy({ heading: Math.PI / 2 });
    const dummy = new THREE.Object3D();
    const { droneMesh, finMesh, meshes } = createEnemyMeshes();

    try {
      update(0, enemy, dummy, meshes, makeContext(renderState, 0.5));

      const expected = Math.PI / 4;
      const body = readForward(droneMesh, 0);
      expect(body.forward.x).toBeCloseTo(Math.sin(expected), 5);
      expect(body.forward.z).toBeCloseTo(Math.cos(expected), 5);
      expect(body.position.y).toBeCloseTo(0.5, 5);

      const fin = readForward(finMesh, 0);
      expect(fin.forward.x).toBeCloseTo(Math.sin(expected), 5);
      expect(fin.forward.z).toBeCloseTo(Math.cos(expected), 5);
      const offsetX = fin.position.x - body.position.x;
      const offsetZ = fin.position.z - body.position.z;
      expect(offsetX).toBeGreaterThan(0);
      expect(offsetZ).toBeGreaterThan(0);
      expect(offsetX / offsetZ).toBeCloseTo(Math.tan(expected), 5);
      expect(fin.position.y).toBeCloseTo(body.position.y, 5);
    } finally {
      unmount();
      disposeEnemyMeshes(meshes);
    }
  });

  it('interpolates along the shortest arc across the ±PI wrap boundary', () => {
    const { unmount } = render(<InstancedEnemies />);
    const update = mockState.options?.updateInstance;
    if (!update) throw new Error('Expected enemy updater');

    const renderState = createInitialRenderState();
    renderState.previousEnemyHeadings.set('e1', 3);
    const enemy = makeEnemy({ heading: -3 });
    const dummy = new THREE.Object3D();
    const { droneMesh, meshes } = createEnemyMeshes();

    try {
      update(0, enemy, dummy, meshes, makeContext(renderState, 0.5));

      const { forward } = readForward(droneMesh, 0);
      expect(forward.z).toBeLessThan(-0.99);
      expect(Math.abs(forward.x)).toBeLessThan(0.02);
    } finally {
      unmount();
      disposeEnemyMeshes(meshes);
    }
  });

  it('keeps facing while freezing ring spin under reduced motion', () => {
    mockState.reducedMotion = true;
    const { unmount, rerender } = render(<InstancedEnemies />);
    const update = mockState.options?.updateInstance;
    if (!update) throw new Error('Expected enemy updater');

    const renderState = createInitialRenderState();
    renderState.previousEnemyHeadings.set('e1', Math.PI / 2);
    const enemy = makeEnemy({ heading: Math.PI / 2 });
    const dummy = new THREE.Object3D();
    const matrix = new THREE.Matrix4();
    const { droneMesh, ringMesh, meshes } = createEnemyMeshes();

    try {
      update(0, enemy, dummy, meshes, makeContext(renderState, 0, 2));
      const body = readForward(droneMesh, 0);
      expect(body.forward.x).toBeCloseTo(1, 5);
      expect(body.forward.z).toBeCloseTo(0, 5);

      ringMesh.getMatrixAt(0, matrix);
      const reducedRing = matrix.clone();
      update(0, enemy, dummy, meshes, makeContext(renderState, 0, 7));
      ringMesh.getMatrixAt(0, matrix);
      expect(matrix.equals(reducedRing)).toBe(true);

      mockState.reducedMotion = false;
      rerender(<InstancedEnemies />);
      const motionUpdate = mockState.options?.updateInstance;
      if (!motionUpdate) throw new Error('Expected enemy updater');
      motionUpdate(0, enemy, dummy, meshes, makeContext(renderState, 0, 2));
      ringMesh.getMatrixAt(0, matrix);
      const animatedRing = matrix.clone();
      motionUpdate(0, enemy, dummy, meshes, makeContext(renderState, 0, 7));
      ringMesh.getMatrixAt(0, matrix);
      expect(matrix.equals(animatedRing)).toBe(false);
    } finally {
      unmount();
      disposeEnemyMeshes(meshes);
    }
  });

  it('falls back to zero yaw for legacy enemies without a heading', () => {
    const { unmount } = render(<InstancedEnemies />);
    const update = mockState.options?.updateInstance;
    if (!update) throw new Error('Expected enemy updater');

    const renderState = createInitialRenderState();
    const enemy = makeEnemy({ heading: undefined });
    const dummy = new THREE.Object3D();
    const { droneMesh, meshes } = createEnemyMeshes();

    try {
      update(0, enemy, dummy, meshes, makeContext(renderState, 0));

      const { forward } = readForward(droneMesh, 0);
      expect(forward.z).toBeCloseTo(1, 5);
    } finally {
      unmount();
      disposeEnemyMeshes(meshes);
    }
  });
});

const readAttribute = (element: Element | null, name: string): string | null => {
  if (!element) return null;
  for (const attribute of Array.from(element.attributes)) {
    if (attribute.name.toLowerCase() === name.toLowerCase()) return attribute.value;
  }
  return null;
};

const readElementProps = (element: Element | null): Record<string, unknown> | undefined => {
  if (!element) return undefined;
  const propsKey = Object.keys(element).find((key) => key.startsWith('__reactProps$'));
  if (!propsKey) return undefined;
  return (element as unknown as Record<string, unknown>)[propsKey] as Record<string, unknown>;
};

describe('InstancedEnemies health bars', () => {
  it('renders transparent, depth-independent layers with ordered renderOrder', () => {
    const { container, unmount } = render(<InstancedEnemies />);
    const instancedMeshes = Array.from(container.querySelectorAll('instancedmesh'));
    const bars = instancedMeshes.slice(4, 7);

    try {
      expect(bars).toHaveLength(3);
      expect(bars.map((bar) => readAttribute(bar, 'renderOrder'))).toEqual(['10', '11', '12']);

      for (const [index, bar] of bars.entries()) {
        const material = bar.querySelector('meshbasicmaterial');
        expect(material).not.toBeNull();
        expect(readAttribute(material, 'color')).toBe(['#10162a', '#78ff97', '#63cdff'][index]);
        const props = readElementProps(material);
        expect(props?.depthTest).toBe(false);
        expect(props?.depthWrite).toBe(false);
        expect(props?.transparent).toBe(true);
        expect(props?.toneMapped).toBe(false);
      }

      expect(readElementProps(bars[2].querySelector('meshbasicmaterial'))?.blending).toBe(
        THREE.AdditiveBlending,
      );
      expect(readElementProps(bars[0].querySelector('meshbasicmaterial'))?.blending).toBe(
        THREE.NormalBlending,
      );
    } finally {
      unmount();
    }
  });
});
