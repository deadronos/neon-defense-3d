// @vitest-environment node

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import {
  GROUND_DISC_ROTATION_X,
  GROUND_DISC_Y_OFFSET,
  resolveGroundDiscAttenuation,
  updateGroundDisc,
} from '../../game/components/instancing/groundDiscs';
import { ensureInstanceColor } from '../../game/components/instancing/instancedUtils';

describe('groundDiscs', () => {
  it('attenuates radius and glow with quality and reduced motion while staying visible', () => {
    const full = resolveGroundDiscAttenuation(1, false);
    const low = resolveGroundDiscAttenuation(0.25, false);
    const reduced = resolveGroundDiscAttenuation(1, true);
    const clampedLow = resolveGroundDiscAttenuation(-5, false);
    const clampedHigh = resolveGroundDiscAttenuation(5, false);
    const fallback = resolveGroundDiscAttenuation(Number.NaN, false);

    expect(full).toEqual({ sizeScale: 1, intensityScale: 1 });
    expect(low.sizeScale).toBeLessThan(full.sizeScale);
    expect(low.intensityScale).toBeLessThan(full.intensityScale);
    expect(low.sizeScale).toBeGreaterThan(0.5);
    expect(low.intensityScale).toBeGreaterThan(0.5);
    expect(reduced.sizeScale).toBe(full.sizeScale);
    expect(reduced.intensityScale).toBeLessThan(full.intensityScale);
    expect(reduced.intensityScale).toBeGreaterThan(0.5);
    expect(clampedLow).toEqual(resolveGroundDiscAttenuation(0, false));
    expect(clampedHigh).toEqual(full);
    expect(fallback).toEqual(full);
  });

  it('writes a flat full-batch ground instance and attenuated color without allocating', () => {
    const mesh = new THREE.InstancedMesh(
      new THREE.CircleGeometry(1, 12),
      new THREE.MeshBasicMaterial(),
      4,
    );
    ensureInstanceColor(mesh, 4);
    const dummy = new THREE.Object3D();
    const matrix = new THREE.Matrix4();
    const position = new THREE.Vector3();
    const quaternion = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const color = new THREE.Color();

    try {
      const attenuation = resolveGroundDiscAttenuation(0.25, false);
      updateGroundDisc(1, mesh, dummy, 2, 0, -3, 1.5, '#ff0055', 1, attenuation);

      mesh.getMatrixAt(1, matrix);
      matrix.decompose(position, quaternion, scale);
      expect(position.x).toBeCloseTo(2);
      expect(position.y).toBeCloseTo(GROUND_DISC_Y_OFFSET);
      expect(position.z).toBeCloseTo(-3);
      expect(quaternion.x).toBeCloseTo(Math.sin(GROUND_DISC_ROTATION_X / 2));
      expect(scale.x).toBeCloseTo(1.5 * attenuation.sizeScale);
      expect(scale.y).toBeCloseTo(1.5 * attenuation.sizeScale);

      mesh.getColorAt(1, color);
      const expected = new THREE.Color('#ff0055').multiplyScalar(attenuation.intensityScale);
      expect(color.r).toBeCloseTo(expected.r);
      expect(color.g).toBeCloseTo(expected.g);
      expect(color.b).toBeCloseTo(expected.b);
    } finally {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
  });

  it('scales pulse smoothly and ignores missing meshes', () => {
    const mesh = new THREE.InstancedMesh(
      new THREE.CircleGeometry(1, 12),
      new THREE.MeshBasicMaterial(),
      4,
    );
    ensureInstanceColor(mesh, 4);
    const dummy = new THREE.Object3D();
    const matrix = new THREE.Matrix4();
    const scale = new THREE.Vector3();
    const color = new THREE.Color();
    const attenuation = resolveGroundDiscAttenuation(1, false);

    try {
      expect(() =>
        updateGroundDisc(0, undefined, dummy, 0, 0, 0, 1, '#ffffff', 1, attenuation),
      ).not.toThrow();

      updateGroundDisc(0, mesh, dummy, 0, 0, 0, 1, '#ffffff', 1, attenuation);
      mesh.getMatrixAt(0, matrix);
      scale.setFromMatrixScale(matrix);
      mesh.getColorAt(0, color);
      const baseScale = scale.x;
      const baseLuma = color.r + color.g + color.b;

      updateGroundDisc(0, mesh, dummy, 0, 0, 0, 1, '#ffffff', 1.5, attenuation);
      mesh.getMatrixAt(0, matrix);
      scale.setFromMatrixScale(matrix);
      mesh.getColorAt(0, color);
      expect(scale.x).toBeGreaterThan(baseScale);
      expect(color.r + color.g + color.b).toBeGreaterThan(baseLuma);
    } finally {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
  });
});
