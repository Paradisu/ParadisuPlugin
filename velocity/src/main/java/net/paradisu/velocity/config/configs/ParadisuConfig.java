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

package net.paradisu.velocity.config.configs;

import lombok.Getter;
import lombok.experimental.Accessors;
import org.spongepowered.configurate.objectmapping.ConfigSerializable;
import org.spongepowered.configurate.objectmapping.meta.Comment;
import org.spongepowered.configurate.objectmapping.meta.Setting;

import java.util.List;
import java.util.Map;

@Accessors(fluent = true)
@Getter
@ConfigSerializable
public final class ParadisuConfig {
    @Setting("resource-pack-urls")
    private List<String> resourcePackUrls = List.of(
            "https://github.com/Paradisu/ParadisuResourcePack/releases/latest/download/ParadisuResourcePack.zip");

    @Setting("local-files")
    private LocalFiles localFiles = new LocalFiles();

    @Getter
    @ConfigSerializable
    public static final class LocalFiles {
        @Comment("Serves the listed files over HTTP, for development and testing. 0 turns it off")
        @Setting("port")
        private int port = 0;

        @Setting("bind")
        private String bind = "127.0.0.1";

        @Comment("Request path to file, such as models.zip: /path/to/models.zip")
        @Setting("files")
        private Map<String, String> files = Map.of();
    }

    private Database database = new Database();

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

    private LimboServer limboServer = new LimboServer();

    @Getter
    @ConfigSerializable
    public static final class LimboServer {
        @Setting("host")
        private String host = "172.18.0.1";

        @Setting("port")
        private int port = 30000;
    }

    private TransferReturnTarget transferReturnTarget = new TransferReturnTarget();

    @Getter
    @ConfigSerializable
    public static final class TransferReturnTarget {
        @Setting("host")
        private String host = "paradisu.net";

        @Setting("port")
        private int port = 25565;
    }
}
