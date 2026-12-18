// @vitest-environment node

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import {
  buildSynergyLinkBuffers,
  createSynergyLinkMaterial,
  sameSynergyTopology,
  SYNERGY_LINK_FRAGMENT_SHADER,
  SYNERGY_LINK_MATERIAL_DEFAULTS,
  SYNERGY_LINK_VERTEX_SHADER,
} from '../../../game/render/synergyLinks';
import {
  getSynergyColorComponents,
  resolveLinkSynergyType,
  resolveSynergyAccent,
  SYNERGY_PALETTE,
} from '../../../game/render/synergyPalette';
import { SynergyType, TowerType, type TowerEntity } from '../../../types';

const makeTower = (overrides: Partial<TowerEntity> & Pick<TowerEntity, 'id'>): TowerEntity => ({
  type: TowerType.Sniper,
  gridPos: [0, 0],
  position: [0, 0.5, 0],
  lastFired: 0,
  targetId: null,
  level: 1,
  ...overrides,
});

describe('synergyPalette', () => {
  it('provides distinct palette entries and resolves the dominant accent deterministically', () => {
    expect(SYNERGY_PALETTE[SynergyType.TRIANGULATION].hex).not.toBe(
      SYNERGY_PALETTE[SynergyType.SHATTER].hex,
    );
    expect(resolveLinkSynergyType(SynergyType.COVER_FIRE_RECEIVER)).toBe(
      SynergyType.COVER_FIRE_SOURCE,
    );
    expect(resolveSynergyAccent(undefined)).toBeUndefined();
    expect(resolveSynergyAccent([])).toBeUndefined();
    expect(
      resolveSynergyAccent([
        { type: SynergyType.COVER_FIRE_SOURCE, partnerId: 'a' },
        { type: SynergyType.SHATTER, partnerId: 'b' },
        { type: SynergyType.TRIANGULATION, partnerId: 'c' },
      ]),
    ).toBe(SYNERGY_PALETTE[SynergyType.TRIANGULATION]);
  });

  it('linearizes hex channels to match THREE.Color scaled by palette intensity', () => {
    const entry = SYNERGY_PALETTE[SynergyType.TRIANGULATION];
    const [r, g, b] = getSynergyColorComponents(SynergyType.TRIANGULATION);
    const expected = new THREE.Color(entry.hex).multiplyScalar(entry.intensity);
    expect(r).toBeCloseTo(expected.r);
    expect(g).toBeCloseTo(expected.g);
    expect(b).toBeCloseTo(expected.b);
  });
});

describe('synergyLinks buffers', () => {
  it('dedupes reciprocal links and writes progress, color, and selection attributes', () => {
    const first = makeTower({
      id: 'first',
      position: [0, 0.5, 0],
      activeSynergies: [{ type: SynergyType.TRIANGULATION, partnerId: 'second' }],
    });
    const second = makeTower({
      id: 'second',
      position: [2, 0.5, 0],
      activeSynergies: [{ type: SynergyType.TRIANGULATION, partnerId: 'first' }],
    });
    const buffers = buildSynergyLinkBuffers([first, second], 'second');
    expect(buffers.positions).toEqual([0, 1, 0, 2, 1, 0]);
    expect(buffers.progress).toEqual([0, 1]);
    expect(buffers.selected).toEqual([1, 1]);
    expect(buffers.colors).toHaveLength(6);
    const [r, g, b] = getSynergyColorComponents(SynergyType.TRIANGULATION);
    expect(buffers.colors[0]).toBeCloseTo(r);
    expect(buffers.colors[1]).toBeCloseTo(g);
    expect(buffers.colors[2]).toBeCloseTo(b);
    expect(buffers.colors[3]).toBeCloseTo(r);
    expect(buffers.colors[5]).toBeLessThanOrEqual(3.5);

    const unselected = buildSynergyLinkBuffers([first, second], null);
    expect(unselected.selected).toEqual([0, 0]);
  });

  it('maps cover-fire receiver links to the shared source color family', () => {
    const towers = [
      makeTower({
        id: 'receiver',
        activeSynergies: [{ type: SynergyType.COVER_FIRE_RECEIVER, partnerId: 'source' }],
      }),
      makeTower({ id: 'source', position: [2, 0.5, 0] }),
    ];
    const buffers = buildSynergyLinkBuffers(towers, null);
    const [r, g, b] = getSynergyColorComponents(SynergyType.COVER_FIRE_SOURCE);
    expect(buffers.positions).toHaveLength(6);
    expect(buffers.colors[0]).toBeCloseTo(r);
    expect(buffers.colors[1]).toBeCloseTo(g);
    expect(buffers.colors[2]).toBeCloseTo(b);
  });

  it('skips links whose partner is missing', () => {
    const towers = [
      makeTower({
        id: 'orphan',
        activeSynergies: [{ type: SynergyType.SHATTER, partnerId: 'missing' }],
      }),
    ];
    const buffers = buildSynergyLinkBuffers(towers, 'orphan');
    expect(buffers.positions).toHaveLength(0);
    expect(buffers.progress).toHaveLength(0);
    expect(buffers.selected).toHaveLength(0);
  });

  it('detects topology changes only for layout or synergy changes', () => {
    const first = makeTower({
      id: 'first',
      activeSynergies: [{ type: SynergyType.TRIANGULATION, partnerId: 'second' }],
    });
    const second = makeTower({ id: 'second', position: [2, 0.5, 0] });
    expect(sameSynergyTopology([first, second], [{ ...first, lastFired: 5 }, second])).toBe(true);
    expect(
      sameSynergyTopology([first, second], [{ ...first, position: [1, 0.5, 0] }, second]),
    ).toBe(false);
    expect(sameSynergyTopology([first, second], [{ ...first, activeSynergies: [] }, second])).toBe(
      false,
    );
    expect(sameSynergyTopology([first], [first, second])).toBe(false);
  });
});

describe('synergyLinks shader material', () => {
  it('creates an additive, toneMapped-off shader with pulse and selection uniforms', () => {
    const material = createSynergyLinkMaterial();
    try {
      expect(material).toBeInstanceOf(THREE.ShaderMaterial);
      expect(material.vertexShader).toBe(SYNERGY_LINK_VERTEX_SHADER);
      expect(material.fragmentShader).toBe(SYNERGY_LINK_FRAGMENT_SHADER);
      expect(material.vertexColors).toBe(true);
      expect(material.transparent).toBe(true);
      expect(material.depthWrite).toBe(false);
      expect(material.blending).toBe(THREE.AdditiveBlending);
      expect(material.toneMapped).toBe(false);
      expect(material.uniforms.uTime.value).toBe(0);
      expect(material.uniforms.uPulseStrength.value).toBe(
        SYNERGY_LINK_MATERIAL_DEFAULTS.pulseStrength,
      );
      expect(material.uniforms.uPulseSpeed.value).toBe(SYNERGY_LINK_MATERIAL_DEFAULTS.pulseSpeed);
      expect(material.uniforms.uSelectedStrength.value).toBe(
        SYNERGY_LINK_MATERIAL_DEFAULTS.selectedStrength,
      );
      expect(material.uniforms.uBaseGlow.value).toBe(SYNERGY_LINK_MATERIAL_DEFAULTS.baseGlow);
      expect(SYNERGY_LINK_VERTEX_SHADER).toContain('attribute float aProgress');
      expect(SYNERGY_LINK_VERTEX_SHADER).toContain('attribute float aSelected');
      expect(SYNERGY_LINK_VERTEX_SHADER).toContain('vColor = color');
      expect(SYNERGY_LINK_FRAGMENT_SHADER).toContain('uPulseStrength');
      expect(SYNERGY_LINK_FRAGMENT_SHADER).toContain('vSelected');
      expect(SYNERGY_LINK_FRAGMENT_SHADER).toContain('fract(vProgress');
      expect(SYNERGY_LINK_FRAGMENT_SHADER).toContain('uPulseSpeed');
    } finally {
      material.dispose();
    }
  });
});
