// @vitest-environment node

import { describe, expect, it } from 'vitest';

import { HEALTH_BAR_KEYS, HEALTH_BAR_LAYERS } from '../../../game/render/healthBars';

describe('health bar layer configuration', () => {
  it('keeps all bar layers depth-independent and transparent', () => {
    expect(HEALTH_BAR_KEYS).toEqual(['barTrack', 'barHp', 'barShield']);
    expect(HEALTH_BAR_LAYERS).toHaveLength(3);

    for (const layer of HEALTH_BAR_LAYERS) {
      expect(layer.depthTest).toBe(false);
      expect(layer.depthWrite).toBe(false);
      expect(layer.transparent).toBe(true);
      expect(layer.opacity).toBeGreaterThan(0);
      expect(layer.opacity).toBeLessThanOrEqual(1);
    }
  });

  it('orders the dark track beneath the HP fill and shield fill', () => {
    const byKey = Object.fromEntries(HEALTH_BAR_LAYERS.map((layer) => [layer.key, layer]));
    expect(byKey.barTrack.renderOrder).toBeLessThan(byKey.barHp.renderOrder);
    expect(byKey.barHp.renderOrder).toBeLessThan(byKey.barShield.renderOrder);
    expect(new Set(HEALTH_BAR_LAYERS.map((layer) => layer.renderOrder)).size).toBe(3);
    expect(byKey.barTrack.additive).toBe(false);
    expect(byKey.barHp.additive).toBe(false);
    expect(byKey.barShield.additive).toBe(true);
  });
});
