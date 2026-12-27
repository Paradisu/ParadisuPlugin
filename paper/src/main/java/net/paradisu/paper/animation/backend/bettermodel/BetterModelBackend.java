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

package net.paradisu.paper.animation.backend.bettermodel;

import kr.toxicity.model.api.animation.AnimationIterator;
import kr.toxicity.model.api.animation.AnimationModifier;
import kr.toxicity.model.api.bone.RenderedBone;
import kr.toxicity.model.api.bukkit.platform.BukkitAdapter;
import kr.toxicity.model.api.data.renderer.ModelRenderer;
import kr.toxicity.model.api.tracker.DummyTracker;
import kr.toxicity.model.api.tracker.TrackerModifier;
import kr.toxicity.model.api.util.function.BonePredicate;
import net.paradisu.paper.animation.api.CompiledModel;
import net.paradisu.paper.animation.api.FrameListener;
import net.paradisu.paper.animation.api.ModelBackend;
import net.paradisu.paper.animation.api.ModelCompileException;
import net.paradisu.paper.animation.api.ModelHandle;
import net.paradisu.paper.animation.api.ModelSource;
import net.paradisu.paper.animation.api.PlayOptions;
import org.bukkit.Location;
import org.bukkit.entity.Player;
import org.jetbrains.annotations.Nullable;
import org.joml.Quaternionf;
import org.joml.Vector3f;

import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/** Renders models with the BetterModel plugin, without using its own model folder or reload. */
public final class BetterModelBackend implements ModelBackend {
    private record Model(String name, Set<String> clips, ModelRenderer renderer) implements CompiledModel {}

    @Override
    public CompiledModel compile(ModelSource source, String itemNamespace) throws ModelCompileException {
        try {
            ModelRenderer renderer = BetterModelRendererFactory.create(source, itemNamespace);
            return new Model(source.name(), Set.copyOf(renderer.animations().keySet()), renderer);
        } catch (RuntimeException | LinkageError e) {
            throw new ModelCompileException("Could not compile model " + source.name(), e);
        }
    }

    @Override
    public ModelHandle create(CompiledModel model, Location origin) {
        TrackerModifier modifier = TrackerModifier.builder()
                .sightTrace(false)
                .damageAnimation(false)
                .damageTint(false)
                .build();
        return new Handle(((Model) model).renderer().create(BukkitAdapter.adapt(origin), modifier));
    }

    private static final class Handle implements ModelHandle {
        /** A playback, of everyone (null) or of one player. */
        private record Playback(String clip, @Nullable UUID player) {}

        private static final class Cursor {
            private final FrameListener listener;
            private int tick;

            private Cursor(FrameListener listener) {
                this.listener = listener;
            }
        }

        private final DummyTracker tracker;
        private final Map<Playback, Cursor> cursors = new ConcurrentHashMap<>();
        private final Quaternionf rotation = new Quaternionf();
        private boolean rotating;

        private Handle(DummyTracker tracker) {
            this.tracker = tracker;
            tracker.tick(bundlers -> this.cursors.values().forEach(cursor -> cursor.listener.frame(cursor.tick++)));
        }

        @Override
        public void show(Player viewer) {
            // Spawning silently does nothing until BetterModel knows the player, so callers repeat it
            if (!this.tracker.isSpawned(viewer.getUniqueId())) {
                this.tracker.spawn(BukkitAdapter.adapt(viewer));
            }
        }

        @Override
        public void hide(Player viewer) {
            this.tracker.remove(BukkitAdapter.adapt(viewer));
        }

        @Override
        public void move(Location location, Quaternionf rotation) {
            synchronized (this.rotation) {
                this.rotation.set(rotation);
            }
            if (!this.rotating && (rotation.x != 0 || rotation.y != 0 || rotation.z != 0)) {
                this.rotating = true;
                // Every bone: on the root bones alone a roll has no visible effect
                this.tracker.getPipeline().addGlobalRotModifier(BonePredicate.TRUE, current -> {
                    synchronized (this.rotation) {
                        return current.set(this.rotation);
                    }
                });
            }
            this.tracker.location(BukkitAdapter.adapt(location));
        }

        @Override
        public void play(String clip, PlayOptions options, @Nullable Player onlyFor, FrameListener frames) {
            AnimationModifier.Builder modifier =
                    AnimationModifier.builder().speed(options.speed()).priority(options.priority());
            if (options.loop()) {
                modifier.type(AnimationIterator.Type.LOOP);
            }
            if (onlyFor != null) {
                modifier.player(BukkitAdapter.adapt(onlyFor));
            }
            Playback playback = new Playback(clip, onlyFor == null ? null : onlyFor.getUniqueId());
            AnimationModifier built = modifier.build();
            // As a tracker task, so the animation and its cursor start in the same tick
            this.tracker.task(() -> {
                if (this.tracker.animate(clip, built)) {
                    this.cursors.put(playback, new Cursor(frames));
                }
            });
        }

        @Override
        public void stop(String clip, @Nullable Player onlyFor) {
            Playback playback = new Playback(clip, onlyFor == null ? null : onlyFor.getUniqueId());
            this.tracker.task(() -> {
                this.cursors.remove(playback);
                this.tracker.stopAnimation(bone -> true, clip, onlyFor == null ? null : BukkitAdapter.adapt(onlyFor));
            });
        }

        @Override
        public @Nullable Vector3f locator(String name) {
            RenderedBone bone = this.tracker.bone(name);
            return bone == null ? null : bone.worldPosition();
        }

        @Override
        public void close() {
            this.cursors.clear();
            this.tracker.close();
        }
    }
}
