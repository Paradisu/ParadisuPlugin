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

package net.paradisu.paper.animation.integration.traincarts;

import com.bergerkiller.bukkit.tc.attachments.api.AttachmentTypeRegistry;
import com.bergerkiller.bukkit.tc.controller.MinecartGroup;
import com.bergerkiller.bukkit.tc.controller.MinecartGroupStore;
import com.bergerkiller.bukkit.tc.controller.MinecartMember;
import com.bergerkiller.bukkit.tc.controller.components.AttachmentControllerMember;
import com.bergerkiller.bukkit.tc.signactions.SignAction;
import net.paradisu.paper.ParadisuPaper;
import net.paradisu.paper.animation.AnimationService;

/**
 * Lets TrainCarts play animations with signs and carry models on its carts. Only loaded when TrainCarts is installed:
 * nothing outside this package may name a TrainCarts class.
 */
public final class TrainCartsIntegration implements AutoCloseable {
    private final ParadisuAnimateSign sign;
    private final ModelAttachmentType attachment;

    public TrainCartsIntegration(ParadisuPaper paradisu, AnimationService animations) {
        this.sign = new ParadisuAnimateSign(paradisu, animations);
        this.attachment = new ModelAttachmentType(animations);
        SignAction.register(this.sign);
        AttachmentTypeRegistry.instance().register(this.attachment);
        rebuildCartAttachments();
    }

    /**
     * TrainCarts restores saved trains while it enables, before the attachment type exists, and puts empty attachments
     * in their place. Hiding and unhiding builds them again from their settings, for the same viewers.
     */
    private static void rebuildCartAttachments() {
        for (MinecartGroup group : MinecartGroupStore.getGroups()) {
            for (MinecartMember<?> member : group) {
                AttachmentControllerMember attachments = member.getAttachments();
                if (attachments.isAttached() && !attachments.isHidden()) {
                    attachments.setHidden(true);
                    attachments.setHidden(false);
                }
            }
        }
    }

    @Override
    public void close() {
        SignAction.unregister(this.sign);
        AttachmentTypeRegistry.instance().unregister(this.attachment);
        this.attachment.close();
    }
}
