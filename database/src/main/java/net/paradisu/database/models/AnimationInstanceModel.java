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

package net.paradisu.database.models;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import lombok.experimental.Accessors;

import java.util.UUID;

/** A model placed in the world, shared by the servers of one animation context. */
@Accessors(fluent = true)
@Getter
@Entity
@Builder(toBuilder = true)
@AllArgsConstructor
@NoArgsConstructor
@Table(
        name = "ANIMATION_INSTANCES",
        uniqueConstraints = {
            @UniqueConstraint(
                    name = "uq_animation_instance_name_context",
                    columnNames = {"name", "context"})
        })
public class AnimationInstanceModel {
    @Id
    @GeneratedValue
    @Column(name = "id", nullable = false, updatable = false)
    private UUID id;

    @Setter
    @Column(name = "name", nullable = false)
    private String name;

    @Setter
    @Column(name = "context", nullable = false)
    private String context;

    @Setter
    @Column(name = "model", nullable = false)
    private String model;

    @Setter
    @Column(name = "world", nullable = false)
    private String world;

    @Setter
    @Column(name = "x", nullable = false)
    private double x;

    @Setter
    @Column(name = "y", nullable = false)
    private double y;

    @Setter
    @Column(name = "z", nullable = false)
    private double z;

    @Setter
    @Column(name = "yaw", nullable = false)
    private float yaw;

    @Setter
    @Column(name = "pitch", nullable = false)
    private float pitch;

    /** Stored for later: models are not scaled yet. */
    @Setter
    @Column(name = "scale", nullable = false)
    private float scale;

    /** An audience selector. */
    @Setter
    @Column(name = "visible_to", nullable = false)
    private String visibleTo;

    /** A JSON array of triggers replacing the model's own, or null. */
    @Setter
    @Column(name = "triggers")
    private String triggers;

    @Setter
    @Column(name = "enabled", nullable = false)
    private boolean enabled;
}
