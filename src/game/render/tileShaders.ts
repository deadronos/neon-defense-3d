import * as THREE from 'three';

import { TileType } from '../../types';

import type { MapVisualTheme } from './mapThemes';

export interface TerrainHoverState {
  x: number;
  z: number;
  active: number;
  color: THREE.Color;
}

// Vertex shader for pulsating neon grid lines
export const gridVertexShader = `
  varying vec3 vPosition;

  void main() {
    vPosition = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// Fragment shader for living neon grid lines with energy flow and reactive hover highlight
export const gridFragmentShader = `
  uniform float uTime;
  uniform float uReducedMotion;
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uPattern;
  uniform vec2 uHoverPos;
  uniform float uHoverActive;
  uniform vec3 uHoverColor;
  varying vec3 vPosition;

  void main() {
    float motionEnabled = 1.0 - step(0.5, uReducedMotion);
    float animTime = uTime * motionEnabled;

    // Slow breathing pulse
    float pulse = mix(0.85, sin(animTime * 2.0) * 0.25 + 0.75, motionEnabled);

    // Traveling energy waves along X and Z grid lines
    float waveX = sin(vPosition.x * 0.65 - animTime * 2.1) * 0.5 + 0.5;
    float waveZ = cos(vPosition.z * 0.65 + animTime * 1.7) * 0.5 + 0.5;
    // Per-map pattern changes edge wave shapes without adding geometry
    float patternId = floor(uPattern + 0.5);
    float patternWave = waveX * 0.6 + waveZ * 0.4;
    if (patternId > 2.5) {
      patternWave = sin(length(vPosition.xz) * 0.9 - animTime * 2.2) * 0.5 + 0.5;
    } else if (patternId > 1.5) {
      patternWave = sin((vPosition.x + vPosition.z) * 0.7 - animTime * 1.9) * 0.5 + 0.5;
    } else if (patternId > 0.5) {
      patternWave =
        waveZ * 0.65 +
        (sin((vPosition.x - vPosition.z) * 0.55 - animTime * 1.5) * 0.5 + 0.5) * 0.35;
    }
    float circuitFlow = mix(0.85, 0.65 + 0.35 * patternWave, motionEnabled);

    // Reactive highlight around hovered tile
    float hoverDist = length(vPosition.xz - uHoverPos);
    float hoverGlow = exp(-hoverDist * 0.55) * uHoverActive;

    float finalOpacity = clamp(uOpacity * pulse * circuitFlow + hoverGlow * 0.55, 0.0, 1.0);
    vec3 baseNeon = uColor * (0.9 + pulse * 0.25 + circuitFlow * 0.15);
    vec3 finalColor = mix(baseNeon, uHoverColor * 1.6, clamp(hoverGlow * 0.85, 0.0, 1.0));

    gl_FragColor = vec4(finalColor, finalOpacity);
  }
`;

// Vertex shader for instanced living neon tiles
export const tileVertexShader = `
  attribute float aPathProgress;

  varying vec3 vPosition;
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying float vPathProgress;

  void main() {
    vPosition = position;
    vUv = uv;
    vPathProgress = aPathProgress;
    vec4 worldPos = instanceMatrix * vec4(position, 1.0);
    vWorldPos = worldPos.xyz;
    vec4 mvPosition = modelViewMatrix * worldPos;
    gl_Position = projectionMatrix * mvPosition;
  }
`;

// Fragment shader for living neon terrain tiles (circuits, path flow, spawn/base cores, hover glow)
export const tileFragmentShader = `
  uniform float uTime;
  uniform float uReducedMotion;
  uniform float uTileKind;
  uniform float uPattern;
  uniform vec3 uBaseColor;
  uniform vec2 uHoverPos;
  uniform float uHoverActive;
  uniform vec3 uHoverColor;
  varying vec3 vPosition;
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying float vPathProgress;

  void main() {
    float motionEnabled = 1.0 - step(0.5, uReducedMotion);
    float animTime = uTime * motionEnabled;

    // Subtle tile edge circuit frame
    vec2 edgeDist = min(vUv, 1.0 - vUv);
    float minEdge = min(edgeDist.x, edgeDist.y);
    float borderLine = 1.0 - smoothstep(0.02, 0.06, minEdge);
    float innerTrace = (1.0 - smoothstep(0.0, 0.015, abs(minEdge - 0.14))) * 0.45;

    // Center node / conduit coordinates
    vec2 centeredUv = vUv - 0.5;
    float centerDist = length(centeredUv);

    // Per-map pattern trace masks selected by uPattern without new geometry
    float patternId = floor(uPattern + 0.5);
    float diamondDist = abs(centeredUv.x) + abs(centeredUv.y);
    float hexFrame = (1.0 - smoothstep(0.0, 0.02, abs(diamondDist - 0.34))) * 0.55;
    float hexTrace = (1.0 - smoothstep(0.0, 0.015, abs(diamondDist - 0.2))) * 0.45;
    float diagonalTrace =
      (1.0 - smoothstep(0.01, 0.035, abs(fract((vUv.x + vUv.y) * 2.0) - 0.5))) * 0.5;
    float rippleTrace =
      (1.0 - smoothstep(0.0, 0.018, abs(centerDist - 0.22))) * 0.5 +
      (1.0 - smoothstep(0.0, 0.018, abs(centerDist - 0.38))) * 0.3;
    float patternTrace = borderLine * 0.35 + innerTrace;
    if (patternId > 2.5) {
      patternTrace = rippleTrace;
    } else if (patternId > 1.5) {
      patternTrace = diagonalTrace;
    } else if (patternId > 0.5) {
      patternTrace = hexFrame + hexTrace;
    }

    // Arena-wide slow energy scan wave
    float scanWave = sin(vWorldPos.x * 0.35 + vWorldPos.z * 0.25 - animTime * 1.4) * 0.5 + 0.5;
    float ambientPulse = mix(0.95, 0.88 + 0.14 * scanWave, motionEnabled);

    // Subtle vertical tile gradient + edge bounce keep terrain from reading flat without lights
    float gradientShade = mix(0.88, 1.08, vUv.y);
    float edgeBounce = (1.0 - smoothstep(0.0, 0.2, minEdge)) * 0.12;
    vec3 finalColor = uBaseColor * ambientPulse * gradientShade + uBaseColor * edgeBounce;

    if (uTileKind < 0.5) {
      // Grass / buildable tile: subtle cybernetic circuit traces shaped per map pattern
      float tracePulse = 0.4 + 0.6 * scanWave * motionEnabled;
      float circuitGlow =
        patternId < 0.5
          ? borderLine * 0.35 + innerTrace * tracePulse
          : patternTrace * (0.75 + 0.25 * scanWave * motionEnabled);
      finalColor += vec3(0.0, 0.45, 0.65) * circuitGlow * 0.35;
    } else if (uTileKind < 1.5) {
      // Path tile: energy streams spawn-to-base along normalized path progress
      float flow = sin(vPathProgress * 18.0 - animTime * 3.4) * 0.5 + 0.5;
      float conduit = 1.0 - smoothstep(0.04, 0.16, min(abs(centeredUv.x), abs(centeredUv.y)));
      float patternConduit = conduit;
      if (patternId > 2.5) {
        patternConduit = 1.0 - smoothstep(0.04, 0.14, abs(centerDist - 0.26));
      } else if (patternId > 1.5) {
        patternConduit =
          1.0 - smoothstep(0.03, 0.12, abs(fract((vUv.x + vUv.y) * 2.0) - 0.5) * 0.25);
      } else if (patternId > 0.5) {
        patternConduit = 1.0 - smoothstep(0.04, 0.14, abs(diamondDist - 0.24));
      }
      float pathPulse = mix(0.55, 0.35 + 0.65 * flow, motionEnabled);
      finalColor +=
        vec3(0.0, 0.72, 0.95) * (borderLine * 0.45 + patternConduit * 0.35 * pathPulse);
    } else if (uTileKind < 2.5) {
      // Spawn tile: pulsing crimson warning core
      float coreRing = 1.0 - smoothstep(0.02, 0.06, abs(centerDist - 0.26));
      float spawnPulse = mix(0.75, 0.45 + 0.55 * sin(animTime * 3.2), motionEnabled);
      finalColor += vec3(0.95, 0.2, 0.35) * (coreRing * 0.6 + borderLine * 0.5) * spawnPulse;
    } else {
      // Base tile: harmonic violet/cyan shield core
      float shieldRing = 1.0 - smoothstep(0.02, 0.06, abs(centerDist - 0.28));
      float basePulse = mix(0.8, 0.5 + 0.5 * sin(animTime * 2.4 + 1.2), motionEnabled);
      finalColor += vec3(0.45, 0.35, 1.0) * (shieldRing * 0.65 + borderLine * 0.5) * basePulse;
    }

    // Reactive highlight around hovered tile
    float hoverDist = length(vWorldPos.xz - uHoverPos);
    float hoverGlow = exp(-hoverDist * 0.65) * uHoverActive;
    finalColor += uHoverColor * hoverGlow * 0.45;

    gl_FragColor = vec4(finalColor, 1.0);
  }
`;

export const createTileMaterial = (
  color: string,
  tileKind = 0,
  pattern = 0,
): THREE.ShaderMaterial => {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uReducedMotion: { value: 0 },
      uTileKind: { value: tileKind },
      uPattern: { value: pattern },
      uBaseColor: { value: new THREE.Color(color) },
      uHoverPos: { value: new THREE.Vector2(-999, -999) },
      uHoverActive: { value: 0 },
      uHoverColor: { value: new THREE.Color('#00f2ff') },
    },
    vertexShader: tileVertexShader,
    fragmentShader: tileFragmentShader,
    toneMapped: false,
  });
};

export const createGridMaterial = (color = '#00f2ff', pattern = 0): THREE.ShaderMaterial => {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uReducedMotion: { value: 0 },
      uColor: { value: new THREE.Color(color) },
      uOpacity: { value: 0.4 },
      uPattern: { value: pattern },
      uHoverPos: { value: new THREE.Vector2(-999, -999) },
      uHoverActive: { value: 0 },
      uHoverColor: { value: new THREE.Color('#00f2ff') },
    },
    vertexShader: gridVertexShader,
    fragmentShader: gridFragmentShader,
    transparent: true,
  });
};

export interface TerrainMaterialSet {
  readonly grid: THREE.ShaderMaterial;
  readonly grass: THREE.ShaderMaterial;
  readonly path: THREE.ShaderMaterial;
  readonly spawn: THREE.ShaderMaterial;
  readonly base: THREE.ShaderMaterial;
  readonly all: readonly THREE.ShaderMaterial[];
}

/** Builds the themed terrain materials consumed by the world tiles and grid. */
export const createTerrainMaterials = (theme: MapVisualTheme): TerrainMaterialSet => {
  const grid = createGridMaterial(theme.palette.grid, theme.patternIndex);
  const grass = createTileMaterial(theme.palette.grass, TileType.Grass, theme.patternIndex);
  const path = createTileMaterial(theme.palette.path, TileType.Path, theme.patternIndex);
  const spawn = createTileMaterial(theme.palette.spawn, TileType.Spawn, theme.patternIndex);
  const base = createTileMaterial(theme.palette.base, TileType.Base, theme.patternIndex);
  return { grid, grass, path, spawn, base, all: [grid, grass, path, spawn, base] };
};

export const disposeTerrainMaterials = (materials: TerrainMaterialSet): void => {
  for (const material of materials.all) {
    material.dispose();
  }
};

export const updateTerrainShaderUniforms = (
  materials: readonly THREE.ShaderMaterial[],
  time: number,
  reducedMotion: boolean,
  hover?: TerrainHoverState,
): void => {
  const reducedMotionValue = reducedMotion ? 1 : 0;
  const effectiveTime = reducedMotion ? 0 : time;

  for (const material of materials) {
    const uniforms = material.uniforms;
    uniforms.uTime.value = effectiveTime;
    uniforms.uReducedMotion.value = reducedMotionValue;
    if (hover) {
      (uniforms.uHoverPos.value as THREE.Vector2).set(hover.x, hover.z);
      uniforms.uHoverActive.value = hover.active;
      (uniforms.uHoverColor.value as THREE.Color).copy(hover.color);
    }
  }
};
