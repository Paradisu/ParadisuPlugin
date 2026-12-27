plugins {
    id("net.paradisu.java-conventions")
    alias(libs.plugins.shadow)
    `java-library`
    `eclipse`
}

dependencies {
    implementation(project(":paper"))
    implementation(project(":velocity"))
}

tasks {
    shadowJar {
        // paper-packets uses Mojang's names, which Paper must not try to remap
        manifest.attributes("paperweight-mappings-namespace" to "mojang")
        archiveClassifier.set("")
        archiveFileName.set("ParadisuPlugin.jar")
        // A server may have another copy of these, such as the BetterModel plugin
        listOf("kr.toxicity", "org.redlance", "org.semver4j").forEach { relocate(it, "net.paradisu.libs.$it") }
    }

    build {
        dependsOn(shadowJar)
    }
}

// What `dev start` builds (.mcdevtools/config.toml): the jar, and the sample models, their pack and the Blockbench
// plugin. A broken model is reported but does not stop the network from starting.
val animationSamples = tasks.register<Exec>("animationSamples") {
    val out = ".mcdevtools/.cache/animation"
    // The samples, the integration tests' models, and what `[paradisu.animation] models` in the dev config adds
    val extra = providers.environmentVariable("PARADISU_MODEL_DIRS").orElse("").get()
    val inputs = listOf(".mcdevtools/models", "integration-tests/models") +
        extra.split(File.pathSeparator).filter { it.isNotBlank() }
    commandLine(
        listOf("node", "tools/animation-format/src/cli.ts", "build") +
            inputs.flatMap { listOf("--in", it) } +
            listOf("--pack-out", "$out/pack", "--bundle-out", "$out/bundle.zip", "--zip-out", "$out/models.zip"))
    isIgnoreExitValue = true
}

val blockbenchPlugin = tasks.register<Exec>("blockbenchPlugin") {
    commandLine("pnpm", "--silent", "--filter", "@paradisu/blockbench-plugin", "build")
    isIgnoreExitValue = true
}

tasks.register("devBuild") {
    dependsOn(tasks.shadowJar, animationSamples, blockbenchPlugin)
}
