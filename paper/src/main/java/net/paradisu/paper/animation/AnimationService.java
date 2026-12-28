/*
 * The official plugin for the Paradisu server. Copyright (C) 2026 Paradisu. https://paradisu.net
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */

package net.paradisu.paper.animation;

import com.destroystokyo.paper.event.player.PlayerPostRespawnEvent;
import net.kyori.adventure.sound.SoundStop;
import net.kyori.adventure.text.minimessage.MiniMessage;
import net.paradisu.core.animation.AnimationData;
import net.paradisu.core.animation.BundleLoader;
import net.paradisu.core.animation.EffectSpec;
import net.paradisu.core.animation.EntryTracker;
import net.paradisu.core.animation.TriggerGate;
import net.paradisu.core.animation.TriggerSpec;
import net.paradisu.core.animation.ViewTracker;
import net.paradisu.core.animation.bake.ModelBaker;
import net.paradisu.core.animation.pose.BakedParticleTimeline;
import net.paradisu.core.animation.pose.Loop;
import net.paradisu.core.animation.preview.PreviewModel;
import net.paradisu.core.animation.preview.PreviewState;
import net.paradisu.packets.DisplayPackets;
import net.paradisu.paper.ParadisuPaper;
import net.paradisu.paper.animation.api.AnimatedInstance;
import net.paradisu.paper.animation.api.AnimationApi;
import net.paradisu.paper.animation.api.AnimationAudience;
import net.paradisu.paper.animation.api.AudienceSelector;
import net.paradisu.paper.animation.api.FrameListener;
import net.paradisu.paper.animation.api.PlayOptions;
import net.paradisu.paper.animation.api.Playback;
import net.paradisu.paper.animation.api.PlayerSnapshot;
import net.paradisu.paper.animation.api.TriggerSource;
import net.paradisu.paper.animation.api.TriggerSourceFactory;
import net.paradisu.paper.animation.effect.EffectPlayer;
import net.paradisu.paper.animation.render.DisplayInstance;
import org.bukkit.Bukkit;
import org.bukkit.Location;
import org.bukkit.entity.Player;
import org.bukkit.event.EventHandler;
import org.bukkit.event.Listener;
import org.bukkit.event.player.PlayerChangedWorldEvent;
import org.bukkit.event.player.PlayerInteractEntityEvent;
import org.bukkit.event.player.PlayerQuitEvent;
import org.bukkit.event.world.WorldLoadEvent;
import org.bukkit.inventory.EquipmentSlot;
import org.bukkit.scheduler.BukkitTask;
import org.jetbrains.annotations.Nullable;
import org.joml.Quaternionf;
import org.joml.Vector3f;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.OptionalLong;
import java.util.Set;
import java.util.TreeMap;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.Supplier;

/**
 * Runs the models in the world: who sees them, what triggers them and what is heard and seen along with them. All of
 * that state belongs to the {@code Paradisu-Animation} thread; the main thread only takes snapshots of the players and
 * manages the few real entities.
 */
public final class AnimationService implements AnimationApi, Listener, AutoCloseable {
    private static final long SNAPSHOT_TICKS = 4;
    private static final String PERMISSION_PREFIX = "permission:";
    private static final long TICK_NANOS = TimeUnit.MILLISECONDS.toNanos(50);
    private static final PlayOptions LOOPED = new PlayOptions(1F, 0, Loop.LOOP, 0F, false, FrameListener.NONE);

    /** Outcome of a request about a placement. */
    public enum Result {
        OK,
        UNKNOWN_MODEL,
        UNKNOWN_PLACEMENT,
        NAME_TAKEN,
        UNKNOWN_CLIP,
        FAILED
    }

    private record TriggerKey(String instance, int trigger) {}

    private record GateKey(TriggerKey trigger, @Nullable UUID player) {}

    /** A playback: the animation, and the one player who sees it, or null for the shared one. */
    private record Run(String clip, @Nullable UUID only) {}

    /** The playback a preview's timeline drives. */
    private record Control(String clip, Loop loop, Playback playback, boolean playing) {}

    /** A shorter difference from where the timeline is than this is not worth a jump, in seconds. */
    private static final float DRIFT = 0.1F;

    /** One model in the world. Apart from the final fields it belongs to the animation thread. */
    private final class Instance implements AnimatedInstance {
        private final Placement placement;
        /** Null for placements, which follow their selector instead. */
        private final @Nullable AnimationAudience audience;
        /** The model of a preview, which the catalog does not have. */
        private ModelCatalog.@Nullable Entry fixed;
        /** While set, only the timeline plays: looping and other triggers wait. */
        private @Nullable Control control;
        /** The artist of a preview. */
        private @Nullable UUID artist;
        /** Who caused each playback, for the audience {@code trigger}. */
        private final Map<Run, UUID> causes = new HashMap<>();
        /** Sounds marked {@code stopOnEnd} started by each run. */
        private final Map<Run, Set<SoundStop>> activeSounds = new HashMap<>();
        /** What the main thread was last asked to make of the entities. */
        private EntityLayer.@Nullable State entities;
        /** Shared animations started by hand, which survive a change of the model. */
        private final Set<String> playing = new HashSet<>();
        /** Animations played for one player. */
        private final Map<UUID, Set<String>> personal = new HashMap<>();

        private final Set<String> loopsStarted = new HashSet<>();
        private final List<TriggerSource> sources = new ArrayList<>();
        private Set<Player> viewers = Set.of();

        private ModelCatalog.Entry entry;
        private DisplayInstance handle;
        /** Where it is now. Only {@link AnimationService#move} changes this from where it was placed. */
        private volatile Location location;

        private final Quaternionf rotation = new Quaternionf();
        private List<TriggerSpec> triggers = List.of();
        /** Whether the main thread was last told to show entities to somebody. */
        private boolean entitiesShown;

        private Instance(Placement placement, @Nullable AnimationAudience audience) {
            this(placement, audience, null);
        }

        private Instance(
                Placement placement, @Nullable AnimationAudience audience, ModelCatalog.@Nullable Entry fixed) {
            this.fixed = fixed;
            this.placement = placement;
            this.location = placement.location();
            this.audience = audience;
        }

        @Override
        public String name() {
            return this.placement.name();
        }

        @Override
        public String model() {
            return this.placement.model();
        }

        @Override
        public Location location() {
            return this.location.clone();
        }

        @Override
        public void remove() {
            AnimationService.this.execute(() -> discard(name()));
        }
    }

    private final ParadisuPaper paradisu;
    private final ModelCatalog catalog = new ModelCatalog();
    private final ScheduledExecutorService animation = executor("Paradisu-Animation");
    private final ScheduledExecutorService loader = executor("Paradisu-Animation-Loader");
    private final AtomicBoolean updating = new AtomicBoolean();
    private final Map<String, AudienceSelector> selectors = new ConcurrentHashMap<>();
    private final EntityLayer entities;

    // Animation thread only
    private final Map<String, Instance> instances = new LinkedHashMap<>();
    private final Map<String, TriggerSourceFactory> factories = new HashMap<>();
    private final ViewTracker<String> views = new ViewTracker<>(0);
    private final EntryTracker<TriggerKey> proximity = new EntryTracker<>();
    private final TriggerGate<GateKey> gate = new TriggerGate<>();
    private Map<UUID, PlayerSnapshot> players = Map.of();
    private double viewDistance = 64;

    /** A copy of the placement names, for suggestions. */
    private volatile Set<String> placementNames = Set.of();
    /** Whether there is anything at all to show. */
    private volatile boolean idle = true;
    /** The permissions the next snapshot has to check. */
    private volatile Set<String> permissions = Set.of();

    private BukkitTask snapshotTask;

    public AnimationService(ParadisuPaper paradisu) {
        this.paradisu = paradisu;
        this.entities = new EntityLayer(paradisu);
    }

    /** Loads the models and starts following the players. */
    public void start() {
        reload();
        Bukkit.getPluginManager().registerEvents(this, this.paradisu);
        this.snapshotTask = Bukkit.getScheduler().runTaskTimer(this.paradisu, this::snapshot, 1, SNAPSHOT_TICKS);
        this.animation.scheduleAtFixedRate(this::tick, TICK_NANOS, TICK_NANOS, TimeUnit.NANOSECONDS);
    }

    /** One tick of every model, on the animation thread. */
    private void tick() {
        for (Instance instance : this.instances.values()) {
            if (instance.handle != null) {
                guard(instance.handle::tick).run();
                if (hasTimedTexts(instance)) {
                    guard(() -> syncEntities(instance, true)).run();
                }
            }
        }
    }

    /**
     * Loads the model bundle again. Only models that changed are replaced.
     *
     * @return what changed
     */
    public CompletableFuture<ModelCatalog.Diff> reload() {
        var config = this.paradisu.paradisuConfig().animations();
        CompletableFuture<ModelCatalog.Diff> result = CompletableFuture.supplyAsync(
                () -> {
                    try {
                        var bundle = new BundleLoader(this.paradisu.dataDirectory(), this.paradisu.logger()::warn)
                                .load(config.bundle());
                        var models = this.catalog.compile(
                                bundle, e -> this.paradisu.logger().error(e.getMessage(), e));
                        // Waiting keeps a second reload from comparing against a catalog that is about to change
                        return run(() -> publish(models, config.viewDistance())).join();
                    } catch (IOException e) {
                        throw new UncheckedIOException(e);
                    }
                },
                this.loader);
        result.whenComplete((diff, error) -> {
            if (error != null) {
                this.paradisu.logger().error("Could not load the animation models", error);
            } else {
                this.paradisu
                        .logger()
                        .info("Loaded " + this.catalog.names().size() + " animation models ("
                                + diff.added().size() + " added, "
                                + diff.changed().size() + " changed, "
                                + diff.removed().size() + " removed)");
            }
        });
        return result;
    }

    /** Replaces all saved placements. Instances whose placement is unchanged are left alone. */
    public CompletableFuture<Void> apply(List<Placement> placements) {
        return run(() -> {
            Map<String, Placement> wanted = new LinkedHashMap<>();
            placements.forEach(p -> wanted.put(p.name(), p));
            for (Instance instance : List.copyOf(this.instances.values())) {
                if (instance.audience == null && !instance.placement.equals(wanted.get(instance.name()))) {
                    discard(instance.name());
                }
            }
            wanted.forEach((name, placement) -> {
                if (!this.instances.containsKey(name)) {
                    add(new Instance(placement, null));
                }
            });
            return null;
        });
    }

    @Override
    public Optional<AnimatedInstance> spawn(String model, Location at, AnimationAudience visibleTo) {
        if (this.catalog.get(model) == null) {
            return Optional.empty();
        }
        Placement placement = new Placement("api/" + UUID.randomUUID(), model, at.clone(), "all", null);
        Instance instance = new Instance(placement, visibleTo);
        execute(() -> add(instance));
        return Optional.of(instance);
    }

    /**
     * Moves an instance and turns it, roll included. Meant to be called every tick by whatever carries it. Callable
     * from any thread.
     *
     * @param location where it is now; its yaw and pitch turn it too
     * @param rotation a further rotation of the model
     */
    public void move(AnimatedInstance instance, Location location, Quaternionf rotation) {
        Location to = location.clone();
        Quaternionf turn = new Quaternionf(rotation);
        execute(() -> {
            Instance target = this.instances.get(instance.name());
            if (target == null || (to.equals(target.location) && turn.equals(target.rotation, 1e-5F))) {
                return;
            }
            boolean otherWorld = !to.getWorld().equals(target.location.getWorld());
            target.location = to;
            target.rotation.set(turn);
            if (otherWorld) {
                // Whoever saw it is in the old world, so it starts over
                despawn(target);
                this.views.remove(target.name());
                add(target);
                return;
            }
            this.views.put(target.name(), to.getWorld().getUID(), to.getX(), to.getY(), to.getZ());
            if (target.handle == null) {
                return;
            }
            for (int i = 0; i < target.triggers.size(); i++) {
                if (target.triggers.get(i).type().equals(TriggerSpec.PROXIMITY)) {
                    placeProximity(target, i);
                }
            }
            target.handle.move(to, turn);
            target.handle.flush();
            syncEntities(target, true);
        });
    }

    @Override
    public void play(AnimatedInstance instance, String clip, PlayOptions options, AnimationAudience audience) {
        execute(() -> {
            Instance target = this.instances.get(instance.name());
            if (target == null || !hasClip(target, clip)) {
                return;
            }
            if (audience == AnimationAudience.all()) {
                playShared(target, clip, options, null);
            } else {
                target.viewers.stream()
                        .filter(viewer -> audience.includes(viewer.getUniqueId()))
                        .forEach(viewer -> playFor(target, clip, viewer, options, null));
            }
        });
    }

    /**
     * Bakes a model without adding it to the catalog, so that only the caller can spawn it.
     *
     * @param namespace the resource pack namespace holding its item models
     */
    public CompletableFuture<ModelCatalog.Entry> compilePreview(
            PreviewModel model, String namespace, @Nullable PreviewModel before, ModelCatalog.@Nullable Entry baked) {
        return CompletableFuture.supplyAsync(
                () -> new ModelCatalog.Entry(
                        model.packHash(),
                        "",
                        namespace,
                        model.name(),
                        ModelBaker.bake(
                                model.name(),
                                model.bbmodel(),
                                model.data().bones(),
                                model.data(),
                                baked == null ? null : baked.model(),
                                before == null
                                        ? Set.of()
                                        : ModelBaker.unchangedClips(before.bbmodel(), model.bbmodel())),
                        model.data()),
                this.loader);
    }

    /**
     * Gives a preview a new baking of its model. It keeps its entities and its place in its animations. Only for a
     * model whose resource pack is unchanged.
     */
    public void swap(AnimatedInstance instance, ModelCatalog.Entry entry) {
        execute(() -> {
            Instance target = this.instances.get(instance.name());
            if (target == null || target.handle == null) {
                return;
            }
            AnimationData before = target.entry.data();
            target.fixed = entry;
            target.entry = entry;
            target.handle.swap(entry.model(), entry.data());
            if (!before.triggers().equals(entry.data().triggers())) {
                stopTriggers(target);
                startTriggers(target);
            }
            // Effects and texts may name other permissions now
            refresh();
            target.handle.flush();
            syncEntities(target, false);
        });
    }

    /** Puts a preview where the artist's timeline is, and shows it at once. Callable from any thread. */
    public void control(AnimatedInstance instance, PreviewState state) {
        execute(() -> {
            Instance target = this.instances.get(instance.name());
            if (target == null || target.handle == null) {
                return;
            }
            if (state.clip() == null) {
                release(target);
            } else if (hasClip(target, state.clip())) {
                follow(target, state);
            }
            target.handle.flush();
            syncEntities(target, true);
        });
    }

    private void follow(Instance instance, PreviewState state) {
        Control control = instance.control;
        if (control == null
                || !control.clip().equals(state.clip())
                || control.loop() != state.loop()
                || control.playback().finished()) {
            stopAll(instance);
            var options = new PlayOptions(
                    state.speed(), 0, state.loop(), state.seconds(), !state.playing(), FrameListener.NONE);
            Run run = new Run(state.clip(), null);
            instance.causes.put(run, instance.artist);
            Playback playback =
                    instance.handle.play(state.clip(), options.withFrames(frames(instance, run, options)), null);
            instance.control = new Control(state.clip(), state.loop(), playback, state.playing());
            return;
        }
        Playback playback = control.playback();
        playback.speed(state.speed());
        if (!state.playing()) {
            if (control.playing()) {
                playback.pause();
            }
            playback.seek(state.seconds());
        } else {
            if (!control.playing()) {
                playback.resume();
            }
            float length = instance.entry.model().clips().get(state.clip()).lengthTicks() / 20F;
            float off = Math.abs(playback.time() - state.seconds());
            // Just before and just after a loop's end are close together
            if (state.loop() == Loop.LOOP) {
                off = Math.min(off, Math.abs(length - off));
            }
            if (off > DRIFT) {
                playback.seek(state.seconds());
            }
        }
        instance.control = new Control(control.clip(), control.loop(), playback, state.playing());
    }

    /** Hands a preview back to its triggers. */
    private void release(Instance instance) {
        if (instance.control != null) {
            instance.control = null;
            stopAll(instance);
            instance.loopsStarted.clear();
        }
    }

    private void stopAll(Instance instance) {
        instance.entry.model().clips().keySet().forEach(clip -> {
            instance.handle.stop(clip, null);
            instance.viewers.forEach(viewer -> instance.handle.stop(clip, viewer));
        });
        instance.personal.clear();
    }

    /** Spawns a model compiled by {@link #compilePreview}, visible to one player. */
    public AnimatedInstance preview(ModelCatalog.Entry entry, Location at, Player viewer) {
        Placement placement = new Placement("preview/" + UUID.randomUUID(), entry.name(), at.clone(), "all", null);
        Instance instance = new Instance(placement, AnimationAudience.of(List.of(viewer)), entry);
        instance.artist = viewer.getUniqueId();
        execute(() -> add(instance));
        return instance;
    }

    /** Stops a shared animation of an instance. */
    public void stop(AnimatedInstance instance, String clip) {
        execute(() -> {
            Instance target = this.instances.get(instance.name());
            if (target != null && hasClip(target, clip)) {
                target.handle.stop(clip, null);
            }
        });
    }

    @Override
    public void registerSelector(String name, AudienceSelector selector) {
        this.selectors.put(name, selector);
    }

    @Override
    public void registerTrigger(String type, TriggerSourceFactory factory) {
        execute(() -> {
            this.factories.put(type, factory);
            this.instances.values().forEach(this::startSources);
        });
    }

    @Override
    public void attachCamera(AnimatedInstance instance, String camera, Player viewer) {
        execute(() -> {
            Instance target = this.instances.get(instance.name());
            if (target != null && target.handle != null) {
                target.handle.attachCamera(camera, viewer);
            }
        });
    }

    @Override
    public void detachCamera(Player viewer) {
        execute(() -> new DisplayPackets.Batch().resetCamera(viewer).send(viewer));
    }

    /** Whether a placement's visibility may be set to this selector. */
    public boolean isVisibilitySelector(String selector) {
        return selector.equals("all")
                || this.selectors.containsKey(selector)
                || (selector.startsWith(PERMISSION_PREFIX) && selector.length() > PERMISSION_PREFIX.length());
    }

    /** Plays an animation of a placement, for everyone watching it. */
    public CompletableFuture<Result> play(String name, String clip) {
        return play(name, clip, AnimationAudience.all());
    }

    /**
     * Plays an animation of a placement.
     *
     * @param audience who sees it: {@link AnimationAudience#all()} for one playback everyone watching shares, anything
     *     else for a playback of their own for those of the audience who are watching now
     */
    public CompletableFuture<Result> play(String name, String clip, AnimationAudience audience) {
        return run(() -> {
            Instance instance = this.instances.get(name);
            if (instance == null) {
                return Result.UNKNOWN_PLACEMENT;
            }
            if (!hasClip(instance, clip)) {
                return Result.UNKNOWN_CLIP;
            }
            if (audience == AnimationAudience.all()) {
                instance.playing.add(clip);
                playShared(instance, clip, PlayOptions.DEFAULT, null);
            } else {
                instance.viewers.stream()
                        .filter(viewer -> audience.includes(viewer.getUniqueId()))
                        .forEach(viewer -> playFor(instance, clip, viewer, PlayOptions.DEFAULT, viewer.getUniqueId()));
            }
            return Result.OK;
        });
    }

    /** Stops an animation of a placement, however it was started. */
    public CompletableFuture<Result> stop(String name, String clip) {
        return run(() -> {
            Instance instance = this.instances.get(name);
            if (instance == null) {
                return Result.UNKNOWN_PLACEMENT;
            }
            if (!hasClip(instance, clip)) {
                return Result.UNKNOWN_CLIP;
            }
            instance.playing.remove(clip);
            instance.handle.stop(clip, null);
            instance.personal.forEach((player, clips) -> {
                if (clips.remove(clip) && this.players.containsKey(player)) {
                    instance.handle.stop(clip, this.players.get(player).player());
                }
            });
            return Result.OK;
        });
    }

    /** One line per placement: its name and model. */
    public CompletableFuture<List<String>> list() {
        return run(() -> this.instances.values().stream()
                .filter(instance -> instance.audience == null)
                .map(instance -> instance.name() + " (" + instance.model() + ")")
                .toList());
    }

    /** The names of the placements. */
    public Set<String> placementNames() {
        return this.placementNames;
    }

    /** The names of the loaded models. */
    public Set<String> modelNames() {
        return this.catalog.names();
    }

    @EventHandler
    public void onQuit(PlayerQuitEvent event) {
        forget(event.getPlayer());
    }

    @EventHandler
    public void onWorldChange(PlayerChangedWorldEvent event) {
        forget(event.getPlayer());
    }

    @EventHandler
    public void onRespawn(PlayerPostRespawnEvent event) {
        forget(event.getPlayer());
    }

    @EventHandler
    public void onWorldLoad(WorldLoadEvent event) {
        if (this.paradisu.animationPlacements() != null) {
            this.paradisu.animationPlacements().sync();
        }
    }

    @EventHandler
    public void onInteract(PlayerInteractEntityEvent event) {
        EntityLayer.Target target = this.entities.target(event.getRightClicked());
        if (target == null || event.getHand() != EquipmentSlot.HAND) {
            return;
        }
        UUID player = event.getPlayer().getUniqueId();
        execute(() -> {
            Instance instance = this.instances.get(target.instance());
            if (instance != null && instance.viewers.contains(event.getPlayer())) {
                fire(instance, target.trigger(), player);
            }
        });
    }

    /** Removes every model and stops the threads. Main thread only. */
    @Override
    public void close() {
        if (this.snapshotTask != null) {
            this.snapshotTask.cancel();
        }
        this.loader.shutdownNow();
        execute(() -> List.copyOf(this.instances.keySet()).forEach(this::discard));
        this.animation.shutdown();
        try {
            if (!this.animation.awaitTermination(2, TimeUnit.SECONDS)) {
                this.paradisu.logger().warn("The animation thread did not stop in time");
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
        this.entities.removeAll();
    }

    /** Main thread: copies where everyone is, then hands over to the animation thread. */
    private void snapshot() {
        if (this.idle || !this.updating.compareAndSet(false, true)) {
            return;
        }
        Set<String> checked = this.permissions;
        Map<UUID, PlayerSnapshot> snapshot = new HashMap<>();
        for (Player player : Bukkit.getOnlinePlayers()) {
            Location at = player.getLocation();
            Set<String> granted = new HashSet<>();
            checked.stream().filter(player::hasPermission).forEach(granted::add);
            snapshot.put(
                    player.getUniqueId(),
                    new PlayerSnapshot(
                            player.getUniqueId(),
                            player,
                            at.getWorld().getUID(),
                            at.getX(),
                            at.getY(),
                            at.getZ(),
                            granted));
        }
        execute(() -> {
            try {
                update(snapshot);
            } finally {
                this.updating.set(false);
            }
        });
    }

    private void update(Map<UUID, PlayerSnapshot> snapshot) {
        Map<UUID, PlayerSnapshot> previous = this.players;
        this.players = snapshot;
        List<ViewTracker.Viewer> viewers = snapshot.values().stream()
                .map(p -> new ViewTracker.Viewer(p.id(), p.world(), p.x(), p.y(), p.z()))
                .toList();
        var update = this.views.update(viewers, (player, name) -> visible(this.instances.get(name), player));

        for (var sight : update.hidden()) {
            Instance instance = this.instances.get(sight.key());
            PlayerSnapshot player = snapshot.getOrDefault(sight.viewer(), previous.get(sight.viewer()));
            if (player != null) {
                hide(instance, player.player());
            }
        }
        Map<String, Set<Player>> seen = new HashMap<>();
        for (var sight : update.visible()) {
            Player player = snapshot.get(sight.viewer()).player();
            seen.computeIfAbsent(sight.key(), key -> new HashSet<>()).add(player);
            Instance instance = this.instances.get(sight.key());
            if (instance.handle != null) {
                instance.handle.show(player);
            }
        }
        for (Instance instance : this.instances.values()) {
            instance.viewers = Set.copyOf(seen.getOrDefault(instance.name(), Set.of()));
            startLoops(instance);
            syncEntities(instance, false);
        }
        for (var entry : this.proximity.update(viewers)) {
            Instance instance = this.instances.get(entry.key().instance());
            if (visible(instance, entry.viewer())) {
                fire(instance, entry.key().trigger(), entry.viewer());
            }
        }
    }

    private boolean visible(Instance instance, UUID player) {
        if (instance.audience != null) {
            return instance.audience.includes(player);
        }
        return selected(instance.placement.visibleTo(), player, null);
    }

    private boolean selected(String selector, UUID player, @Nullable UUID triggering) {
        PlayerSnapshot snapshot = this.players.get(player);
        if (snapshot == null) {
            return false;
        }
        if (selector.equals("all")) {
            return true;
        }
        if (selector.equals("trigger")) {
            return player.equals(triggering);
        }
        if (selector.startsWith(PERMISSION_PREFIX)) {
            return snapshot.permissions().contains(selector.substring(PERMISSION_PREFIX.length()));
        }
        AudienceSelector custom = this.selectors.get(selector);
        return custom != null && custom.includes(snapshot, triggering);
    }

    /** Looping triggers start with the first viewer, or for each viewer if only some may see them. */
    private void startLoops(Instance instance) {
        if (instance.handle == null || instance.viewers.isEmpty() || instance.control != null) {
            return;
        }
        for (TriggerSpec trigger : instance.triggers) {
            if (!trigger.type().equals(TriggerSpec.LOOP) || !hasClip(instance, trigger.clip())) {
                continue;
            }
            if (trigger.audience().equals("all")) {
                if (instance.loopsStarted.add(trigger.clip())) {
                    playShared(instance, trigger.clip(), LOOPED, null);
                }
                continue;
            }
            for (Player viewer : instance.viewers) {
                Set<String> clips = instance.personal.getOrDefault(viewer.getUniqueId(), Set.of());
                if (!clips.contains(trigger.clip())
                        && selected(trigger.audience(), viewer.getUniqueId(), viewer.getUniqueId())) {
                    playFor(instance, trigger.clip(), viewer, LOOPED, viewer.getUniqueId());
                }
            }
        }
    }

    private void fire(Instance instance, int index, @Nullable UUID player) {
        if (this.instances.get(instance.name()) != instance || index >= instance.triggers.size()) {
            return;
        }
        TriggerSpec trigger = instance.triggers.get(index);
        // Nobody would see it, or the artist's timeline is in charge
        if (instance.viewers.isEmpty() || instance.control != null || !hasClip(instance, trigger.clip())) {
            return;
        }
        AnimationData.Clip clip = instance.entry.data().clips().get(trigger.clip());
        long length = clip == null ? 0 : clip.looping() ? Long.MAX_VALUE : clip.lengthTicks() * TICK_NANOS;
        boolean perPlayer = trigger.audience().equals("trigger");
        OptionalLong delay = this.gate.fire(
                new GateKey(new TriggerKey(instance.name(), index), perPlayer ? player : null),
                System.nanoTime(),
                trigger,
                length);
        if (delay.isEmpty()) {
            return;
        }
        Runnable play = () -> {
            if (this.instances.get(instance.name()) != instance || !hasClip(instance, trigger.clip())) {
                return;
            }
            if (trigger.audience().equals("all")) {
                playShared(instance, trigger.clip(), PlayOptions.DEFAULT, player);
                return;
            }
            instance.viewers.stream()
                    .filter(viewer -> selected(trigger.audience(), viewer.getUniqueId(), player))
                    .forEach(viewer -> playFor(instance, trigger.clip(), viewer, PlayOptions.DEFAULT, player));
        };
        if (delay.getAsLong() == 0) {
            play.run();
        } else {
            this.animation.schedule(guard(play), delay.getAsLong(), TimeUnit.NANOSECONDS);
        }
    }

    private static boolean hasClip(Instance instance, String clip) {
        return instance.handle != null && instance.entry.model().clips().containsKey(clip);
    }

    private void playShared(Instance instance, String clip, PlayOptions options, @Nullable UUID cause) {
        Run run = new Run(clip, null);
        instance.causes.put(run, cause);
        // Removed first, so that it starts from the beginning even while it runs
        instance.handle.stop(clip, null);
        instance.handle.play(clip, options.withFrames(frames(instance, run, options)), null);
    }

    private void playFor(Instance instance, String clip, Player player, PlayOptions options, @Nullable UUID cause) {
        Run run = new Run(clip, player.getUniqueId());
        instance.causes.put(run, cause);
        instance.personal
                .computeIfAbsent(player.getUniqueId(), id -> new HashSet<>())
                .add(clip);
        instance.handle.stop(clip, player);
        instance.handle.play(clip, options.withFrames(frames(instance, run, options)), player);
    }

    /** Plays the sounds, pre-baked particles, and camera cuts of an animation as it runs. */
    private FrameListener frames(Instance instance, Run run, PlayOptions options) {
        DisplayInstance handle = instance.handle;
        return (from, to) -> {
            options.frames().advanced(from, to);
            if (instance.entry == null) {
                return;
            }
            AnimationData.Clip clip = instance.entry.data().clips().get(run.clip());
            if (clip == null) {
                return;
            }
            boolean looping = options.loop() == Loop.LOOP || (options.loop() == Loop.AS_AUTHORED && clip.looping());
            BakedParticleTimeline bakedParticles = instance.entry.model().particles(run.clip());
            Quaternionf orientation = handle.orientation();
            for (int tick = from + 1; tick <= to; tick++) {
                if (!clip.effects().isEmpty()) {
                    for (EffectSpec effect : clip.effects().at(tick, looping)) {
                        if (!"sound".equals(effect.type())) {
                            continue;
                        }
                        var recipients = recipientsFor(instance, handle, run, effect.audience());
                        Vector3f at = position(handle, instance.location, effect.locator());
                        SoundStop stop = EffectPlayer.playSound(effect, recipients, at.x, at.y, at.z);
                        if (stop != null) {
                            instance.activeSounds
                                    .computeIfAbsent(run, r -> new HashSet<>())
                                    .add(stop);
                        }
                    }
                }
                if (!bakedParticles.isEmpty()) {
                    for (BakedParticleTimeline.Spawn spawn : bakedParticles.at(tick, looping)) {
                        var recipients = recipientsFor(instance, handle, run, spawn.audience());
                        Vector3f at = position(handle, instance.location, spawn.locator());
                        Quaternionf rot = handle.locatorOrientation(spawn.locator());
                        EffectPlayer.playParticle(spawn, recipients, at.x, at.y, at.z, rot);
                    }
                }
                if (!clip.cameraCuts().isEmpty()) {
                    int inRun = looping && clip.lengthTicks() > 0 ? tick % clip.lengthTicks() : tick;
                    for (AnimationData.CameraCut cut : clip.cameraCuts()) {
                        if (cut.tick() != inRun) {
                            continue;
                        }
                        var recipients = recipientsFor(instance, handle, run, cut.audience());
                        for (Player viewer : recipients) {
                            if (cut.camera().isEmpty()) {
                                handle.detachCamera(viewer);
                            } else {
                                handle.attachCamera(cut.camera(), viewer);
                            }
                        }
                    }
                }
            }
        };
    }

    private List<Player> recipientsFor(Instance instance, DisplayInstance handle, Run run, @Nullable String audience) {
        return instance.viewers.stream()
                .filter(viewer -> run.only() == null
                        ? !handle.hasOwn(viewer)
                        : viewer.getUniqueId().equals(run.only()))
                .filter(viewer -> allowed(instance, audience, viewer, run))
                .toList();
    }

    private static Vector3f position(DisplayInstance handle, Location origin, @Nullable String locator) {
        Vector3f at = origin.toVector().toVector3f();
        Vector3f offset = locator == null || handle == null ? null : handle.locator(locator);
        return offset == null ? at : at.add(offset);
    }

    /** Whether a viewer is among those an effect or text of a playback is for. */
    private boolean allowed(Instance instance, @Nullable String audience, Player viewer, Run run) {
        return audience == null || selected(audience, viewer.getUniqueId(), instance.causes.get(run));
    }

    private static boolean hasTimedTexts(Instance instance) {
        return instance.entry != null
                && instance.entry.data().clips().values().stream()
                        .anyMatch(clip -> !clip.texts().isEmpty());
    }

    /**
     * Brings the clickable boxes and texts of an instance up to date.
     *
     * @param onlyIfChanged leave the main thread alone if they should be as it was last told. Otherwise it is told
     *     again, which also restores entities that an unload removed.
     */
    private void syncEntities(Instance instance, boolean onlyIfChanged) {
        List<EntityLayer.Box> boxes = new ArrayList<>();
        for (int i = 0; i < instance.triggers.size(); i++) {
            TriggerSpec trigger = instance.triggers.get(i);
            if (trigger.type().equals(TriggerSpec.INTERACT)) {
                boxes.add(new EntityLayer.Box(i, instance.location(), trigger.width(), trigger.height()));
            }
        }
        List<EntityLayer.Label> labels = new ArrayList<>();
        if (instance.entry != null) {
            for (AnimationData.Text text : instance.entry.data().texts()) {
                labels.add(label(instance, text, instance.viewers));
            }
            // In a fixed order, so that each keeps its entity
            new TreeMap<>(instance.entry.data().clips()).forEach((name, clip) -> {
                for (AnimationData.TimedText timed : clip.texts()) {
                    Set<Player> seeing = new HashSet<>();
                    for (Player viewer : instance.viewers) {
                        Run run = new Run(name, instance.handle.hasOwn(viewer) ? viewer.getUniqueId() : null);
                        if (timed.shownAt(instance.handle.position(name, viewer))
                                && allowed(instance, timed.audience(), viewer, run)) {
                            seeing.add(viewer);
                        }
                    }
                    labels.add(label(instance, timed.text(), seeing));
                }
            });
        }
        boolean nothing = (boxes.isEmpty() && labels.isEmpty()) || instance.viewers.isEmpty();
        if (nothing && !instance.entitiesShown) {
            return;
        }
        var state = new EntityLayer.State(instance.name(), boxes, labels, instance.viewers);
        if (onlyIfChanged && state.equals(instance.entities)) {
            return;
        }
        instance.entitiesShown = !nothing;
        instance.entities = state;
        onMainThread(() -> this.entities.apply(state));
    }

    private static EntityLayer.Label label(Instance instance, AnimationData.Text text, Set<Player> viewers) {
        Vector3f at = position(instance.handle, instance.location, text.locator());
        Location location = instance.location();
        location.set(at.x + text.x(), at.y + text.y(), at.z + text.z());
        location.setYaw(0);
        location.setPitch(0);
        return new EntityLayer.Label(location, MiniMessage.miniMessage().deserialize(text.text()), viewers);
    }

    /** The client dropped its entities: stop counting them as shown, so the next snapshot sends them again. */
    private void forget(Player player) {
        UUID id = player.getUniqueId();
        execute(() -> {
            this.views.forget(id).forEach(name -> hide(this.instances.get(name), player));
        });
    }

    private void hide(Instance instance, Player player) {
        if (instance == null || instance.handle == null) {
            return;
        }
        Set<String> clips = instance.personal.remove(player.getUniqueId());
        if (clips != null) {
            clips.forEach(clip -> instance.handle.stop(clip, player));
        }
        instance.handle.hide(player);
    }

    private ModelCatalog.Diff publish(Map<String, ModelCatalog.Entry> models, double viewDistance) {
        this.viewDistance = viewDistance;
        this.views.viewDistance(viewDistance);
        ModelCatalog.Diff diff = this.catalog.publish(models);
        for (Instance instance : this.instances.values()) {
            if (instance.fixed == null && this.catalog.get(instance.model()) != instance.entry) {
                // Whoever saw the old model gets the new one with the next snapshot
                despawn(instance);
                spawnModel(instance);
            }
        }
        refresh();
        return diff;
    }

    private void add(Instance instance) {
        this.instances.put(instance.name(), instance);
        Location at = instance.location;
        this.views.put(instance.name(), at.getWorld().getUID(), at.getX(), at.getY(), at.getZ());
        spawnModel(instance);
        refresh();
    }

    private void discard(String name) {
        Instance instance = this.instances.remove(name);
        if (instance == null) {
            return;
        }
        despawn(instance);
        this.views.remove(name);
        refresh();
    }

    private void spawnModel(Instance instance) {
        instance.entry = instance.fixed != null ? instance.fixed : this.catalog.get(instance.model());
        if (instance.entry == null) {
            return;
        }
        instance.handle = new DisplayInstance(
                instance.entry.name(),
                instance.entry.namespace(),
                instance.entry.model(),
                instance.entry.data(),
                instance.location,
                this.viewDistance);
        instance.handle.move(instance.location, instance.rotation);
        startTriggers(instance);
        instance.playing.stream()
                .filter(clip -> hasClip(instance, clip))
                .forEach(clip -> playShared(instance, clip, PlayOptions.DEFAULT, null));
    }

    private void startTriggers(Instance instance) {
        List<TriggerSpec> own = instance.placement.triggers();
        instance.triggers = own != null ? own : instance.entry.data().triggers();
        for (int i = 0; i < instance.triggers.size(); i++) {
            if (instance.triggers.get(i).type().equals(TriggerSpec.PROXIMITY)) {
                placeProximity(instance, i);
            }
        }
        startSources(instance);
    }

    private void placeProximity(Instance instance, int index) {
        Location at = instance.location;
        this.proximity.put(
                new TriggerKey(instance.name(), index),
                at.getWorld().getUID(),
                at.getX(),
                at.getY(),
                at.getZ(),
                instance.triggers.get(index).radius());
    }

    private void startSources(Instance instance) {
        instance.sources.forEach(TriggerSource::stop);
        instance.sources.clear();
        for (int i = 0; i < instance.triggers.size(); i++) {
            TriggerSpec trigger = instance.triggers.get(i);
            TriggerSourceFactory factory = this.factories.get(trigger.type());
            if (factory == null) {
                continue;
            }
            int index = i;
            TriggerSource source = factory.create(instance, trigger);
            source.start(event -> execute(() -> fire(instance, index, event.player())));
            instance.sources.add(source);
        }
    }

    private void stopTriggers(Instance instance) {
        instance.sources.forEach(TriggerSource::stop);
        instance.sources.clear();
        for (int i = 0; i < instance.triggers.size(); i++) {
            this.proximity.remove(new TriggerKey(instance.name(), i));
        }
        this.gate.forget(key -> key.trigger().instance().equals(instance.name()));
        instance.loopsStarted.clear();
        instance.triggers = List.of();
    }

    private void despawn(Instance instance) {
        stopTriggers(instance);
        instance.activeSounds
                .values()
                .forEach(stops -> stops.forEach(stop -> instance.viewers.forEach(v -> v.stopSound(stop))));
        instance.activeSounds.clear();
        instance.control = null;
        instance.personal.clear();
        instance.causes.clear();
        instance.entities = null;
        instance.entitiesShown = false;
        instance.entry = null;
        if (instance.handle != null) {
            instance.handle.close();
            instance.handle = null;
        }
        onMainThread(() -> this.entities.remove(instance.name()));
    }

    /** Recomputes what the main thread needs to know about the instances. */
    private void refresh() {
        Set<String> names = new HashSet<>();
        Set<String> nodes = new HashSet<>();
        for (Instance instance : this.instances.values()) {
            List<String> selectorsUsed = new ArrayList<>();
            selectorsUsed.add(instance.placement.visibleTo());
            instance.triggers.forEach(trigger -> selectorsUsed.add(trigger.audience()));
            if (instance.entry != null) {
                instance.entry.data().clips().values().forEach(clip -> {
                    clip.texts().forEach(text -> selectorsUsed.add(text.audience()));
                    clip.effects().all().forEach(effect -> selectorsUsed.add(effect.audience()));
                });
            }
            selectorsUsed.stream()
                    .filter(s -> s != null && s.startsWith(PERMISSION_PREFIX))
                    .forEach(s -> nodes.add(s.substring(PERMISSION_PREFIX.length())));
            if (instance.audience == null) {
                names.add(instance.name());
            }
        }
        this.placementNames = Set.copyOf(names);
        this.permissions = Set.copyOf(nodes);
        this.idle = this.instances.isEmpty();
    }

    private void onMainThread(Runnable task) {
        // While disabling, close() cleans up directly instead
        if (this.paradisu.isEnabled()) {
            Bukkit.getScheduler().runTask(this.paradisu, task);
        }
    }

    private Runnable guard(Runnable task) {
        return () -> {
            try {
                task.run();
            } catch (RuntimeException e) {
                this.paradisu.logger().error("Animation task failed", e);
            }
        };
    }

    private void execute(Runnable task) {
        try {
            this.animation.execute(guard(task));
        } catch (RejectedExecutionException e) {
            // Disabled: everything has been removed already
        }
    }

    private <T> CompletableFuture<T> run(Supplier<T> action) {
        return CompletableFuture.supplyAsync(action, this.animation);
    }

    private static ScheduledExecutorService executor(String name) {
        return Executors.newSingleThreadScheduledExecutor(
                Thread.ofPlatform().name(name).daemon().factory());
    }
}
