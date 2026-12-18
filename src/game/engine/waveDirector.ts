import { EnemyTypeName } from '../../types';

import { createSeededRng, DEFAULT_RUN_SEED } from './rng';

export const WaveArchetypeId = {
  Vanguard: 'vanguard',
  Rush: 'rush',
  ArmoredColumn: 'armored-column',
  Siege: 'siege',
  BossAssault: 'boss-assault',
} as const;

export type WaveArchetypeId = (typeof WaveArchetypeId)[keyof typeof WaveArchetypeId];

export interface WaveSpawnEntry {
  enemyType: EnemyTypeName;
  delayMs: number;
  isBoss: boolean;
}

export interface WavePreview {
  wave: number;
  archetypeId: WaveArchetypeId;
  archetypeName: string;
  threatBudget: number;
  totalEnemies: number;
  countsByType: Partial<Record<EnemyTypeName, number>>;
  hasBoss: boolean;
}

export interface WavePlan {
  wave: number;
  archetypeId: WaveArchetypeId;
  archetypeName: string;
  threatBudget: number;
  spawnIntervalMs: number;
  entries: WaveSpawnEntry[];
  preview: WavePreview;
}

export type WaveSeedOrRng = string | number | (() => number);

export const ENEMY_THREAT_COST: Record<EnemyTypeName, number> = {
  [EnemyTypeName.Drone]: 2,
  [EnemyTypeName.Scout]: 3,
  [EnemyTypeName.Heavy]: 6,
  [EnemyTypeName.Titan]: 18,
};

export interface WaveArchetypeDefinition {
  id: WaveArchetypeId;
  name: string;
  minWave: number;
  intervalMultiplier: number;
  fillerOrder: readonly EnemyTypeName[];
}

export const WAVE_ARCHETYPES: Record<WaveArchetypeId, WaveArchetypeDefinition> = {
  [WaveArchetypeId.Vanguard]: {
    id: WaveArchetypeId.Vanguard,
    name: 'Vanguard',
    minWave: 1,
    intervalMultiplier: 1.0,
    fillerOrder: [EnemyTypeName.Scout, EnemyTypeName.Drone],
  },
  [WaveArchetypeId.Rush]: {
    id: WaveArchetypeId.Rush,
    name: 'Scout Rush',
    minWave: 2,
    intervalMultiplier: 0.78,
    fillerOrder: [EnemyTypeName.Scout, EnemyTypeName.Drone],
  },
  [WaveArchetypeId.ArmoredColumn]: {
    id: WaveArchetypeId.ArmoredColumn,
    name: 'Armored Column',
    minWave: 4,
    intervalMultiplier: 1.15,
    fillerOrder: [EnemyTypeName.Heavy, EnemyTypeName.Drone, EnemyTypeName.Scout],
  },
  [WaveArchetypeId.Siege]: {
    id: WaveArchetypeId.Siege,
    name: 'Siege Wave',
    minWave: 4,
    intervalMultiplier: 1.05,
    fillerOrder: [EnemyTypeName.Heavy, EnemyTypeName.Scout, EnemyTypeName.Drone],
  },
  [WaveArchetypeId.BossAssault]: {
    id: WaveArchetypeId.BossAssault,
    name: 'Boss Assault',
    minWave: 5,
    intervalMultiplier: 1.05,
    fillerOrder: [EnemyTypeName.Heavy, EnemyTypeName.Scout, EnemyTypeName.Drone],
  },
};

export interface SquadTemplate {
  id: string;
  archetypes: readonly WaveArchetypeId[];
  minWave: number;
  weight: number;
  units: readonly EnemyTypeName[];
  intraCadence: number;
  breatherMultiplier: number;
  cost: number;
}

const defineSquad = (spec: Omit<SquadTemplate, 'cost'>): SquadTemplate => ({
  ...spec,
  cost: spec.units.reduce((sum, unit) => sum + ENEMY_THREAT_COST[unit], 0),
});

export const SQUAD_TEMPLATES: readonly SquadTemplate[] = [
  defineSquad({
    id: 'drone-fireteam',
    archetypes: [WaveArchetypeId.Vanguard, WaveArchetypeId.BossAssault],
    minWave: 1,
    weight: 3,
    units: [EnemyTypeName.Drone, EnemyTypeName.Drone, EnemyTypeName.Drone],
    intraCadence: 0.85,
    breatherMultiplier: 1.3,
  }),
  defineSquad({
    id: 'drone-phalanx',
    archetypes: [WaveArchetypeId.Vanguard],
    minWave: 1,
    weight: 2,
    units: [EnemyTypeName.Drone, EnemyTypeName.Drone, EnemyTypeName.Drone, EnemyTypeName.Drone],
    intraCadence: 0.8,
    breatherMultiplier: 1.4,
  }),
  defineSquad({
    id: 'raider-wing',
    archetypes: [WaveArchetypeId.Vanguard, WaveArchetypeId.Siege],
    minWave: 2,
    weight: 3,
    units: [EnemyTypeName.Drone, EnemyTypeName.Scout, EnemyTypeName.Drone, EnemyTypeName.Scout],
    intraCadence: 0.75,
    breatherMultiplier: 1.35,
  }),
  defineSquad({
    id: 'combined-spearhead',
    archetypes: [WaveArchetypeId.Vanguard],
    minWave: 4,
    weight: 2,
    units: [EnemyTypeName.Heavy, EnemyTypeName.Drone, EnemyTypeName.Drone, EnemyTypeName.Scout],
    intraCadence: 0.9,
    breatherMultiplier: 1.45,
  }),
  defineSquad({
    id: 'scout-pair',
    archetypes: [WaveArchetypeId.Rush, WaveArchetypeId.BossAssault],
    minWave: 2,
    weight: 2,
    units: [EnemyTypeName.Scout, EnemyTypeName.Scout],
    intraCadence: 0.6,
    breatherMultiplier: 1.2,
  }),
  defineSquad({
    id: 'scout-pack',
    archetypes: [WaveArchetypeId.Rush],
    minWave: 2,
    weight: 4,
    units: [EnemyTypeName.Scout, EnemyTypeName.Scout, EnemyTypeName.Scout, EnemyTypeName.Scout],
    intraCadence: 0.55,
    breatherMultiplier: 1.3,
  }),
  defineSquad({
    id: 'skirmish-swarm',
    archetypes: [WaveArchetypeId.Rush],
    minWave: 2,
    weight: 2,
    units: [EnemyTypeName.Scout, EnemyTypeName.Drone, EnemyTypeName.Scout, EnemyTypeName.Scout],
    intraCadence: 0.6,
    breatherMultiplier: 1.25,
  }),
  defineSquad({
    id: 'heavy-escort',
    archetypes: [WaveArchetypeId.ArmoredColumn, WaveArchetypeId.BossAssault],
    minWave: 4,
    weight: 3,
    units: [EnemyTypeName.Heavy, EnemyTypeName.Drone, EnemyTypeName.Drone],
    intraCadence: 0.95,
    breatherMultiplier: 1.45,
  }),
  defineSquad({
    id: 'iron-wall',
    archetypes: [WaveArchetypeId.ArmoredColumn, WaveArchetypeId.BossAssault],
    minWave: 4,
    weight: 3,
    units: [EnemyTypeName.Heavy, EnemyTypeName.Heavy],
    intraCadence: 1.1,
    breatherMultiplier: 1.55,
  }),
  defineSquad({
    id: 'armored-phalanx',
    archetypes: [WaveArchetypeId.ArmoredColumn],
    minWave: 5,
    weight: 3,
    units: [EnemyTypeName.Heavy, EnemyTypeName.Heavy, EnemyTypeName.Scout],
    intraCadence: 1.0,
    breatherMultiplier: 1.5,
  }),
  defineSquad({
    id: 'siege-vanguard',
    archetypes: [WaveArchetypeId.Siege, WaveArchetypeId.BossAssault],
    minWave: 4,
    weight: 3,
    units: [EnemyTypeName.Heavy, EnemyTypeName.Scout, EnemyTypeName.Drone, EnemyTypeName.Drone],
    intraCadence: 0.9,
    breatherMultiplier: 1.4,
  }),
  defineSquad({
    id: 'siege-battery',
    archetypes: [WaveArchetypeId.Siege],
    minWave: 5,
    weight: 3,
    units: [EnemyTypeName.Heavy, EnemyTypeName.Drone, EnemyTypeName.Scout, EnemyTypeName.Heavy],
    intraCadence: 0.95,
    breatherMultiplier: 1.5,
  }),
  defineSquad({
    id: 'boss-scout-screen',
    archetypes: [WaveArchetypeId.BossAssault],
    minWave: 5,
    weight: 2,
    units: [EnemyTypeName.Scout, EnemyTypeName.Scout, EnemyTypeName.Drone],
    intraCadence: 0.7,
    breatherMultiplier: 1.3,
  }),
];

const BASE_WAVE_INTERVAL_MS = 2000;
const INTERVAL_DECAY_PER_WAVE_MS = 90;
const MIN_WAVE_INTERVAL_MS = 350;
const MIN_BOSS_ESCORT_RESERVE = 6;

const SPOTLIGHT_CYCLE: readonly WaveArchetypeId[] = [
  WaveArchetypeId.ArmoredColumn,
  WaveArchetypeId.Siege,
  WaveArchetypeId.Rush,
  WaveArchetypeId.Vanguard,
];

const ENEMY_UNLOCK_WAVE: Record<EnemyTypeName, number> = {
  [EnemyTypeName.Drone]: 1,
  [EnemyTypeName.Scout]: 2,
  [EnemyTypeName.Heavy]: 4,
  [EnemyTypeName.Titan]: 5,
};

export const calculateThreatBudget = (wave: number, roguePhase = 1): number => {
  const effectiveWave = Math.max(1, Math.floor(wave));
  const effectivePhase = Math.max(1, Math.floor(roguePhase));
  const baseBudget = 10 + effectiveWave * 5 + Math.floor(effectiveWave * effectiveWave * 0.35);
  const phaseMultiplier = 1 + 0.35 * (effectivePhase - 1);
  return Math.round(baseBudget * phaseMultiplier);
};

export const createWaveRng = (
  seedOrRng: WaveSeedOrRng = DEFAULT_RUN_SEED,
  wave = 1,
  roguePhase = 1,
): (() => number) => {
  if (typeof seedOrRng === 'function') {
    return seedOrRng;
  }
  return createSeededRng(`${String(seedOrRng)}:wave:${wave}:phase:${roguePhase}`);
};

const pickWeighted = <T extends { weight: number }>(items: readonly T[], rng: () => number): T => {
  if (items.length === 1) return items[0];
  let totalWeight = 0;
  for (const item of items) {
    totalWeight += Math.max(0, item.weight);
  }
  if (totalWeight <= 0) {
    const idx = Math.min(items.length - 1, Math.floor(rng() * items.length));
    return items[idx];
  }
  let roll = rng() * totalWeight;
  for (const item of items) {
    roll -= Math.max(0, item.weight);
    if (roll <= 0) return item;
  }
  return items[items.length - 1];
};

const selectWaveArchetype = (wave: number, rng: () => number): WaveArchetypeDefinition => {
  if (wave % 5 === 0) {
    return WAVE_ARCHETYPES[WaveArchetypeId.BossAssault];
  }
  if (wave <= 1) {
    return WAVE_ARCHETYPES[WaveArchetypeId.Vanguard];
  }
  if (wave === 2) {
    const picked = pickWeighted(
      [
        { id: WaveArchetypeId.Rush, weight: 3 },
        { id: WaveArchetypeId.Vanguard, weight: 1 },
      ],
      rng,
    );
    return WAVE_ARCHETYPES[picked.id];
  }
  if (wave === 3) {
    const picked = pickWeighted(
      [
        { id: WaveArchetypeId.Vanguard, weight: 2 },
        { id: WaveArchetypeId.Rush, weight: 2 },
      ],
      rng,
    );
    return WAVE_ARCHETYPES[picked.id];
  }
  if (wave === 4) {
    const picked = pickWeighted(
      [
        { id: WaveArchetypeId.ArmoredColumn, weight: 4 },
        { id: WaveArchetypeId.Siege, weight: 2 },
        { id: WaveArchetypeId.Rush, weight: 1 },
      ],
      rng,
    );
    return WAVE_ARCHETYPES[picked.id];
  }

  const spotlight = SPOTLIGHT_CYCLE[(wave - 4) % SPOTLIGHT_CYCLE.length];
  const candidates: Array<{ id: WaveArchetypeId; weight: number }> = [
    WaveArchetypeId.Vanguard,
    WaveArchetypeId.Rush,
    WaveArchetypeId.ArmoredColumn,
    WaveArchetypeId.Siege,
  ].map((id) => ({
    id,
    weight: id === spotlight ? 4 : 1,
  }));
  return WAVE_ARCHETYPES[pickWeighted(candidates, rng).id];
};

interface PlannedSquad {
  units: EnemyTypeName[];
  intraCadence: number;
  breatherMultiplier: number;
  isBossSquad?: boolean;
}

const spendBudgetOnSquads = (
  archetype: WaveArchetypeDefinition,
  wave: number,
  budget: number,
  rng: () => number,
): PlannedSquad[] => {
  const eligibleSquads = SQUAD_TEMPLATES.filter(
    (squad) => squad.minWave <= wave && squad.archetypes.includes(archetype.id),
  );
  const squads: PlannedSquad[] = [];
  let remaining = budget;

  while (remaining > 0) {
    const affordable = eligibleSquads.filter((squad) => squad.cost <= remaining);
    if (affordable.length === 0) break;
    const chosen = pickWeighted(affordable, rng);
    squads.push({
      units: [...chosen.units],
      intraCadence: chosen.intraCadence,
      breatherMultiplier: chosen.breatherMultiplier,
    });
    remaining -= chosen.cost;
  }

  const fillerUnits: EnemyTypeName[] = [];
  const unlockedFillers = archetype.fillerOrder.filter(
    (enemyType) => ENEMY_UNLOCK_WAVE[enemyType] <= wave,
  );
  while (remaining >= ENEMY_THREAT_COST[EnemyTypeName.Drone]) {
    const nextFiller = unlockedFillers.find((type) => ENEMY_THREAT_COST[type] <= remaining);
    if (!nextFiller) break;
    fillerUnits.push(nextFiller);
    remaining -= ENEMY_THREAT_COST[nextFiller];
  }

  if (fillerUnits.length > 0) {
    squads.push({
      units: fillerUnits,
      intraCadence: 0.85,
      breatherMultiplier: 1.25,
    });
  }

  if (squads.length === 0) {
    squads.push({
      units: [EnemyTypeName.Drone],
      intraCadence: 0.85,
      breatherMultiplier: 1.0,
    });
  }

  return squads;
};

const interleaveBossSquads = (escortSquads: PlannedSquad[], bossCount: number): PlannedSquad[] => {
  const flatEscorts: EnemyTypeName[] = [];
  for (const squad of escortSquads) {
    flatEscorts.push(...squad.units);
  }
  while (flatEscorts.length < bossCount + 1) {
    flatEscorts.push(EnemyTypeName.Drone);
  }

  const groups = bossCount + 1;
  const result: PlannedSquad[] = [];
  let cursor = 0;

  for (let g = 0; g < groups; g += 1) {
    const remainingEscorts = flatEscorts.length - cursor;
    const remainingGroups = groups - g;
    const take = Math.ceil(remainingEscorts / remainingGroups);
    const chunk = flatEscorts.slice(cursor, cursor + take);
    cursor += take;

    if (chunk.length > 0) {
      result.push({
        units: chunk,
        intraCadence: 0.85,
        breatherMultiplier: 1.3,
      });
    }
    if (g < bossCount) {
      result.push({
        units: [EnemyTypeName.Titan],
        intraCadence: 1.5,
        breatherMultiplier: 1.5,
        isBossSquad: true,
      });
    }
  }

  return result;
};

const flattenSquadsToEntries = (
  squads: readonly PlannedSquad[],
  baseIntervalMs: number,
): WaveSpawnEntry[] => {
  const entries: WaveSpawnEntry[] = [];
  for (let s = 0; s < squads.length; s += 1) {
    const squad = squads[s];
    for (let u = 0; u < squad.units.length; u += 1) {
      const enemyType = squad.units[u];
      const isBoss = Boolean(squad.isBossSquad && enemyType === EnemyTypeName.Titan);
      let delayMs: number;
      if (s === 0 && u === 0) {
        delayMs = baseIntervalMs;
      } else if (isBoss) {
        delayMs = Math.max(MIN_WAVE_INTERVAL_MS, Math.round(baseIntervalMs * 1.5));
      } else if (u === 0) {
        delayMs = Math.max(
          MIN_WAVE_INTERVAL_MS,
          Math.round(baseIntervalMs * squad.breatherMultiplier),
        );
      } else {
        delayMs = Math.max(MIN_WAVE_INTERVAL_MS, Math.round(baseIntervalMs * squad.intraCadence));
      }
      entries.push({ enemyType, delayMs, isBoss });
    }
  }
  return entries;
};

const buildPreviewFromEntries = (
  wave: number,
  archetype: WaveArchetypeDefinition,
  threatBudget: number,
  entries: readonly WaveSpawnEntry[],
): WavePreview => {
  const countsByType: Partial<Record<EnemyTypeName, number>> = {};
  let hasBoss = false;
  for (const entry of entries) {
    countsByType[entry.enemyType] = (countsByType[entry.enemyType] ?? 0) + 1;
    if (entry.isBoss) hasBoss = true;
  }
  return {
    wave,
    archetypeId: archetype.id,
    archetypeName: archetype.name,
    threatBudget,
    totalEnemies: entries.length,
    countsByType,
    hasBoss,
  };
};

export const buildWavePlan = (
  wave: number,
  roguePhase = 1,
  seedOrRng: WaveSeedOrRng = DEFAULT_RUN_SEED,
): WavePlan => {
  const effectiveWave = Math.max(1, Math.floor(wave));
  const rng = createWaveRng(seedOrRng, effectiveWave, roguePhase);
  const threatBudget = calculateThreatBudget(effectiveWave, roguePhase);
  const archetype = selectWaveArchetype(effectiveWave, rng);
  const baseIntervalMs = Math.max(
    MIN_WAVE_INTERVAL_MS,
    Math.round(
      Math.max(
        MIN_WAVE_INTERVAL_MS,
        BASE_WAVE_INTERVAL_MS - effectiveWave * INTERVAL_DECAY_PER_WAVE_MS,
      ) * archetype.intervalMultiplier,
    ),
  );

  let squads: PlannedSquad[];
  if (archetype.id === WaveArchetypeId.BossAssault) {
    const bossCount = Math.max(1, Math.floor(effectiveWave / 5));
    const bossCost = bossCount * ENEMY_THREAT_COST[EnemyTypeName.Titan];
    const escortBudget = Math.max(MIN_BOSS_ESCORT_RESERVE, threatBudget - bossCost);
    const escortSquads = spendBudgetOnSquads(archetype, effectiveWave, escortBudget, rng);
    squads = interleaveBossSquads(escortSquads, bossCount);
  } else {
    squads = spendBudgetOnSquads(archetype, effectiveWave, threatBudget, rng);
  }

  const entries = flattenSquadsToEntries(squads, baseIntervalMs);
  const preview = buildPreviewFromEntries(effectiveWave, archetype, threatBudget, entries);

  return {
    wave: effectiveWave,
    archetypeId: archetype.id,
    archetypeName: archetype.name,
    threatBudget,
    spawnIntervalMs: baseIntervalMs,
    entries,
    preview,
  };
};

export const getWavePreview = (
  nextWave: number,
  roguePhase = 1,
  seedOrRng: WaveSeedOrRng = DEFAULT_RUN_SEED,
): WavePreview => buildWavePlan(nextWave, roguePhase, seedOrRng).preview;
