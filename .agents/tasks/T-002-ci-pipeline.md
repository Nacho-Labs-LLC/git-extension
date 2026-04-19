---
id: T-002
title: CI pipeline (GitHub Actions)
status: ready
priority: P1
created: 2026-04-19
depends_on:
- T-001
labels:
- setup
- ci
task_type: null
epic_id: null
agent: null
model: null
branch: feat/T-002-ci-pipeline
github_issue: null
github_pr: null
---

## Objective

On every push and PR: typecheck, lint, run tests, produce a `.vsix` artifact. Failing CI blocks merge.

## Acceptance Criteria

- [ ] Workflow runs on `push` to `main` and all PRs
- [ ] Fails fast if TypeScript compilation fails
- [ ] Fails fast if tests fail
- [ ] `.vsix` artifact uploaded and downloadable from every successful Actions run
- [ ] No secrets required for the build workflow
- [ ] Uses pnpm throughout (not npm/yarn)
- [ ] Node 20.x

## Implementation Plan

1. Create `.github/workflows/ci.yml`
2. Steps: checkout → setup-node (20) → pnpm/action-setup → pnpm install → pnpm typecheck → pnpm test → pnpm package
3. Use `actions/upload-artifact` to expose the `.vsix`
4. Add branch protection rule notes in README (manual step for repo owner)

## Technical Notes

- `vsce package --no-dependencies` — dependencies are bundled by ESBuild, no need to ship node_modules
- Headless test runner needs `xvfb-run` on Linux if using `@vscode/test-electron`; consider unit-only CI tests that don't need an X display
