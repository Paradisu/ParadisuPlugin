/*
 * The official plugin for the Paradisu server. Copyright (C) 2025 Paradisu. https://paradisu.net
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

package net.paradisu.paper.config.configs;

import lombok.Getter;
import lombok.experimental.Accessors;
import org.spongepowered.configurate.objectmapping.ConfigSerializable;
import org.spongepowered.configurate.objectmapping.meta.Comment;
import org.spongepowered.configurate.objectmapping.meta.Setting;

@Accessors(fluent = true)
@Getter
@ConfigSerializable
public final class ParadisuConfig {
    private Context context = new Context();
    private Database database = new Database();
    private Warps warps = new Warps();
    private Animations animations = new Animations();

    @Getter
    @ConfigSerializable
    public static final class Database {
        @Setting("url")
        private String url = "";

        @Setting("username")
        private String username = "";

        @Setting("password")
        private String password = "";
    }

    @Getter
    @ConfigSerializable
    public static final class Context {
        @Setting("server")
        private String server = "paradisu";

        @Setting("warp")
        private String warp = "paradisu";

        @Setting("inventory")
        private String inventory = "paradisu";

        @Comment("Servers with the same value share placed animated models")
        @Setting("animation")
        private String animation = "paradisu";
    }

    @Getter
    @ConfigSerializable
    public static final class Animations {
        @Comment("Takes effect after a restart.")
        @Setting("enabled")
        private boolean enabled = true;

        @Comment("The model bundle: an http(s) URL, or a file path relative to this folder. Empty for no models.")
        @Setting("bundle")
        private String bundle = "";

        @Comment("Distance in blocks within which players are sent a model")
        @Setting("view-distance")
        private double viewDistance = 48;

        @Setting("preview")
        private Preview preview = new Preview();

        @Getter
        @ConfigSerializable
        public static final class Preview {
            @Comment("Lets Blockbench preview models. Players need paradisu.animation.preview")
            @Setting("enabled")
            private boolean enabled = false;

            @Comment("Keep this on 127.0.0.1 and put a TLS reverse proxy in front for remote artists")
            @Setting("bind")
            private String bind = "127.0.0.1";

            @Setting("port")
            private int port = 8765;

            @Comment(
                    "Public WebSocket URL handed to artists in /paradisu animation pair (e.g. wss://preview.paradisu.net). Empty uses ws://127.0.0.1:<port>.")
            @Setting("public-url")
            private String publicUrl = "";
        }
    }

    @Getter
    @ConfigSerializable
    public static final class Warps {
        @Comment("Limits how often a player can use /warp. Players with paradisu.warp.bypass-ratelimit are exempt.")
        @Setting("rate-limit")
        private RateLimit rateLimit = new RateLimit();

        @Getter
        @ConfigSerializable
        public static final class RateLimit {
            @Comment("Warps allowed in quick succession")
            @Setting("burst")
            private int burst = 3;

            @Comment("Seconds to regain one warp")
            @Setting("refill-seconds")
            private long refillSeconds = 5;

            @Comment("Lockout in seconds when a player warps with none left; doubles with every repeat")
            @Setting("base-timeout-seconds")
            private long baseTimeoutSeconds = 10;

            @Comment("Longest lockout in seconds")
            @Setting("max-timeout-seconds")
            private long maxTimeoutSeconds = 600;

            @Comment("Seconds without a lockout after which one repeat is forgiven")
            @Setting("strike-decay-seconds")
            private long strikeDecaySeconds = 300;
        }
    }
}
