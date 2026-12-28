# Contributing to ParadisuPlugin

How the project is laid out and how to do the common kinds of changes. AI coding agents: read [AGENTS.md](AGENTS.md) as well.

- [Quick start](#quick-start)
- [Project overview](#project-overview)
- [Building and formatting](#building-and-formatting)
- [Development environment](#development-environment)
- [Database changes](#database-changes)
- [Adding commands](#adding-commands)
- [Player-facing text](#player-facing-text)
- [Configuration files](#configuration-files)
- [Cross-server messaging](#cross-server-messaging)
- [Reusable utilities](#reusable-utilities)
- [Updating dependencies](#updating-dependencies)
- [Keeping documentation current](#keeping-documentation-current)
- [Pull requests](#pull-requests)

## Quick start

1. Open the repository in VS Code and choose **Reopen in Container** (`dev bootstrap` runs automatically).
2. `dev start`, then join `localhost:25565`.
3. Change code, then run `./gradlew spotlessApply build`.
4. `dev restart <name>` (or hot reload from the debugger), try it in game and read `dev logs <name>`.
5. Open a pull request ([details](#pull-requests)).

```mermaid
flowchart LR
    E["Edit"] --> B["./gradlew spotlessApply build"]
    B --> R["dev restart &lt;name&gt;"]
    R --> T["Test in game<br/>dev logs / dev console --send"]
    T -->|"needs changes"| E
    T -->|"works"| PR["Pull request"]
```

## Project overview

A multi-module Gradle project (Kotlin DSL). The root project shades `paper` and `velocity` (and transitively `core` and `database`) into one `build/libs/ParadisuPlugin.jar`. The development tooling is not part of the Gradle project's modules: it is the [mcdevtools](https://github.com/Paradisu/mcdevtools) git submodule in `dev/` (included as a Gradle build for its Java tools) plus Paradisu's own configuration and extension in `.mcdevtools/`. None of it is shaded.

```mermaid
graph TD
    root["root project<br/>ParadisuPlugin.jar (shadow)"]
    paper["paper<br/>Paper plugin"]
    velocity["velocity<br/>Velocity plugin"]
    core["core<br/>shared platform-agnostic code"]
    database["database<br/>Hibernate models + Liquibase changelogs"]

    root --> paper
    root --> velocity
    paper --> core
    velocity --> core
    core --> database
```

| Module | Contents | Depends on |
| --- | --- | --- |
| `database` | Hibernate/JPA entities (`models/`), the `Models` registry, Liquibase changelogs (`src/main/resources/db/`). No platform code | none |
| `core` | `ParadisuPlugin` interface, `DatabaseSession`, config loading (`ConfigManager`, `ConfigEntry`), `TranslationManager` and `Messages`, `HelpManager`, `PackManager`, `animation/` (model bundle and visibility), `messaging/` base classes, `utils/` (`Constants`, `FileUtils`, `ParadisuLogger`, [reusable helpers](#reusable-utilities)). Holds the default language file `messages_en.properties` | `database` |
| `paper` | `ParadisuPaper`; commands, `commands/parser/` (e.g. `ClusterPlayerParser`), listeners; `sync/` (async DB jobs: `PlayerJoinSync`, `PlayerQuitSync`, `WarpSync`); `warps/WarpManager`; `animation/` ([animated models](#animated-models)); `messaging/` (`PaperMessagingManager`, heartbeat, `ClusterPlayer`/`ServerState`, message classes); `util/SafeItemSerializer`; `config/configs/`; `plugin.yml` | `core` |
| `paper-packets` | Packets for entities which exist only on clients; the only module built against Minecraft's own classes (`paperweight`) | - |
| `velocity` | `ParadisuVelocity` (also runs Liquibase); commands and listeners (`LimboListener`, `PackListener`, `ConnectionListener`); teleport utilities (`TeleportHistory`, `TeleportQueue`, `TeleportRequestHeader`); `messaging/` (`VelocityMessagingManager`); config models; `velocity-plugin.json` | `core` |
| `dev/` (submodule) | [mcdevtools](https://github.com/Paradisu/mcdevtools): the `dev` CLI, the packet capture plugin and the Liquibase runner (`dev/java`, an included build `mcdevtools`), the dev container image. Change it in that repository; `dev update` moves the pinned version | - |
| `.mcdevtools/` | Paradisu's dev setup: `config.toml` (network), templates, DB seeds and fixtures, layouts, profiles, and `extensions/paradisu` (TypeScript: template variables, `vparadisu reload` on share changes, the commands that read the Paradisu schema) | - |
| `build-logic` | Included build with the `net.paradisu.java-conventions` plugin: repositories, Java toolchain, Spotless, `processResources` templating | - |
| `tools/animation-format` | TypeScript (pnpm): exports Blockbench models to pack assets and the model bundle ([README](tools/animation-format/README.md)); check with `pnpm -r typecheck` and `pnpm --filter "./tools/*" test` | - |
| `tools/blockbench-plugin` | TypeScript: the Blockbench plugin, built into one file ([README](tools/blockbench-plugin/README.md)); speaks the [preview protocol](CONTRIBUTING.md#preview-protocol) of `PreviewServer`, so change both together |

Dependencies are declared per module in `build.gradle.kts` using the version catalog [gradle/libs.versions.toml](gradle/libs.versions.toml). `core` uses `compileOnly` for most libraries; the platform modules decide what is bundled.

At runtime the proxy owns schema migrations; Paper servers only read and write.

```mermaid
graph LR
    P["Player"] --> V["Velocity proxy<br/>(ParadisuVelocity)"]
    V <-->|"ConnectorPlugin bridge + Paradisu messages (Redis)"| S["Paper server(s)<br/>(ParadisuPaper)"]
    V -->|"maintenance transfer"| L["Limbo"]
    V -->|"Hibernate + Liquibase migrations"| DB[("PostgreSQL")]
    S -->|"Hibernate"| DB
```

## Building and formatting

Requirements: **JDK 25** (the Gradle toolchain resolves it through foojay) and Git. The devcontainer has both.

```bash
./gradlew spotlessApply          # format; run before committing
./gradlew build                  # compile, spotlessCheck, build/libs/ParadisuPlugin.jar
./gradlew shadowJar              # just the jar
./gradlew :velocity:compileJava  # compile one module
```

- Only pure logic has unit tests (JUnit in `core/src/test`, run by `./gradlew build`; `tools/*` has its own). Verify behaviour by compiling, by running the change in the [dev network](#development-environment), and with a [bot or integration test](#integration-tests) for anything a player does.
- Per-module jars in `<module>/build/libs/` are plain, unshaded jars. Lombok is configured already.
- `plugin.yml`, `velocity-plugin.json` and `*.properties` go through Gradle `expand(...)`: `${version}`, `${name}` are substituted; write a literal `$` as `\$`. Version, id, authors and URL come from [gradle.properties](gradle.properties).
- `gradle.properties` enables parallel execution, the build cache and the configuration cache. Keep build scripts compatible: read values with `providers.gradleProperty(...)` / `providers.environmentVariable(...)`, never capture `project` or script functions in task actions, and apply Shadow only in the root project.
- Formatting is enforced by [Spotless](https://github.com/diffplug/spotless): Palantir Java Format (pinned in `net.paradisu.java-conventions`), import ordering, unused import removal and the AGPL header from `build-logic/src/main/resources/licenseHeaderFile`. New Java files only need the `package` line.
- CI (`.github/workflows`): `build.yml` builds every push and creates a release (master also deploys); on pull requests `pull-request.yml` commits the result of `spotlessApply` to your branch and then builds.

## Development environment

The devcontainer runs a complete network of your working copy: Velocity proxy, Limbo, Paper (Purpur) backends `lobby` and `creative`, PostgreSQL 17 with seed data, and Redis. The `dev` command (the mcdevtools CLI, also `mcdev`) controls it; `dev help` lists everything, and commands prompt on a terminal unless you pass arguments or `--no-input`.

| Task | Command |
| --- | --- |
| Start / stop / status | `dev start`, `dev stop`, `dev status` |
| Rebuild and restart one server | `dev restart lobby` (resources such as `messages_en.properties` need this; code can hot reload from the debugger) |
| Read logs | `dev logs lobby` (`--console` for raw console output) |
| Run a console command | `dev console lobby --send "plugins"`; `dev console lobby` to attach |
| Debug | VS Code **Debug network** (proxy + lobby) or **Debug all** (+ creative) |
| Reset the database | `dev db reset` (`--through 00N` to stop at a changelog) |
| Test a migration | `dev db reset --through <previous>`, then `dev start` |
| Inspect data | `dev db psql`, `dev mc inventory <player>` |
| Record packets | `dev capture start`, `dev capture stop`, `dev capture show` |
| Play as a bot | `dev bot start alice --to lobby --via direct`, `dev bot do alice cmd hat`, `dev bot stop --all` |
| Run the integration tests | `dev test run` (then `dev test results`) |
| Check a Minecraft update | `dev test doctor` |

Full reference, in the submodule: [development environment](dev/docs/environment.md) (all commands, configuration, debugging, troubleshooting) · [sharing the network and setups](dev/docs/sharing.md) · [packet capture](dev/docs/capture.md) · [extensions](dev/docs/extensions.md) · [working on the tool](dev/docs/tool.md). Paradisu-specific parts (instances, seeds, fixtures, the extension) are described in [.mcdevtools/README.md](.mcdevtools/README.md). After cloning, run `git submodule update --init` (the devcontainer does it for a submodule that is missing, and leaves an existing checkout alone, so a reload never undoes work in `dev/`). After committing in `dev/`, commit the new pointer here (`git add dev`), otherwise a later `git submodule update` returns `dev/` to the older recorded commit.

### Integration tests

The `integration-tests` module holds JUnit tests that play against the running dev network with **bots**: headless players that join, chat, run commands, open and click menus and walk (no rendering). They are not part of `./gradlew build`; `dev test run` starts the network if needed, runs them and writes `.mcdevtools/test-results/<run>/summary.json` with, for every failure, the console and log excerpts, the bot's chat and packets, and a packet capture exported as a Flashback replay.

```java
@McDevTest
class CommandTest {
    @Test
    void hatReplacesTheHelmetAndSaysSo(Network network, Bots bots) throws IOException {
        Bot bot = bots.join(BotOptions.named("itCmd").target("lobby").via(Via.DIRECT));
        McAssertions.assertConsole(network.instance("lobby"), "lp user itCmd permission set paradisu.hat true", "paradisu.hat");
        McAssertions.assertChat(bot, Pattern.quote(english("paradisu.command.output.hat")), () -> bot.command("hat"));
    }
}
```

- Read expected text from `core/src/main/resources/messages_en.properties`, not a copy, so the test follows edits to the message.
- A server log line with `ERROR` or an exception fails the test that was running; excuse known noise with `@AllowLog` (or `log_ignore_patterns` in `.mcdevtools/config.toml`).
- Bots are real players and the plugin keeps their data by name (inventory sync, LuckPerms): use a fresh name per run when a test counts items, and clean up console state in `@AfterEach`.
- Bots reach a backend directly (`Via.DIRECT`): they forge the proxy's player forwarding, so the online-mode proxy does not need accounts. To test the proxy itself, sign in with `dev bot login`.
- For what a person must judge, mark a test `@ManualReview("...")` (its replay is kept; record the verdict with `dev test review`) or write a suite in `.mcdevtools/tests/manual/` and run `dev manual run <suite> --player <name>`.
- Run one class with `dev test run --tests '*CommandTest*'`; read results with `dev test results`.

Full reference: [dev/docs/testing.md](dev/docs/testing.md).

## Database changes

Persistence uses **Hibernate (JPA)** on **PostgreSQL** with **HikariCP** pooling. The schema is managed by **Liquibase**, not by Hibernate: Hibernate does not create or alter tables, so every model change needs a matching changelog entry.

```mermaid
flowchart LR
    A["1. Add/edit entity<br/>database/.../models"] --> B["2. Register in Models.models()"]
    B --> C["3. Add Liquibase changeSet<br/>db/changelog/00N.xml"]
    C --> D["4. Include in db/migrations.xml"]
    D --> E["5. Test: dev db reset --through &lt;previous&gt;,<br/>then dev start (proxy migrates)"]
    E --> F["6. Use the model from<br/>paper/velocity code"]
```

### Liquibase schemas

Files live in `database/src/main/resources/db/`:

- `migrations.xml` is the root changelog loaded by Velocity. It defines DB-specific properties (`blob_type`, `timestamp_type`) and `<include>`s each changelog in order.
- `changelog/00N.xml` hold the changeSets.

Rules:
- **Never edit a changeSet that has been merged or released.** Liquibase checksums them; changing one breaks existing databases. Add a new changeSet instead.
- For a new change, create the next file (currently `004.xml`) and add `<include file="db/changelog/004.xml" />` after the existing includes in `migrations.xml`. Continue the numeric changeSet `id`s (the highest is 7, so the next is 8) and use `author="paradisu"`.
- Prefer Liquibase change types (`createTable`, `addColumn`, `createIndex`, ...) over raw SQL. Give new columns on tables that hold data a sensible `defaultValue`/`nullable`.
- Table names are upper snake case (`PLAYERS`, `PLAYER_SERVER_SESSIONS`); column names are lower snake case. Foreign keys are named `fk_<table>_<ref>` and join columns `id_<entity>`.
- Migrations run only when the **proxy** starts (`ParadisuVelocity`), before players can connect. Deploy the proxy before Paper servers that depend on the new schema.
- A changelog that changes data shape also needs `.mcdevtools/db/seed/<NNN>.sql` for its new columns or tables, written against the schema as of that changelog ([details](dev/docs/environment.md#database-and-migration-testing)).

Example:

```xml
<databaseChangeLog ...>
    <changeSet id="8" author="paradisu">
        <addColumn tableName="WARPS">
            <column name="created" type="TIMESTAMP" />
        </addColumn>
    </changeSet>
</databaseChangeLog>
```

### Hibernate models

Entities live in `database/src/main/java/net/paradisu/database/models/` (grouped by area, e.g. `playerdata/`). Follow the existing models:

```java
@Accessors(fluent = true)
@Getter
@Entity
@Builder(toBuilder = true)
@AllArgsConstructor
@NoArgsConstructor
@Table(name = "WARPS")
public class WarpModel {
    @Id
    @GeneratedValue
    @Column(name = "id", nullable = false, updatable = false)
    private UUID id;
    ...
}
```

- Use Jakarta Persistence annotations (`jakarta.persistence.*`).
- Lombok: fluent accessors (`model.name()`), `@Getter`, `@Builder(toBuilder = true)`, `@AllArgsConstructor` and a `@NoArgsConstructor` (required by Hibernate). Add `@Setter` only to fields that should be mutable.
- `@Table` and `@Column` names must match the Liquibase schema exactly.
- Relations use `FetchType.LAZY`. Parents cascade to children (`cascade = ALL, orphanRemoval = true`) with `mappedBy` on the owning side.
- **Register every new entity** in [Models.java](database/src/main/java/net/paradisu/database/Models.java); `DatabaseSession` only maps classes listed there.
- This module must stay platform-independent: no Paper, Velocity or `core` imports.

### Querying and threading

Get the factory from the plugin (`paradisu.databaseSession().factory()`) and create a short-lived `EntityManager` per unit of work. See [PlayerJoinSync](paper/src/main/java/net/paradisu/paper/sync/PlayerJoinSync.java) and [PlayerQuitSync](paper/src/main/java/net/paradisu/paper/sync/PlayerQuitSync.java) for working examples.

```java
try (EntityManager em = paradisu.databaseSession().factory().createEntityManager()) {
    em.getTransaction().begin();
    PlayerModel player = em.find(PlayerModel.class, uuid);
    player.lastSeen(Instant.now());          // managed entity: change is flushed on commit
    em.getTransaction().commit();
} catch (Exception e) {
    paradisu.logger().error("Failed to update player", e);
}
```

Guidelines:
- **Never block the main thread.** On Paper, run database work asynchronously (`Bukkit.getScheduler().runTaskAsynchronously(...)`; see `PlayerJoinListener`) and hop back with `Bukkit.getScheduler().runTask(...)` to touch Bukkit/world/inventory APIs. On Velocity, do not do heavy work directly in command handlers; use Velocity's scheduler or event executors, and compose bridge calls with `CompletableFuture`s.
- **Capture data on the main thread, persist off-thread.** Read and serialize Bukkit objects (inventories, locations) before scheduling the async task, and pass plain values/byte arrays into it, as `PlayerQuitSync` does. Never hand live Bukkit objects to another thread.
- Use try-with-resources for the `EntityManager`; it is cheap to create and not thread-safe, so never share one between threads or keep one as a field.
- Wrap writes in an explicit transaction and always handle failure (log it, and decide whether to retry, abort or kick the player as appropriate).
- Use parameterized JPQL (`setParameter`) with typed queries; never concatenate user input. Use `setMaxResults` for "latest row" style queries and index columns you filter on (add the index in Liquibase).
- Do not touch lazy collections after the `EntityManager` is closed. Query what you need inside the session or copy it into plain values first.
- Check `databaseSession().open()` before relying on the database; startup logs a severe error if the connection failed.
- Keep transactions short and do not perform network or Bukkit calls while one is open.

## Adding commands

Commands use [Cloud](https://github.com/Incendo/cloud) v2 (`PaperCommandManager` on Paper, `VelocityCommandManager` on Velocity). Pick the platform that makes sense: network-wide or cross-server commands belong on Velocity (using the ConnectorPlugin bridge for server/world actions); commands that need Bukkit APIs belong on Paper.

```mermaid
flowchart TD
    A["Create XCommand extends<br/>AbstractPaperCommand / AbstractVelocityCommand"] --> B["Implement register():<br/>build + commandManager.command(...)"]
    B --> C["Add instance to<br/>PaperCommandRegistrar / VelocityCommandRegistrar"]
    A --> D["Add help/output models to the platform MessagesConfig"]
    D --> E["Add keys to core messages_en.properties"]
    A --> F["Pick a permission node"]
```

Steps:

1. **Create the class** in `paper/.../commands/command/` or `velocity/.../commands/command/`, extending `AbstractPaperCommand` or `AbstractVelocityCommand` (which provide `paradisu`, `commandManager`, `helpManager`).
2. **Implement `register()`**, then register the built command:

   ```java
   @Override
   public void register() {
       var builder = this.commandManager
               .commandBuilder("hat")
               .permission("paradisu.hat")   // Paper nodes: paradisu.*, Velocity nodes: vparadisu.*
               .commandDescription(Description.of(
                       paradisu.messagesConfig().commands().hat().helpMsg()))
               .handler(this::hatCommand);
       this.commandManager.command(builder);
   }
   ```

   Add arguments with `.required(...)` / `.optional(...)` and a parser (e.g. `PlayerParser.playerParser()` on Velocity), and give each a `Description` from the config's `helpArgs`. See [BackCommand](velocity/src/main/java/net/paradisu/velocity/commands/command/BackCommand.java) for a full example, including aliases and optional arguments.
3. **Write the handler** `private void xCommand(CommandContext<S> context)`. Read arguments with `context.get("name")` / `context.getOrDefault(...)`. Keep it non-blocking (see [threading rules](#querying-and-threading)).
4. **Register it** by adding `new XCommand(paradisu)` to `PaperCommandRegistrar.registerCommands` or `VelocityCommandRegistrar.registerCommands`. Commands not listed there are never registered.
5. **Add messages** (help text, argument help, output) as described in [Player-facing text](#player-facing-text).
6. For subcommands (e.g. `/paradisu reload`), see `ParadisuCommand` / `VParadisuCommand`.

## Player-facing text

Player-facing text is never hard-coded. It flows from a language file, through a configurable message template, to an [Adventure](https://docs.advntr.dev/) `Component`.

```mermaid
flowchart LR
    P["core/src/main/resources/<br/>messages_en.properties<br/>(+ &lt;plugin data folder&gt;/translations/*.properties)"]
    T["TranslationManager<br/>→ GlobalTranslator"]
    C["messages.yml<br/>(MessagesConfig, MiniMessage strings,<br/>e.g. &lt;lang:paradisu.command.output.hat&gt;)"]
    M["MiniMessage.deserialize(...)<br/>+ placeholders"]
    S["Messages.prefixed(...)<br/>sender.sendMessage(...)"]

    P --> T
    C --> M
    T -. resolves lang tags .-> M
    M --> S
```

### Adventure

- Use Adventure `Component`s everywhere; never legacy `§`/`&` color codes.
- Templates are [MiniMessage](https://docs.advntr.dev/minimessage/index.html) strings. Insert dynamic values with placeholders, not string concatenation:

  ```java
  MiniMessage.miniMessage().deserialize(
          template,
          Placeholder.component("player", Component.text(player.getUsername())));
  ```
- Wrap user-facing replies with `Messages.prefixed(component)` to prepend the standard Paradisu prefix.
- `<lang:key>` in a MiniMessage string is resolved by Adventure's `GlobalTranslator`, which `TranslationManager` populates, using the viewer's locale.

### Language strings

Keys live in [messages_en.properties](core/src/main/resources/messages_en.properties) (the default/fallback locale). Follow the naming scheme:

| Purpose | Key pattern |
| --- | --- |
| Command description | `paradisu.command.help.<command>` |
| Subcommand description | `paradisu.command.help.<command>.<sub>` |
| Argument description (by position) | `paradisu.command.help.<command>.<n>` |
| Command output | `paradisu.command.output.<command>` or `...<command>.<n>` for several variants |
| Shared / general text | `paradisu.general.*`, `paradisu.ranks.*` |

Rules:
- Values use `java.text.MessageFormat`: placeholders are `{0}`, `{1}`, and **a literal apostrophe must be doubled** (`player''s`). Do not use MiniMessage in the properties file for per-call values; keep it as plain text with `{n}` arguments, and pass arguments from the template, where MiniMessage placeholders can be nested (e.g. `<lang:paradisu.command.output.back.0:'<gold><player>'>`, with `<player>` supplied via `Placeholder.component("player", ...)` in code).
- Keep each command's keys grouped together, help keys first, then output keys, matching the existing order.
- `${...}` is substituted by Gradle at build time (e.g. `${version}`); escape a literal `$` as `\$`.
- Server owners can override or add translations by dropping `<locale>.properties` files (e.g. `en_US.properties`) into the plugin's `translations/` folder. Custom files load before the bundled ones. `messages_en.properties` is always loaded as the default. To ship another bundled locale, add `messages_<locale>.properties` and list the locale in `TranslationManager.BUNDLED_LOCALES` (currently empty).
- Do not remove or rename existing keys without updating every reference in `MessagesConfig` classes.

### Message configuration

Admins customize messages in `messages.yml`, backed by a Configurate `@ConfigSerializable` class: `paper/.../config/configs/MessagesConfig.java` and `velocity/.../config/configs/MessagesConfig.java`. Each command gets a nested class whose **default values reference the language keys**:

```java
@Getter
@ConfigSerializable
public static final class Hat {
    @Setting("help-msg")
    private String helpMsg = "<lang:paradisu.command.help.hat>";

    @Setting("output")
    private List<String> output = List.of("<lang:paradisu.command.output.hat>");
}
```

Then add the nested class as a field of `Commands` (`private Hat hat = new Hat();`). Conventions:
- Kebab-case `@Setting` names; use `@Comment` to document non-obvious options.
- `help-msg` is the command description, `help-args` lists argument descriptions in order, `output` is a list of message variants indexed in code (`output().get(0)`) in the same order as the `...output.<command>.<n>` keys.
- Because the config exposes these strings, handlers should read them from `paradisu.messagesConfig()` rather than from the translator directly.

## Configuration files

Config files (`paradisu.yml`, `messages.yml`) are Configurate `@ConfigSerializable` classes under `paper/.../config/configs/` and `velocity/.../config/configs/`, registered as `ConfigEntry`s in `PaperConfigManager` / `VelocityConfigManager`. To add a new config file, create the class and register a `ConfigEntry` there. Use kebab-case `@Setting` names and `@Comment` for non-obvious options. Configs are reloaded by `/paradisu reload` and `/vparadisu reload`; new settings with defaults appear in existing files after a reload or restart. In the dev network, the starting configs come from `.mcdevtools/templates` ([details](dev/docs/environment.md#templates)).

## Cross-server messaging

Paradisu sends its own messages between servers and proxies on top of [ConnectorPlugin](https://github.com/Phoenix616/ConnectorPlugin). Use it when one server has to tell others something (e.g. "warps changed") or share state (e.g. which players are online where). For player movement and remote commands, use ConnectorPlugin's bridge directly (`paradisu.connector().getBridge()`).

```mermaid
flowchart LR
    subgraph A["Paper server A"]
        MA["PaperMessagingManager<br/>send(target, payload)"]
    end
    subgraph Proxy
        CP["ConnectorPlugin<br/>(routes by MessageTarget)"]
    end
    subgraph B["Paper server B"]
        MB["Connector → handler for<br/>(ParadisuPlugin, action)"] --> H["RegisteredMessage.handle(...)"]
    end
    MA -->|"Redis / MQTT / plugin message"| CP --> MB
```

### Pieces

| Class | Module | Role |
| --- | --- | --- |
| `MessagingManager` | `core` | Base class. Registers handlers and sends data under the plugin's own name (`Constants.Plugin.NAME`), so Paradisu actions never collide with ConnectorPlugin's own. Catches and logs handler exceptions. |
| `RegisteredMessage` | `core` | Handler for one action: `handle(receiver, Message)`. Its nested `SerialMessage` interface is the outgoing payload (`action()` + `serialize()`, which returns an empty array by default). |
| `PaperMessagingManager` | `paper` | Registers the Paper messages, runs the heartbeat, and holds the cluster state (`clusterState()`, `liveServers()`, `findPlayer(...)`, `findServerForContext(...)`). |
| `VelocityMessagingManager` | `velocity` | Registers the proxy's messages (none yet). |

Existing messages (`paper/.../messaging/messages/`):

| Action | Target | Payload | Effect |
| --- | --- | --- | --- |
| `SERVER_HEARTBEAT` | `OTHERS_WITH_PLAYERS`, every 5 s and on shutdown | warp context, closing flag, online players | Updates (or removes) the sender in `clusterState`. Servers that have not sent a heartbeat for 15 s are ignored and pruned. |
| `SYNC_WARPS` | `OTHERS_QUEUE`, after any warp change | none | The receiver reloads warps from the database. The sending server reloads itself directly. |
| `SYNC_ANIMATIONS` | `OTHERS_QUEUE`, after any placement change | none | The receiver reloads animation placements. The sending server reloads itself directly. |

### Adding a message

1. Create `FooMessage extends RegisteredMessage<BukkitConnectorPlugin, Player>` in `paper/.../messaging/messages/` (or the Velocity equivalent with `VelocityConnectorPlugin` and the Velocity `Player`). Give it a unique `public static final String ACTION`.
2. Add a nested `record Payload(...) implements SerialMessage` with `serialize()` and a `static Payload deserialize(byte[])`. Write and read fields in the same order with Guava's `ByteStreams.newDataOutput()` / `newDataInput(...)`. Never return `null` from `serialize()`.
3. Implement `handle(receiver, message)`: deserialize `message.getData()`; the sender is `message.getSendingServer()`, so it does not need to be in the payload. `receiver` may be null.
4. Register it in `registerMessages()` of `PaperMessagingManager` / `VelocityMessagingManager`. Unregistered actions are dropped silently by ConnectorPlugin.
5. Send it with `paradisu.messagingManager().send(MessageTarget.X, new FooMessage.Payload(...))`, or `send(MessageTarget.SERVER, "server:<name>", payload)` for one server.

```java
public class FooMessage extends RegisteredMessage<BukkitConnectorPlugin, Player> {
    public static final String ACTION = "FOO";
    private final ParadisuPaper paradisu;

    public FooMessage(ParadisuPaper paradisu) {
        super(ACTION);
        this.paradisu = paradisu;
    }

    @Override
    public void handle(Player receiver, Message message) {
        Payload payload = Payload.deserialize(message.getData());
        // ...
    }

    public record Payload(String value) implements SerialMessage {
        @Override
        public String action() {
            return ACTION;
        }

        @Override
        public byte[] serialize() {
            ByteArrayDataOutput out = ByteStreams.newDataOutput();
            out.writeUTF(this.value);
            return out.toByteArray();
        }

        public static Payload deserialize(byte[] data) {
            return new Payload(ByteStreams.newDataInput(data).readUTF());
        }
    }
}
```

### Rules

- **Threading.** On Paper, ConnectorPlugin runs handlers on the main thread. Keep them fast and never do database work in them; schedule it asynchronously, as `SyncWarpsMessage` does via `WarpManager.syncWarps()`. **Send from the main thread** on Paper: the plugin message messenger is not thread-safe, so from an async task hop back with `Bukkit.getScheduler().runTask(...)` first. On Velocity, handlers run on a connector thread.
- **Do not extend or create ConnectorPlugin's `Bridge`.** A second `Bridge` re-registers ConnectorPlugin's built-in handlers and listeners and breaks its teleports and responses. Use `paradisu.connector().getBridge()`.
- **Choose the target deliberately.** `*_QUEUE` targets are held by the plugin message messenger until a player is on the server, so use them only for messages that are still valid late (like `SYNC_WARPS`). Use `*_WITH_PLAYERS` for periodic or time-sensitive state (like heartbeats). `OTHERS_*` skips the sending server, so apply the change locally yourself.
- **Payload changes are protocol changes.** Every server must run the same plugin version, since there is no versioning inside payloads. To change a payload incompatibly, add a new action rather than changing the old one.
- Cluster state comes from heartbeats, so it lags by up to 5 s and only covers servers that sent one in the last 15 s. With the plugin message messenger, empty servers cannot send, so they do not appear. Code that uses `clusterState()` must handle a server or player being missing.

## Animated models

| Piece | Where | Role |
| --- | --- | --- |
| `AnimationBundle`, `BundleLoader` | `core/.../animation/` | Read the [exporter's](tools/animation-format/README.md) bundle from a URL or file |
| `ViewTracker`, `SpatialGrid` | `core/.../animation/` | Decide who sees which placement |
| `AnimationService` | `paper/.../animation/` | Runs the instances: viewers, triggers, sounds, particles. The main thread only snapshots players every 4 ticks. Implements `AnimationApi` |
| `PlacementRepository` | `paper/.../animation/` | The saved placements (`ANIMATION_INSTANCES`), per `context.animation` |
| `EntityLayer` | `paper/.../animation/` | The real entities (click boxes, text), main thread only |
| `TriggerGate`, `EntryTracker`, `EffectTimeline` | `core/.../animation/` | Cooldowns and modes, entering a radius, effects by tick |
| `ModelCatalog` | `paper/.../animation/` | Compiled models, swapped atomically on reload |
| `PreviewServer` | `paper/.../animation/preview/` | [Previews from Blockbench](#preview-protocol) |
| `TrainCartsIntegration` | `paper/.../animation/integration/traincarts/` | The `panimate` sign and the `PARADISU_MODEL` cart attachment. The only package that may import `com.bergerkiller.*` |
| `ModelInstance`, `Playback` | `paper/.../animation/api/` | One model in the world, and one animation playing on it |
| `DisplayInstance` | `paper/.../animation/render/` | Draws a model as item displays riding an invisible one, and ticks its animations |
| `DisplayPackets` | `paper-packets/` | The only code that may import `net.minecraft.*` or CraftBukkit |
| `ModelBaker` | `core/.../animation/bake/` | Reads a `.bbmodel` and samples every tick. The only package that may import `kr.toxicity.*` or `org.redlance.*` |
| `BakedModel`, `PoseStream`, `Playhead` | `core/.../animation/pose/` | Playback over the samples: what to send, and when |

Placement and playback state belongs to the `Paradisu-Animation` thread: change it by handing work to that thread, never with locks. Models are baked on the `Paradisu-Animation-Loader` thread.

A baked animation keeps only the ticks a client cannot work out by gliding between them, and `PoseStream` sends a bone's next such tick with the time to get there. Molang expressions are therefore fixed when a model is loaded, and inverse kinematics is not evaluated.

BetterModel is used as a library only: it is shaded and relocated (`build.gradle.kts`), and `bake/` gives it a stub platform. `paper-packets` is compiled against one Minecraft version with `paperweight`; `DisplayPackets.probe()` turns animations off on a server where it does not work.

Other features use `AnimationApi` (`paradisu.animationService()`, null when unavailable): `spawn` unsaved instances, `play` to an `AnimationAudience`, `registerSelector` for a new audience name, and `registerTrigger` for a new trigger type (a `TriggerSource` per placement, which calls its `TriggerSink`).

The dev network builds the models in `.mcdevtools/models/` and `integration-tests/models/` on every start ([.mcdevtools/README.md](.mcdevtools/README.md#animated-models)). A test which needs a new animation adds it to a model there, not to files under `.mcdevtools/run`.

TrainCarts is optional: `ParadisuPaper` creates `TrainCartsIntegration` only when it is enabled, and keeps it as an `AutoCloseable`, so nothing outside that package may name its classes. TrainCarts and BKCommonLib are compiled against without their dependencies (`ci.mg-dev.eu`, jars only). A cart attachment positions its model from `onTick` (main thread, every tick) with `AnimationService.move`. TrainCarts restores saved trains before our plugin enables, so registering the attachment type also rebuilds the attachments of existing carts. The demo trains `pdModelTrain` and `pdTestTrain` are in `.mcdevtools/templates/plugins/traincarts/`; TrainCarts only hears redstone through redstone events, so a test powers a sign through redstone wire.

### Preview protocol

`PreviewServer` (`paper/.../animation/preview/`) speaks to the [Blockbench plugin](tools/blockbench-plugin/README.md) (`src/client.ts`) over a WebSocket; `PreviewSessions` and `PreviewModel` in `core/.../animation/preview/` hold the codes, sessions and limits. Messages are JSON objects with `v` (protocol version, 3), `type` and, on requests, an `id` that the reply repeats.

| Request | Fields | `ok` reply |
| --- | --- | --- |
| `hello` | | `maxSlots` |
| `pair` | `code` | `session` (secret token), `sessionId`, `player` |
| `resume` | `session` | as `pair` |
| `model.update` | `slot`, `name`, `model` (the .bbmodel), `data` (animation JSON), `packHash`, `port`, `path`, optional `offset` | `slot`, `clips`, `cameras`, once the client has the pack |
| `preview.move` | optional `slot`, optional `offset` | |
| `preview.remove` | `slot` (or `all: true`) | |
| `preview.camera` | `slot`, `camera` (or empty to detach) | |
| `preview.place` | `name`, `model` (a released model) | |

`preview.state` (single slot) and `preview.sync` (`states` array for synchronized multi-tab playback) say where Blockbench's timeline is and have no reply: `slot`, `clip`, `time` (seconds), `playing`, `speed` (1 is normal), `loop` (`once`, `loop` or `hold`) and `seq`, which counts up per slot so that a late message is dropped. Without a `clip` it hands the preview back to its triggers, which do not run while a state is in charge. It goes from the socket's thread straight to the animation thread, at most 40 a second per session, so keep it free of Bukkit calls. `LiveFollower` (`src/live.ts`) and `SceneCoordinator` (`src/scene.ts`) decide when the plugin sends one.

A `model.update` whose pack is unchanged keeps the model and its place in the animation (`ModelInstance.swap`), and only bakes the animations that changed.

The server also sends `error` (`message`) and `pack.status` (`loading`, `loaded`). The pack namespace is `paradisu_preview_<sessionId>`, so a preview cannot replace released assets, and the server builds the pack address itself from `port`, `path` and `packHash`, always on `127.0.0.1`. Keep it that way: nothing a client sends may choose where a player's client connects. A change that older plugins cannot handle needs a new protocol version.

## Reusable utilities

`core/src/main/java/net/paradisu/core/utils/` has platform-independent helpers. Prefer them over writing new versions:

- **`ExponentialBackoffLimiter<K>`**: per-key rate limiting. A token bucket (`burst`, `refillInterval`) allows short bursts; an attempt with no tokens left is a strike that locks the key out for `baseTimeout * 2^strikes` (capped at `maxTimeout`). Strikes are forgiven one per `strikeDecay`. It is thread-safe and drops idle keys by itself. Check it **before** doing the expensive part of a command (as `/warp` does before matching names), make the settings configurable, and offer a bypass permission:

  ```java
  ExponentialBackoffLimiter.Result result = limiter.tryAcquire(player.getUniqueId());
  if (!result.allowed()) {
      // tell the player to retry in result.retryAfterSeconds() seconds
      return;
  }
  ```
- **`FuzzyMatcher<T>`**: an immutable index for "closest name" lookups. Build it once when the data changes (`FuzzyMatcher.builder().add(name, value).add(alias, value, true).build()`), and look up with `match(input, filter, tieBreaker)`. Check for an exact match with a map first. Lookups cost little and are bounded (input up to 64 characters, edit distance up to 3), but they are still linear in the number of keys, so run them after the rate limit check, not in a suggestion provider.

## Updating dependencies

All versions are centralized in [gradle/libs.versions.toml](gradle/libs.versions.toml): `[versions]`, `[libraries]`, `[bundles]` and `[plugins]`. Change the version in `[versions]`; do not hard-code versions in module build files. Two exceptions live in `build-logic`: the Java toolchain version (`java-conventions` and `build-logic/build.gradle.kts`) and the Palantir Java Format version (`java-conventions`).

### New Minecraft versions

```mermaid
flowchart TD
    A["Bump paper-api and velocity-api<br/>in libs.versions.toml"] --> B["Bump connectorplugin if a new<br/>build supports the version"]
    B --> C["Check other platform deps:<br/>luckperms-api, cloud-paper/velocity, adventure"]
    C --> D["./gradlew build"]
    D --> E{"Compile errors?"}
    E -- yes --> F["Fix API changes"] --> D
    E -- no --> G["dev setup --refresh, dev start,<br/>dev capture protocol --refresh, dev capture doctor"]
```

1. Update `paper-api` (e.g. `26.3.build.157-beta`). The Paper `api-version` in `plugin.yml` is derived from it automatically by `parseApiVersion`, which keeps the leading `major.minor[.patch]`.
2. Update `velocity-api`. Velocity is on snapshot builds; use the latest `-SNAPSHOT` timestamped version that matches the proxy you run.
3. Check that `cloud-paper`/`cloud-velocity`, `connectorplugin` and `luckperms-api` support the new version (see release notes) and bump them if needed.
4. If the new Minecraft version needs a newer JDK, update the toolchain in `build-logic/.../net.paradisu.java-conventions.gradle.kts`, `build-logic/build.gradle.kts`, the CI workflows (`java-version`) and the devcontainer.
5. Run `./gradlew build` and fix API breakages. Then `dev setup --refresh` and `dev start` (the dev network follows `paper-api` and `velocity-api` through `[versions.auto]` in `.mcdevtools/config.toml`). Bump `limbo` and `mcprotocollib` in `dev/java/gradle/libs.versions.toml` (in the mcdevtools repository) when they publish a matching build, then `dev capture protocol --refresh` for the packet tables, `dev capture doctor` for packet capture and `dev test doctor` for the bots (bump `mcprotocollib` in `dev/java/gradle/libs.versions.toml` first: the bots speak the protocol of that build; run `dev test run` afterwards as the regression check). If Paper bumped the `_version` of `paper-global.yml`, update `paper-global.yml` in mcdevtools (`dev/packages/cli/templates/paper-common/config/`). The JetBrains Runtime, Node and pnpm pins are `ARG`s at the top of `dev/devcontainer/Dockerfile` in mcdevtools (keep `PNPM_VERSION` equal to `packageManager` in `dev/package.json`).

### How to check for the latest version of a dependency

| Dependency | Where to look |
| --- | --- |
| Most libraries (Adventure, Cloud, Configurate, Hibernate, Liquibase, PostgreSQL, Guava, Lombok, Spotless...) | [Maven Central](https://central.sonatype.com/): search the `group:name`, or `https://repo.maven.apache.org/maven2/<group path>/<name>/maven-metadata.xml` |
| `paper-api` | `https://repo.papermc.io/service/rest/repository/browse/maven-public/io/papermc/paper/paper-api/`, or the [PaperMC downloads](https://papermc.io/downloads/paper) |
| `velocity-api` | `https://repo.papermc.io/service/rest/repository/browse/maven-public/com/velocitypowered/velocity-api/` (snapshots), or the [Velocity downloads](https://papermc.io/downloads/velocity) |
| `connectorplugin-*` | `https://repo.minebench.de/` (`de/themoep/connectorplugin/`); see also the [ConnectorPlugin repo](https://github.com/Phoenix616/ConnectorPlugin) |
| `limbo` | `https://repo.loohpjames.com/repository/com/loohp/Limbo/` has no `maven-metadata.xml`; read `<version>` in the [Limbo `pom.xml`](https://github.com/LOOHP/Limbo/blob/master/pom.xml) and check the `.pom` exists under that version. Only the Limbo capture plugin in mcdevtools (`dev/java`) uses it; its catalog is `dev/java/gradle/libs.versions.toml`. |
| `fastutil-object-object-maps` | OpenCollab repo, `https://repo.opencollab.dev/main/` (`com/nukkitx/fastutil/`) |
| Gradle plugins (shadow, blossom, indra, lombok, spotless) | [Gradle Plugin Portal](https://plugins.gradle.org/) or Maven Central; the `[plugins]` entries use the plugin id |
| `luckperms-api` | [LuckPerms releases](https://github.com/LuckPerms/LuckPerms/releases) / Maven Central `net.luckperms:api` |

Repositories used by the build are declared in `net.paradisu.java-conventions.gradle.kts`, each non-Central one limited to its groups with `includeGroup` (add the group there when a new dependency comes from one of them) (PaperMC, OpenCollab, Minebench and LoohpJames' repository for Limbo). Fetch metadata directly, for example:

```bash
curl -s https://repo.maven.apache.org/maven2/org/hibernate/orm/hibernate-core/maven-metadata.xml | grep -E "<(latest|release)>"
curl -s https://repo.papermc.io/repository/maven-public/io/papermc/paper/paper-api/maven-metadata.xml | tail -20
```

Guidelines:
- Keep versions that share a project in sync via a shared `version.ref` (e.g. all Hibernate artifacts, both Adventure artifacts).
- Hibernate, Liquibase and PostgreSQL are upgraded together; review release notes and test migrations on a copy of the database.
- Prefer stable releases over betas, except where the project already tracks a snapshot/beta (Paper, Velocity, ConnectorPlugin).
- After updating, run `./gradlew build` and test on a Velocity + Paper setup before opening a pull request.

## Keeping documentation current

Documentation is part of the change; update it in the same pull request.

| You changed | Update |
| --- | --- |
| A command, permission, config key or user-visible feature | [README.md](README.md) (features, permissions, configuration) |
| A pattern others will repeat (a new kind of message, config, utility) | The matching guide in this file |
| A convention or rule | This file **and** [AGENTS.md](AGENTS.md); they must agree |
| A `dev` command, flag or config key | In the mcdevtools repository: its `summary`/`options` and the page under `docs/`; then move the submodule here (`dev update`). Paradisu's own config and extension: [.mcdevtools/README.md](.mcdevtools/README.md), and the cheat sheet above if it is common |
| A module or major class | The module table above |

Also: Javadoc on public methods, and keep examples in these docs compiling in spirit (names, paths and ids match the code).

## Pull requests

- Branch from `master`, keep changes focused, and run `./gradlew spotlessApply build` before pushing.
- Describe what changed and how you tested it (which `dev` commands, what you checked). Say what you could not test.
- Report security-sensitive issues privately to the developers rather than via public issues.
