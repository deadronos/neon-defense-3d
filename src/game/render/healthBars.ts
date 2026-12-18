export type HealthBarKey = 'barTrack' | 'barHp' | 'barShield';

export interface HealthBarLayer {
  readonly key: HealthBarKey;
  readonly color: string;
  /** Global render order; ascending values keep track -> hp -> shield readable. */
  readonly renderOrder: number;
  readonly opacity: number;
  readonly transparent: true;
  readonly depthTest: false;
  readonly depthWrite: false;
  readonly additive: boolean;
}

/**
 * Explicit depth-independent ordering for the instanced health-bar billboards.
 * Bars skip depth testing so they stay legible in front of overlapping or
 * near-camera enemies; distinct render orders keep the dark track behind the
 * HP fill and the shield fill above both.
 */
export const HEALTH_BAR_LAYERS: readonly HealthBarLayer[] = [
  {
    key: 'barTrack',
    color: '#10162a',
    renderOrder: 10,
    opacity: 0.55,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    additive: false,
  },
  {
    key: 'barHp',
    color: '#78ff97',
    renderOrder: 11,
    opacity: 1,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    additive: false,
  },
  {
    key: 'barShield',
    color: '#63cdff',
    renderOrder: 12,
    opacity: 0.95,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    additive: true,
  },
];

export const HEALTH_BAR_KEYS: readonly HealthBarKey[] = HEALTH_BAR_LAYERS.map((layer) => layer.key);
