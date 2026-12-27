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

import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.time.Duration;
import java.util.function.Consumer;

/** Loads the model bundle from a URL or a file. Blocks, so never call it on a main thread. */
public final class BundleLoader {
    private static final int MAX_DOWNLOAD_BYTES = 256 * 1024 * 1024;
    private static final Duration TIMEOUT = Duration.ofSeconds(60);

    private final Path dataDirectory;
    private final Path cache;
    private final Consumer<String> warn;

    /**
     * @param dataDirectory the folder relative file sources are resolved against; downloads are cached in it
     * @param warn receives problems that were worked around
     */
    public BundleLoader(Path dataDirectory, Consumer<String> warn) {
        this.dataDirectory = dataDirectory;
        this.cache = dataDirectory.resolve("animation").resolve("bundle.zip");
        this.warn = warn;
    }

    /**
     * Loads the bundle. A download that fails, or is not a readable bundle, falls back to the last good download.
     *
     * @param source an http(s) URL, a file path, or blank for no models
     * @return the bundle
     * @throws IOException if there is no readable bundle
     */
    public AnimationBundle load(String source) throws IOException {
        if (source.isBlank()) {
            return AnimationBundle.empty();
        }
        if (!source.startsWith("http://") && !source.startsWith("https://")) {
            return AnimationBundle.read(Files.readAllBytes(this.dataDirectory.resolve(source)));
        }
        try {
            byte[] bytes = download(source);
            AnimationBundle bundle = AnimationBundle.read(bytes);
            store(bytes);
            return bundle;
        } catch (IOException | IllegalArgumentException e) {
            if (!Files.isRegularFile(this.cache)) {
                throw new IOException("Could not download the model bundle and none is cached", e);
            }
            this.warn.accept("Could not download the model bundle, using the cached one: " + e);
            return AnimationBundle.read(Files.readAllBytes(this.cache));
        }
    }

    private static byte[] download(String url) throws IOException {
        HttpRequest request =
                HttpRequest.newBuilder(URI.create(url)).timeout(TIMEOUT).build();
        try (HttpClient client = HttpClient.newBuilder()
                .connectTimeout(TIMEOUT)
                .followRedirects(HttpClient.Redirect.NORMAL)
                .build()) {
            HttpResponse<InputStream> response = client.send(request, HttpResponse.BodyHandlers.ofInputStream());
            try (InputStream body = response.body()) {
                if (response.statusCode() != 200) {
                    throw new IOException("HTTP " + response.statusCode());
                }
                byte[] bytes = body.readNBytes(MAX_DOWNLOAD_BYTES + 1);
                if (bytes.length > MAX_DOWNLOAD_BYTES) {
                    throw new IOException("Model bundle is too large");
                }
                return bytes;
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IOException("Interrupted while downloading the model bundle", e);
        }
    }

    private void store(byte[] bytes) {
        try {
            Files.createDirectories(this.cache.getParent());
            Path partial = this.cache.resolveSibling("bundle.zip.part");
            Files.write(partial, bytes);
            Files.move(partial, this.cache, StandardCopyOption.REPLACE_EXISTING);
        } catch (IOException e) {
            this.warn.accept("Could not cache the model bundle: " + e);
        }
    }
}
