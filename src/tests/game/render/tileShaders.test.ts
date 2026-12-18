// @vitest-environment node

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import {
  createGridMaterial,
  createTileMaterial,
  gridFragmentShader,
  tileFragmentShader,
  tileVertexShader,
  updateTerrainShaderUniforms,
} from '../../../game/render/tileShaders';
import { TileType } from '../../../types';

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
});
