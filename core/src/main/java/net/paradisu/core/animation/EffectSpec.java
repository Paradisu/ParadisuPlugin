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

package net.paradisu.core.animation;

/**
 * A sound or particle at a moment of an animation.
 *
 * @param tick ticks since the animation started
 * @param type {@code sound} or {@code particle}
 * @param id the Minecraft id
 * @param locator the bone it happens at, or null for the model's position
 * @param audience who gets it of those watching, as a trigger's audience, or null for all of them
 */
public record EffectSpec(int tick, String type, String id, String locator, String audience) {}
