---
id: T-001
title: Scaffold VS Code extension
status: backlog
priority: P1
created: 2026-04-19
depends_on: []
labels:
- setup
- infrastructure
agent: null
model: null
branch: feat/T-001-scaffold-vscode-extension
github_issue: null
github_pr: null
---

## Objective

Create a working TypeScript VS Code extension that activates, shows a hello-world notification, and packages cleanly. This is the foundation every other ticket builds on.

## Acceptance Criteria

- [ ] `pnpm run compile` produces `dist/extension.js` with no TypeScript errors
- [ ] Extension activates in VS Code Extension Development Host without errors
- [ ] `pnpm run package` produces a `.vsix` file that installs cleanly
- [ ] `.vscodeignore` excludes `src/`, `node_modules/`, test files
- [ ] `strict: true` in `tsconfig.json`
- [ ] `extensionDependencies: ["vscode.git"]` in package.json
- [ ] Entry point is `src/extension.ts` exporting `activate` and `deactivate`
- [ ] ESBuild used as bundler (not webpack)
- [ ] Target VS Code engine `^1.85.0`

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
