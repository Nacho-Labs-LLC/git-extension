plugins {
    id("org.jetbrains.intellij.platform") version "2.3.0"
    kotlin("jvm") version "2.0.21"
}

group = "com.gitextension"
version = providers.gradleProperty("pluginVersion")

repositories {
    mavenCentral()
    intellijPlatform {
        defaultRepositories()
    }
}

dependencies {
    intellijPlatform {
        intellijIdeaCommunity(providers.gradleProperty("platformVersion"))
        bundledPlugin("Git4Idea")
        pluginVerifier()
        zipSigner()
        instrumentationTools()
    }
}

intellijPlatform {
    pluginConfiguration {
        version = providers.gradleProperty("pluginVersion")
    }
}

kotlin {
    jvmToolchain(17)
    compilerOptions {
        allWarningsAsErrors = true
    }
}

// ── Sync webview assets from the VS Code extension ────────────────────────────
// The compiled JS and CSS from T-012 are reused verbatim inside the JCEF panel.
// Run `./gradlew syncWebviewAssets` (or just `./gradlew build`) to refresh.
val syncWebviewAssets by tasks.registering(Copy::class) {
    description = "Copy compiled graph webview assets from the VS Code extension into plugin resources."
    from(rootProject.projectDir.resolve("../media/graph")) {
        include("main.js", "style.css")
    }
    into(layout.projectDirectory.dir("src/main/resources/webview"))
}

tasks.named("processResources") {
    dependsOn(syncWebviewAssets)
}
