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

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import kr.toxicity.model.api.animation.AnimationIterator;
import kr.toxicity.model.api.animation.AnimationProgress;
import kr.toxicity.model.api.animation.keyframe.KeyframeRuntimeContext;
import kr.toxicity.model.api.bone.BoneMovement;
import kr.toxicity.model.api.data.blueprint.BlueprintAnimation;
import kr.toxicity.model.api.data.blueprint.BlueprintAnimator;
import kr.toxicity.model.api.data.blueprint.BlueprintElement;
import kr.toxicity.model.api.data.blueprint.ModelBlueprint;
import net.paradisu.core.animation.AnimationData;
import net.paradisu.core.animation.pose.BakedClip;
import net.paradisu.core.animation.pose.BakedModel;
import net.paradisu.core.animation.pose.BakedParticleTimeline;
import net.paradisu.core.animation.pose.Loop;
import net.paradisu.core.animation.pose.Pose;
import org.jetbrains.annotations.Nullable;
import org.joml.Quaternionf;
import org.joml.Vector3f;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;

/**
 * Reads a {@code .bbmodel} and samples everything about its animations, so that playing them is looking up numbers.
 * Takes long enough that it must not run on a main thread.
 */
public final class ModelBaker {
    /** A bone while baking: where it is at rest, relative to its parent. */
    private record Joint(
            BlueprintElement.Bone element, String name, int parent, Vector3f position, Vector3f rotation) {}

    private ModelBaker() {}

    /**
     * @param name the model's name
     * @param bbmodel the Blockbench file
     * @param itemScales the bones which have an item, and how much it is scaled up, as the exporter wrote them
     * @return the model
     * @throws RuntimeException if the file cannot be read
     */
    public static BakedModel bake(String name, byte[] bbmodel, Map<String, Float> itemScales) {
        return bake(name, bbmodel, itemScales, null, Set.of());
    }

    /**
     * Bakes a model again after an edit.
     *
     * @param previous the earlier baking, or null
     * @param unchanged the animations whose keyframes are as they were then (see {@link #unchangedClips}); they are
     *     kept as long as the bones are where they were too
     */
    public static BakedModel bake(
            String name,
            byte[] bbmodel,
            Map<String, Float> itemScales,
            @Nullable BakedModel previous,
            Set<String> unchanged) {
        return bake(name, bbmodel, itemScales, null, previous, unchanged);
    }

    /**
     * Bakes a model with its {@link AnimationData} (text display bones, camera bones with look-at targets, and
     * Snowstorm-style particle timelines).
     */
    public static BakedModel bake(
            String name,
            byte[] bbmodel,
            Map<String, Float> itemScales,
            @Nullable AnimationData data,
            @Nullable BakedModel previous,
            Set<String> unchanged) {
        ModelBlueprint blueprint = BetterModelLibrary.load(name, bbmodel);
        List<Joint> joints = new ArrayList<>();
        collect(blueprint.elements(), -1, new Vector3f(), joints);

        Set<String> textBones = new HashSet<>();
        Map<String, String> cameraLookAt = new HashMap<>();
        if (data != null) {
            data.textNodes().forEach(t -> textBones.add(t.bone().toLowerCase(Locale.ROOT)));
            data.cameras().forEach(c -> cameraLookAt.put(c.bone().toLowerCase(Locale.ROOT), c.lookAtBone()));
        }

        int count = joints.size();
        int[] parents = new int[count];
        List<BakedModel.Bone> bones = new ArrayList<>(count);
        float[] restLocal = new float[count * Pose.LOCAL];
        for (int i = 0; i < count; i++) {
            Joint joint = joints.get(i);
            parents[i] = joint.parent();
            Float scale = itemScales.get(joint.name());
            BakedModel.BoneKind kind;
            boolean shown;
            float boneScale;
            if (cameraLookAt.containsKey(joint.name())) {
                kind = BakedModel.BoneKind.CAMERA;
                shown = true;
                boneScale = 1F;
            } else if (textBones.contains(joint.name())) {
                kind = BakedModel.BoneKind.TEXT;
                shown = joint.element().visibility();
                boneScale = 1F;
            } else if (scale != null && joint.element().visibility()) {
                kind = BakedModel.BoneKind.ITEM;
                shown = true;
                boneScale = scale;
            } else {
                kind = BakedModel.BoneKind.NONE;
                shown = false;
                boneScale = 1F;
            }
            bones.add(new BakedModel.Bone(joint.name(), shown, boneScale, kind));
            write(restLocal, i * Pose.LOCAL, joint.position(), new Vector3f(1), joint.rotation());
        }
        float[] rest = new float[count * Pose.WORLD];
        Pose.compose(parents, restLocal, 0, new boolean[count], 0, rest, 0);

        // Map camera bone index -> target bone index for look-at baking
        Map<Integer, Integer> lookAtIndices = new HashMap<>();
        for (int i = 0; i < count; i++) {
            String targetName = cameraLookAt.get(joints.get(i).name());
            if (targetName != null && !targetName.isBlank()) {
                for (int j = 0; j < count; j++) {
                    if (joints.get(j).name().equalsIgnoreCase(targetName)) {
                        lookAtIndices.put(i, j);
                        break;
                    }
                }
            }
        }
        applyLookAt(rest, 0, lookAtIndices);

        boolean sameSkeleton = previous != null
                && previous.bones().equals(bones)
                && Arrays.equals(previous.parents(), parents)
                && Arrays.equals(previous.rest(), rest);
        Map<String, BakedClip> clips = new HashMap<>();
        blueprint.animations().forEach((clip, animation) -> {
            BakedClip kept =
                    sameSkeleton && unchanged.contains(clip) ? previous.clips().get(clip) : null;
            clips.put(clip, kept != null ? kept : bake(clip, animation, joints, parents, lookAtIndices));
        });
        Map<String, BakedParticleTimeline> bakedParticles = ParticleBaker.bakeAll(data);
        return new BakedModel(List.copyOf(bones), parents, rest, Map.copyOf(clips), bakedParticles);
    }

    /** Aim camera bones with a {@code lookAtBone} directly at their target bone's world position. */
    static void applyLookAt(float[] world, int frameOffset, Map<Integer, Integer> lookAtIndices) {
        if (lookAtIndices.isEmpty()) {
            return;
        }
        Quaternionf q = new Quaternionf();
        for (var entry : lookAtIndices.entrySet()) {
            int cam = frameOffset + entry.getKey() * Pose.WORLD;
            int tgt = frameOffset + entry.getValue() * Pose.WORLD;
            float dx = world[tgt] - world[cam];
            float dy = world[tgt + 1] - world[cam + 1];
            float dz = world[tgt + 2] - world[cam + 2];
            float horiz = (float) Math.hypot(dx, dz);
            if (horiz < 1e-5F && Math.abs(dy) < 1e-5F) {
                continue;
            }
            float yawRad = (float) Math.atan2(-dx, dz);
            float pitchRad = (float) Math.atan2(-dy, horiz);
            q.identity().rotateY(-yawRad).rotateX(pitchRad);
            world[cam + 3] = q.x;
            world[cam + 4] = q.y;
            world[cam + 5] = q.z;
            world[cam + 6] = q.w;
        }
    }

    /** The names of the animations which are the same in two versions of a {@code .bbmodel}. */
    public static Set<String> unchangedClips(byte[] before, byte[] after) {
        JsonObject a = json(before);
        JsonObject b = json(after);
        // Shared by all animations
        if (!Objects.equals(a.get("animation_variable_placeholders"), b.get("animation_variable_placeholders"))) {
            return Set.of();
        }
        Set<JsonElement> earlier = new HashSet<>();
        if (a.has("animations")) {
            a.getAsJsonArray("animations").forEach(earlier::add);
        }
        Set<String> same = new HashSet<>();
        if (b.has("animations")) {
            b.getAsJsonArray("animations").forEach(animation -> {
                if (earlier.contains(animation)) {
                    same.add(animation.getAsJsonObject().get("name").getAsString());
                }
            });
        }
        return same;
    }

    private static JsonObject json(byte[] bbmodel) {
        return JsonParser.parseString(new String(bbmodel, StandardCharsets.UTF_8))
                .getAsJsonObject();
    }

    private static void collect(List<BlueprintElement> elements, int parent, Vector3f at, List<Joint> into) {
        for (BlueprintElement element : elements) {
            if (!(element instanceof BlueprintElement.Bone bone)) {
                continue;
            }
            Vector3f origin = bone.origin().toBlockScale().toVector();
            int index = into.size();
            into.add(new Joint(
                    bone,
                    bone.name().rawName().toLowerCase(Locale.ROOT),
                    parent,
                    new Vector3f(origin).sub(at),
                    bone.rotation().toVector()));
            if (bone instanceof BlueprintElement.Group group) {
                collect(group.children(), index, origin, into);
            }
        }
    }

    private static void write(float[] local, int at, Vector3f position, Vector3f scale, Vector3f rotation) {
        local[at] = position.x;
        local[at + 1] = position.y;
        local[at + 2] = position.z;
        local[at + 3] = scale.x;
        local[at + 4] = scale.y;
        local[at + 5] = scale.z;
        local[at + 6] = rotation.x;
        local[at + 7] = rotation.y;
        local[at + 8] = rotation.z;
    }

    private static BakedClip bake(
            String name,
            BlueprintAnimation animation,
            List<Joint> joints,
            int[] parents,
            Map<Integer, Integer> lookAtIndices) {
        int length = Math.max(0, Math.round(animation.second() * 20));
        int count = joints.size();
        int frames = length + 1;
        float[] local = new float[frames * count * Pose.LOCAL];
        boolean[] global = new boolean[frames * count];
        boolean[] jumps = new boolean[frames * count];
        boolean[] covers = new boolean[count];
        for (int bone = 0; bone < count; bone++) {
            Joint joint = joints.get(bone);
            BlueprintAnimator animator =
                    animation.animator().get(joint.element().name());
            covers[bone] = animator != null || (joint.parent() >= 0 && covers[joint.parent()]);
            BoneMovement rest = new BoneMovement(
                    joint.position(),
                    new Vector3f(1),
                    Pose.rotation(
                            joint.rotation().x, joint.rotation().y, joint.rotation().z, new org.joml.Quaternionf()),
                    joint.rotation());
            int sampled = -1;
            int tick = 0;
            BoneMovement sample = new BoneMovement();
            int keyframes = animator == null ? 0 : animator.keyframe().size();
            for (int i = 0; i < keyframes; i++) {
                AnimationProgress progress = animator.keyframe().get(i);
                tick += progress.tick();
                if (tick > length) {
                    break;
                }
                progress.animate(KeyframeRuntimeContext.empty(), rest, sample);
                int at = (tick * count + bone) * Pose.LOCAL;
                write(local, at, sample.position(), sample.scale(), sample.rawRotation());
                global[tick * count + bone] = progress.globalRotation();
                jumps[tick * count + bone] = tick > 0 && progress.skipInterpolation();
                between(local, global, count, bone, sampled, tick);
                sampled = tick;
            }
            // Bones which are not animated, or whose samples end early
            for (int frame = sampled + 1; frame < frames; frame++) {
                if (sampled < 0) {
                    write(
                            local,
                            (frame * count + bone) * Pose.LOCAL,
                            joint.position(),
                            new Vector3f(1),
                            joint.rotation());
                } else {
                    System.arraycopy(
                            local,
                            (sampled * count + bone) * Pose.LOCAL,
                            local,
                            (frame * count + bone) * Pose.LOCAL,
                            Pose.LOCAL);
                    global[frame * count + bone] = global[sampled * count + bone];
                }
            }
        }
        Loop loop = animation.loop() == AnimationIterator.Type.LOOP
                ? Loop.LOOP
                : animation.loop() == AnimationIterator.Type.HOLD_ON_LAST ? Loop.HOLD : Loop.ONCE;
        return BakedClip.of(
                name, length, loop, animation.override(), parents, covers, local, global, jumps, lookAtIndices);
    }

    /** Fills the ticks BetterModel did not sample. */
    private static void between(float[] local, boolean[] global, int count, int bone, int from, int to) {
        if (from < 0) {
            return;
        }
        int a = (from * count + bone) * Pose.LOCAL;
        int b = (to * count + bone) * Pose.LOCAL;
        for (int frame = from + 1; frame < to; frame++) {
            float alpha = (frame - from) / (float) (to - from);
            int at = (frame * count + bone) * Pose.LOCAL;
            for (int i = 0; i < Pose.LOCAL; i++) {
                local[at + i] = local[a + i] + (local[b + i] - local[a + i]) * alpha;
            }
            global[frame * count + bone] = global[to * count + bone];
        }
    }
}
