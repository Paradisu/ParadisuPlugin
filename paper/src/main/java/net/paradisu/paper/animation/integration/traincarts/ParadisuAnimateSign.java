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

import com.bergerkiller.bukkit.tc.events.SignActionEvent;
import com.bergerkiller.bukkit.tc.events.SignChangeActionEvent;
import com.bergerkiller.bukkit.tc.signactions.SignActionType;
import com.bergerkiller.bukkit.tc.signactions.TrainCartsSignAction;
import com.bergerkiller.bukkit.tc.utils.SignBuildOptions;
import net.paradisu.paper.ParadisuPaper;
import net.paradisu.paper.animation.AnimationService;
import net.paradisu.paper.animation.api.AnimationAudience;
import org.bukkit.entity.Player;

import java.util.List;
import java.util.Locale;

/**
 * The sign which plays an animation of a placed model when a train passes:
 *
 * <pre>
 * [train]
 * panimate          (or "panimate riders", for the passengers only)
 * placement name
 * animation name
 * </pre>
 *
 * <p>Works as a train, cart or remote control sign, on rails of TrainCarts and TC-Coasters alike.
 */
final class ParadisuAnimateSign extends TrainCartsSignAction {
    private static final String PERMISSION = "paradisu.animation.sign";

    private final ParadisuPaper paradisu;
    private final AnimationService animations;

    ParadisuAnimateSign(ParadisuPaper paradisu, AnimationService animations) {
        super("panimate");
        this.paradisu = paradisu;
        this.animations = animations;
    }

    @Override
    public void execute(SignActionEvent info) {
        boolean remote = info.isRCSign() && info.isAction(SignActionType.REDSTONE_ON);
        boolean passing = (info.isCartSign() && info.isAction(SignActionType.MEMBER_ENTER, SignActionType.REDSTONE_ON))
                || (info.isTrainSign() && info.isAction(SignActionType.GROUP_ENTER, SignActionType.REDSTONE_ON));
        if (!remote && !(passing && info.hasMember() && info.isPowered())) {
            return;
        }
        String placement = info.getLine(2).trim();
        String clip = info.getLine(3).trim();
        AnimationAudience audience = AnimationAudience.all();
        if (info.getLine(1).trim().toLowerCase(Locale.ROOT).endsWith(" riders")) {
            List<Player> riders = info.getMembers().stream()
                    .flatMap(member -> member.getEntity().getEntity().getPassengers().stream())
                    .filter(Player.class::isInstance)
                    .map(Player.class::cast)
                    .toList();
            if (riders.isEmpty()) {
                return;
            }
            audience = AnimationAudience.of(riders);
        }
        this.animations.play(placement, clip, audience).thenAccept(result -> {
            if (result != AnimationService.Result.OK) {
                this.paradisu
                        .logger()
                        .warn("panimate sign could not play " + clip + " of " + placement + ": " + result);
            }
        });
    }

    @Override
    public boolean build(SignChangeActionEvent event) {
        return SignBuildOptions.create()
                .setPermission(PERMISSION)
                .setName("model animator")
                .setDescription("play animations of placed models")
                .handle(event);
    }

    @Override
    public boolean canSupportRC() {
        return true;
    }
}
