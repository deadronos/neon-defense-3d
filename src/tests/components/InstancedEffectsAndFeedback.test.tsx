import { render } from '@testing-library/react';
import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { InstancedExplosions } from '../../game/components/Effects';
import type { RandomSource } from '../../game/components/effects/spawners';
import { InstancedEnemies } from '../../game/components/Enemies';
import { InstancedTowers } from '../../game/components/InstancedTowers';
import type { InstancedUpdaterOptions } from '../../game/components/instancing/useInstancedUpdater';
import { TOWER_CONFIGS } from '../../game/config/towerConfigs';
import { createDeterministicRng } from '../../game/engine/rng';
import { createInitialRenderState, type RenderState } from '../../game/renderStateUtils';
import { TowerType, type EffectEntity, type EnemyEntity, type TowerEntity } from '../../types';

const mockState = vi.hoisted(() => ({
  reducedMotion: false,
  renderState: undefined as unknown as RenderState,
  enemyUpdate: undefined as InstancedUpdaterOptions<EnemyEntity>['updateInstance'] | undefined,
  towerUpdate: undefined as InstancedUpdaterOptions<TowerEntity>['updateInstance'] | undefined,
  effectsFrame: undefined as ((state: unknown, delta: number) => void) | undefined,
}));

mockState.renderState = createInitialRenderState();

vi.mock('@react-three/fiber', () => ({
  useFrame: (cb: (state: unknown, delta: number) => void) => {
    mockState.effectsFrame = cb;
  },
}));

vi.mock('../../game/hooks/usePrefersReducedMotion', () => ({
  usePrefersReducedMotion: () => mockState.reducedMotion,
}));

vi.mock('../../game/gameContexts', () => ({
  useGameUi: () => ({
    selectedEntityId: null,
    gameState: { upgrades: {} },
    setSelectedEntityId: vi.fn(),
  }),
  useRenderState: () => ({ current: mockState.renderState }),
}));

vi.mock('../../game/components/instancing/useInstancedUpdater', () => ({
  useInstancedUpdater: (
    selector: (state: typeof mockState.renderState) => unknown[],
    options: InstancedUpdaterOptions<never>,
  ) => {
    const sample = selector(mockState.renderState);
    if (sample === mockState.renderState.enemies) {
      mockState.enemyUpdate = options.updateInstance as unknown as typeof mockState.enemyUpdate;
    } else if (sample === mockState.renderState.towers) {
      mockState.towerUpdate = options.updateInstance as unknown as typeof mockState.towerUpdate;
    }
    return { setMeshRef: () => undefined };
  },
}));

const patchDomMesh = (el: Element, real: THREE.InstancedMesh) => {
  Object.assign(el, {
    instanceMatrix: real.instanceMatrix,
    setMatrixAt: real.setMatrixAt.bind(real),
    setColorAt: real.setColorAt.bind(real),
  });
};

const mountInstancedEffects = (props: { random?: RandomSource } = {}) => {
  const remove = vi.fn();
  const { container, unmount } = render(<InstancedExplosions remove={remove} {...props} />);
  const instancedMeshes = container.querySelectorAll('instancedmesh');
  if (instancedMeshes.length !== 2) {
    throw new Error(`Expected 2 instanced meshes, received ${instancedMeshes.length}`);
  }
  const realParticleMesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(),
    new THREE.MeshBasicMaterial(),
    2000,
  );
  const realShockwaveMesh = new THREE.InstancedMesh(
    new THREE.RingGeometry(),
    new THREE.MeshBasicMaterial(),
    64,
  );
  patchDomMesh(instancedMeshes[0], realParticleMesh);
  patchDomMesh(instancedMeshes[1], realShockwaveMesh);

  return {
    remove,
    particleMesh: instancedMeshes[0] as unknown as THREE.InstancedMesh,
    shockwaveMesh: instancedMeshes[1] as unknown as THREE.InstancedMesh,
    dispose: () => {
      unmount();
      realParticleMesh.geometry.dispose();
      (realParticleMesh.material as THREE.Material).dispose();
      realShockwaveMesh.geometry.dispose();
      (realShockwaveMesh.material as THREE.Material).dispose();
    },
  };
};

const typedEffectFixtures = (): EffectEntity[] => [
  {
    id: 'fx-hp',
    type: 'hpHit',
    position: [0, 0, 0],
    color: '#ffffff',
    scale: 0.4,
    duration: 0.35,
  },
  {
    id: 'fx-shield',
    type: 'shieldHit',
    position: [1, 0, 1],
    color: '#ffffff',
    scale: 0.4,
    duration: 0.45,
  },
  {
    id: 'fx-freeze',
    type: 'freeze',
    position: [2, 0, 2],
    color: '#ffffff',
    scale: 0.4,
    duration: 0.55,
  },
  {
    id: 'fx-splash',
    type: 'splash',
    position: [3, 0, 3],
    color: '#00ffff',
    scale: 1,
    duration: 0.5,
  },
  {
    id: 'fx-death',
    type: 'death',
    position: [4, 0, 4],
    color: '#ff0055',
    scale: 0.4,
    duration: 0.8,
  },
];

const renderDeterministicDeathEffect = () => {
  const { particleMesh, dispose } = mountInstancedEffects({
    random: createDeterministicRng(42),
  });
  mockState.renderState.effects = [
    {
      id: 'fx-deterministic',
      type: 'death',
      position: [1, 0, 1],
      color: '#ffffff',
      scale: 0.4,
      duration: 0.8,
    },
  ];
  mockState.effectsFrame?.({}, 0.05);
  const snapshot = Array.from(particleMesh.instanceMatrix.array);
  const count = particleMesh.count;
  dispose();
  return { snapshot, count };
};

beforeEach(() => {
  mockState.reducedMotion = false;
  mockState.renderState = createInitialRenderState();
  mockState.enemyUpdate = undefined;
  mockState.towerUpdate = undefined;
  mockState.effectsFrame = undefined;
});

describe('combat hit feedback & shockwave effects', () => {
  it('applies enemy hit flash color, impact scale pulse, and decays hitFlash', () => {
    render(<InstancedEnemies />);
    expect(mockState.enemyUpdate).toBeDefined();

    const droneMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(),
      new THREE.MeshBasicMaterial(),
      4,
    );
    const ringMesh = new THREE.InstancedMesh(
      new THREE.TorusGeometry(),
      new THREE.MeshBasicMaterial(),
      4,
    );
    droneMesh.count = 0;
    const dummy = new THREE.Object3D();
    const matrix = new THREE.Matrix4();
    const scale = new THREE.Vector3();
    const color = new THREE.Color();

    const enemy: EnemyEntity = {
      id: 'e1',
      type: 'Drone',
      config: { speed: 2, hp: 50, shield: 0, reward: 10, color: '#ff0055', scale: 0.4 },
      pathIndex: 0,
      progress: 0.2,
      position: [0, 0, 0],
      hp: 30,
      shield: 0,
      maxShield: 0,
      frozen: 0,
      abilityCooldown: 0,
      abilityActiveTimer: 0,
      hitFlash: 1,
    };

    try {
      mockState.enemyUpdate?.(
        0,
        enemy,
        dummy,
        { Drone: droneMesh, ring: ringMesh },
        {
          time: 1,
          delta: 0.05,
          alpha: 0,
          cameraQuaternion: new THREE.Quaternion(),
          renderState: mockState.renderState,
        },
      );

      droneMesh.getMatrixAt(0, matrix);
      scale.setFromMatrixScale(matrix);
      expect(scale.x).toBeGreaterThan(0.4);

      droneMesh.getColorAt(0, color);
      // Hit flash lerps toward white-hot and boosts intensity
      expect(color.g).toBeGreaterThan(1.0);
      expect(color.r + color.g + color.b).toBeGreaterThan(4.0);
      expect(enemy.hitFlash).toBeLessThan(1);
    } finally {
      droneMesh.geometry.dispose();
      (droneMesh.material as THREE.Material).dispose();
      ringMesh.geometry.dispose();
      (ringMesh.material as THREE.Material).dispose();
    }
  });

  it('triggers tower firing visual pulse when lastFired advances', () => {
    render(<InstancedTowers />);
    expect(mockState.towerUpdate).toBeDefined();

    const turretMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(),
      new THREE.MeshBasicMaterial(),
      4,
    );
    const ringMesh = new THREE.InstancedMesh(
      new THREE.TorusGeometry(),
      new THREE.MeshBasicMaterial(),
      4,
    );
    const dummy = new THREE.Object3D();
    const matrix = new THREE.Matrix4();
    const scale = new THREE.Vector3();
    const color = new THREE.Color();

    const tower: TowerEntity = {
      id: 't1',
      type: TowerType.Basic,
      gridPos: [1, 1],
      position: [2, 0.5, 2],
      lastFired: 100,
      targetId: null,
      level: 1,
    };

    const context = {
      time: 1,
      delta: 0.016,
      alpha: 0,
      cameraQuaternion: new THREE.Quaternion(),
      renderState: mockState.renderState,
    };

    try {
      // First frame establishes baseline lastFired
      turretMesh.count = 0;
      mockState.towerUpdate?.(0, tower, dummy, { Basic: turretMesh, ring: ringMesh }, context);
      turretMesh.getMatrixAt(0, matrix);
      const idleScale = scale.setFromMatrixScale(matrix).x;

      // Second frame with new lastFired triggers firing pulse
      turretMesh.count = 0;
      mockState.towerUpdate?.(
        0,
        { ...tower, lastFired: 500 },
        dummy,
        { Basic: turretMesh, ring: ringMesh },
        context,
      );
      turretMesh.getMatrixAt(0, matrix);
      const firedScale = scale.setFromMatrixScale(matrix).x;
      expect(firedScale).toBeGreaterThan(idleScale);

      turretMesh.getColorAt(0, color);
      const baseColor = new THREE.Color(TOWER_CONFIGS[TowerType.Basic].color);
      expect(color.r + color.g + color.b).toBeGreaterThan(
        (baseColor.r + baseColor.g + baseColor.b) * 2.5,
      );
    } finally {
      turretMesh.geometry.dispose();
      (turretMesh.material as THREE.Material).dispose();
      ringMesh.geometry.dispose();
      (ringMesh.material as THREE.Material).dispose();
    }
  });
});

it('spawns shockwave rings alongside explosion particles and removes expired effects', () => {
  const remove = vi.fn();
  const { container } = render(<InstancedExplosions remove={remove} />);
  expect(mockState.effectsFrame).toBeDefined();

  // Two instancedMesh elements: particles + shockwave rings
  const instancedMeshes = container.querySelectorAll('instancedmesh');
  expect(instancedMeshes.length).toBe(2);

  const particleMesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(),
    new THREE.MeshBasicMaterial(),
    2000,
  );
  const shockwaveMesh = new THREE.InstancedMesh(
    new THREE.RingGeometry(),
    new THREE.MeshBasicMaterial(),
    64,
  );

  patchDomMesh(instancedMeshes[0], particleMesh);
  patchDomMesh(instancedMeshes[1], shockwaveMesh);

  mockState.renderState.effects = [
    {
      id: 'fx-1',
      type: 'death',
      position: [2, 0.5, 4],
      color: '#00ffff',
      scale: 1.0,
      duration: 0.4,
    },
  ];

  try {
    // Step once to spawn particles and shockwave
    mockState.effectsFrame?.({}, 0.1);
    expect(remove).not.toHaveBeenCalled();
    expect((instancedMeshes[0] as unknown as THREE.InstancedMesh).count).toBeGreaterThan(0);
    expect((instancedMeshes[1] as unknown as THREE.InstancedMesh).count).toBe(1);

    // Step past duration so particles expire and remove() is invoked
    mockState.effectsFrame?.({}, 0.5);
    expect(remove).toHaveBeenCalledWith('fx-1');
  } finally {
    particleMesh.geometry.dispose();
    (particleMesh.material as THREE.Material).dispose();
    shockwaveMesh.geometry.dispose();
    (shockwaveMesh.material as THREE.Material).dispose();
  }
});

it('differentiates typed effects by particle count and shockwave rings', () => {
  const { remove, particleMesh, shockwaveMesh, dispose } = mountInstancedEffects();
  try {
    mockState.renderState.effects = typedEffectFixtures();

    mockState.effectsFrame?.({}, 0.1);

    expect(particleMesh.count).toBe(82);
    expect(shockwaveMesh.count).toBe(5);
    expect(remove).not.toHaveBeenCalled();
  } finally {
    dispose();
  }
});

it('caps particles and collapses multi-ring shockwaves under reduced motion', () => {
  mockState.reducedMotion = true;
  const { particleMesh, shockwaveMesh, dispose } = mountInstancedEffects();
  try {
    mockState.renderState.effects = typedEffectFixtures();

    mockState.effectsFrame?.({}, 0.1);

    expect(particleMesh.count).toBe(33);
    expect(shockwaveMesh.count).toBe(4);
  } finally {
    dispose();
  }
});

it('renders legacy or missing effect kinds with the death fallback and removes them after expiry', () => {
  const { remove, particleMesh, shockwaveMesh, dispose } = mountInstancedEffects();
  try {
    const legacyExplosion = {
      id: 'legacy-explosion',
      type: 'explosion',
      position: [1, 0, 1],
      color: '#00ffff',
      scale: 0.4,
      duration: 0.4,
    } as unknown as EffectEntity;
    const missingKind = {
      id: 'missing-kind',
      position: [2, 0, 2],
      color: '#ff0000',
      scale: 0.4,
      duration: 0.4,
    } as EffectEntity;
    mockState.renderState.effects = [legacyExplosion, missingKind];

    mockState.effectsFrame?.({}, 0.1);
    expect(particleMesh.count).toBe(40);
    expect(shockwaveMesh.count).toBe(2);
    expect(remove).not.toHaveBeenCalled();

    mockState.effectsFrame?.({}, 0.5);
    expect(remove).toHaveBeenCalledWith('legacy-explosion');
    expect(remove).toHaveBeenCalledWith('missing-kind');
    expect(particleMesh.count).toBe(0);
    expect(shockwaveMesh.count).toBe(0);
  } finally {
    dispose();
  }
});

it('forwards an injected random source to effect spawners deterministically', () => {
  const first = renderDeterministicDeathEffect();
  const second = renderDeterministicDeathEffect();

  expect(first.count).toBe(20);
  expect(second.count).toBe(first.count);
  expect(second.snapshot).toEqual(first.snapshot);
});
