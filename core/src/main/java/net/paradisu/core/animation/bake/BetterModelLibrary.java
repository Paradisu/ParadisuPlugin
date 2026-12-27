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

package net.paradisu.core.animation.bake;

import kr.toxicity.model.api.BetterModel;
import kr.toxicity.model.api.BetterModelConfig;
import kr.toxicity.model.api.BetterModelPlatform;
import kr.toxicity.model.api.config.PackConfig;
import kr.toxicity.model.api.data.ModelAsset;
import kr.toxicity.model.api.data.ModelImporter;
import kr.toxicity.model.api.data.blueprint.BlueprintRotationMode;
import kr.toxicity.model.api.data.blueprint.ModelBlueprint;
import kr.toxicity.model.api.manager.ScriptManager;
import kr.toxicity.model.api.platform.PlatformAdapter;
import kr.toxicity.model.api.platform.PlatformItemStack;

import java.lang.reflect.Proxy;
import java.util.Map;

/**
 * BetterModel as a library. It expects to be a plugin's platform, so it is given one that answers only what reading a
 * model asks for.
 */
final class BetterModelLibrary {
    private static boolean registered;

    private BetterModelLibrary() {}

    static ModelBlueprint load(String name, byte[] bbmodel) {
        register();
        return ModelImporter.BBMODEL.load(ModelAsset.of(name, bbmodel)).blueprint();
    }

    private static synchronized void register() {
        if (registered) {
            return;
        }
        var evaluator = new MolangEvaluator();
        var config = stub(
                BetterModelConfig.class,
                Map.of(
                        "enableStrictLoading",
                        false,
                        // Sample every tick
                        "lerpFrameTime",
                        1,
                        "namespace",
                        "bettermodel",
                        "pack",
                        new PackConfig(false, BlueprintRotationMode.FREE)));
        var air = stub(PlatformItemStack.class, Map.of());
        BetterModel.register(stub(
                BetterModelPlatform.class,
                Map.of(
                        "config",
                        config,
                        "evaluator",
                        evaluator,
                        "adapter",
                        stub(PlatformAdapter.class, Map.of("air", air)),
                        // Scripts in timelines are not ours: effects come from animation.json
                        "manager",
                        stub(ScriptManager.class, Map.of()))));
        registered = true;
    }

    /** An implementation answering by method name, and with null otherwise. */
    private static <T> T stub(Class<T> type, Map<String, Object> answers) {
        return type.cast(Proxy.newProxyInstance(
                type.getClassLoader(), new Class<?>[] {type}, (proxy, method, args) -> switch (method.getName()) {
                    case "hashCode" -> System.identityHashCode(proxy);
                    case "equals" -> proxy == args[0];
                    case "toString" -> type.getSimpleName() + " stub";
                    default -> answers.get(method.getName());
                }));
    }
}
