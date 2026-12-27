plugins {
    alias(libs.plugins.lombok)
    id("net.paradisu.java-conventions")
}

dependencies {
    api(project(":core"))
    implementation(project(":paper-packets"))
    implementation(libs.bundles.cloud.paper)
    implementation(libs.bundles.database)
    implementation(libs.configurate.yaml)
    implementation(libs.java.websocket) {
        // Paper provides SLF4J
        exclude(group = "org.slf4j")
    }
    compileOnly(libs.bundles.adventure.paper)
    compileOnly(libs.paper.api)
    compileOnly(libs.connectorplugin.bukkit)
    compileOnly(libs.luckperms.api)
    // Optional at runtime, so only what is used is compiled against
    compileOnly(libs.traincarts) { isTransitive = false }
    compileOnly(libs.bkcommonlib) { isTransitive = false }
}

description = "paper"
