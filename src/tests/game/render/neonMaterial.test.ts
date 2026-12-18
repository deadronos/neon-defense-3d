// @vitest-environment node

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { ensureInstanceColor } from '../../../game/components/instancing/instancedUtils';
import {
  NEON_MATERIAL_DEFAULTS,
  createGroundDiscMaterial,
  createNeonMaterial,
  groundDiscFragmentShader,
  groundDiscVertexShader,
  neonFragmentShader,
  neonVertexShader,
} from '../../../game/render/neonMaterial';

describe('neonMaterial', () => {
  it('creates a light-free toneMapped-off shader material with instance-color support', () => {
    const material = createNeonMaterial();
    try {
      expect(material).toBeInstanceOf(THREE.ShaderMaterial);
      expect(material.toneMapped).toBe(false);
      expect(material.vertexColors).toBe(true);
      expect(material.transparent).toBe(false);
      expect(material.depthWrite).toBe(true);
      expect(material.blending).toBe(THREE.NormalBlending);
      expect(material.vertexShader).toBe(neonVertexShader);
      expect(material.fragmentShader).toBe(neonFragmentShader);

      expect(material.uniforms.uRimStrength.value).toBe(NEON_MATERIAL_DEFAULTS.rimStrength);
      expect(material.uniforms.uRimPower.value).toBe(NEON_MATERIAL_DEFAULTS.rimPower);
      expect(material.uniforms.uKeyStrength.value).toBe(NEON_MATERIAL_DEFAULTS.keyStrength);
      expect(material.uniforms.uKeyPower.value).toBe(NEON_MATERIAL_DEFAULTS.keyPower);
      expect(material.uniforms.uOpacity.value).toBe(1);
      expect(material.uniforms.uKeyDirection.value).toBeInstanceOf(THREE.Vector3);
      const direction = material.uniforms.uKeyDirection.value as THREE.Vector3;
      expect(direction.length()).toBeCloseTo(1, 5);
    } finally {
      material.dispose();
    }
  });

  it('computes rim/fresnel from world normal and view direction without scene lights', () => {
    expect(neonVertexShader).toContain('USE_INSTANCING_COLOR');
    expect(neonVertexShader).toContain('instanceColor');
    expect(neonVertexShader).toContain('instanceMatrix');
    expect(neonVertexShader).toContain('USE_COLOR');
    expect(neonVertexShader).toContain('vWorldNormal');
    expect(neonVertexShader).toContain('vWorldPosition');
    expect(neonFragmentShader).toContain('cameraPosition - vWorldPosition');
    expect(neonFragmentShader).toContain('dot(normal, viewDirection)');
    expect(neonFragmentShader).toContain('pow(');
    expect(neonFragmentShader).toContain('uRimStrength');
    expect(neonFragmentShader).toContain('uKeyDirection');
    expect(neonFragmentShader).toContain('pow(key, uKeyPower)');
    expect(neonFragmentShader).toContain('#include <colorspace_fragment>');
    expect(neonFragmentShader).not.toContain('directionalLight');
    expect(neonFragmentShader).not.toContain('pointLight');
  });

  it('honors additive/depth-safe overrides and uniform options', () => {
    const material = createNeonMaterial({
      baseColor: '#00ffff',
      transparent: true,
      opacity: 0.3,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      rimStrength: 1.2,
      rimPower: 3,
      keyStrength: 0,
      keyPower: 3.5,
      keyDirection: [0, 2, 0],
    });
    try {
      expect(material.transparent).toBe(true);
      expect(material.opacity).toBe(0.3);
      expect(material.blending).toBe(THREE.AdditiveBlending);
      expect(material.depthWrite).toBe(false);
      expect(material.toneMapped).toBe(false);
      expect(material.uniforms.uRimStrength.value).toBe(1.2);
      expect(material.uniforms.uRimPower.value).toBe(3);
      expect(material.uniforms.uKeyStrength.value).toBe(0);
      expect(material.uniforms.uKeyPower.value).toBe(3.5);
      expect(material.uniforms.uOpacity.value).toBe(0.3);
      const direction = material.uniforms.uKeyDirection.value as THREE.Vector3;
      expect(direction.y).toBeCloseTo(1, 5);
      expect((material.uniforms.uBaseColor.value as THREE.Color).getHex()).toBe(
        new THREE.Color('#00ffff').getHex(),
      );
    } finally {
      material.dispose();
    }
  });

  it('pairs with ensureInstanceColor on instanced geometry', () => {
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), createNeonMaterial(), 4);
    try {
      ensureInstanceColor(mesh, 4);
      expect(mesh.instanceColor).not.toBeNull();
      expect(mesh.instanceColor?.count).toBe(4);
      expect(mesh.geometry.getAttribute('color')).toBeDefined();
      expect(mesh.geometry.getAttribute('instanceColor')).toBe(mesh.instanceColor);
    } finally {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
  });

  it('creates an additive radial-falloff ground disc material', () => {
    const material = createGroundDiscMaterial();
    try {
      expect(material.toneMapped).toBe(false);
      expect(material.transparent).toBe(true);
      expect(material.depthWrite).toBe(false);
      expect(material.blending).toBe(THREE.AdditiveBlending);
      expect(material.opacity).toBe(NEON_MATERIAL_DEFAULTS.groundDiscOpacity);
      expect(material.uniforms.uOpacity.value).toBe(NEON_MATERIAL_DEFAULTS.groundDiscOpacity);
      expect(groundDiscVertexShader).toContain('instanceColor');
      expect(groundDiscVertexShader).toContain('USE_INSTANCING_COLOR');
      expect(groundDiscFragmentShader).toContain('length(vUv - vec2(0.5))');
      expect(groundDiscFragmentShader).toContain('smoothstep');
    } finally {
      material.dispose();
    }
  });
});
