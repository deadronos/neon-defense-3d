import * as THREE from 'three';

export interface ToneMappingOption {
  readonly id: 'reinhard' | 'aces' | 'agx';
  readonly label: string;
  readonly toneMapping: THREE.ToneMapping;
  readonly exposure: number;
  readonly notes: string;
}

/**
 * Tone-mapping options evaluated for the neon renderer. High-emissive entity,
 * projectile, effect, and terrain materials set `toneMapped=false` and write
 * HDR colors directly, so this setting governs the remaining tone-mapped
 * scene surfaces (star field, selection/range overlays, future lit meshes).
 */
export const TONE_MAPPING_OPTIONS: readonly ToneMappingOption[] = [
  {
    id: 'reinhard',
    label: 'Reinhard (previous)',
    toneMapping: THREE.ReinhardToneMapping,
    exposure: 1.5,
    notes:
      'Cheapest option, but compresses highlights toward white and washes cyan/pink overlays at 1.5 exposure.',
  },
  {
    id: 'aces',
    label: 'ACES Filmic (selected)',
    toneMapping: THREE.ACESFilmicToneMapping,
    exposure: 1.25,
    notes:
      'Adds filmic contrast and preserves saturated neon midtones; 1.25 keeps stars/overlays bright without clipping.',
  },
  {
    id: 'agx',
    label: 'AgX',
    toneMapping: THREE.AgXToneMapping,
    exposure: 1.6,
    notes:
      'Smoothest highlight rolloff, but visibly desaturates neon accents and costs more per tone-mapped fragment.',
  },
];

/** Selected renderer tone mapping, documented in `docs/visuals/tone-mapping.md`. */
export const RENDERER_TONE_MAPPING = {
  toneMapping: THREE.ACESFilmicToneMapping,
  toneMappingExposure: 1.25,
} as const;

export const RENDERER_TONE_MAPPING_ID = 'aces' as const;
