// @vitest-environment node

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { MAP_THEMES } from '../../../game/render/mapThemes';
import {
  createGridMaterial,
  createTerrainMaterials,
  createTileMaterial,
  disposeTerrainMaterials,
  gridFragmentShader,
  tileFragmentShader,
  tileVertexShader,
  updateTerrainShaderUniforms,
} from '../../../game/render/tileShaders';
import { TileType } from '../../../types';

const colorHex = (value: unknown) => (value as THREE.Color).getHexString();

describe('tileShaders', () => {
  it('creates tile materials with living terrain uniforms and tile kind', () => {
    const grass = createTileMaterial('#0b1020', TileType.Grass);
    const path = createTileMaterial('#0b3a5a', TileType.Path);

    try {
      expect(grass.toneMapped).toBe(false);
      expect(grass.uniforms.uTileKind.value).toBe(TileType.Grass);
      expect(path.uniforms.uTileKind.value).toBe(TileType.Path);
      expect(grass.uniforms.uReducedMotion.value).toBe(0);
      expect(grass.uniforms.uHoverActive.value).toBe(0);
      expect(grass.uniforms.uHoverPos.value).toBeInstanceOf(THREE.Vector2);
      expect(grass.uniforms.uHoverColor.value).toBeInstanceOf(THREE.Color);
    } finally {
      grass.dispose();
      path.dispose();
    }
  });

  it('creates grid material with reactive hover and reduced-motion uniforms', () => {
    const grid = createGridMaterial();
    try {
      expect(grid.transparent).toBe(true);
      expect(grid.uniforms.uOpacity.value).toBeCloseTo(0.4);
      expect(grid.uniforms.uReducedMotion.value).toBe(0);
      expect(grid.uniforms.uHoverActive.value).toBe(0);
      expect(grid.uniforms.uHoverPos.value).toBeInstanceOf(THREE.Vector2);
      expect(grid.uniforms.uHoverColor.value).toBeInstanceOf(THREE.Color);
    } finally {
      grid.dispose();
    }
  });

  it('updates terrain uniforms and freezes time under reduced motion', () => {
    const grid = createGridMaterial();
    const path = createTileMaterial('#0b3a5a', TileType.Path);
    const materials = [grid, path];
    const hoverColor = new THREE.Color('#00ff00');

    try {
      updateTerrainShaderUniforms(materials, 12.5, false, {
        x: 4,
        z: 6,
        active: 0.85,
        color: hoverColor,
      });

      for (const mat of materials) {
        expect(mat.uniforms.uTime.value).toBe(12.5);
        expect(mat.uniforms.uReducedMotion.value).toBe(0);
        expect((mat.uniforms.uHoverPos.value as THREE.Vector2).x).toBe(4);
        expect((mat.uniforms.uHoverPos.value as THREE.Vector2).y).toBe(6);
        expect(mat.uniforms.uHoverActive.value).toBeCloseTo(0.85);
        expect((mat.uniforms.uHoverColor.value as THREE.Color).getHex()).toBe(hoverColor.getHex());
      }

      updateTerrainShaderUniforms(materials, 20.0, true);
      for (const mat of materials) {
        expect(mat.uniforms.uTime.value).toBe(0);
        expect(mat.uniforms.uReducedMotion.value).toBe(1);
      }
    } finally {
      grid.dispose();
      path.dispose();
    }
  });

  it('includes world-space circuit and hover shader varyings/uniforms', () => {
    expect(tileVertexShader).toContain('vWorldPos');
    expect(tileVertexShader).toContain('vUv');
    expect(tileFragmentShader).toContain('uTileKind');
    expect(tileFragmentShader).toContain('uReducedMotion');
    expect(tileFragmentShader).toContain('uHoverPos');
    expect(gridFragmentShader).toContain('uReducedMotion');
    expect(gridFragmentShader).toContain('uHoverPos');
  });

  it('adds subtle vertical gradient and edge-bounce shading while keeping reduced-motion freeze', () => {
    expect(tileFragmentShader).toContain('gradientShade');
    expect(tileFragmentShader).toContain('mix(0.88, 1.08, vUv.y)');
    expect(tileFragmentShader).toContain('edgeBounce');
    expect(tileFragmentShader).toContain('smoothstep(0.0, 0.2, minEdge)');
    expect(tileFragmentShader).toContain(
      'vec3 finalColor = uBaseColor * ambientPulse * gradientShade + uBaseColor * edgeBounce',
    );
    expect(tileFragmentShader).toContain('uReducedMotion');
    expect(tileFragmentShader).toContain('float motionEnabled = 1.0 - step(0.5, uReducedMotion)');
  });

  it('streams path energy from per-instance path progress instead of a world diagonal', () => {
    expect(tileVertexShader).toContain('attribute float aPathProgress');
    expect(tileVertexShader).toContain('varying float vPathProgress');
    expect(tileVertexShader).toContain('vPathProgress = aPathProgress');
    expect(tileFragmentShader).toContain('varying float vPathProgress');
    expect(tileFragmentShader).toContain('sin(vPathProgress * 18.0 - animTime * 3.4)');
    expect(tileFragmentShader).not.toMatch(
      /vWorldPos\.x\s*\*\s*0\.85\s*\+\s*vWorldPos\.z\s*\*\s*0\.85/,
    );
  });

  it('accepts an optional uPattern uniform while preserving existing callers', () => {
    const defaultTile = createTileMaterial('#123456', TileType.Path);
    const patternedTile = createTileMaterial('#123456', TileType.Path, 2);
    const defaultGrid = createGridMaterial();
    const themedGrid = createGridMaterial('#ff00ff', 3);

    try {
      expect(defaultTile.uniforms.uPattern.value).toBe(0);
      expect(patternedTile.uniforms.uPattern.value).toBe(2);
      expect(defaultGrid.uniforms.uPattern.value).toBe(0);
      expect(themedGrid.uniforms.uPattern.value).toBe(3);
      expect((themedGrid.uniforms.uColor.value as THREE.Color).getHexString()).toBe('ff00ff');
    } finally {
      defaultTile.dispose();
      patternedTile.dispose();
      defaultGrid.dispose();
      themedGrid.dispose();
    }
  });

  it('varies shader edges, traces, and flow patterns from uPattern', () => {
    expect(tileFragmentShader).toContain('uniform float uPattern');
    expect(tileFragmentShader).toContain('float patternId = floor(uPattern + 0.5)');
    expect(tileFragmentShader).toContain('patternTrace = hexFrame + hexTrace');
    expect(tileFragmentShader).toContain('patternTrace = diagonalTrace');
    expect(tileFragmentShader).toContain('patternTrace = rippleTrace');
    expect(tileFragmentShader).toContain('patternConduit');
    expect(gridFragmentShader).toContain('uniform float uPattern');
    expect(gridFragmentShader).toContain('float patternWave');
  });

  it('builds themed terrain materials from a map visual theme', () => {
    const theme = MAP_THEMES[1];
    const materials = createTerrainMaterials(theme);

    try {
      expect(colorHex(materials.grid.uniforms.uColor.value)).toBe(theme.palette.grid.slice(1));
      expect(colorHex(materials.grass.uniforms.uBaseColor.value)).toBe(
        theme.palette.grass.slice(1),
      );
      expect(colorHex(materials.path.uniforms.uBaseColor.value)).toBe(theme.palette.path.slice(1));
      expect(colorHex(materials.spawn.uniforms.uBaseColor.value)).toBe(
        theme.palette.spawn.slice(1),
      );
      expect(colorHex(materials.base.uniforms.uBaseColor.value)).toBe(theme.palette.base.slice(1));
      expect(materials.grass.uniforms.uTileKind.value).toBe(TileType.Grass);
      expect(materials.path.uniforms.uTileKind.value).toBe(TileType.Path);
      expect(materials.spawn.uniforms.uTileKind.value).toBe(TileType.Spawn);
      expect(materials.base.uniforms.uTileKind.value).toBe(TileType.Base);
      expect(materials.all).toHaveLength(5);
      for (const material of materials.all) {
        expect(material.uniforms.uPattern.value).toBe(theme.patternIndex);
      }
    } finally {
      disposeTerrainMaterials(materials);
    }
  });
});
