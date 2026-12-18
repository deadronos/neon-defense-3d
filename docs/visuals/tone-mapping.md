## Renderer tone-mapping evaluation

The canvas renderer was previously configured with `ReinhardToneMapping` at exposure `1.5`.
This note records the low-cost lighting/tone-mapping evaluation for #170 and the selected
configuration in `src/game/render/toneMapping.ts`.

### Pipeline context

- High-emissive neon content (enemy/tower/projectile/ground-disc materials, projectile
  signatures, shockwave/particle effects, and terrain shaders) sets `toneMapped: false` and
  writes its HDR color/emissive multipliers directly. This keeps the bloom threshold (`1.0`)
  responsive and prevents tone mapping from flattening pink/cyan neon punch.
- Renderer tone mapping therefore governs the remaining tone-mapped scene surfaces: the
  star field, tower range/preview overlays, and any future standard materials.
- No per-entity Three.js lights are added. Depth on entities comes from the light-free
  `neonMaterial` rim/fresnel + baked directional shade, additive ground discs, and the tile
  gradient/edge-bounce terms.

### Options evaluated

| Option                 | Exposure | Result / trade-off                                                                                                                                                            |
| ---------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reinhard (previous)    | 1.50     | Cheapest. Compresses highlights toward white and washes cyan/pink overlays; stars and range markers read flat against the dark background.                                    |
| ACES Filmic (selected) | 1.25     | Adds filmic contrast and keeps saturated neon midtones vivid while retaining bright stars/overlays. Still a single cheap per-fragment curve for the few tone-mapped surfaces. |
| AgX                    | 1.60     | Smoothest highlight rolloff, but visibly desaturates neon accents and adds more shader math per tone-mapped fragment for little gain on this mostly unlit scene.              |

Selected: `ACESFilmicToneMapping` at `toneMappingExposure: 1.25` in
`src/game/render/toneMapping.ts`, consumed by `src/game/GameCanvas.tsx`.

### Why this keeps neon punch

- Pink/cyan entity and FX colors are applied by `toneMapped: false` shaders and materials, so
  their HDR multipliers (for example `2.5`–`3.8`) still cross the bloom threshold exactly as
  before; tone mapping cannot desaturate or clamp them.
- Tone-mapped helper surfaces (star field, range rings, placement preview) gain contrast and
  hue retention from ACES without clipping at exposure `1.25`.
- `ReinhardToneMapping` and `AgXToneMapping` remain listed in `TONE_MAPPING_OPTIONS` so the
  choice is easy to revisit or A/B in a running build.

### Evidence status

Runtime screenshots were captured against the Vite dev server with headless Chromium (SwiftShader,
1280×720, seeded `Math.random`, identical initial Pulse Cannon placement). Each renderer variant
was injected via Playwright route interception of `toneMapping.ts`; all runs reported zero console
or page errors, and the new neon/ground-disc/tile shaders compiled and rendered.

| Screenshot                                              | Configuration                         |
| ------------------------------------------------------- | ------------------------------------- |
| ![Reinhard exposure 1.5](tone-mapping-reinhard.png)     | Reinhard, exposure 1.5 (previous)     |
| ![ACES Filmic exposure 1.25](tone-mapping-aces.png)     | ACES Filmic, exposure 1.25 (selected) |
| ![AgX exposure 1.6](tone-mapping-agx.png)               | AgX, exposure 1.6                     |
| ![ACES Filmic gameplay](tone-mapping-aces-gameplay.png) | Selected config during wave 1         |

Observation from the captures (sRGB 0–255 pixel scans of the same deterministic scene):

| Variant          | Star-field peak luma | Map peak luma | Mean full-frame luma |
| ---------------- | -------------------- | ------------- | -------------------- |
| Reinhard 1.5     | 123.2                | 151.6         | 7.39                 |
| ACES Filmic 1.25 | 141.2                | 163.4         | 7.39                 |
| AgX 1.6          | 131.2                | 131.2         | 7.39                 |

Mean luminance is identical because the neon entity/projectile/terrain/FX pipeline uses
`toneMapped: false` and writes HDR colors directly, so its output is untouched. The remaining
tone-mapped highlight peaks show ACES at `1.25` keeps the star field and overlays ~15% brighter
than Reinhard `1.5` with better contrast against the dark background, while AgX `1.6` clips them
lowest (~20% below ACES) and reads most muted. Headless SwiftShader drops the adaptive quality
tier to `low` during capture (post-processing/bloom disabled), so bloom framing at `high` tier
relies on the unchanged `toneMapped: false` HDR path and unit/component tests rather than these
screenshots.

### Automated coverage

- `src/tests/game/render/neonMaterial.test.ts` — material properties, uniforms, shader terms,
  `ensureInstanceColor` compatibility, additive/depth-safe overrides, ground-disc material.
- `src/tests/game/groundDiscs.test.ts` — attenuation, flat instance matrix write, color/pulse.
- `src/tests/game/render/tileShaders.test.ts` — gradient/edge-bounce terms plus existing path
  progress and reduced-motion coverage.
- `src/tests/game/render/toneMapping.test.ts` — selected config and evaluated options.
- `src/tests/components/InstancedGroundDiscs.test.tsx` — fixed ground-disc batch registration and
  quality/reduced-motion response under enemies and towers.
