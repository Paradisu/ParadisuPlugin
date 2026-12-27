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

import kr.toxicity.model.api.BetterModel;
import kr.toxicity.model.api.bone.BoneItemMapper;
import kr.toxicity.model.api.bone.BoneName;
import kr.toxicity.model.api.data.ModelAsset;
import kr.toxicity.model.api.data.ModelImporter;
import kr.toxicity.model.api.data.blueprint.BlueprintElement;
import kr.toxicity.model.api.data.blueprint.BlueprintLoadContext;
import kr.toxicity.model.api.data.blueprint.ModelBlueprint;
import kr.toxicity.model.api.data.renderer.ModelRenderer;
import kr.toxicity.model.api.data.renderer.RendererGroup;
import kr.toxicity.model.api.pack.PackObfuscator;
import kr.toxicity.model.api.platform.PlatformNamespace;
import net.paradisu.paper.animation.api.ModelSource;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.SequencedMap;
import java.util.Set;

/**
 * Builds a BetterModel renderer for a single model, as BetterModel does for its whole model folder, but with the item
 * models of our own resource pack.
 */
final class BetterModelRendererFactory {
    private BetterModelRendererFactory() {}

    static ModelRenderer create(ModelSource source, String itemNamespace) {
        ModelBlueprint blueprint = ModelImporter.BBMODEL
                .load(ModelAsset.of(source.name(), source.bbmodel()))
                .blueprint();
        return new ModelRenderer(
                blueprint.name(),
                ModelRenderer.Type.GENERAL,
                Set.of(),
                groups(blueprint.elements(), blueprint.context(), itemNamespace, source.name()),
                blueprint.animations());
    }

    private static SequencedMap<BoneName, RendererGroup> groups(
            List<BlueprintElement> elements, BlueprintLoadContext context, String namespace, String model) {
        SequencedMap<BoneName, RendererGroup> groups = new LinkedHashMap<>();
        PackObfuscator.Pair names = PackObfuscator.NONE.withModels(PackObfuscator.NONE);
        for (BlueprintElement element : elements) {
            if (!(element instanceof BlueprintElement.Bone bone)) {
                continue;
            }
            if (!(bone instanceof BlueprintElement.Group group)) {
                groups.put(
                        bone.name(),
                        new RendererGroup(
                                1F,
                                context.textureIndexer().newModelData(),
                                null,
                                bone,
                                new LinkedHashMap<>(),
                                bone.hitbox()));
                continue;
            }
            // The exporter gives a model to the same bones, under the same lower-case names
            boolean rendered = group.name().toItemMapper() == BoneItemMapper.EMPTY
                    && group.buildModernJson(names, context) != null;
            groups.put(
                    group.name(),
                    new RendererGroup(
                            group.scale(),
                            context.textureIndexer().newModelData(),
                            rendered
                                    ? BetterModel.config()
                                            .item()
                                            .get()
                                            .itemModel(new PlatformNamespace(
                                                    namespace,
                                                    model + "/"
                                                            + group.name()
                                                                    .rawName()
                                                                    .toLowerCase(Locale.ROOT)))
                                    : null,
                            group,
                            groups(group.children(), context, namespace, model),
                            group.hitbox()));
        }
        return groups;
    }
}
