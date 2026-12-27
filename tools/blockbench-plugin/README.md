# Paradisu Blockbench plugin

Shows the model you are working on in game, only to you, and edits its triggers and texts. Needs desktop Blockbench
5.0 or later, and Blockbench and Minecraft running **on the same computer**.

## Install

1. Get `paradisu.js`: for now, build it with `pnpm --filter ./tools/blockbench-plugin build` (it lands in `dist/`).
2. In Blockbench: *File > Plugins*, then *Load Plugin from File* and pick it. Keep the file name. With the dev network running, *Load Plugin from URL* with `http://127.0.0.1:8766/paradisu.js` does the same without building.
3. Allow the access Blockbench asks for: the network (to hand your client the resource pack), and the folder you
   export to.

Everything is under *Tools*, with names starting `Paradisu:`.

## Preview a model

1. Join the server and run `/animation pair`. Click the code to copy it.
2. *Connect…*: enter the server's preview address and the code. The code works once, for 60 seconds.
3. *Preview in game*. The first time, and after any change to the shape or textures, your client asks to load a pack.
   Changes to only animations or effects show without reloading.

The model appears in front of you. *Bring preview to me* moves it, *Play animation* and *Stop animation* act on the
animation selected in Blockbench, and *Preview on save* previews again whenever you save. Leave *Connect…*'s code
empty to reconnect; a session lasts 12 hours, until Blockbench or the server restarts.

Models must use cubes (no meshes), and names of bones and files only `a-z 0-9 _ .`. Problems are shown when you
preview, and the bone or animation is selected.

## Sounds, particles, text and triggers

- **Sounds and particles:** add them on the animation's effects timeline, using Minecraft ids such as
  `minecraft:block.bell.use` or `minecraft:flame` as the effect name. They are heard and seen in game, not yet in
  Blockbench.
- **Text:** *Add text…* (MiniMessage). Text stays for as long as the model does.
- **Triggers:** *Add trigger…* sets what starts an animation. A placement in game can override them.

All of it is saved in the `.bbmodel`. The [format](../animation-format/README.md#triggers-and-text) has the details.

## Release a model

*Save to the resource pack repository…* copies the model into `models-src/` of your checkout of
`ParadisuResourcePack`; commit it and open a pull request (the pack repository does not build models yet). Once a
model is released and you have the permission, *Place released model…* saves a placement where you stand.

## Developing

`pnpm typecheck`, `pnpm test`, `pnpm build`. `src/blockbench.d.ts` declares by hand the parts of Blockbench's API
that are used, so check the [Blockbench source](https://github.com/JannisX11/blockbench) when changing it. The
messages exchanged with the server are described in [CONTRIBUTING.md](../../CONTRIBUTING.md#preview-protocol).
