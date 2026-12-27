# Paradisu Blockbench plugin

Shows the model you are working on in game, only to you: the game follows Blockbench's timeline as you scrub, play
and edit. Also edits the model's triggers and texts. Needs desktop Blockbench
5.0 or later, and Blockbench and Minecraft running **on the same computer**.

## Install

1. Get `paradisu.js`: for now, build it with `pnpm --filter ./tools/blockbench-plugin build` (it lands in `dist/`).
2. In Blockbench: *File > Plugins*, then *Load Plugin from File* and pick it. Keep the file name. With the dev network running, *Load Plugin from URL* with `http://127.0.0.1:8766/paradisu.js` does the same without building.
3. Allow the access Blockbench asks for: the network (to hand your client the resource pack), and the folder you
   export to.

Most of it is in the **Paradisu** panel, shown in Blockbench's *Animate* mode. *Tools* has the rest, with names
starting `Paradisu:`.

## Preview a model

1. Join the server and run `/paradisu animation pair`. Click the code to copy it.
2. *Connect…*: enter the server's preview address and the code. The code works once, for 60 seconds.
3. *Send model*. The model appears in front of you, after your client has loaded its pack.

With **Live** ticked (it is by default), the game then follows Blockbench:

- Dragging the playhead, playing, pausing, the playback speed and switching animations show at once.
- Keyframe and animation edits are sent as you make them, without saving. No pack is loaded again.
- Texture and shape changes are sent when you save, or with *Send model*, and your client loads the pack again.
- The model's triggers are off, so nothing plays over your timeline. Untick *Live* to try them.

*Bring to me* moves the model in front of you. The plugin reconnects and resumes by itself after a lost connection
or a restart of Blockbench; a session lasts 12 hours, until the server restarts. Then connect with a new code.

Models must use cubes (no meshes), and names of bones and files only `a-z 0-9 _ .`. The panel lists problems;
click one to select its bone or animation.

## Sounds, particles, text and triggers

Install the plugin **before** opening a model: a model which was already open must be reopened, or its timed text and
audiences are lost when you save.

- **Sounds and particles:** add them on the animation's Effects timeline, using Minecraft ids such as
  `minecraft:block.bell.use` or `minecraft:flame` as the effect name. In Blockbench, choose a sound file with the
  button beside the name to hear it. A particle without a particle file is marked *(approximate)* where it happens;
  the game shows the real one.
- **Audience:** each sound, particle and timed text has an *Audience* field: `all` (the default), `trigger` (the
  player who set the animation off; in a preview, you) or `permission:<node>`.
- **Timed text:** add a keyframe on the *Paradisu text* row of the Effects timeline, and give it a text
  (MiniMessage), how long it shows, and optionally a bone and a height.
- **Lasting text:** *Add…* under *Texts* in the panel. It shows for as long as the model does.
- **Triggers:** *Add…* under *Triggers* sets what starts an animation. A placement in game can override them.

Scrubbing in game shows and hides timed texts for the moment you are at. Sounds and particles only happen while
playing.

All of it is saved in the `.bbmodel`. The [format](../animation-format/README.md#triggers-and-text) has the details.

## Release a model

*Save to the resource pack repository…* copies the model into `models-src/` of your checkout of
`ParadisuResourcePack`; commit it and open a pull request (the pack repository does not build models yet). Once a
model is released and you have the permission, *Place released model…* saves a placement where you stand.

## Developing

`pnpm typecheck`, `pnpm test`, `pnpm build`. `src/blockbench.d.ts` declares by hand the parts of Blockbench's API
that are used, so check the [Blockbench source](https://github.com/JannisX11/blockbench) when changing it. The
messages exchanged with the server are described in [CONTRIBUTING.md](../../CONTRIBUTING.md#preview-protocol).
