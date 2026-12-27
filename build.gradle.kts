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
