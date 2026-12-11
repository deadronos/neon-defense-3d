# Meta-Progression & Research Lab

Neon Defense 3D includes a persistent **Research Lab** meta-progression system (`src/game/metaProgression/`). Players earn **Neon Shards** from every run and invest them in permanent upgrades that persist across browser sessions via `localStorage` (`nd3d.meta.v1`).

## Earning Neon Shards

Neon Shards are awarded automatically when a run ends (`gameover`), when a Classic sector is cleared (`victory` on wave 10/20/30...), or when a Roguelite phase is completed:

| Source                            | Shards Awarded        |
| --------------------------------- | --------------------- |
| Wave Cleared                      | `+2` per wave cleared |
| Classic Sector Victory (Wave 10+) | `+15` bonus           |
| Roguelite Phase Cleared           | `+10` bonus per phase |

## Permanent Upgrades

All upgrades start at **Tier 0** (0 bonus), preserving baseline game balance (`$150` starting credits, `20` lives, `1.0x` multipliers) until unlocked. Upgrades can be freely refunded for 100% of their Neon Shard cost from the Research Lab.

| ID                   | Name               | Effect per Tier           | Max Tier | Max Bonus     | Cost Curve (`base + tier * step`) |
| -------------------- | ------------------ | ------------------------- | -------- | ------------- | --------------------------------- |
| `STARTING_CREDITS`   | Reserve Capacitor  | `+15` starting credits    | 5        | `+75` credits | 10, 20, 30, 40, 50 (150 total)    |
| `BASE_INTEGRITY`     | Core Shielding     | `+2` starting & max lives | 5        | `+10` lives   | 12, 24, 36, 48, 60 (180 total)    |
| `TOWER_DAMAGE`       | Weapon Calibration | `+3%` tower damage        | 5        | `+15%` damage | 15, 30, 45, 60, 75 (225 total)    |
| `TOWER_RANGE`        | Optic Telemetry    | `+3%` tower range         | 5        | `+15%` range  | 12, 24, 36, 48, 60 (180 total)    |
| `ECONOMY_EFFICIENCY` | Matter Reclaimer   | `+4%` enemy kill bounty   | 5        | `+20%` bounty | 12, 24, 36, 48, 60 (180 total)    |

## Persistence & Migration

- Stored in `localStorage` under `nd3d.meta.v1` (`META_STORAGE_KEY_V1`).
- Validated and migrated safely via `migrateMetaProgression` and `validateMetaProgression`:
  - Unknown upgrade keys are ignored with warnings.
  - Negative, non-finite, or out-of-range values are clamped to `[0, maxLevel]`.
  - Corrupted JSON or unavailable `localStorage` gracefully falls back to default state.
- `factoryReset` clears both the mid-run checkpoint (`nd3d.checkpoint.v1`) and persistent meta-progression (`nd3d.meta.v1`).
