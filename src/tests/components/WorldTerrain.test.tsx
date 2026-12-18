import { render } from '@testing-library/react';
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { World } from '../../game/components/World';
import type { WorldContextProps } from '../../game/contextTypes';
import { WorldContext } from '../../game/gameContexts';
import {
  getMapGrid,
  MAP_HEIGHT,
  MAP_LAYOUTS,
  MAP_WIDTH,
  TILE_SIZE,
} from '../../game/maps/mapLayouts';
import { resolveMapVisualTheme } from '../../game/render/mapThemes';
import { computePathProgressByTile } from '../../game/render/pathFlow';
import { TileType } from '../../types';
import { gridKey } from '../../utils/gridKey';

interface WorldMock {
  mapGrid: TileType[][];
  currentMapIndex: number;
}

interface TileHoverMock {
  hoverMeshRef: { current: null };
  previewRef: { current: null };
  rangeRef: { current: null };
  invalidMarkerRef: { current: null };
  handlePointerMove: (tiles: unknown[]) => (event: unknown) => void;
  handlePointerOut: () => void;
  handlePointerDown: (tiles: unknown[]) => (event: unknown) => void;
  hoverValidColor: THREE.Color;
  hoverTargetRef: { current: { x: number; z: number; active: number; color: THREE.Color } };
}

interface MatrixBacking {
  readonly array: Float32Array;
  needsUpdate: boolean;
  writeCount: number;
  updateCount: number;
}

interface InstanceMatrixFacade {
  readonly array: Float32Array;
  needsUpdate: boolean;
}

interface DomInstancedMesh extends HTMLElement {
  count: number;
  instanceMatrix: InstanceMatrixFacade;
  setMatrixAt(index: number, matrix: THREE.Matrix4): void;
  getMatrixAt(index: number, matrix: THREE.Matrix4): THREE.Matrix4;
}

const mockState = vi.hoisted(() => ({
  world: undefined as unknown as WorldMock,
  tileHover: undefined as unknown as TileHoverMock,
}));

vi.mock('@react-three/fiber', () => ({
  useFrame: () => undefined,
}));

vi.mock('../../game/hooks/useTileHover', () => ({
  useTileHover: () => mockState.tileHover,
}));

vi.mock('../../game/hooks/usePrefersReducedMotion', () => ({
  usePrefersReducedMotion: () => false,
}));

const MATRIX_STRIDE = 16;
const TILE_INSTANCE_CAPACITY = MAP_WIDTH * MAP_HEIGHT;
const PALETTE_KEYS = ['grass', 'path', 'spawn', 'base'] as const;
const MATRIX_PATCH_KEYS = ['instanceMatrix', 'setMatrixAt', 'getMatrixAt'] as const;

const matrixBackings = new WeakMap<Element, MatrixBacking>();

const resolveMatrixBacking = (element: Element): MatrixBacking => {
  const existing = matrixBackings.get(element);
  if (existing) return existing;
  const backing: MatrixBacking = {
    array: new Float32Array(TILE_INSTANCE_CAPACITY * MATRIX_STRIDE),
    needsUpdate: false,
    writeCount: 0,
    updateCount: 0,
  };
  matrixBackings.set(element, backing);
  return backing;
};

const createInstanceMatrixFacade = (element: Element): InstanceMatrixFacade => {
  const backing = resolveMatrixBacking(element);
  return {
    array: backing.array,
    get needsUpdate() {
      return backing.needsUpdate;
    },
    set needsUpdate(value: boolean) {
      backing.needsUpdate = value;
      if (value) backing.updateCount += 1;
    },
  };
};

const installDomInstancedMeshShim = (): (() => void) => {
  const proto = HTMLElement.prototype;
  const saved = new Map<string, PropertyDescriptor | undefined>();
  for (const key of MATRIX_PATCH_KEYS) {
    saved.set(key, Object.getOwnPropertyDescriptor(proto, key));
  }
  Object.defineProperties(proto, {
    instanceMatrix: {
      configurable: true,
      get(this: HTMLElement) {
        return createInstanceMatrixFacade(this);
      },
    },
    setMatrixAt: {
      configurable: true,
      value(this: HTMLElement, index: number, matrix: THREE.Matrix4) {
        const backing = resolveMatrixBacking(this);
        matrix.toArray(backing.array, index * MATRIX_STRIDE);
        backing.writeCount += 1;
      },
    },
    getMatrixAt: {
      configurable: true,
      value(this: HTMLElement, index: number, matrix: THREE.Matrix4) {
        return matrix.fromArray(resolveMatrixBacking(this).array, index * MATRIX_STRIDE);
      },
    },
  });
  return () => {
    for (const key of MATRIX_PATCH_KEYS) {
      const descriptor = saved.get(key);
      if (descriptor) Object.defineProperty(proto, key, descriptor);
      else Reflect.deleteProperty(proto, key);
    }
  };
};

const asDomInstancedMesh = (element: Element): DomInstancedMesh =>
  element as unknown as DomInstancedMesh;

const readElementProps = (element: Element): Record<string, unknown> | undefined => {
  const propsKey = Object.keys(element).find((key) => key.startsWith('__reactProps$'));
  if (!propsKey) return undefined;
  return (element as unknown as Record<string, unknown>)[propsKey] as Record<string, unknown>;
};

const collectTypeTiles = (grid: readonly (readonly TileType[])[], type: TileType) => {
  const tiles: Array<{ x: number; z: number }> = [];
  for (let z = 0; z < grid.length; z += 1) {
    for (let x = 0; x < grid[z].length; x += 1) {
      if (grid[z][x] === type) tiles.push({ x, z });
    }
  }
  return tiles;
};

const readInstancePosition = (mesh: DomInstancedMesh, index: number): THREE.Vector3 => {
  const matrix = new THREE.Matrix4();
  mesh.getMatrixAt(index, matrix);
  return new THREE.Vector3().setFromMatrixPosition(matrix);
};

const expectedPosition = (tile: { x: number; z: number }): number[] => [
  tile.x * TILE_SIZE,
  0,
  tile.z * TILE_SIZE,
];

const renderWorld = () => (
  <WorldContext.Provider value={mockState.world as unknown as WorldContextProps}>
    <World />
  </WorldContext.Provider>
);

const createTileHoverMock = (): TileHoverMock => ({
  hoverMeshRef: { current: null },
  previewRef: { current: null },
  rangeRef: { current: null },
  invalidMarkerRef: { current: null },
  handlePointerMove: () => () => undefined,
  handlePointerOut: () => undefined,
  handlePointerDown: () => () => undefined,
  hoverValidColor: new THREE.Color('#00ff00'),
  hoverTargetRef: {
    current: { x: -999, z: -999, active: 0, color: new THREE.Color('#00f2ff') },
  },
});

describe('World terrain theme synchronization', () => {
  let restoreShim: (() => void) | undefined;
  let mapGrid: TileType[][];

  beforeEach(() => {
    restoreShim = installDomInstancedMeshShim();
    mapGrid = getMapGrid(MAP_LAYOUTS[0]);
    mockState.world = { mapGrid, currentMapIndex: 3 };
    mockState.tileHover = createTileHoverMock();
  });

  afterEach(() => {
    restoreShim?.();
    restoreShim = undefined;
  });

  it('keeps tile matrices and path progress when the theme changes on the same map grid', () => {
    const { container, rerender, unmount } = render(renderWorld());
    try {
      const meshes = Array.from(container.querySelectorAll('instancedmesh')).map(
        asDomInstancedMesh,
      );
      expect(meshes).toHaveLength(4);

      const initialProps = meshes.map((mesh) => readElementProps(mesh));
      const initialArgs = initialProps.map((props) => props?.args as unknown[]);
      const tileGeometry = initialArgs[0][0] as THREE.BufferGeometry;
      expect(tileGeometry).toBeInstanceOf(THREE.BufferGeometry);

      const themeBefore = resolveMapVisualTheme(3, mapGrid);
      const initialMaterials = initialProps.map((props) => props?.material as THREE.ShaderMaterial);
      for (let index = 0; index < meshes.length; index += 1) {
        const args = initialArgs[index];
        expect(args[0]).toBe(tileGeometry);
        expect(args[1]).toBeUndefined();
        expect(args[2]).toBe(TILE_INSTANCE_CAPACITY);

        const material = initialMaterials[index];
        expect(material).toBeInstanceOf(THREE.ShaderMaterial);
        expect((material.uniforms.uBaseColor.value as THREE.Color).getHexString()).toBe(
          themeBefore.palette[PALETTE_KEYS[index]].slice(1),
        );
        expect(material.uniforms.uPattern.value).toBe(themeBefore.patternIndex);
      }

      const grassTiles = collectTypeTiles(mapGrid, TileType.Grass);
      const pathTiles = collectTypeTiles(mapGrid, TileType.Path);
      expect(meshes[0].count).toBe(grassTiles.length);
      expect(meshes[1].count).toBe(pathTiles.length);
      expect(readInstancePosition(meshes[0], 0).toArray()).toEqual(expectedPosition(grassTiles[0]));
      expect(readInstancePosition(meshes[0], grassTiles.length - 1).toArray()).toEqual(
        expectedPosition(grassTiles[grassTiles.length - 1]),
      );
      expect(readInstancePosition(meshes[1], 0).toArray()).toEqual(expectedPosition(pathTiles[0]));

      const pathProgressAttribute = tileGeometry.getAttribute('aPathProgress');
      expect(pathProgressAttribute).toBeInstanceOf(THREE.InstancedBufferAttribute);
      if (!(pathProgressAttribute instanceof THREE.InstancedBufferAttribute)) {
        throw new Error('Expected instanced aPathProgress attribute');
      }
      const initialProgressVersion = pathProgressAttribute.version;
      const expectedProgress = computePathProgressByTile(mapGrid);
      for (let index = 0; index < pathTiles.length; index += 1) {
        const tile = pathTiles[index];
        expect(pathProgressAttribute.getX(index)).toBeCloseTo(
          expectedProgress.get(gridKey(tile.x, tile.z)) ?? 0,
          5,
        );
      }

      const writesBefore = meshes.map((mesh) => resolveMatrixBacking(mesh).writeCount);
      const updatesBefore = meshes.map((mesh) => resolveMatrixBacking(mesh).updateCount);

      mockState.world = { mapGrid, currentMapIndex: 0 };
      rerender(renderWorld());

      const themeAfter = resolveMapVisualTheme(0, mapGrid);
      expect(themeAfter).not.toBe(themeBefore);
      const afterMeshes = Array.from(container.querySelectorAll('instancedmesh')).map(
        asDomInstancedMesh,
      );
      expect(afterMeshes).toHaveLength(4);

      for (let index = 0; index < afterMeshes.length; index += 1) {
        expect(afterMeshes[index]).toBe(meshes[index]);
        const props = readElementProps(afterMeshes[index]);
        const args = props?.args as unknown[];
        expect(args[0]).toBe(tileGeometry);
        expect(args[1]).toBeUndefined();
        expect(args[2]).toBe(TILE_INSTANCE_CAPACITY);

        const material = props?.material as THREE.ShaderMaterial;
        expect(material).toBeInstanceOf(THREE.ShaderMaterial);
        expect(material).not.toBe(initialMaterials[index]);
        expect((material.uniforms.uBaseColor.value as THREE.Color).getHexString()).toBe(
          themeAfter.palette[PALETTE_KEYS[index]].slice(1),
        );
        expect(material.uniforms.uPattern.value).toBe(themeAfter.patternIndex);

        const backing = resolveMatrixBacking(afterMeshes[index]);
        expect(backing.writeCount).toBeGreaterThan(writesBefore[index]);
        expect(backing.updateCount).toBeGreaterThan(updatesBefore[index]);
      }

      expect(readInstancePosition(afterMeshes[0], 0).toArray()).toEqual(
        expectedPosition(grassTiles[0]),
      );
      expect(readInstancePosition(afterMeshes[1], 0).toArray()).toEqual(
        expectedPosition(pathTiles[0]),
      );

      expect(pathProgressAttribute.version).toBeGreaterThan(initialProgressVersion);
      for (let index = 0; index < pathTiles.length; index += 1) {
        const tile = pathTiles[index];
        expect(pathProgressAttribute.getX(index)).toBeCloseTo(
          expectedProgress.get(gridKey(tile.x, tile.z)) ?? 0,
          5,
        );
      }
    } finally {
      unmount();
    }
  });
});
