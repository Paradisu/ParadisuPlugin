# Paradisu Blockbench plugin

Shows the model you are working on in game, only to you: the game follows Blockbench's timeline as you scrub, play
and edit. Also edits the model's triggers and texts. Needs desktop Blockbench
5.0 or later, and Blockbench and Minecraft running **on the same computer**.

## Install

1. Get `paradisu.js`: for now, build it with `pnpm --filter ./tools/blockbench-plugin build` (it lands in `dist/`).
2. In Blockbench: *File > Plugins*, then *Load Plugin from File* and pick it. Keep the file name. With the dev network running, *Load Plugin from URL* with `http://127.0.0.1:8766/paradisu.js` does the same without building.
3. Allow the access Blockbench asks for: the network (to hand your client the resource pack), and the folder you
   export to.

Most of it is in the top-level **Paradisu** menu and the tabbed **Paradisu** panel (available in both *Edit* and *Animate* modes).

## Preview a model (or multiple tabs)

1. Join the server and run `/paradisu animation pair`. Click the code to copy the pairing link (`paradisu://pair?...`).
2. *Pair…*: paste the pairing link (or 8-character code). The code works once, for 60 seconds.
3. *Preview Active* (in the **Scene** tab): the model appears in front of you after your client loads its pack.
4. Open additional models in other Blockbench tabs to preview up to 8 models simultaneously, position them independently, and tick **Sync Playhead** to scrub and play linked tabs together in game.

With **Live** ticked (it is by default), the game then follows Blockbench:

- Dragging the playhead, playing, pausing, the playback speed and switching animations show at once.
- Keyframe and animation edits are sent as you make them, without saving. No pack is loaded again.
- Texture and shape changes are sent when you save, or with *Send model*, and your client loads the pack again.
- The model's triggers are off, so nothing plays over your timeline. Untick *Live* to try them.

*Bring to me* moves the model in front of you. The plugin reconnects and resumes by itself after a lost connection
or a restart of Blockbench; a session lasts 12 hours, until the server restarts. Then connect with a new code.

Models must use cubes (no meshes), and names of bones and files only `a-z 0-9 _ .`. The panel lists problems;
click one to select its bone or animation.

## Sounds, particles, text, cameras and triggers

Install the plugin **before** opening a model: a model which was already open must be reopened, or its custom elements and keyframe fields are lost when you save.

- **Custom Elements (Outliner `+` menu, `Paradisu` menu, or `Inspector` tab):**
  - **Text Display (`paradisu_text_display`):** 3D-rigged MiniMessage text display with `Position`, `Rotation`, `Scale`, and `Text` timeline channels. Edit properties in Blockbench's `ELEMENT` panel (Edit mode) or the `Paradisu` panel's `Inspector` tab.
  - **Camera (`paradisu_camera`):** Cutscene camera with 3D frustum, spline path preview, Look-At target, `Position`, `Rotation`, and `Camera Cut` (`attach` / `release`) timeline channels. Toggle **Look Through Camera** and **Attach / Detach In-Game Camera** directly in `Inspector` or from the persistent Active Camera bar at the top of the panel.
  - **Particle Emitter (`paradisu_particle_emitter`):** 3D particle emitter with shape wireframe, `Position`, `Rotation`, and `Emit` timeline channels. Click `+` on `Emit` on the emitter's timeline track (or **Emit at Playhead** in `Inspector`) to fire its particle preset at that exact time.
- **Sounds:** Add them on the animation's native `Effects -> Sound` timeline channel using Minecraft or custom pack IDs (with volume, pitch, pitch variance, category, positional, stop-on-end, seed, and audience fields). Browse and preview custom `.ogg` sounds from the `Assets` tab's **Sound Browser**.
- **Particle Presets & Pack Folder:** Manage reusable Java particle presets (Particle Studio and Snowstorm `.particle.json` import) and your resource pack folder in the `Assets` tab.
- **Triggers:** Add playback triggers (`loop`, `proximity`, `interact`) in the `Triggers` tab. A placement in game can override them.

All of it is saved in the `.bbmodel`. The [format](../animation-format/README.md#custom-elements-and-effects) has the details.

## Release a model

*Save to the resource pack repository…* copies the model into `models-src/` of your checkout of
`ParadisuResourcePack`; commit it and open a pull request (the pack repository does not build models yet). Once a
model is released and you have the permission, *Place released model…* saves a placement where you stand.

## Developing

`pnpm typecheck`, `pnpm test`, `pnpm build`. `src/blockbench.d.ts` declares by hand the parts of Blockbench's API
that are used, so check the [Blockbench source](https://github.com/JannisX11/blockbench) when changing it. The
messages exchanged with the server are described in [CONTRIBUTING.md](../../CONTRIBUTING.md#preview-protocol).
