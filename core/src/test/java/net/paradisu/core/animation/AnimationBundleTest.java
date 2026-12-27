package net.paradisu.core.animation;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class AnimationBundleTest {
    private static final String MANIFEST =
            "{\"formatVersion\":2,\"models\":{\"cube\":{\"packHash\":\"p\",\"dataHash\":\"d\"}}}";

    private static byte[] zip(String manifest, String... paths) throws IOException {
        Map<String, String> files = new LinkedHashMap<>();
        files.put("manifest.json", manifest);
        for (String path : paths) {
            files.put(path, "{}");
        }
        var bytes = new ByteArrayOutputStream();
        try (var out = new ZipOutputStream(bytes)) {
            for (var file : files.entrySet()) {
                out.putNextEntry(new ZipEntry(file.getKey()));
                out.write(file.getValue().getBytes(StandardCharsets.UTF_8));
            }
        }
        return bytes.toByteArray();
    }

    private static byte[] cube() throws IOException {
        return zip(MANIFEST, "cube/model.bbmodel", "cube/animation.json");
    }

    @Test
    void readsModels() throws IOException {
        var model = AnimationBundle.read(cube()).models().get("cube");
        assertEquals("p", model.packHash());
        assertEquals("d", model.dataHash());
        assertEquals(2, model.bbmodel().length);
    }

    @Test
    void refusesOtherFormats() throws IOException {
        byte[] future = zip("{\"formatVersion\":1,\"models\":{}}");
        assertThrows(IOException.class, () -> AnimationBundle.read(future));
        assertThrows(IOException.class, () -> AnimationBundle.read(new byte[] {1, 2, 3}));
        assertThrows(IOException.class, () -> AnimationBundle.read(zip("[]")));
    }

    @Test
    void refusesIncompleteModels() throws IOException {
        byte[] incomplete = zip(MANIFEST, "cube/model.bbmodel");
        assertThrows(IOException.class, () -> AnimationBundle.read(incomplete));
    }

    @Test
    void loadsAFileRelativeToTheDataFolder(@TempDir Path dir) throws IOException {
        Files.write(dir.resolve("models.zip"), cube());
        var loader = new BundleLoader(dir, warning -> {});
        assertTrue(loader.load("models.zip").models().containsKey("cube"));
        assertTrue(loader.load("").models().isEmpty());
    }

    @Test
    void usesTheCacheWhenTheDownloadFails(@TempDir Path dir) throws IOException {
        List<String> warnings = new ArrayList<>();
        var loader = new BundleLoader(dir, warnings::add);
        String unreachable = "http://127.0.0.1:1/models.zip";
        assertThrows(IOException.class, () -> loader.load(unreachable));

        Files.createDirectories(dir.resolve("animation"));
        Files.write(dir.resolve("animation/bundle.zip"), cube());
        assertTrue(loader.load(unreachable).models().containsKey("cube"));
        assertEquals(1, warnings.size());
    }
}
