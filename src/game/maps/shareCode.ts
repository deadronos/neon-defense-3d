import { TileModifierType } from '../../types';
import type { TileModifier } from '../../types';
import { isRecord } from '../persistence/utils';

import {
  CUSTOM_MAP_SCHEMA_VERSION,
  MAX_CUSTOM_MAP_HEIGHT,
  MAX_CUSTOM_MAP_NAME_LENGTH,
  MAX_CUSTOM_MAP_THEME_ID_LENGTH,
  MAX_CUSTOM_MAP_WIDTH,
  MIN_CUSTOM_MAP_HEIGHT,
  MIN_CUSTOM_MAP_WIDTH,
  validateMapLayout,
} from './customMap';

export const SHARE_CODE_PREFIX = 'ND3D2:';

const BASE64URL_PATTERN = /^[A-Za-z0-9\-_]+$/;
const GRID_DIGIT_PATTERN = /^[0-3]+$/;

const MODIFIER_TO_CODE: Readonly<Record<TileModifierType, string>> = {
  [TileModifierType.Energized]: 'e',
  [TileModifierType.HighGround]: 'h',
  [TileModifierType.Hazard]: 'z',
  [TileModifierType.PowerNode]: 'p',
};

const CODE_TO_MODIFIER: Readonly<Record<string, TileModifierType>> = {
  e: TileModifierType.Energized,
  h: TileModifierType.HighGround,
  z: TileModifierType.Hazard,
  p: TileModifierType.PowerNode,
};

export interface ShareableMapData {
  name: string;
  width: number;
  height: number;
  layout: number[][];
  themeId?: string;
  modifiers?: TileModifier[];
}

export type DecodeShareCodeResult =
  | { ok: true; map: ShareableMapData }
  | { ok: false; error: string };

const bytesToBase64Url = (bytes: Uint8Array): string => {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
};

const base64UrlToBytes = (encoded: string): Uint8Array => {
  const padded = encoded.replace(/-/g, '+').replace(/_/g, '/');
  const padLength = (4 - (padded.length % 4)) % 4;
  const binary = atob(padded + '='.repeat(padLength));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
};

const packGrid = (layout: readonly (readonly number[])[]): string => {
  let packed = '';
  for (let z = 0; z < layout.length; z += 1) {
    const row = layout[z];
    for (let x = 0; x < row.length; x += 1) {
      packed += String(row[x]);
    }
  }
  return packed;
};

const unpackGrid = (packed: string, width: number, height: number): number[][] => {
  const layout: number[][] = [];
  for (let z = 0; z < height; z += 1) {
    const row: number[] = [];
    const offset = z * width;
    for (let x = 0; x < width; x += 1) {
      row.push(Number(packed[offset + x]));
    }
    layout.push(row);
  }
  return layout;
};

const encodeModifiers = (
  modifiers: readonly TileModifier[] | undefined,
): Array<[number, number, string] | [number, number, string, number]> | undefined => {
  if (!modifiers || modifiers.length === 0) return undefined;
  const sorted = [...modifiers].sort(
    (a, b) => a.z - b.z || a.x - b.x || a.type.localeCompare(b.type),
  );
  return sorted.map((mod) => {
    const code = MODIFIER_TO_CODE[mod.type];
    return mod.value !== undefined ? [mod.x, mod.z, code, mod.value] : [mod.x, mod.z, code];
  });
};

const decodeModifiers = (
  raw: unknown,
): { ok: true; modifiers: TileModifier[] } | { ok: false; error: string } => {
  if (raw === undefined) return { ok: true, modifiers: [] };
  if (!Array.isArray(raw)) {
    return { ok: false, error: 'Share code modifiers field is malformed.' };
  }
  const modifiers: TileModifier[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const entry: unknown = raw[i];
    if (!Array.isArray(entry) || (entry.length !== 3 && entry.length !== 4)) {
      return { ok: false, error: `Share code modifier #${i} is malformed.` };
    }
    const [x, z, typeCode, value] = entry as [unknown, unknown, unknown, unknown];
    if (
      typeof x !== 'number' ||
      typeof z !== 'number' ||
      !Number.isInteger(x) ||
      !Number.isInteger(z)
    ) {
      return { ok: false, error: `Share code modifier #${i} has invalid coordinates.` };
    }
    const mappedType = typeof typeCode === 'string' ? CODE_TO_MODIFIER[typeCode] : undefined;
    if (!mappedType) {
      return { ok: false, error: `Share code modifier #${i} has unknown type code.` };
    }
    if (value !== undefined) {
      if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
        return { ok: false, error: `Share code modifier #${i} has invalid value.` };
      }
      modifiers.push({ x, z, type: mappedType, value });
    } else {
      modifiers.push({ x, z, type: mappedType });
    }
  }
  return { ok: true, modifiers };
};

/**
 * Deterministically encodes a map into a compact, URL-safe share code (`ND3D2:...`).
 */
export const encodeMapShareCode = (map: ShareableMapData): string => {
  const height = map.height || map.layout.length;
  const width = map.width || map.layout[0]?.length || 0;
  const packedModifiers = encodeModifiers(map.modifiers);

  const payload: {
    v: typeof CUSTOM_MAP_SCHEMA_VERSION;
    n: string;
    w: number;
    h: number;
    g: string;
    t?: string;
    m?: Array<[number, number, string] | [number, number, string, number]>;
  } = {
    v: CUSTOM_MAP_SCHEMA_VERSION,
    n: map.name.trim() || 'Custom Sector',
    w: width,
    h: height,
    g: packGrid(map.layout),
    ...(map.themeId ? { t: map.themeId } : {}),
    ...(packedModifiers ? { m: packedModifiers } : {}),
  };

  const jsonBytes = new TextEncoder().encode(JSON.stringify(payload));
  return `${SHARE_CODE_PREFIX}${bytesToBase64Url(jsonBytes)}`;
};

/**
 * Decodes and strictly validates a compact `ND3D2:...` map share code.
 */
export const decodeMapShareCode = (code: string): DecodeShareCodeResult => {
  const trimmed = code.trim();
  if (!trimmed) {
    return { ok: false, error: 'Share code is empty.' };
  }
  if (!trimmed.startsWith(SHARE_CODE_PREFIX)) {
    return { ok: false, error: `Share code must start with "${SHARE_CODE_PREFIX}".` };
  }

  const encoded = trimmed.slice(SHARE_CODE_PREFIX.length);
  if (!encoded || !BASE64URL_PATTERN.test(encoded)) {
    return { ok: false, error: 'Share code contains invalid base64url characters.' };
  }

  let parsed: unknown;
  try {
    const bytes = base64UrlToBytes(encoded);
    const json = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    parsed = JSON.parse(json);
  } catch {
    return { ok: false, error: 'Share code is corrupted or could not be decoded.' };
  }

  if (!isRecord(parsed)) {
    return { ok: false, error: 'Share code payload must be an object.' };
  }
  if (parsed.v !== CUSTOM_MAP_SCHEMA_VERSION) {
    return {
      ok: false,
      error: `Unsupported share code version (expected ${CUSTOM_MAP_SCHEMA_VERSION}).`,
    };
  }

  const rawName = parsed.n;
  const name = typeof rawName === 'string' ? rawName.trim() : '';
  if (!name || name.length > MAX_CUSTOM_MAP_NAME_LENGTH) {
    return {
      ok: false,
      error: `Share code map name must be 1-${MAX_CUSTOM_MAP_NAME_LENGTH} characters.`,
    };
  }

  const width = parsed.w;
  const height = parsed.h;
  if (
    typeof width !== 'number' ||
    !Number.isInteger(width) ||
    width < MIN_CUSTOM_MAP_WIDTH ||
    width > MAX_CUSTOM_MAP_WIDTH ||
    typeof height !== 'number' ||
    !Number.isInteger(height) ||
    height < MIN_CUSTOM_MAP_HEIGHT ||
    height > MAX_CUSTOM_MAP_HEIGHT
  ) {
    return {
      ok: false,
      error: `Share code dimensions must be between ${MIN_CUSTOM_MAP_WIDTH}x${MIN_CUSTOM_MAP_HEIGHT} and ${MAX_CUSTOM_MAP_WIDTH}x${MAX_CUSTOM_MAP_HEIGHT}.`,
    };
  }

  const packedGrid = parsed.g;
  if (
    typeof packedGrid !== 'string' ||
    packedGrid.length !== width * height ||
    !GRID_DIGIT_PATTERN.test(packedGrid)
  ) {
    return { ok: false, error: 'Share code grid data is invalid or does not match dimensions.' };
  }

  let themeId: string | undefined;
  if (parsed.t !== undefined) {
    if (typeof parsed.t !== 'string') {
      return { ok: false, error: 'Share code themeId must be a string.' };
    }
    const trimmedTheme = parsed.t.trim();
    if (!trimmedTheme || trimmedTheme.length > MAX_CUSTOM_MAP_THEME_ID_LENGTH) {
      return {
        ok: false,
        error: `Share code themeId must be 1-${MAX_CUSTOM_MAP_THEME_ID_LENGTH} characters.`,
      };
    }
    themeId = trimmedTheme;
  }

  const decodedModifiers = decodeModifiers(parsed.m);
  if (!decodedModifiers.ok) {
    return { ok: false, error: decodedModifiers.error };
  }

  const layout = unpackGrid(packedGrid, width, height);
  const validation = validateMapLayout(layout, {
    expectedWidth: width,
    expectedHeight: height,
    allowDynamicDimensions: true,
    modifiers: decodedModifiers.modifiers,
  });
  if (!validation.ok) {
    return {
      ok: false,
      error: validation.errors[0] ?? 'Share code contains an invalid map layout.',
    };
  }

  return {
    ok: true,
    map: {
      name,
      width,
      height,
      layout,
      ...(themeId !== undefined ? { themeId } : {}),
      ...(decodedModifiers.modifiers.length > 0 ? { modifiers: decodedModifiers.modifiers } : {}),
    },
  };
};
