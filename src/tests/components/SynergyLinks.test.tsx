import { render } from '@testing-library/react';
import { BufferGeometry } from 'three';
import { beforeEach, expect, it, vi } from 'vitest';

import { SynergyLinks } from '../../game/components/SynergyLinks';
import {
  createSynergyLinkUniforms,
  SYNERGY_LINK_MATERIAL_DEFAULTS,
} from '../../game/render/synergyLinks';
import { SynergyType, TowerType, type TowerEntity } from '../../types';

const mockState = vi.hoisted(() => ({ reducedMotion: false }));

let frame: (state: { clock: { elapsedTime: number } }) => void;
const renderState = { current: { towers: [] as TowerEntity[] } };

vi.mock('@react-three/fiber', () => ({
  useFrame: (callback: typeof frame) => {
    frame = callback;
  },
}));

vi.mock('../../game/gameContexts', () => ({
  useRenderState: () => renderState,
}));

vi.mock('../../game/hooks/usePrefersReducedMotion', () => ({
  usePrefersReducedMotion: () => mockState.reducedMotion,
}));

const makeTower = (overrides: Partial<TowerEntity> & Pick<TowerEntity, 'id'>): TowerEntity => ({
  type: TowerType.Sniper,
  gridPos: [0, 0],
  position: [0, 0.5, 0],
  lastFired: 0,
  targetId: null,
  level: 1,
  ...overrides,
});

const mount = (props: { selectedEntityId?: string | null } = {}) => {
  const result = render(<SynergyLinks {...props} />);
  const geometryEl = result.container.querySelector('buffergeometry');
  const materialEl = result.container.querySelector('shadermaterial');
  if (!geometryEl || !materialEl) {
    throw new Error('Expected synergy link geometry and material elements');
  }

  const geometry = new BufferGeometry();
  const setAttribute = vi.spyOn(geometry, 'setAttribute');
  const dispose = vi.spyOn(geometry, 'dispose');
  Object.assign(geometryEl, {
    setAttribute: setAttribute.bind(geometry),
    dispose: dispose.bind(geometry),
    computeBoundingSphere: geometry.computeBoundingSphere.bind(geometry),
    getAttribute: geometry.getAttribute.bind(geometry),
  });
  const uniforms = createSynergyLinkUniforms();
  Object.assign(materialEl, { uniforms, dispose: vi.fn() });
  return { ...result, geometry, setAttribute, dispose, uniforms };
};

beforeEach(() => {
  mockState.reducedMotion = false;
  renderState.current.towers = [];
});

it('reuses geometry across frames and rebuilds when links or towers change', () => {
  const first = makeTower({
    id: 'first',
    activeSynergies: [{ type: SynergyType.TRIANGULATION, partnerId: 'second' }],
  });
  const second = makeTower({
    id: 'second',
    gridPos: [1, 0],
    position: [2, 0.5, 0],
    activeSynergies: [],
  });
  renderState.current.towers = [first, second];

  const { geometry, setAttribute, dispose } = mount();
  frame({ clock: { elapsedTime: 0 } });
  expect(setAttribute).toHaveBeenCalledTimes(4);
  expect(dispose).toHaveBeenCalledTimes(1);
  expect(geometry.getAttribute('position').count).toBe(2);
  expect(geometry.getAttribute('aProgress').getX(0)).toBe(0);
  expect(geometry.getAttribute('aProgress').getX(1)).toBe(1);
  expect(geometry.getAttribute('aSelected').getX(0)).toBe(0);
  expect(geometry.getAttribute('color').getZ(0)).toBeLessThanOrEqual(3.5);

  frame({ clock: { elapsedTime: 1 } });
  renderState.current.towers = [{ ...first, lastFired: 1 }, second];
  frame({ clock: { elapsedTime: 2 } });
  expect(setAttribute).toHaveBeenCalledTimes(4);
  expect(dispose).toHaveBeenCalledTimes(1);

  renderState.current.towers = [{ ...first, activeSynergies: [] }, second];
  frame({ clock: { elapsedTime: 3 } });
  expect(setAttribute).toHaveBeenCalledTimes(8);
  expect(dispose).toHaveBeenCalledTimes(2);
  expect(geometry.getAttribute('position').count).toBe(0);

  renderState.current.towers = [first, second];
  frame({ clock: { elapsedTime: 4 } });
  renderState.current.towers = [first];
  frame({ clock: { elapsedTime: 5 } });
  expect(setAttribute).toHaveBeenCalledTimes(16);
  expect(dispose).toHaveBeenCalledTimes(4);
  expect(geometry.getAttribute('position').count).toBe(0);
});

it('rebuilds selection flags when the selected tower changes and highlights connected links', () => {
  const first = makeTower({
    id: 'first',
    activeSynergies: [{ type: SynergyType.TRIANGULATION, partnerId: 'second' }],
  });
  const second = makeTower({ id: 'second', position: [2, 0.5, 0] });
  renderState.current.towers = [first, second];

  const { geometry, setAttribute, dispose, rerender } = mount({ selectedEntityId: null });
  frame({ clock: { elapsedTime: 0 } });
  expect(geometry.getAttribute('aSelected').getX(0)).toBe(0);
  expect(geometry.getAttribute('aSelected').getX(1)).toBe(0);
  expect(setAttribute).toHaveBeenCalledTimes(4);
  expect(dispose).toHaveBeenCalledTimes(1);

  rerender(<SynergyLinks selectedEntityId="second" />);
  frame({ clock: { elapsedTime: 1 } });
  expect(setAttribute).toHaveBeenCalledTimes(8);
  expect(dispose).toHaveBeenCalledTimes(2);
  expect(geometry.getAttribute('aSelected').getX(0)).toBe(1);
  expect(geometry.getAttribute('aSelected').getX(1)).toBe(1);
  expect(geometry.getAttribute('position').count).toBe(2);

  rerender(<SynergyLinks selectedEntityId="unrelated" />);
  frame({ clock: { elapsedTime: 2 } });
  expect(setAttribute).toHaveBeenCalledTimes(12);
  expect(geometry.getAttribute('aSelected').getX(0)).toBe(0);
});

it('runs pulse uniforms normally and freezes/suppresses them under reduced motion', () => {
  const { uniforms, rerender } = mount();
  frame({ clock: { elapsedTime: 1.25 } });
  expect(uniforms.uTime.value).toBeCloseTo(1.25);
  expect(uniforms.uPulseStrength.value).toBe(SYNERGY_LINK_MATERIAL_DEFAULTS.pulseStrength);

  mockState.reducedMotion = true;
  rerender(<SynergyLinks selectedEntityId={null} />);
  frame({ clock: { elapsedTime: 9.5 } });
  expect(uniforms.uTime.value).toBe(0);
  expect(uniforms.uPulseStrength.value).toBe(0);
  expect(uniforms.uSelectedStrength.value).toBe(SYNERGY_LINK_MATERIAL_DEFAULTS.selectedStrength);
});
