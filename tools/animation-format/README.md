# Animation model format

Turns Blockbench models (`.bbmodel`) into resource pack assets and the model bundle the Paper plugin loads. The
library (`src/index.ts`) uses no Node or Blockbench APIs, so the Blockbench plugin and the CLI produce the same bytes.

```bash
node src/cli.ts validate <dir>
node src/cli.ts build --in <dir> [--in <dir>...] --pack-out <pack dir> --bundle-out ParadisuModels.zip
pnpm typecheck && pnpm test
```

`--sounds <assets/paradisu/sounds.json>` also checks the names of custom sounds. `minecraft:` ids are only checked for
their form. `build` replaces `<pack dir>/assets/paradisu_models` and nothing else.

## Output

| Where | What |
| --- | --- |
| Pack `assets/paradisu_models/{models,items}/<model>/<bone>.json` | One block model and item definition per bone with cubes |
| Pack `assets/paradisu_models/textures/item/<model>/` | Textures, with `.mcmeta` for animated ones |
| Bundle `manifest.json` | `formatVersion`, and per model a `packHash` (the client needs a new pack) and a `dataHash` |
| Bundle `<model>/model.bbmodel` | The model without its effects track, which the server bakes |
| Bundle `<model>/animation.json` | Per animation, sound and particle keyframes by tick and timed texts; default triggers, lasting texts, and which bones have an item and at what scale |

## Custom elements and effects

Paradisu adds three custom Blockbench element types (`paradisu_text_display`, `paradisu_camera`, `paradisu_particle_emitter`), each with its own animator channels. On export, each custom element is promoted into a virtual bone in `model.bbmodel` (carrying its `position`/`rotation`/`scale` keyframes) while its custom channels are extracted into `animation.json`:

| Element / Track | Channel | Fields | Exported to `animation.json` |
| --- | --- | --- | --- |
| `paradisu_text_display` | `text` | `paradisu_text`, `paradisu_seconds` (default `2`), `paradisu_audience` | `animations[clip].texts[]` + `textNodes[]` |
| `paradisu_camera` | `cut` | `paradisu_camera_action` (`attach` or `release`), `paradisu_audience` | `animations[clip].cameraCuts[]` + `cameras[]` |
| `paradisu_particle_emitter` | `emit` | `paradisu_preset` (optional override), `paradisu_audience` | `animations[clip].effects[]` (`type: "particle"`) |
| `Effects` track | `sound` | `paradisu_volume`, `paradisu_pitch`, `paradisu_pitch_variance`, `paradisu_sound_source`, `paradisu_positional`, `paradisu_stop_on_end`, `paradisu_seed`, `paradisu_audience` | `animations[clip].effects[]` (`type: "sound"`) |

## Triggers and text

Inverse kinematics is not evaluated on the server: a null object with a target is an error until it is baked into keyframes.

A model carries defaults in the `paradisu` key of its `.bbmodel`, which the exporter copies to `animation.json`:

```json
"paradisu": {
  "triggers": [{ "type": "proximity", "clip": "open", "radius": 4, "cooldown": 5 }],
  "textDisplays": [{ "text": "<gold>Ticket booth", "locator": "sign", "offset": [0, 0.5, 0] }]
}
```

| Trigger key | Meaning | Default |
| --- | --- | --- |
| `type` | `loop` (runs while someone watches), `proximity` (a player comes within `radius`), `interact` (a player right-clicks a `width` x `height` box), or a type registered by another plugin | required |
| `clip` | The animation | required |
| `audience` | Who sees and hears it: `all`, `trigger` (the player who caused it), `permission:<node>` | `all` |
| `cooldown` | Seconds before it can fire again | `0` |
| `mode` | While the animation still runs: `restart`, `ignore` or `queue` | `restart` |
| `radius`, `width`, `height` | Blocks | `5`, `1`, `2` |

Text in `textDisplays` is MiniMessage and shows as long as the model. It stays at the model's position, or at a `locator` (a bone name), plus `offset` in blocks.

## Not supported yet

Meshes and texture variations (`:` in a texture name) are errors.

## Golden files

`test/golden/` is what BetterModel 3.9.0 generates for `test/fixtures/` (the cube export in `src/geometry.ts` is ported
from it, under its MIT licence). Regenerate after changing fixtures (`node test/make-fixtures.ts`) or upgrading
BetterModel:

1. Run BetterModel on a Paper server with the fixtures in `plugins/BetterModel/models/` and, in its `config.yml`,
   `module.model: true`, `pack-type: folder`, `pack.use-obfuscation: false` and `pack.rotation-mode: FREE`.
2. Copy the `assets/**/pf_*` files from `plugins/BetterModel/build/` into `test/golden/`, then run `pnpm test`.
