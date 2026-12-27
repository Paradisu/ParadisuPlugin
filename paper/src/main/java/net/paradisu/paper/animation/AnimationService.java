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
import net.paradisu.core.animation.BundleLoader;
import net.paradisu.core.animation.ViewTracker;
import net.paradisu.paper.ParadisuPaper;
import net.paradisu.paper.animation.api.FrameListener;
import net.paradisu.paper.animation.api.ModelBackend;
import net.paradisu.paper.animation.api.ModelHandle;
import net.paradisu.paper.animation.api.PlayOptions;
import org.bukkit.Bukkit;
import org.bukkit.Location;
import org.bukkit.entity.Player;
import org.bukkit.event.EventHandler;
import org.bukkit.event.Listener;
import org.bukkit.event.player.PlayerChangedWorldEvent;
import org.bukkit.event.player.PlayerQuitEvent;
import org.bukkit.scheduler.BukkitTask;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.Supplier;

/**
 * Owns the models placed in the world. All of that state belongs to the {@code Paradisu-Animation} thread: the main
 * thread only takes a snapshot of where the players are.
 */
public final class AnimationService implements Listener, AutoCloseable {
    private static final long SNAPSHOT_TICKS = 4;

    /** Outcome of a request about a placement. */
    public enum Result {
        OK,
        UNKNOWN_MODEL,
        UNKNOWN_PLACEMENT,
        NAME_TAKEN,
        UNKNOWN_CLIP
    }

    private static final class Placement {
        private final String model;
        private final Location location;
        private final Set<String> playing = new HashSet<>();
        /** Null while the catalog does not have the model. */
        private ModelCatalog.Entry entry;

        private ModelHandle handle;

        private Placement(String model, Location location) {
            this.model = model;
            this.location = location;
        }
    }

    private record Snapshot(ViewTracker.Viewer viewer, Player player) {}

    private final ParadisuPaper paradisu;
    private final ModelBackend backend;
    private final ModelCatalog catalog = new ModelCatalog();
    private final ExecutorService animation = executor("Paradisu-Animation");
    private final ExecutorService loader = executor("Paradisu-Animation-Loader");
    private final AtomicBoolean updating = new AtomicBoolean();

    // Animation thread only
    private final Map<String, Placement> placements = new LinkedHashMap<>();
    private final ViewTracker<String> views = new ViewTracker<>(0);
    private final Map<UUID, Player> players = new HashMap<>();

    /** A copy of the placement names, for suggestions and to skip snapshots while nothing is placed. */
    private volatile Set<String> placementNames = Set.of();

    private BukkitTask snapshotTask;

    public AnimationService(ParadisuPaper paradisu, ModelBackend backend) {
        this.paradisu = paradisu;
        this.backend = backend;
    }

    /** Loads the models and starts following the players. */
    public void start() {
        reload();
        Bukkit.getPluginManager().registerEvents(this, this.paradisu);
        this.snapshotTask = Bukkit.getScheduler().runTaskTimer(this.paradisu, this::snapshot, 1, SNAPSHOT_TICKS);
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
                        var models = this.catalog.compile(bundle, this.backend, e -> this.paradisu
                                .logger()
                                .error(e.getMessage(), e));
                        // Waiting keeps a second reload from comparing against a catalog that is about to change
                        return CompletableFuture.supplyAsync(
                                        () -> publish(models, config.viewDistance()), this.animation)
                                .join();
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

    /** Places a model, visible to players nearby. */
    public CompletableFuture<Result> place(String name, String model, Location location) {
        Location at = location.clone();
        return run(() -> {
            if (this.placements.containsKey(name)) {
                return Result.NAME_TAKEN;
            }
            if (this.catalog.get(model) == null) {
                return Result.UNKNOWN_MODEL;
            }
            Placement placement = new Placement(model, at);
            this.placements.put(name, placement);
            spawn(placement);
            this.views.put(name, at.getWorld().getUID(), at.getX(), at.getY(), at.getZ());
            this.placementNames = Set.copyOf(this.placements.keySet());
            return Result.OK;
        });
    }

    /** Removes a placement. */
    public CompletableFuture<Result> remove(String name) {
        return run(() -> {
            Placement placement = this.placements.remove(name);
            if (placement == null) {
                return Result.UNKNOWN_PLACEMENT;
            }
            despawn(placement);
            this.views.remove(name);
            this.placementNames = Set.copyOf(this.placements.keySet());
            return Result.OK;
        });
    }

    /** Plays an animation of a placement, for everyone watching it. */
    public CompletableFuture<Result> play(String name, String clip) {
        return run(() -> {
            Placement placement = this.placements.get(name);
            if (placement == null) {
                return Result.UNKNOWN_PLACEMENT;
            }
            if (placement.handle == null || !placement.entry.model().clips().contains(clip)) {
                return Result.UNKNOWN_CLIP;
            }
            placement.playing.add(clip);
            placement.handle.play(clip, PlayOptions.DEFAULT, null, FrameListener.NONE);
            return Result.OK;
        });
    }

    /** Stops an animation of a placement. */
    public CompletableFuture<Result> stop(String name, String clip) {
        return run(() -> {
            Placement placement = this.placements.get(name);
            if (placement == null) {
                return Result.UNKNOWN_PLACEMENT;
            }
            if (!placement.playing.remove(clip)) {
                return Result.UNKNOWN_CLIP;
            }
            if (placement.handle != null) {
                placement.handle.stop(clip, null);
            }
            return Result.OK;
        });
    }

    /** One line per placement: its name and model. */
    public CompletableFuture<List<String>> list() {
        return run(() -> this.placements.entrySet().stream()
                .map(e -> e.getKey() + " (" + e.getValue().model + ")")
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

    /** Removes every model and stops the threads. */
    @Override
    public void close() {
        if (this.snapshotTask != null) {
            this.snapshotTask.cancel();
        }
        this.loader.shutdownNow();
        this.animation.execute(() -> {
            this.placements.values().forEach(this::despawn);
            this.placements.clear();
        });
        this.animation.shutdown();
        try {
            if (!this.animation.awaitTermination(2, TimeUnit.SECONDS)) {
                this.paradisu.logger().warn("The animation thread did not stop in time");
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    /** Main thread: copies where everyone is, then hands over to the animation thread. */
    private void snapshot() {
        if (this.placementNames.isEmpty() || !this.updating.compareAndSet(false, true)) {
            return;
        }
        List<Snapshot> snapshot = new ArrayList<>();
        for (Player player : Bukkit.getOnlinePlayers()) {
            Location at = player.getLocation();
            snapshot.add(new Snapshot(
                    new ViewTracker.Viewer(
                            player.getUniqueId(), at.getWorld().getUID(), at.getX(), at.getY(), at.getZ()),
                    player));
        }
        this.animation.execute(() -> {
            try {
                updateViewers(snapshot);
            } catch (RuntimeException e) {
                this.paradisu.logger().error("Could not update who sees the models", e);
            } finally {
                this.updating.set(false);
            }
        });
    }

    private void updateViewers(List<Snapshot> snapshot) {
        snapshot.forEach(s -> this.players.put(s.viewer().id(), s.player()));
        var update = this.views.update(snapshot.stream().map(Snapshot::viewer).toList());
        update.hidden().forEach(sight -> hide(sight.key(), this.players.get(sight.viewer())));
        update.visible().forEach(sight -> {
            ModelHandle handle = this.placements.get(sight.key()).handle;
            if (handle != null) {
                handle.show(this.players.get(sight.viewer()));
            }
        });
    }

    /** The client dropped its entities: stop counting them as shown, so the next snapshot sends them again. */
    private void forget(Player player) {
        UUID id = player.getUniqueId();
        this.animation.execute(() -> {
            this.views.forget(id).forEach(key -> hide(key, player));
            this.players.remove(id);
        });
    }

    private void hide(String name, Player player) {
        Placement placement = this.placements.get(name);
        if (placement != null && placement.handle != null && player != null) {
            placement.handle.hide(player);
        }
    }

    private ModelCatalog.Diff publish(Map<String, ModelCatalog.Entry> models, double viewDistance) {
        this.views.viewDistance(viewDistance);
        ModelCatalog.Diff diff = this.catalog.publish(models);
        for (Placement placement : this.placements.values()) {
            if (this.catalog.get(placement.model) != placement.entry) {
                // Whoever saw the old instance gets the new one with the next snapshot
                despawn(placement);
                spawn(placement);
            }
        }
        return diff;
    }

    private void spawn(Placement placement) {
        placement.entry = this.catalog.get(placement.model);
        if (placement.entry == null) {
            return;
        }
        placement.handle = this.backend.create(placement.entry.model(), placement.location);
        placement.playing.stream()
                .filter(placement.entry.model().clips()::contains)
                .forEach(clip -> placement.handle.play(clip, PlayOptions.DEFAULT, null, FrameListener.NONE));
    }

    private void despawn(Placement placement) {
        if (placement.handle != null) {
            placement.handle.close();
            placement.handle = null;
        }
    }

    private <T> CompletableFuture<T> run(Supplier<T> action) {
        return CompletableFuture.supplyAsync(action, this.animation);
    }

    private static ExecutorService executor(String name) {
        return Executors.newSingleThreadExecutor(
                Thread.ofPlatform().name(name).daemon().factory());
    }
}
