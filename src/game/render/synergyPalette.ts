import { SynergyType } from '../../types';
import type { ActiveSynergy } from '../../types';

export interface SynergyPaletteEntry {
  /** Neon hue shared by synergy links and tower accent rings. */
  readonly hex: string;
  /** Emissive multiplier tuned for bloom without blowing out the scene. */
  readonly intensity: number;
}

export const SYNERGY_PALETTE: Record<SynergyType, SynergyPaletteEntry> = {
  [SynergyType.SYNCHRONIZED_FIRE]: { hex: '#00f2ff', intensity: 2.5 },
  [SynergyType.TRIANGULATION]: { hex: '#9d00ff', intensity: 3.5 },
  [SynergyType.SHATTER]: { hex: '#ff9d42', intensity: 3.5 },
  [SynergyType.COVER_FIRE_SOURCE]: { hex: '#00ff00', intensity: 2.5 },
  [SynergyType.COVER_FIRE_RECEIVER]: { hex: '#00ff00', intensity: 2.5 },
};

const SYNERGY_PRIORITY: readonly SynergyType[] = [
  SynergyType.TRIANGULATION,
  SynergyType.SHATTER,
  SynergyType.SYNCHRONIZED_FIRE,
  SynergyType.COVER_FIRE_SOURCE,
  SynergyType.COVER_FIRE_RECEIVER,
];

/** Maps receiver-only link state onto the shared cover-fire color family. */
export const resolveLinkSynergyType = (type: SynergyType): SynergyType =>
  type === SynergyType.COVER_FIRE_RECEIVER ? SynergyType.COVER_FIRE_SOURCE : type;

/**
 * Picks one deterministic accent for mixed synergy states without allocating.
 * Higher-impact combat synergies win over shared cover-fire so tower rings
 * stay legible.
 */
export const resolveSynergyAccent = (
  activeSynergies?: readonly ActiveSynergy[],
): SynergyPaletteEntry | undefined => {
  if (!activeSynergies || activeSynergies.length === 0) return undefined;
  for (const type of SYNERGY_PRIORITY) {
    for (const synergy of activeSynergies) {
      if (synergy.type === type) return SYNERGY_PALETTE[type];
    }
  }
  return undefined;
};

const srgbChannelToLinear = (channel: number): number =>
  channel <= 0.04045 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4);

/** Linearized RGB times the palette intensity, matching THREE.Color hex parsing. */
export const getSynergyColorComponents = (
  type: SynergyType,
  intensity = SYNERGY_PALETTE[type].intensity,
): readonly [number, number, number] => {
  const value = Number.parseInt(SYNERGY_PALETTE[type].hex.slice(1), 16);
  const channels = [
    ((value >> 16) & 0xff) / 255,
    ((value >> 8) & 0xff) / 255,
    (value & 0xff) / 255,
  ] as const;
  return [
    srgbChannelToLinear(channels[0]) * intensity,
    srgbChannelToLinear(channels[1]) * intensity,
    srgbChannelToLinear(channels[2]) * intensity,
  ];
};
