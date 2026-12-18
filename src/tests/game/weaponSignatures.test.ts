// @vitest-environment node

import { Object3D, Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';

import {
  PROJECTILE_TYPES,
  alignProjectileToTravel,
  createProjectileGeometry,
  resolveEffectAttenuation,
} from '../../game/components/instancing/weaponSignatures';
import { TowerType } from '../../types';

describe('weapon firing signatures', () => {
  it('creates a distinct +Z aligned geometry for each weapon type', () => {
    const geometries = PROJECTILE_TYPES.map((type) => createProjectileGeometry(type));
    try {
      const geometryTypes = [
        'IcosahedronGeometry',
        'BoxGeometry',
        'CylinderGeometry',
        'OctahedronGeometry',
        'ConeGeometry',
      ];
      expect(geometries.map((geometry) => geometry.type)).toEqual(geometryTypes);
      expect(new Set(geometries.map((geometry) => geometry.type)).size).toBe(5);

      const extents = geometries.map((geometry) => {
        geometry.computeBoundingBox();
        const box = geometry.boundingBox;
        if (!box) throw new Error('Expected bounding box');
        return {
          x: box.max.x - box.min.x,
          y: box.max.y - box.min.y,
          z: box.max.z - box.min.z,
        };
      });

      const [basic, rapid, sniper, cryo, missile] = extents;
      // Basic stays a compact orb; all other shapes are longer along +Z.
      expect(basic.z).toBeCloseTo(basic.x);
      for (const extent of [rapid, sniper, cryo, missile]) {
        expect(extent.z).toBeGreaterThan(extent.x);
        expect(extent.z).toBeGreaterThan(extent.y);
      }
      expect(sniper.z).toBeGreaterThan(rapid.z);
      expect(sniper.z).toBeGreaterThan(missile.z);
    } finally {
      for (const geometry of geometries) geometry.dispose();
    }
  });

  it('orients elongated projectiles along travel with safe fallbacks', () => {
    const dummy = new Object3D();
    const forward = new Vector3();

    alignProjectileToTravel(dummy, [0, 0, 0], [3, 0, 0], undefined, true);
    forward.set(0, 0, 1).applyQuaternion(dummy.quaternion);
    expect(forward.x).toBeCloseTo(1);
    expect(forward.y).toBeCloseTo(0);
    expect(forward.z).toBeCloseTo(0);

    // Zero movement falls back to the last known target direction.
    alignProjectileToTravel(dummy, [0, 0, 0], [0, 0, 0], [0, 0, -4], true);
    forward.set(0, 0, 1).applyQuaternion(dummy.quaternion);
    expect(forward.z).toBeCloseTo(-1);

    // Zero movement with no fallback keeps identity orientation.
    alignProjectileToTravel(dummy, [0, 0, 0], [0, 0, 0], undefined, true);
    expect(dummy.quaternion.equals(new Quaternion())).toBe(true);

    // Non-elongated signatures stay identity even while moving.
    alignProjectileToTravel(dummy, [0, 0, 0], [4, 0, 0], undefined, false);
    expect(dummy.quaternion.equals(new Quaternion())).toBe(true);
  });

  it('attenuates effects by quality density and reduced motion', () => {
    expect(resolveEffectAttenuation()).toEqual({
      sizeScale: 1,
      lengthScale: 1,
      intensityScale: 1,
    });

    const lowQuality = resolveEffectAttenuation(0.25);
    expect(lowQuality.sizeScale).toBeLessThan(1);
    expect(lowQuality.lengthScale).toBeLessThan(1);
    expect(lowQuality.intensityScale).toBeLessThan(1);

    const reduced = resolveEffectAttenuation(1, true);
    expect(reduced.sizeScale).toBe(1);
    expect(reduced.lengthScale).toBeLessThan(lowQuality.lengthScale);
    expect(reduced.intensityScale).toBeLessThan(1);

    expect(resolveEffectAttenuation(2)).toEqual(resolveEffectAttenuation(1));
    expect(resolveEffectAttenuation(Number.NaN)).toEqual(resolveEffectAttenuation(1));
  });

  it('provides signatures for every tower type', () => {
    expect([...PROJECTILE_TYPES].sort()).toEqual(Object.values(TowerType).sort());
  });
});
