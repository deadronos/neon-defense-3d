import type * as THREE from 'three';

import { TEMP_COLOR } from './instancedUtils';

export const GROUND_DISC_Y_OFFSET = 0.035;
export const GROUND_DISC_ROTATION_X = -Math.PI / 2;

export interface GroundDiscAttenuation {
  /** Radius multiplier for the disc geometry. */
  readonly sizeScale: number;
  /** Color multiplier fed into the additive instance color. */
  readonly intensityScale: number;
}

/**
 * Resolves quality and reduced-motion attenuation once per render. Ground
 * discs stay visible on every quality tier (they carry entity depth), while
 * low quality and reduced motion dim them without removing them.
 */
export const resolveGroundDiscAttenuation = (
  effectDensity = 1,
  reducedMotion = false,
): GroundDiscAttenuation => {
  const density = Number.isFinite(effectDensity) ? Math.min(1, Math.max(0, effectDensity)) : 1;
  const sizeScale = 0.75 + 0.25 * density;
  const intensityScale = (0.5 + 0.5 * density) * (reducedMotion ? 0.7 : 1);
  return { sizeScale, intensityScale };
};

/**
 * Writes one ground disc instance without allocating. The `pulse` value
 * scales both radius and (modestly) glow; reduced-motion callers pass 1.
 */
export const updateGroundDisc = (
  index: number,
  mesh: THREE.InstancedMesh | undefined,
  dummy: THREE.Object3D,
  x: number,
  groundY: number,
  z: number,
  radius: number,
  color: THREE.ColorRepresentation,
  pulse: number,
  attenuation: GroundDiscAttenuation,
): void => {
  if (mesh == null) return;

  const scale = radius * attenuation.sizeScale * pulse;
  dummy.position.set(x, groundY + GROUND_DISC_Y_OFFSET, z);
  dummy.rotation.set(GROUND_DISC_ROTATION_X, 0, 0);
  dummy.scale.set(scale, scale, 1);
  dummy.updateMatrix();
  mesh.setMatrixAt(index, dummy.matrix);

  TEMP_COLOR.set(color).multiplyScalar(attenuation.intensityScale * (0.85 + 0.15 * pulse));
  mesh.setColorAt(index, TEMP_COLOR);
};
