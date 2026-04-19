---
id: T-021
title: JetBrains plugin scaffold (Kotlin)
status: done
priority: P2
created: 2026-04-19
depends_on: []
labels:
- jetbrains
- setup
task_type: null
epic_id: null
agent: claude-code
model: null
branch: feat/T-021-jetbrains-scaffold
github_issue: null
github_pr: null
---

## Objective

Working IntelliJ Platform plugin that activates in IDEA/WebStorm, shows a hello-world tool window, and packages cleanly. Foundation for T-022 and T-023.

## Acceptance Criteria

- [ ] `./gradlew buildPlugin` produces a `.zip` in `build/distributions/` with no errors
- [ ] Plugin loads in a sandboxed IDE (`./gradlew runIde`) without errors
- [ ] A tool window appears in the IDE
- [ ] Kotlin strict mode enabled, no compilation warnings
- [ ] `plugin.xml` has correct metadata: id, name, vendor, `<depends>com.intellij.modules.platform</depends>`, `<depends>Git4Idea</depends>`
- [ ] `git4idea` added as a Gradle dependency

## Implementation Plan

1. Create `jetbrains/` subdirectory in the repo root (monorepo: VS Code extension + JetBrains plugin side-by-side)
2. Initialize Gradle project with IntelliJ Platform Gradle Plugin v2:
   ```kotlin
   // build.gradle.kts
   plugins {
     id("org.jetbrains.intellij.platform") version "2.x"
     kotlin("jvm") version "2.x"
   }
   intellijPlatform {
     intellijIdeaCommunity("2024.1")
     plugins.add("Git4Idea")
   }
   ```
3. Write `src/main/resources/META-INF/plugin.xml` with a `<toolWindow>` extension point
4. Write a minimal `ToolWindowFactory` in Kotlin
5. Set up `.gitignore` for Gradle build artifacts

## Technical Notes

- IntelliJ Platform Gradle Plugin v2 docs: https://plugins.jetbrains.com/docs/intellij/tools-intellij-platform-gradle-plugin.html
- Git4Idea dependency gives access to `GitHistoryUtils`, `GitAnnotationProvider`, `VcsProjectLog`
- Kotlin `object` (singleton) must NOT be used for plugin.xml-declared classes — let the platform manage lifecycle via constructor
- Target IDEA 2024.1+ (build 241) — wide install base, supports Kotlin K2 mode
