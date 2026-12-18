import { useFrame } from '@react-three/fiber';
import type { BloomEffect, ChromaticAberrationEffect } from 'postprocessing';
import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';

import { useRenderState, useWorld } from '../gameContexts';
import { TILE_SIZE } from '../maps/mapLayouts';
import {
  applyFeedbackCue,
  consumeFeedbackCues,
  createInitialFeedbackVisualState,
  decayFeedbackVisualState,
  findSpawnTile,
  getWarningPingProgress,
  resetFeedbackVisualState,
} from '../render/feedback';
import type { FeedbackVisualState } from '../render/feedback';

const BLOOM_PULSE_BOOST = 0.5;
const CHROMA_PULSE_BOOST = 0.005;
const MAX_SHAKE_WIDTH_RATIO = 0.006;
const MAX_SHAKE_HEIGHT_RATIO = 0.008;
const SHAKE_FREQUENCY_X = 57;
const SHAKE_FREQUENCY_Y = 43;
const WARNING_RING_WIDTH = 0.14;
const WARNING_RING_Y = 0.12;
const WARNING_RING_MIN_SCALE = 0.32;
const WARNING_RING_MAX_SCALE = 1.05;
const WARNING_RING_OPACITY = 0.85;
const WARNING_RING_ROTATION: [number, number, number] = [-Math.PI / 2, 0, 0];
const SKIP_RAYCAST = () => null;

interface CameraRef {
  current: THREE.PerspectiveCamera | null;
}

interface ShakeFrameState {
  camera: THREE.Camera;
  size: { width: number; height: number };
  clock: { elapsedTime: number };
}

export interface FeedbackControllerProps {
  /** Quality-scaled feedback intensity from the active quality profile; 0 disables feedback. */
  feedbackIntensity: number;
  /** Base bloom intensity applied by the Scene; pulses and cleanup restore this value. */
  baseBloomIntensity: number;
  /** Base chromatic aberration offset; never mutated in place. */
  baseChromaticOffset: THREE.Vector2;
  /** Live bloom effect ref; null when post-processing is disabled. */
  bloomRef: React.RefObject<BloomEffect | null>;
  /** Live chromatic aberration ref; null on medium/low tiers or reduced motion. */
  chromaticRef: React.RefObject<ChromaticAberrationEffect | null>;
}

const applyCameraShake = (
  state: ShakeFrameState,
  shake: number,
  appliedCameraRef: CameraRef,
): void => {
  const camera = state.camera;
  if (!(camera instanceof THREE.PerspectiveCamera)) return;

  const appliedCamera = appliedCameraRef.current;
  if (appliedCamera && appliedCamera !== camera) {
    appliedCamera.clearViewOffset();
    appliedCameraRef.current = null;
  }

  if (shake <= 0) {
    if (appliedCameraRef.current) {
      appliedCameraRef.current.clearViewOffset();
      appliedCameraRef.current = null;
    }
    return;
  }

  const width = state.size.width;
  const height = state.size.height;
  if (width <= 0 || height <= 0) return;

  const elapsed = state.clock.elapsedTime;
  const offsetX = Math.sin(elapsed * SHAKE_FREQUENCY_X) * shake * width * MAX_SHAKE_WIDTH_RATIO;
  const offsetY = Math.cos(elapsed * SHAKE_FREQUENCY_Y) * shake * height * MAX_SHAKE_HEIGHT_RATIO;
  camera.setViewOffset(width, height, offsetX, offsetY, width, height);
  appliedCameraRef.current = camera;
};

const applyPostEffects = (
  visual: FeedbackVisualState,
  baseBloomIntensity: number,
  baseChromaticOffset: THREE.Vector2,
  chromaScratch: THREE.Vector2,
  bloomRef: React.RefObject<BloomEffect | null>,
  chromaticRef: React.RefObject<ChromaticAberrationEffect | null>,
  appliedBloomRef: React.RefObject<BloomEffect | null>,
  appliedChromaticRef: React.RefObject<ChromaticAberrationEffect | null>,
): void => {
  const bloom = bloomRef.current;
  if (bloom) {
    const nextIntensity = baseBloomIntensity + visual.bloomPulse * BLOOM_PULSE_BOOST;
    if (bloom.intensity !== nextIntensity) {
      bloom.intensity = nextIntensity;
    }
    appliedBloomRef.current = bloom;
  } else {
    appliedBloomRef.current = null;
  }

  const chromatic = chromaticRef.current;
  if (!chromatic) {
    appliedChromaticRef.current = null;
    return;
  }
  appliedChromaticRef.current = chromatic;
  if (visual.chromaPulse > 0) {
    chromaScratch.set(
      baseChromaticOffset.x + visual.chromaPulse * CHROMA_PULSE_BOOST,
      baseChromaticOffset.y + visual.chromaPulse * CHROMA_PULSE_BOOST,
    );
    if (chromatic.offset !== chromaScratch) {
      chromatic.offset = chromaScratch;
    }
    return;
  }
  if (chromatic.offset !== baseChromaticOffset) {
    chromatic.offset = baseChromaticOffset;
  }
};

const applyWarningRing = (
  visual: FeedbackVisualState,
  ringMesh: THREE.Mesh | null,
  ringMaterial: THREE.MeshBasicMaterial | null,
): void => {
  const active = visual.warningRemaining > 0 && visual.warningIntensity > 0;
  const progress = active ? getWarningPingProgress(visual) : 1;

  if (ringMesh) {
    ringMesh.visible = active;
    if (active) {
      const scale =
        TILE_SIZE *
        (WARNING_RING_MIN_SCALE + (WARNING_RING_MAX_SCALE - WARNING_RING_MIN_SCALE) * progress);
      ringMesh.scale.setScalar(scale);
    }
  }
  if (ringMaterial) {
    ringMaterial.opacity = active
      ? visual.warningIntensity * (1 - progress) * WARNING_RING_OPACITY
      : 0;
  }
};

export const FeedbackController = ({
  feedbackIntensity,
  baseBloomIntensity,
  baseChromaticOffset,
  bloomRef,
  chromaticRef,
}: FeedbackControllerProps) => {
  const { mapGrid } = useWorld();
  const renderStateRef = useRenderState();
  const visualStateRef = useRef<FeedbackVisualState>(createInitialFeedbackVisualState());
  const warningRingRef = useRef<THREE.Mesh>(null);
  const warningMaterialRef = useRef<THREE.MeshBasicMaterial>(null);
  const appliedCameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const appliedBloomRef = useRef<BloomEffect | null>(null);
  const appliedChromaticRef = useRef<ChromaticAberrationEffect | null>(null);
  const chromaScratch = useMemo(() => new THREE.Vector2(), []);
  const baseSettingsRef = useRef({ bloom: baseBloomIntensity, chroma: baseChromaticOffset });
  baseSettingsRef.current.bloom = baseBloomIntensity;
  baseSettingsRef.current.chroma = baseChromaticOffset;

  const spawnPosition = useMemo<[number, number, number]>(() => {
    const [spawnX, spawnZ] = findSpawnTile(mapGrid);
    return [spawnX * TILE_SIZE, WARNING_RING_Y, spawnZ * TILE_SIZE];
  }, [mapGrid]);

  useEffect(() => {
    const baseSettings = baseSettingsRef.current;
    return () => {
      const appliedCamera = appliedCameraRef.current;
      if (appliedCamera) {
        appliedCamera.clearViewOffset();
        appliedCameraRef.current = null;
      }
      const appliedBloom = appliedBloomRef.current;
      if (appliedBloom) {
        appliedBloom.intensity = baseSettings.bloom;
        appliedBloomRef.current = null;
      }
      const appliedChromatic = appliedChromaticRef.current;
      if (appliedChromatic) {
        appliedChromatic.offset = baseSettings.chroma;
        appliedChromaticRef.current = null;
      }
    };
  }, []);

  useFrame((state, delta) => {
    const visual = visualStateRef.current;
    const intensity = Number.isFinite(feedbackIntensity) ? feedbackIntensity : 0;

    decayFeedbackVisualState(visual, delta);
    const cues = consumeFeedbackCues(renderStateRef.current);
    for (let index = 0; index < cues.length; index += 1) {
      applyFeedbackCue(visual, cues[index], intensity);
    }
    if (intensity <= 0) {
      resetFeedbackVisualState(visual);
    }

    applyCameraShake(state, visual.shake, appliedCameraRef);
    applyPostEffects(
      visual,
      baseBloomIntensity,
      baseChromaticOffset,
      chromaScratch,
      bloomRef,
      chromaticRef,
      appliedBloomRef,
      appliedChromaticRef,
    );
    applyWarningRing(visual, warningRingRef.current, warningMaterialRef.current);
  });

  return (
    <mesh
      ref={warningRingRef}
      position={spawnPosition}
      rotation={WARNING_RING_ROTATION}
      visible={false}
      frustumCulled={false}
      raycast={SKIP_RAYCAST}
    >
      <ringGeometry args={[1 - WARNING_RING_WIDTH, 1, 40]} />
      <meshBasicMaterial
        ref={warningMaterialRef}
        color="#ff4fd8"
        transparent
        opacity={0}
        depthWrite={false}
        toneMapped={false}
        blending={THREE.AdditiveBlending}
      />
    </mesh>
  );
};
