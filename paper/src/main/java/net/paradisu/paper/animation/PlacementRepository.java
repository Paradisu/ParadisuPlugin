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

import de.themoep.connectorplugin.connector.MessageTarget;
import jakarta.persistence.EntityManager;
import net.paradisu.core.animation.TriggerSpec;
import net.paradisu.database.models.AnimationInstanceModel;
import net.paradisu.paper.ParadisuPaper;
import net.paradisu.paper.messaging.messages.SyncAnimationsMessage;
import org.bukkit.Bukkit;
import org.bukkit.Location;
import org.bukkit.World;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Consumer;
import java.util.function.Function;

/**
 * The saved placements of this server's animation context. Database work runs asynchronously, and the returned futures
 * complete on the main thread. Call from the main thread.
 */
public class PlacementRepository {
    private final ParadisuPaper paradisu;
    private final AnimationService animations;
    /** Keeps a slow load from replacing the result of a later one. */
    private long requested;

    private long applied;
    /** One thread, so that changes are saved in the order they were asked for, as in "remove", then "place" again. */
    private final ExecutorService writes = Executors.newSingleThreadExecutor(
            Thread.ofPlatform().name("Paradisu-Animation-Writes").daemon().factory());

    public PlacementRepository(ParadisuPaper paradisu, AnimationService animations) {
        this.paradisu = paradisu;
        this.animations = animations;
    }

    /** Loads the placements and hands them to the animation service. */
    public CompletableFuture<Void> sync() {
        CompletableFuture<Void> future = new CompletableFuture<>();
        long request = ++this.requested;
        String context = context();
        Bukkit.getScheduler().runTaskAsynchronously(this.paradisu, () -> {
            try (EntityManager entityManager =
                    this.paradisu.databaseSession().factory().createEntityManager(); ) {
                List<AnimationInstanceModel> rows = entityManager
                        .createQuery(
                                "SELECT a FROM AnimationInstanceModel a WHERE a.context = :context AND a.enabled = true",
                                AnimationInstanceModel.class)
                        .setParameter("context", context)
                        .getResultList();
                Bukkit.getScheduler().runTask(this.paradisu, () -> {
                    if (request < this.applied) {
                        future.complete(null);
                        return;
                    }
                    this.applied = request;
                    this.animations.apply(placements(rows)).whenComplete((done, error) -> Bukkit.getScheduler()
                            .runTask(this.paradisu, () -> future.complete(null)));
                });
            } catch (Exception e) {
                this.paradisu.logger().error("Failed to load animation placements from the database", e);
                future.completeExceptionally(e);
            }
        });
        return future;
    }

    /** Saves a new placement. */
    public CompletableFuture<AnimationService.Result> create(String name, String model, Location at) {
        if (!this.animations.modelNames().contains(model)) {
            return CompletableFuture.completedFuture(AnimationService.Result.UNKNOWN_MODEL);
        }
        AnimationInstanceModel row = AnimationInstanceModel.builder()
                .name(name)
                .context(context())
                .model(model)
                .world(at.getWorld().getName())
                .x(at.getX())
                .y(at.getY())
                .z(at.getZ())
                .yaw(at.getYaw())
                .pitch(at.getPitch())
                .scale(1F)
                .visibleTo("all")
                .enabled(true)
                .build();
        return write("Failed to place " + name, entityManager -> {
            if (find(entityManager, name, row.context()) != null) {
                return AnimationService.Result.NAME_TAKEN;
            }
            entityManager.persist(row);
            return AnimationService.Result.OK;
        });
    }

    /** Changes a placement. */
    public CompletableFuture<AnimationService.Result> update(String name, Consumer<AnimationInstanceModel> changes) {
        String context = context();
        return write("Failed to change " + name, entityManager -> {
            AnimationInstanceModel row = find(entityManager, name, context);
            if (row == null) {
                return AnimationService.Result.UNKNOWN_PLACEMENT;
            }
            changes.accept(row);
            return AnimationService.Result.OK;
        });
    }

    /** Deletes a placement. */
    public CompletableFuture<AnimationService.Result> delete(String name) {
        String context = context();
        return write("Failed to remove " + name, entityManager -> {
            AnimationInstanceModel row = find(entityManager, name, context);
            if (row == null) {
                return AnimationService.Result.UNKNOWN_PLACEMENT;
            }
            entityManager.remove(row);
            return AnimationService.Result.OK;
        });
    }

    private String context() {
        return this.paradisu.paradisuConfig().context().animation();
    }

    private static AnimationInstanceModel find(EntityManager entityManager, String name, String context) {
        return entityManager
                .createQuery(
                        "SELECT a FROM AnimationInstanceModel a WHERE a.name = :name AND a.context = :context",
                        AnimationInstanceModel.class)
                .setParameter("name", name)
                .setParameter("context", context)
                .getResultStream()
                .findFirst()
                .orElse(null);
    }

    private List<Placement> placements(List<AnimationInstanceModel> rows) {
        List<Placement> placements = new ArrayList<>();
        for (AnimationInstanceModel row : rows) {
            World world = Bukkit.getWorld(row.world());
            if (world == null) {
                this.paradisu.logger().warn("Placement " + row.name() + " is in an unknown world: " + row.world());
                continue;
            }
            List<TriggerSpec> triggers = null;
            if (row.triggers() != null) {
                try {
                    triggers = TriggerSpec.parseList(row.triggers());
                } catch (IllegalArgumentException e) {
                    this.paradisu.logger().warn("Placement " + row.name() + " has broken triggers: " + e.getMessage());
                }
            }
            placements.add(new Placement(
                    row.name(),
                    row.model(),
                    new Location(world, row.x(), row.y(), row.z(), row.yaw(), row.pitch()),
                    row.visibleTo(),
                    triggers));
        }
        return placements;
    }

    private CompletableFuture<AnimationService.Result> write(
            String failureMessage, Function<EntityManager, AnimationService.Result> work) {
        CompletableFuture<AnimationService.Result> future = new CompletableFuture<>();
        this.writes.execute(() -> {
            AnimationService.Result result = AnimationService.Result.FAILED;
            try (EntityManager entityManager =
                    this.paradisu.databaseSession().factory().createEntityManager(); ) {
                try {
                    entityManager.getTransaction().begin();
                    AnimationService.Result outcome = work.apply(entityManager);
                    if (outcome == AnimationService.Result.OK) {
                        entityManager.getTransaction().commit();
                    } else {
                        entityManager.getTransaction().rollback();
                    }
                    result = outcome;
                } finally {
                    if (entityManager.getTransaction().isActive()) {
                        entityManager.getTransaction().rollback();
                    }
                }
            } catch (Exception e) {
                this.paradisu.logger().error(failureMessage, e);
            }

            AnimationService.Result outcome = result;
            Bukkit.getScheduler().runTask(this.paradisu, () -> {
                if (outcome != AnimationService.Result.OK) {
                    future.complete(outcome);
                    return;
                }
                this.paradisu.messagingManager().send(MessageTarget.OTHERS_QUEUE, new SyncAnimationsMessage.Payload());
                sync().whenComplete((done, error) -> future.complete(outcome));
            });
        });
        return future;
    }
}
