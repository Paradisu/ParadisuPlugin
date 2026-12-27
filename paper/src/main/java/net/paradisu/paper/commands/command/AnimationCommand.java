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

package net.paradisu.paper.commands.command;

import io.papermc.paper.command.brigadier.CommandSourceStack;
import net.kyori.adventure.text.Component;
import net.kyori.adventure.text.JoinConfiguration;
import net.kyori.adventure.text.minimessage.tag.resolver.Placeholder;
import net.kyori.adventure.text.minimessage.tag.resolver.TagResolver;
import net.paradisu.core.locale.Messages;
import net.paradisu.paper.ParadisuPaper;
import net.paradisu.paper.animation.AnimationService;
import net.paradisu.paper.commands.AbstractPaperCommand;
import net.paradisu.paper.config.configs.MessagesConfig.Commands.Animation;
import org.bukkit.Bukkit;
import org.bukkit.Location;
import org.bukkit.World;
import org.bukkit.command.CommandSender;
import org.incendo.cloud.bukkit.parser.WorldParser;
import org.incendo.cloud.context.CommandContext;
import org.incendo.cloud.description.Description;
import org.incendo.cloud.parser.standard.DoubleParser;
import org.incendo.cloud.parser.standard.FloatParser;
import org.incendo.cloud.parser.standard.StringParser;
import org.incendo.cloud.suggestion.SuggestionProvider;

import java.util.Collection;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.function.Consumer;
import java.util.function.Supplier;

public class AnimationCommand extends AbstractPaperCommand {
    private final AnimationService animations;

    public AnimationCommand(ParadisuPaper paradisu, AnimationService animations) {
        super(paradisu);
        this.animations = animations;
    }

    @Override
    public void register() {
        Animation text = paradisu.messagesConfig().commands().animation();
        var root = this.commandManager.commandBuilder("animation");

        this.commandManager.command(root.literal("place")
                .permission("paradisu.animation.place")
                .commandDescription(Description.of(text.place().helpMsg()))
                .required(
                        "name",
                        StringParser.stringParser(),
                        Description.of(text.place().helpArgs().get(0)))
                .required(
                        "model",
                        StringParser.stringParser(),
                        Description.of(text.place().helpArgs().get(1)),
                        suggest(this.animations::modelNames))
                .required(
                        "world",
                        WorldParser.worldParser(),
                        Description.of(text.place().helpArgs().get(2)))
                .required(
                        "x",
                        DoubleParser.doubleParser(),
                        Description.of(text.place().helpArgs().get(3)))
                .required(
                        "y",
                        DoubleParser.doubleParser(),
                        Description.of(text.place().helpArgs().get(4)))
                .required(
                        "z",
                        DoubleParser.doubleParser(),
                        Description.of(text.place().helpArgs().get(5)))
                .optional(
                        "yaw",
                        FloatParser.floatParser(),
                        Description.of(text.place().helpArgs().get(6)))
                .handler(this::place));

        this.commandManager.command(root.literal("remove")
                .permission("paradisu.animation.remove")
                .commandDescription(Description.of(text.remove().helpMsg()))
                .required(
                        "name",
                        StringParser.stringParser(),
                        Description.of(text.remove().helpArgs().get(0)),
                        suggest(this.animations::placementNames))
                .handler(this::remove));

        this.commandManager.command(root.literal("list")
                .permission("paradisu.animation.list")
                .commandDescription(Description.of(text.list().helpMsg()))
                .handler(this::list));

        this.commandManager.command(root.literal("play")
                .permission("paradisu.animation.play")
                .commandDescription(Description.of(text.play().helpMsg()))
                .required(
                        "name",
                        StringParser.stringParser(),
                        Description.of(text.play().helpArgs().get(0)),
                        suggest(this.animations::placementNames))
                .required(
                        "clip",
                        StringParser.stringParser(),
                        Description.of(text.play().helpArgs().get(1)))
                .handler(this::play));

        this.commandManager.command(root.literal("stop")
                .permission("paradisu.animation.stop")
                .commandDescription(Description.of(text.stop().helpMsg()))
                .required(
                        "name",
                        StringParser.stringParser(),
                        Description.of(text.stop().helpArgs().get(0)),
                        suggest(this.animations::placementNames))
                .required(
                        "clip",
                        StringParser.stringParser(),
                        Description.of(text.stop().helpArgs().get(1)))
                .handler(this::stop));

        this.commandManager.command(root.literal("reload")
                .permission("paradisu.animation.reload")
                .commandDescription(Description.of(text.reload().helpMsg()))
                .handler(this::reload));
    }

    private static SuggestionProvider<CommandSourceStack> suggest(Supplier<Collection<String>> names) {
        return SuggestionProvider.blockingStrings((context, input) -> names.get());
    }

    private void place(CommandContext<CommandSourceStack> context) {
        CommandSender sender = context.sender().getSender();
        String name = context.get("name");
        String model = context.get("model");
        Location location = new Location(
                context.<World>get("world"),
                context.<Double>get("x"),
                context.<Double>get("y"),
                context.<Double>get("z"),
                context.<Float>optional("yaw").orElse(0F),
                0F);
        var output = paradisu.messagesConfig().commands().animation().place().output();
        reply(this.animations.place(name, model, location), result -> {
            String message =
                    switch (result) {
                        case OK -> output.get(0);
                        case NAME_TAKEN -> output.get(1);
                        default -> output.get(2);
                    };
            Messages.sendPrefixed(
                    sender, message, Placeholder.unparsed("name", name), Placeholder.unparsed("model", model));
        });
    }

    private void remove(CommandContext<CommandSourceStack> context) {
        CommandSender sender = context.sender().getSender();
        String name = context.get("name");
        var output = paradisu.messagesConfig().commands().animation().remove().output();
        reply(
                this.animations.remove(name),
                result -> Messages.sendPrefixed(
                        sender,
                        output.get(result == AnimationService.Result.OK ? 0 : 1),
                        Placeholder.unparsed("name", name)));
    }

    private void list(CommandContext<CommandSourceStack> context) {
        CommandSender sender = context.sender().getSender();
        var output = paradisu.messagesConfig().commands().animation().list().output();
        reply(this.animations.list(), placements -> {
            if (placements.isEmpty()) {
                Messages.sendPrefixed(sender, output.get(1));
                return;
            }
            Component list = Component.join(
                    JoinConfiguration.commas(true),
                    placements.stream().map(Component::text).toList());
            Messages.sendPrefixed(sender, output.get(0), Placeholder.component("placements", list));
        });
    }

    private void play(CommandContext<CommandSourceStack> context) {
        String name = context.get("name");
        String clip = context.get("clip");
        playback(
                context,
                this.animations.play(name, clip),
                paradisu.messagesConfig().commands().animation().play().output(),
                name,
                clip);
    }

    private void stop(CommandContext<CommandSourceStack> context) {
        String name = context.get("name");
        String clip = context.get("clip");
        playback(
                context,
                this.animations.stop(name, clip),
                paradisu.messagesConfig().commands().animation().stop().output(),
                name,
                clip);
    }

    private void playback(
            CommandContext<CommandSourceStack> context,
            CompletableFuture<AnimationService.Result> future,
            List<String> output,
            String name,
            String clip) {
        CommandSender sender = context.sender().getSender();
        reply(future, result -> {
            String message =
                    switch (result) {
                        case OK -> output.get(0);
                        case UNKNOWN_PLACEMENT -> output.get(1);
                        default -> output.get(2);
                    };
            TagResolver[] placeholders = {Placeholder.unparsed("name", name), Placeholder.unparsed("clip", clip)};
            Messages.sendPrefixed(sender, message, placeholders);
        });
    }

    private void reload(CommandContext<CommandSourceStack> context) {
        CommandSender sender = context.sender().getSender();
        var output = paradisu.messagesConfig().commands().animation().reload().output();
        this.animations.reload().whenComplete((diff, error) -> Bukkit.getScheduler()
                .runTask(paradisu, () -> {
                    if (error != null) {
                        Messages.sendPrefixed(sender, output.get(1));
                        return;
                    }
                    Messages.sendPrefixed(
                            sender,
                            output.get(0),
                            Placeholder.unparsed(
                                    "added", String.valueOf(diff.added().size())),
                            Placeholder.unparsed(
                                    "changed", String.valueOf(diff.changed().size())),
                            Placeholder.unparsed(
                                    "removed", String.valueOf(diff.removed().size())));
                }));
    }

    /** Sends the answer from the main thread once the animation thread has one. */
    private <T> void reply(CompletableFuture<T> future, Consumer<T> answer) {
        future.whenComplete((value, error) -> {
            if (error != null) {
                paradisu.logger().error("Animation command failed", error);
                return;
            }
            Bukkit.getScheduler().runTask(paradisu, () -> answer.accept(value));
        });
    }
}
