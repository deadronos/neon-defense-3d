import { render } from '@testing-library/react';
import type { BloomEffect, ChromaticAberrationEffect } from 'postprocessing';
import type { RefObject } from 'react';
import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { FeedbackController } from '../../game/components/FeedbackController';
import { WAVE_WARNING_DURATION } from '../../game/render/feedback';
import { createInitialRenderState, type RenderState } from '../../game/renderStateUtils';
import { TileType } from '../../types';

const mockState = vi.hoisted(() => ({
  frame: undefined as ((state: unknown, delta: number) => void) | undefined,
  renderState: undefined as unknown as RenderState,
  mapGrid: [] as TileType[][],
}));

vi.mock('@react-three/fiber', () => ({
  useFrame: (callback: (state: unknown, delta: number) => void) => {
    mockState.frame = callback;
  },
}));

vi.mock('../../game/gameContexts', () => ({
  useRenderState: () => ({ current: mockState.renderState }),
  useWorld: () => ({ mapGrid: mockState.mapGrid }),
}));

interface MountOptions {
  intensity?: number;
  baseBloom?: number;
  bloom?: BloomEffect | null;
  chromatic?: ChromaticAberrationEffect | null;
  baseChromaticOffset?: THREE.Vector2;
}

interface RingMeshStub {
  visible: boolean;
  scale: THREE.Vector3;
}

interface RingMaterialStub {
  opacity: number;
}

const createCamera = () => {
  const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 1000);
  return {
    camera,
    setViewOffset: vi.spyOn(camera, 'setViewOffset'),
    clearViewOffset: vi.spyOn(camera, 'clearViewOffset'),
  };
};

const makeFrameState = (camera: THREE.Camera, elapsedTime: number) => ({
  camera,
  size: { width: 1280, height: 720 },
  clock: { elapsedTime },
});

const mount = ({
  intensity = 1,
  baseBloom = 1.5,
  bloom = null,
  chromatic = null,
  baseChromaticOffset = new THREE.Vector2(0.002, 0.002),
}: MountOptions = {}) => {
  const bloomRef: RefObject<BloomEffect | null> = { current: bloom };
  const chromaticRef: RefObject<ChromaticAberrationEffect | null> = { current: chromatic };
  const result = render(
    <FeedbackController
      feedbackIntensity={intensity}
      baseBloomIntensity={baseBloom}
      baseChromaticOffset={baseChromaticOffset}
      bloomRef={bloomRef}
      chromaticRef={chromaticRef}
    />,
  );
  const meshEl = result.container.querySelector('mesh');
  const materialEl = result.container.querySelector('meshbasicmaterial');
  if (!meshEl || !materialEl) {
    throw new Error('Expected warning ring mesh and material to render');
  }
  Object.assign(meshEl, { visible: false, scale: new THREE.Vector3() });
  Object.assign(materialEl, { opacity: 0 });
  return {
    ...result,
    baseChromaticOffset,
    ringMesh: meshEl as unknown as RingMeshStub,
    ringMaterial: materialEl as unknown as RingMaterialStub,
  };
};

beforeEach(() => {
  mockState.frame = undefined;
  mockState.renderState = createInitialRenderState();
  mockState.mapGrid = [
    [TileType.Spawn, TileType.Path, TileType.Base],
    [TileType.Grass, TileType.Grass, TileType.Grass],
  ];
});

describe('FeedbackController', () => {
  it('applies baseHit cues as scaled camera shake and restores view offset after decay', () => {
    const bloomState = { intensity: 1.5 };
    const chromaBase = new THREE.Vector2(0.002, 0.002);
    const chromaState = { offset: chromaBase };
    mount({
      bloom: bloomState as unknown as BloomEffect,
      chromatic: chromaState as unknown as ChromaticAberrationEffect,
      baseChromaticOffset: chromaBase,
    });
    mockState.renderState.pendingFeedback.push({ kind: 'baseHit' });
    const { camera, setViewOffset, clearViewOffset } = createCamera();

    mockState.frame!(makeFrameState(camera, 1), 1 / 60);

    expect(mockState.renderState.pendingFeedback).toHaveLength(0);
    expect(setViewOffset).toHaveBeenCalledTimes(1);
    const [fullWidth, fullHeight, offsetX, offsetY, width, height] = setViewOffset.mock.calls[0];
    expect(fullWidth).toBe(1280);
    expect(fullHeight).toBe(720);
    expect(width).toBe(1280);
    expect(height).toBe(720);
    expect(Math.hypot(offsetX, offsetY)).toBeGreaterThan(0);
    expect(bloomState.intensity).toBeGreaterThan(1.5);
    expect(chromaState.offset).not.toBe(chromaBase);
    expect(chromaBase.x).toBe(0.002);

    for (let index = 0; index < 180; index += 1) {
      mockState.frame!(makeFrameState(camera, 1 + index / 60), 1 / 60);
    }
    expect(clearViewOffset).toHaveBeenCalledTimes(1);
    expect(bloomState.intensity).toBeCloseTo(1.5);
    expect(chromaState.offset).toBe(chromaBase);
  });

  it('times the spawn-tile warning ping and restores post-processing pulses', () => {
    const bloomState = { intensity: 1.5 };
    const chromaBase = new THREE.Vector2(0.002, 0.002);
    const chromaState = { offset: chromaBase };
    const { ringMesh, ringMaterial } = mount({
      bloom: bloomState as unknown as BloomEffect,
      chromatic: chromaState as unknown as ChromaticAberrationEffect,
      baseChromaticOffset: chromaBase,
    });
    mockState.renderState.pendingFeedback.push({ kind: 'waveWarning' });
    const { camera, setViewOffset } = createCamera();

    mockState.frame!(makeFrameState(camera, 0), 1 / 60);
    expect(mockState.renderState.pendingFeedback).toHaveLength(0);
    expect(setViewOffset).not.toHaveBeenCalled();
    expect(ringMesh.visible).toBe(true);
    expect(ringMaterial.opacity).toBeGreaterThan(0);
    const initialOpacity = ringMaterial.opacity;
    const initialScale = ringMesh.scale.x;
    expect(bloomState.intensity).toBeGreaterThan(1.5);
    expect(chromaState.offset).not.toBe(chromaBase);
    expect(chromaState.offset.x).toBeGreaterThan(chromaBase.x);

    mockState.frame!(makeFrameState(camera, 0.5), WAVE_WARNING_DURATION / 2);
    expect(ringMesh.visible).toBe(true);
    expect(ringMesh.scale.x).toBeGreaterThan(initialScale);
    expect(ringMaterial.opacity).toBeLessThan(initialOpacity);

    mockState.frame!(makeFrameState(camera, 1), 2);
    expect(ringMesh.visible).toBe(false);
    expect(ringMaterial.opacity).toBe(0);
    expect(bloomState.intensity).toBe(1.5);
    expect(chromaState.offset).toBe(chromaBase);
  });

  it('degrades gracefully when effect refs are absent and scales by intensity', () => {
    const { ringMesh, ringMaterial } = mount({
      bloom: null,
      chromatic: null,
      baseBloom: 1,
      intensity: 0.3,
    });
    mockState.renderState.pendingFeedback.push({ kind: 'baseHit' }, { kind: 'waveWarning' });
    const { camera, setViewOffset } = createCamera();

    expect(() => mockState.frame!(makeFrameState(camera, 0.5), 1 / 60)).not.toThrow();
    expect(setViewOffset).toHaveBeenCalledTimes(1);
    const offsetX = setViewOffset.mock.calls[0][2];
    expect(Math.abs(offsetX)).toBeLessThanOrEqual(1280 * 0.006 * 0.3 + 1e-6);
    expect(ringMesh.visible).toBe(true);
    expect(ringMaterial.opacity).toBeGreaterThan(0);
    expect(ringMaterial.opacity).toBeLessThanOrEqual(0.3 * 0.85 + 1e-6);
    expect(mockState.renderState.pendingFeedback).toHaveLength(0);

    expect(() =>
      mockState.frame!(makeFrameState(new THREE.OrthographicCamera(), 1), 1 / 60),
    ).not.toThrow();
    expect(setViewOffset).toHaveBeenCalledTimes(1);
  });

  it('drains cues and suppresses all feedback when intensity is zero', () => {
    const bloomState = { intensity: 1.5 };
    const chromaBase = new THREE.Vector2(0.002, 0.002);
    const chromaState = { offset: chromaBase };
    const { ringMesh, ringMaterial } = mount({
      bloom: bloomState as unknown as BloomEffect,
      chromatic: chromaState as unknown as ChromaticAberrationEffect,
      baseChromaticOffset: chromaBase,
      intensity: 0,
    });
    mockState.renderState.pendingFeedback.push({ kind: 'baseHit' }, { kind: 'waveWarning' });
    const { camera, setViewOffset } = createCamera();

    mockState.frame!(makeFrameState(camera, 0.5), 1 / 60);

    expect(mockState.renderState.pendingFeedback).toHaveLength(0);
    expect(setViewOffset).not.toHaveBeenCalled();
    expect(bloomState.intensity).toBe(1.5);
    expect(chromaState.offset).toBe(chromaBase);
    expect(ringMesh.visible).toBe(false);
    expect(ringMaterial.opacity).toBe(0);
  });

  it('clears camera view offset and restores effect params on unmount', () => {
    const bloomState = { intensity: 1.5 };
    const chromaBase = new THREE.Vector2(0.001, 0.002);
    const chromaState = { offset: chromaBase };
    const { unmount } = mount({
      bloom: bloomState as unknown as BloomEffect,
      chromatic: chromaState as unknown as ChromaticAberrationEffect,
      baseChromaticOffset: chromaBase,
    });
    mockState.renderState.pendingFeedback.push({ kind: 'baseHit' });
    const { camera, clearViewOffset } = createCamera();

    mockState.frame!(makeFrameState(camera, 0.2), 1 / 60);
    expect(bloomState.intensity).toBeGreaterThan(1.5);
    expect(chromaState.offset).not.toBe(chromaBase);

    unmount();

    expect(clearViewOffset).toHaveBeenCalledTimes(1);
    expect(bloomState.intensity).toBe(1.5);
    expect(chromaState.offset).toBe(chromaBase);
  });
});
