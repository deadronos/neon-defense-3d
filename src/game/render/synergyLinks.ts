import * as THREE from 'three';

import type { TowerEntity } from '../../types';

import { getSynergyColorComponents, resolveLinkSynergyType } from './synergyPalette';

export const SYNERGY_LINK_VERTEX_SHADER = /* glsl */ `
  attribute float aProgress;
  attribute float aSelected;

  varying vec3 vColor;
  varying float vProgress;
  varying float vSelected;

  void main() {
    vColor = color;
    vProgress = aProgress;
    vSelected = aSelected;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const SYNERGY_LINK_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uPulseStrength;
  uniform float uPulseSpeed;
  uniform float uSelectedStrength;
  uniform float uBaseGlow;

  varying vec3 vColor;
  varying float vProgress;
  varying float vSelected;

  void main() {
    float travel = fract(vProgress - uTime * uPulseSpeed);
    float pulse = smoothstep(0.82, 1.0, travel) * uPulseStrength;
    float selectedBoost = 1.0 + vSelected * uSelectedStrength;
    vec3 finalColor = vColor * (uBaseGlow + pulse) * selectedBoost;
    gl_FragColor = vec4(finalColor, 1.0);
    #include <colorspace_fragment>
  }
`;

export const SYNERGY_LINK_MATERIAL_DEFAULTS = {
  pulseStrength: 1,
  selectedStrength: 1.6,
  baseGlow: 0.75,
  pulseSpeed: 0.85,
} as const;

export const createSynergyLinkUniforms = () => ({
  uTime: { value: 0 },
  uPulseStrength: { value: SYNERGY_LINK_MATERIAL_DEFAULTS.pulseStrength },
  uPulseSpeed: { value: SYNERGY_LINK_MATERIAL_DEFAULTS.pulseSpeed },
  uSelectedStrength: { value: SYNERGY_LINK_MATERIAL_DEFAULTS.selectedStrength },
  uBaseGlow: { value: SYNERGY_LINK_MATERIAL_DEFAULTS.baseGlow },
});

export const createSynergyLinkMaterialParams = (): THREE.ShaderMaterialParameters => ({
  uniforms: createSynergyLinkUniforms(),
  vertexShader: SYNERGY_LINK_VERTEX_SHADER,
  fragmentShader: SYNERGY_LINK_FRAGMENT_SHADER,
  vertexColors: true,
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  toneMapped: false,
});

export const createSynergyLinkMaterial = (): THREE.ShaderMaterial =>
  new THREE.ShaderMaterial(createSynergyLinkMaterialParams());

export interface SynergyLinkBuffers {
  readonly positions: number[];
  readonly colors: number[];
  readonly progress: number[];
  readonly selected: number[];
}

/**
 * Builds deterministic per-vertex buffers for unique synergy links. Progress
 * drives the GPU pulse phase (0 at the first tower, 1 at the partner) and
 * selection flags link endpoints for a static highlight.
 */
export const buildSynergyLinkBuffers = (
  towers: readonly TowerEntity[],
  selectedEntityId: string | null = null,
): SynergyLinkBuffers => {
  const towerMap = new Map(towers.map((tower) => [tower.id, tower]));
  const processedLinks = new Set<string>();
  const positions: number[] = [];
  const colors: number[] = [];
  const progress: number[] = [];
  const selected: number[] = [];

  for (const tower of towers) {
    if (!tower.activeSynergies) continue;

    for (const synergy of tower.activeSynergies) {
      const partner = towerMap.get(synergy.partnerId);
      if (!partner) continue;

      const [firstId, secondId] =
        tower.id < partner.id ? [tower.id, partner.id] : [partner.id, tower.id];
      const type = resolveLinkSynergyType(synergy.type);
      const key = `${firstId}|${secondId}|${type}`;
      if (processedLinks.has(key)) continue;
      processedLinks.add(key);

      const [r, g, b] = getSynergyColorComponents(type);
      positions.push(
        tower.position[0],
        1,
        tower.position[2],
        partner.position[0],
        1,
        partner.position[2],
      );
      colors.push(r, g, b, r, g, b);
      progress.push(0, 1);
      const highlighted = tower.id === selectedEntityId || partner.id === selectedEntityId;
      const selectedValue = highlighted ? 1 : 0;
      selected.push(selectedValue, selectedValue);
    }
  }

  return { positions, colors, progress, selected };
};

export const sameSynergyTopology = (
  previous: readonly TowerEntity[],
  towers: readonly TowerEntity[],
): boolean =>
  previous.length === towers.length &&
  previous.every((tower, index) => {
    const next = towers[index];
    return (
      tower.id === next.id &&
      tower.position[0] === next.position[0] &&
      tower.position[2] === next.position[2] &&
      tower.activeSynergies === next.activeSynergies
    );
  });
