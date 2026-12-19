# Tile Modifiers & Environmental Features

Tile modifiers add tactical terrain variety to maps without altering the underlying `TileType` grid (`Grass`, `Path`, `Spawn`, `Base`). Modifiers are stored in `MapDefinition.modifiers` as plain JSON-serializable entries so they round-trip cleanly through map definitions and presets.

## Schema

```ts
export const TileModifierType = {
  Energized: 'energized',
  HighGround: 'high_ground',
  Hazard: 'hazard',
  PowerNode: 'power_node',
} as const;

export interface TileModifier {
  x: number;
  z: number;
  type: TileModifierType;
  value?: number;
}
```

## Modifier Catalog

| Type          | Label       | Placement | Color     | Effect                                   |
| ------------- | ----------- | --------- | --------- | ---------------------------------------- |
| `energized`   | Energized   | Grass     | `#facc15` | `+25%` damage, `-10%` cooldown           |
| `high_ground` | High Ground | Grass     | `#38bdf8` | `+25%` range                             |
| `hazard`      | Hazard      | Path      | `#f97316` | `-25%` enemy speed, `6` DPS (non-lethal) |
| `power_node`  | Power Node  | Grass     | `#a855f7` | `+15%` damage, `+15%` range              |

## Engine Rules

- **Tower bonuses (`src/game/utils.ts`, `src/game/engine/tower.ts`)**: Tile modifiers multiply the tower's final damage, range, and cooldown multipliers after global upgrades, meta upgrades, and synergies are summed. This keeps terrain bonuses intuitive regardless of upgrade level.
- **Enemy hazard effects (`src/game/engine/enemy.ts`)**: Enemies currently traversing a `hazard` path tile move at `0.75×` speed and take `6` HP/sec of chip damage.
- **Non-lethal hazard clamp**: Hazard chip damage is clamped to `hp >= 1`. Keeping hazards non-lethal guarantees that all enemy kills, bounties, and wave kill accounting stay exclusively owned by projectile impact resolution in `stepProjectiles`, avoiding orphaned kill events or double-counted bounties.
- **Validation (`validateTileModifiers`)**: Enforces integer in-bounds coordinates, known modifier types, positive finite optional `value`, no duplicate `(x, z)` entries, and tile compatibility (`hazard` on `Path`, buildable modifiers on `Grass`).

## Visual & UI Feedback

- **`TileModifierMarkers`**: Renders glowing instanced ring markers on modified tiles with subtle bloom-ready neon colors and reduced-motion support.
- **Placement Preview**: `useTileHover` applies the hovered tile's modifier when computing the range preview ring.
- **Upgrade Inspector**: Displays the active modifier badge (label, description, matching accent color) and reflects modified Damage, Range, and Rate values for the selected tower.

## Authored Campaign Map

Sector 01 (`CLASSIC_MAPS[0]`) ships with five authored modifiers:

- `(2, 2)` — Energized
- `(4, 2)` — High Ground
- `(5, 4)` — Power Node
- `(5, 3)` — Hazard
- `(7, 5)` — Hazard
