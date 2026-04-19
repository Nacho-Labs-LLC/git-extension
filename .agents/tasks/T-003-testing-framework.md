---
id: T-003
title: Testing framework setup
status: done
priority: P1
created: 2026-04-19
depends_on:
- T-001
labels:
- setup
- testing
task_type: null
epic_id: null
agent: null
model: null
branch: feat/T-003-testing-framework
github_issue: null
github_pr: null
---

## Objective

Mocha + VS Code test runner configured so `pnpm test` runs unit tests in the extension host. Establish a fixture git repo for data-layer tests.

## Acceptance Criteria

- [ ] `pnpm test` runs and exits 0
- [ ] At least one real assertion passes (not just "no error")
- [ ] Test runner works in CI (T-002) in headless mode
- [ ] `fixtures/` directory contains a small bare git repo for data-layer tests
- [ ] Test files follow `src/test/**/*.test.ts` pattern

## Implementation Plan

1. Install `@vscode/test-electron`, `mocha`, `@types/mocha`
2. Create `src/test/runTests.ts` entry point using `@vscode/test-electron`
3. Create `src/test/suite/index.ts` as Mocha root
4. Write smoke test: extension activates without throwing
5. Create `fixtures/` with a tiny git repo (5-10 commits, a few files, one rename)
   - Use `git init`, `git commit` in a setup script so it's reproducible
6. Document how to add new test files

## Technical Notes

- For headless CI: use `--extensionDevelopmentPath` and `--extensionTestsPath` flags
- Fixture repo should be committed (it's just a bare `.git` folder, small)
- Alternative: consider Vitest for pure unit tests (no extension host needed) + `@vscode/test-electron` only for integration tests
