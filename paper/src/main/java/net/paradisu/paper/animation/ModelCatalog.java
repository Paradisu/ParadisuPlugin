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

import net.paradisu.core.animation.AnimationBundle;
import net.paradisu.core.animation.AnimationData;
import net.paradisu.paper.animation.api.CompiledModel;
import net.paradisu.paper.animation.api.ModelBackend;
import net.paradisu.paper.animation.api.ModelCompileException;
import net.paradisu.paper.animation.api.ModelSource;

import java.io.IOException;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.function.Consumer;

/** The compiled models. Readable from any thread. */
public final class ModelCatalog {
    /** The resource pack namespace the exporter writes live models to. */
    public static final String NAMESPACE = "paradisu_models";

    /** A compiled model and the hashes of what it was compiled from. */
    public record Entry(String packHash, String dataHash, CompiledModel model, AnimationData data) {}

    /** The names of the models that differ between two catalogs. */
    public record Diff(Set<String> added, Set<String> changed, Set<String> removed) {}

    private volatile Map<String, Entry> models = Map.of();

    /** The entry of a model, or null. */
    public Entry get(String name) {
        return this.models.get(name);
    }

    /** The names of all models. */
    public Set<String> names() {
        return this.models.keySet();
    }

    /**
     * Compiles the models of a bundle which differ from the current ones. A model that does not compile keeps its
     * current version, if it has one.
     *
     * @param bundle the new models
     * @param backend compiles them
     * @param onError told of every model that does not compile
     * @return the models to {@link #publish}
     */
    public Map<String, Entry> compile(AnimationBundle bundle, ModelBackend backend, Consumer<Exception> onError) {
        Map<String, Entry> next = new TreeMap<>();
        bundle.models().forEach((name, model) -> {
            Entry current = this.models.get(name);
            if (current != null
                    && current.packHash().equals(model.packHash())
                    && current.dataHash().equals(model.dataHash())) {
                next.put(name, current);
                return;
            }
            try {
                CompiledModel compiled = backend.compile(new ModelSource(name, model.bbmodel()), NAMESPACE);
                AnimationData data = AnimationData.parse(model.animationJson());
                next.put(name, new Entry(model.packHash(), model.dataHash(), compiled, data));
            } catch (ModelCompileException | IOException e) {
                onError.accept(e);
                if (current != null) {
                    next.put(name, current);
                }
            }
        });
        return next;
    }

    /**
     * Replaces the catalog in one step.
     *
     * @return what changed
     */
    public Diff publish(Map<String, Entry> next) {
        Map<String, Entry> previous = this.models;
        Set<String> added = new HashSet<>(next.keySet());
        added.removeAll(previous.keySet());
        Set<String> removed = new HashSet<>(previous.keySet());
        removed.removeAll(next.keySet());
        Set<String> changed = new HashSet<>();
        next.forEach((name, entry) -> {
            Entry before = previous.get(name);
            if (before != null && before.model() != entry.model()) {
                changed.add(name);
            }
        });
        this.models = Map.copyOf(next);
        return new Diff(added, changed, removed);
    }
}
