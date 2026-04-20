---
id: T-024
title: Publish to JetBrains Marketplace
status: ready
priority: P3
created: 2026-04-19
depends_on:
- T-022
- T-023
labels:
- jetbrains
- release
task_type: null
epic_id: null
agent: null
model: null
branch: feat/T-024-jetbrains-publish
github_issue: null
github_pr: null
---

## Objective

Plugin published to JetBrains Marketplace with correct metadata, screenshots, changelog, and CI auto-publish on tag. Revenue path: paid one-time or annual (JetBrains Marketplace handles payment).

## Acceptance Criteria

- [ ] Plugin visible and installable from JetBrains Marketplace
- [ ] CI auto-publishes on version tag via `./gradlew publishPlugin`
- [ ] All required metadata: description (HTML), change-notes, version, vendor, category
- [ ] At least 3 screenshots: inline blame, commit graph, worktrees
- [ ] Passes JetBrains automated plugin verification (`./gradlew verifyPlugin`)
- [ ] Pricing configured in Marketplace vendor account

## Implementation Plan

1. Create Marketplace vendor account at plugins.jetbrains.com
2. Fill `plugin.xml` metadata: `<description>` (HTML, 40-500 chars), `<change-notes>`, `<vendor>`
3. Add `publishPlugin` configuration to `build.gradle.kts`:
   ```kotlin
   intellijPlatform {
     publishing {
       token.set(System.getenv("PUBLISH_TOKEN"))
     }
   }
   ```
4. Create GitHub Actions workflow `.github/workflows/publish-jetbrains.yml` — trigger on `v*` tags, publish to Marketplace
5. Take screenshots in a real IDE (not mocked)
6. Run `./gradlew verifyPlugin` locally before first publish — fixes compatibility issues upfront
7. Set pricing in Marketplace vendor dashboard (one-time or annual subscription)

## Technical Notes

- Plugin verification checks compatibility with target IDE versions — run it early
- `PUBLISH_TOKEN` stored as GitHub Actions secret
- JetBrains review process takes 1-3 business days for first submission
- Consider offering a free trial period (30 days is standard on the Marketplace)
