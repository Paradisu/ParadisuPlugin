# Animation model format

Turns Blockbench models (`.bbmodel`) into resource pack assets and the model bundle the Paper plugin will load. The
library (`src/index.ts`) uses no Node or Blockbench APIs, so the Blockbench plugin and the CLI produce the same bytes.

```bash
node src/cli.ts validate <dir>
node src/cli.ts build --in <dir> --pack-out <pack dir> --bundle-out ParadisuModels.zip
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
| Bundle `<model>/model.bbmodel` | The model without its effects track, for BetterModel |
| Bundle `<model>/animation.json` | Sound and particle keyframes by tick, default triggers and text displays |

## Not supported yet

Meshes and texture variations (`:` in a texture name) are errors.

## Golden files

`test/golden/` is what BetterModel 3.9.0 generates for `test/fixtures/` (the cube export in `src/geometry.ts` is ported
from it, under its MIT licence). Regenerate after changing fixtures (`node test/make-fixtures.ts`) or upgrading
BetterModel:

1. Run BetterModel on a Paper server with the fixtures in `plugins/BetterModel/models/` and, in its `config.yml`,
   `module.model: true`, `pack-type: folder`, `pack.use-obfuscation: false` and `pack.rotation-mode: FREE`.
2. Copy the `assets/**/pf_*` files from `plugins/BetterModel/build/` into `test/golden/`, then run `pnpm test`.
