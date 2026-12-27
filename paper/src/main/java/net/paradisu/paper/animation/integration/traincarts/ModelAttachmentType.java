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

import com.bergerkiller.bukkit.common.config.ConfigurationNode;
import com.bergerkiller.bukkit.common.map.MapEventPropagation;
import com.bergerkiller.bukkit.common.map.widgets.MapWidgetButton;
import com.bergerkiller.bukkit.common.map.widgets.MapWidgetSubmitText;
import com.bergerkiller.bukkit.common.map.widgets.MapWidgetTabView;
import com.bergerkiller.bukkit.common.map.widgets.MapWidgetText;
import com.bergerkiller.bukkit.tc.attachments.api.Attachment;
import com.bergerkiller.bukkit.tc.attachments.api.AttachmentType;
import com.bergerkiller.bukkit.tc.attachments.ui.MapWidgetAttachmentNode;
import net.paradisu.paper.animation.AnimationService;
import org.jetbrains.annotations.Nullable;

/** The {@code PARADISU_MODEL} attachment in TrainCarts' attachment editor: an animated model carried by a cart. */
final class ModelAttachmentType implements AttachmentType {
    static final String MODEL = "model";

    private @Nullable AnimationService animations;

    ModelAttachmentType(AnimationService animations) {
        this.animations = animations;
    }

    /** @return the service, or null once the plugin is disabled and carts may still carry attachments */
    @Nullable
    AnimationService animations() {
        return this.animations;
    }

    void close() {
        this.animations = null;
    }

    @Override
    public String getID() {
        return "PARADISU_MODEL";
    }

    @Override
    public Attachment createController(ConfigurationNode config) {
        return new ModelAttachment(this);
    }

    @Override
    public void getDefaultConfig(ConfigurationNode config) {
        config.set(MODEL, "");
    }

    @Override
    public void createAppearanceTab(MapWidgetTabView.Tab tab, MapWidgetAttachmentNode attachment) {
        MapWidgetSubmitText input = new MapWidgetSubmitText() {
            @Override
            public void onAttached() {
                setDescription("Model name");
            }

            @Override
            public void onAccept(String text) {
                attachment.getConfig().set(MODEL, text.trim());
                sendStatusChange(MapEventPropagation.DOWNSTREAM, "changed", attachment);
                attachment.resetIcon();
            }
        };
        tab.addWidget(input);
        tab.addWidget(new MapWidgetText() {
                    @Override
                    public void onTick() {
                        setText("Model: " + attachment.getConfig().get(MODEL, ""));
                    }
                })
                .setBounds(0, 10, 100, 16);
        tab.addWidget(new MapWidgetButton() {
                    @Override
                    public void onAttached() {
                        setText("Set model");
                    }

                    @Override
                    public void onActivate() {
                        input.activate();
                    }
                })
                .setBounds(0, 40, 100, 16);
    }
}
