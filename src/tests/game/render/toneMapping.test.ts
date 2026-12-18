// @vitest-environment node

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import {
  RENDERER_TONE_MAPPING,
  RENDERER_TONE_MAPPING_ID,
  TONE_MAPPING_OPTIONS,
} from '../../../game/render/toneMapping';

describe('toneMapping config', () => {
  it('selects ACES Filmic at a safe exposure and documents evaluated alternatives', () => {
    expect(RENDERER_TONE_MAPPING.toneMapping).toBe(THREE.ACESFilmicToneMapping);
    expect(RENDERER_TONE_MAPPING.toneMappingExposure).toBe(1.25);
    expect(RENDERER_TONE_MAPPING_ID).toBe('aces');

    const ids = TONE_MAPPING_OPTIONS.map((option) => option.id);
    expect(ids).toEqual(['reinhard', 'aces', 'agx']);
    for (const option of TONE_MAPPING_OPTIONS) {
      expect(Number.isFinite(option.exposure)).toBe(true);
      expect(option.exposure).toBeGreaterThan(0);
      expect(option.notes.length).toBeGreaterThan(0);
    }

    const selected = TONE_MAPPING_OPTIONS.find((option) => option.id === RENDERER_TONE_MAPPING_ID);
    expect(selected?.toneMapping).toBe(RENDERER_TONE_MAPPING.toneMapping);
    expect(selected?.exposure).toBe(RENDERER_TONE_MAPPING.toneMappingExposure);
  });
});
