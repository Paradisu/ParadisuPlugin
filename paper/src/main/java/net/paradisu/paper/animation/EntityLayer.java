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

import net.kyori.adventure.text.Component;
import net.paradisu.paper.ParadisuPaper;
import org.bukkit.Location;
import org.bukkit.entity.Display;
import org.bukkit.entity.Entity;
import org.bukkit.entity.Interaction;
import org.bukkit.entity.Player;
import org.bukkit.entity.TextDisplay;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Supplier;

/**
 * The real entities that go with models: clickable boxes and text. They are never saved, and only shown to the players
 * who see the model. Main thread only.
 */
final class EntityLayer {
    /** A clickable box for a trigger. */
    record Box(int trigger, Location at, float width, float height) {}

    /** A line of text, and who of the viewers sees it now. */
    record Label(Location at, Component text, Set<Player> viewers) {}

    /** What the entities of an instance should be like. */
    record State(String instance, List<Box> boxes, List<Label> labels, Set<Player> viewers) {}

    /** The trigger a box belongs to. */
    record Target(String instance, int trigger) {}

    private static final class Spawned {
        private final List<Entity> entities = new ArrayList<>();
        /** Who each entity is shown to. */
        private final List<Set<Player>> viewers = new ArrayList<>();
    }

    private final ParadisuPaper paradisu;
    private final Map<String, Spawned> instances = new HashMap<>();
    private final Map<UUID, Target> targets = new HashMap<>();

    EntityLayer(ParadisuPaper paradisu) {
        this.paradisu = paradisu;
    }

    Target target(Entity entity) {
        return this.targets.get(entity.getUniqueId());
    }

    /** Creates, moves and shows entities as needed. Safe to repeat, which also restores ones an unload removed. */
    void apply(State state) {
        if (state.viewers().isEmpty()) {
            remove(state.instance());
            return;
        }
        Spawned spawned = this.instances.computeIfAbsent(state.instance(), name -> new Spawned());
        int size = state.boxes().size() + state.labels().size();
        if (spawned.entities.size() != size || !spawned.entities.stream().allMatch(Entity::isValid)) {
            clear(spawned);
            if (!spawn(state, spawned)) {
                return;
            }
        }
        for (int i = 0; i < spawned.entities.size(); i++) {
            Entity entity = spawned.entities.get(i);
            Set<Player> wanted = state.viewers();
            Location at = i < state.boxes().size()
                    ? state.boxes().get(i).at()
                    : state.labels().get(i - state.boxes().size()).at();
            // A model can be carried around
            if (!entity.getLocation().equals(at)) {
                entity.teleport(at);
            }
            if (i >= state.boxes().size()) {
                Label label = state.labels().get(i - state.boxes().size());
                wanted = label.viewers();
                // A preview's texts are edited while they show
                TextDisplay text = (TextDisplay) entity;
                if (!label.text().equals(text.text())) {
                    text.text(label.text());
                }
            }
            for (Player viewer : spawned.viewers.get(i)) {
                if (!wanted.contains(viewer) && viewer.isOnline()) {
                    viewer.hideEntity(this.paradisu, entity);
                }
            }
            for (Player viewer : wanted) {
                if (viewer.isOnline()) {
                    viewer.showEntity(this.paradisu, entity);
                }
            }
            spawned.viewers.set(i, wanted);
        }
    }

    void remove(String instance) {
        Spawned spawned = this.instances.remove(instance);
        if (spawned != null) {
            clear(spawned);
        }
    }

    void removeAll() {
        this.instances.values().forEach(this::clear);
        this.instances.clear();
    }

    private boolean spawn(State state, Spawned spawned) {
        for (Box box : state.boxes()) {
            Entity entity = spawn(box.at(), () -> box.at().getWorld().spawn(box.at(), Interaction.class, e -> {
                e.setInteractionWidth(box.width());
                e.setInteractionHeight(box.height());
                prepare(e);
            }));
            if (entity == null) {
                return false;
            }
            spawned.entities.add(entity);
            spawned.viewers.add(Set.of());
            this.targets.put(entity.getUniqueId(), new Target(state.instance(), box.trigger()));
        }
        for (Label label : state.labels()) {
            Entity entity = spawn(label.at(), () -> label.at().getWorld().spawn(label.at(), TextDisplay.class, e -> {
                e.text(label.text());
                e.setBillboard(Display.Billboard.CENTER);
                e.setTeleportDuration(4);
                prepare(e);
            }));
            if (entity == null) {
                return false;
            }
            spawned.entities.add(entity);
            spawned.viewers.add(Set.of());
        }
        return true;
    }

    private static Entity spawn(Location at, Supplier<Entity> spawner) {
        // Spawning must not load chunks: a later call succeeds once a player has loaded it
        return at.isChunkLoaded() ? spawner.get() : null;
    }

    private static void prepare(Entity entity) {
        entity.setPersistent(false);
        entity.setVisibleByDefault(false);
    }

    private void clear(Spawned spawned) {
        spawned.entities.forEach(entity -> {
            this.targets.remove(entity.getUniqueId());
            entity.remove();
        });
        spawned.entities.clear();
        spawned.viewers.clear();
    }
}
