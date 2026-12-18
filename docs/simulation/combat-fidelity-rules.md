# Combat Fidelity Rules

Design specification for leak costs, crowd-control vs. enemy abilities, shield regeneration, and the armor/damage-type model in Neon Defense 3D.

## 1. Leak Cost & Breach Feedback

Each enemy archetype carries an explicit `leakCost` representing core integrity lost when it reaches the base:

| Archetype | `EnemyTypeName` | `leakCost` |
| --------- | --------------- | ---------: |
| `BASIC`   | `Drone`         |        `1` |
| `FAST`    | `Scout`         |        `1` |
| `TANK`    | `Heavy`         |        `2` |
| `BOSS`    | `Titan`         |        `5` |

- `stepEnemies` accumulates total `leakCost` across all enemies that leak in a tick and emits a single `LivesLost` event with `amount` (total lives lost), `source: 'enemy-leak'`, and `breaches: Array<{ enemyId, enemyType, leakCost }>`.
- Keeping `amount` as the scalar total preserves full compatibility with all existing listeners (`tickEvents`, `feedback`, `uiReducer`, `metaProgression`).
- `uiReducer` derives a `breachAlert` banner payload (e.g. `BOSS BREACH -5 LIVES`, `HEAVY BREACH -2 LIVES`, `BREACH -1 LIFE`), surfaced in the HUD by `BreachBanner`.

## 2. Crowd-Control vs. Enemy Abilities

- When `enemy.frozen > 0` during a tick:
  - Movement speed is multiplied by `FROZEN_SPEED_MULTIPLIER` (`0.5`).
  - Any active dash (`abilityActiveTimer > 0`) is immediately suppressed/cancelled (`abilityActiveTimer = 0`, no `DASH_SPEED_MULTIPLIER`).
  - Dash cooldown (`abilityCooldown`) is paused and does not tick down while frozen.
- Once `frozen` reaches `0`, cooldown progression resumes normally on subsequent ticks.

## 3. Shield Regeneration

Shielded enemies recover shield integrity when out of combat:

| Archetype         | Base Shield | `shieldRegenDelaySec` | `shieldRegenRatePerSec` |
| ----------------- | ----------: | --------------------: | ----------------------: |
| `BASIC` (`Drone`) |         `0` |                `0.0s` |                 `0 / s` |
| `FAST` (`Scout`)  |        `10` |                `2.5s` |                 `5 / s` |
| `TANK` (`Heavy`)  |        `50` |                `3.0s` |                 `8 / s` |
| `BOSS` (`Titan`)  |       `200` |                `3.5s` |                `15 / s` |

- `EngineEnemy.timeSinceLastHit` advances by `deltaSeconds` in `stepEnemies` when `maxShield > 0` and `shield < maxShield`.
- Once `timeSinceLastHit` exceeds `shieldRegenDelaySec`, only the elapsed post-delay portion of the tick (`min(deltaSeconds, max(0, nextTimeSinceLastHit - delay))`) contributes to regeneration, keeping regen frame-rate independent.
- Shield regenerates at `shieldRegenRatePerSec` and clamps at `maxShield`.
- Taking any non-zero damage in `stepProjectiles` resets `timeSinceLastHit` to `0`.

## 4. Damage Model & Armor Rules

### Enemy Armor

Armor reduces **HP damage only** (after shields absorb damage) by `effectiveArmor = armor * (1 - armorPenetration)`:

- `Drone`: `0` (`0%`)
- `Scout`: `0` (`0%`)
- `Heavy`: `0.25` (`25%`)
- `Titan`: `0.35` (`35%`)

### Tower Damage Profiles

| Tower (`TowerType`)          | `shieldMultiplier` | `armorPenetration` | Role                                     |
| ---------------------------- | -----------------: | -----------------: | ---------------------------------------- |
| `Basic` (Pulse Cannon)       |              `1.0` |              `0.0` | Balanced baseline kinetic damage         |
| `Rapid` (Flux Emitter)       |              `1.0` |              `0.0` | High-DPS swarm clear; mitigated by armor |
| `Sniper` (Phase Driver)      |              `1.0` |              `1.0` | Hitscan precision; ignores 100% of armor |
| `Cryo` (Cryo Projector)      |              `2.0` |              `0.0` | Crowd control + 2x shield disruption     |
| `Missile` (Missile Launcher) |              `1.0` |              `1.0` | High-explosive AoE; bypasses hull armor  |
| _(Omitted `weaponType`)_     |              `1.0` |              `0.0` | Backward-compatible default profile      |

### Resolution Order Per Hit

1. If `shield > 0`, compute `shieldDamage = min(shield, rawDamage * shieldMultiplier)`.
2. Compute remaining raw damage after shield absorption: `remainingRaw = max(0, rawDamage - shieldDamage / shieldMultiplier)`.
3. Apply armor mitigation to `remainingRaw`: `hpDamage = remainingRaw * (1 - armor * (1 - armorPenetration))`.
4. `DamageDealt` sums actual post-modifier `shieldDamage + hpDamage`.
