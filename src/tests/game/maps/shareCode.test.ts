import { describe, expect, it } from 'vitest';

import { createEmptyMapLayout } from '../../../game/maps/customMap';
import {
  SHARE_CODE_PREFIX,
  decodeMapShareCode,
  encodeMapShareCode,
} from '../../../game/maps/shareCode';
import { TileModifierType, TileType } from '../../../types';
import type { TileModifier } from '../../../types';

const buildValidLayout = (width: number, height: number): number[][] => {
  const layout = createEmptyMapLayout(width, height);
  layout[0][0] = TileType.Spawn;
  for (let x = 1; x < width - 1; x += 1) {
    layout[0][x] = TileType.Path;
  }
  layout[0][width - 1] = TileType.Base;
  return layout;
};

describe('shareCode', () => {
  it('encodes deterministically with ND3D2 prefix and round-trips themes and modifiers', () => {
    const layout = buildValidLayout(16, 10);
    const modifiers: TileModifier[] = [
      { x: 5, z: 0, type: TileModifierType.Hazard },
      { x: 2, z: 2, type: TileModifierType.Energized },
      { x: 4, z: 3, type: TileModifierType.HighGround, value: 1.35 },
      { x: 6, z: 4, type: TileModifierType.PowerNode },
    ];

    const codeA = encodeMapShareCode({
      name: 'Prism Bastion',
      width: 16,
      height: 10,
      layout,
      themeId: 'ion-reef',
      modifiers,
    });
    const codeB = encodeMapShareCode({
      name: 'Prism Bastion',
      width: 16,
      height: 10,
      layout,
      themeId: 'ion-reef',
      modifiers: [...modifiers].reverse(),
    });

    expect(codeA.startsWith(SHARE_CODE_PREFIX)).toBe(true);
    expect(codeA).toBe(codeB);

    const decoded = decodeMapShareCode(codeA);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(decoded.map.name).toBe('Prism Bastion');
      expect(decoded.map.width).toBe(16);
      expect(decoded.map.height).toBe(10);
      expect(decoded.map.themeId).toBe('ion-reef');
      expect(decoded.map.layout).toEqual(layout);
      expect(decoded.map.modifiers).toEqual(modifiers);
    }
  });

  it('rejects empty, wrong-prefix, corrupt, and invalid-layout share codes', () => {
    expect(decodeMapShareCode('   ').ok).toBe(false);
    expect(decodeMapShareCode('ND3D1:abc').ok).toBe(false);
    expect(decodeMapShareCode(`${SHARE_CODE_PREFIX}not!valid*b64`).ok).toBe(false);
    expect(decodeMapShareCode(`${SHARE_CODE_PREFIX}AAAA`).ok).toBe(false);

    // Wrong version
    const wrongVersion = btoa(JSON.stringify({ v: 1, n: 'Old', w: 10, h: 6, g: '0'.repeat(60) }))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');
    const resVersion = decodeMapShareCode(`${SHARE_CODE_PREFIX}${wrongVersion}`);
    expect(resVersion.ok).toBe(false);
    if (!resVersion.ok) {
      expect(resVersion.error).toMatch(/version/i);
    }

    // Disconnected valid-dimension layout
    const badGrid = btoa(
      JSON.stringify({ v: 2, n: 'Broken', w: 10, h: 6, g: '2' + '0'.repeat(58) + '3' }),
    )
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');
    const resGrid = decodeMapShareCode(`${SHARE_CODE_PREFIX}${badGrid}`);
    expect(resGrid.ok).toBe(false);
    if (!resGrid.ok) {
      expect(resGrid.error).toMatch(/path/i);
    }

    // Invalid modifier placement (hazard on grass)
    const layout = buildValidLayout(10, 6);
    const badModCode = encodeMapShareCode({
      name: 'Bad Mod',
      width: 10,
      height: 6,
      layout,
      modifiers: [{ x: 2, z: 2, type: TileModifierType.Hazard }],
    });
    const resMod = decodeMapShareCode(badModCode);
    expect(resMod.ok).toBe(false);
  });
});
