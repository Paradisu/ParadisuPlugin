// The only module that compiles against Minecraft's own classes. It is built for exactly the version of paper-api.
plugins {
    id("net.paradisu.java-conventions")
    alias(libs.plugins.paperweight)
}

dependencies {
    paperweight.paperDevBundle(libs.versions.paper.api.get())
}

description = "paper-packets"
