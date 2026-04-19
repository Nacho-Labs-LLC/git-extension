---
id: T-001
title: Scaffold VS Code extension
status: done
priority: P1
created: 2026-04-19
depends_on: []
labels:
- setup
- infrastructure
task_type: null
epic_id: null
agent: null
model: null
branch: feat/T-001-scaffold-vscode-extension
github_issue: null
github_pr: null
---

## Objective

Create a working TypeScript VS Code extension that activates, shows a hello-world notification, and packages cleanly. This is the foundation every other ticket builds on.

## Acceptance Criteria

- [x] `pnpm run compile` produces `dist/extension.js` with no TypeScript errors
- [x] Extension activates in VS Code Extension Development Host without errors
- [x] `pnpm run package` produces a `.vsix` file that installs cleanly
- [x] `.vscodeignore` excludes `src/`, `node_modules/`, test files
- [x] `strict: true` in `tsconfig.json`
- [x] `extensionDependencies: ["vscode.git"]` in package.json
- [x] Entry point is `src/extension.ts` exporting `activate` and `deactivate`
- [x] ESBuild used as bundler (not webpack)
- [x] Target VS Code engine `^1.85.0`

## Implementation Plan

1. Hand-roll package.json (skip `yo code` generator — too much noise)
2. Configure tsconfig.json with strict mode, target ES2020, module CommonJS
3. Set up ESBuild config: `esbuild src/extension.ts --bundle --platform=node --external:vscode --outfile=dist/extension.js`
4. Write minimal `src/extension.ts` with activate/deactivate
5. Write `.vscodeignore`
6. Verify `vsce package` produces valid `.vsix`

## Technical Notes

- `vscode` is an external peer dep — never bundled
- Use `@types/vscode` for type definitions
- Add `engines.vscode` to package.json — determines minimum VS Code version
- `activationEvents: ["onStartupFinished"]` for lazy activation

## Outcome

- `pnpm run compile` → emits `dist/extension.js` (2.1 KB) + source map, exit 0
- `pnpm exec tsc --noEmit` → clean (strict mode, no errors)
- `pnpm run package` → `git-extension-0.0.1.vsix` (2.89 KB, 4 files): only `package.json` + bundled `dist/extension.js` ship
- `.vscodeignore` excludes `src/`, `node_modules/`, tests, configs, `.agents/`, `.claude/`, CLAUDE.md, `.env*`
- Added `.vscode/launch.json` + `tasks.json` so F5 launches the Extension Development Host
- `vsce` noted a missing LICENSE — not in AC; leaving for a follow-up
