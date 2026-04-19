---
id: T-011
title: Blame commands & keybindings
status: done
priority: P1
created: 2026-04-19
depends_on:
- T-001
labels:
- blame
- ux
task_type: null
epic_id: null
agent: null
model: null
branch: feat/T-011-blame-commands
github_issue: null
github_pr: null
---

## Objective

Register all blame-related commands and provide default keybindings. All commands must appear in Command Palette under a `Git:` prefix.

## Acceptance Criteria

- [ ] All six commands registered and appear in Command Palette
- [ ] Keybindings work when editor has focus
- [ ] Commands are no-ops (no error thrown) when file is not in a git repo
- [ ] `gitextension.toggleInlineBlame` toggles T-008 decoration
- [ ] `gitextension.toggleGutterBlame` toggles T-010 decoration
- [ ] `gitextension.copyCommitSha` copies sha of line under cursor to clipboard
- [ ] `gitextension.openCommitDiff` opens VS Code diff editor for the commit
- [ ] `gitextension.openFileAtCommit` opens read-only virtual document (T-016)

## Commands

| Command ID | Title | Default Keybinding |
|---|---|---|
| `gitextension.toggleInlineBlame` | Git: Toggle Inline Blame | `Alt+B` |
| `gitextension.toggleGutterBlame` | Git: Toggle Gutter Blame | `Alt+Shift+B` |
| `gitextension.copyCommitSha` | Git: Copy Commit SHA | — |
| `gitextension.openCommitDiff` | Git: Open Commit Diff | — |
| `gitextension.openFileAtCommit` | Git: Open File at Commit | — |
| `gitextension.openCommitGraph` | Git: Open Commit Graph | — |

## Implementation Plan

1. Carry T-001 scaffold onto this branch (cherry-pick 73632df) — gives us package.json, tsconfig, esbuild, src/extension.ts, etc. Note the carry commit in the commit message so it collapses into the merge when T-001 lands.
2. `pnpm install` to restore node_modules.
3. Edit `package.json`:
   - Add 6 entries to `contributes.commands` (all with `Git:` category prefix)
   - Add 2 entries to `contributes.keybindings` for toggleInlineBlame (Alt+B) and toggleGutterBlame (Alt+Shift+B) with `when: "editorTextFocus"`
   - Keep `activationEvents: ["onStartupFinished"]` from scaffold so commands register eagerly
4. Create `src/commands/blameCommands.ts`:
   - Export `registerBlameCommands(context)` returning disposables
   - Define internal registries for toggles/providers so T-008/T-010/T-016/T-012 plug in later without breaking this branch
   - Guard pattern: `resolveRepoForUri(uri)` uses the built-in vscode.git API (no T-007 dependency) so non-git files no-op
   - `toggleInlineBlame` / `toggleGutterBlame`: flip a boolean, update a VS Code context key (`gitextension.inlineBlame.enabled` / `gitextension.gutterBlame.enabled`), and fire an EventEmitter that T-008/T-010 subscribe to
   - `copyCommitSha`: use active editor + current line → run `git blame -L N,N --porcelain -- <file>` via execFile, parse first token as sha, copy to clipboard via `vscode.env.clipboard.writeText`; on failure show info message and return (no throw)
   - `openCommitDiff`: blame current line to get sha, open `vscode.diff` between `git:` URIs built with vscode.git's `toGitUri` helper (sha^ vs sha); catch failures
   - `openFileAtCommit`: blame current line for sha, open `vscode.workspace.openTextDocument` for the git: URI — this matches T-016's contract; no-op if blame fails
   - `openCommitGraph`: `vscode.commands.executeCommand('gitextension.commitGraph.reveal')` wrapped in try/catch — T-012 will register the actual view later
5. Wire `registerBlameCommands(context)` into `src/extension.ts activate()`.
6. Add `gitextension.inlineBlame.enabled` / `gitextension.gutterBlame.enabled` to `contributes.configuration` (so the initial context key state is persisted per-workspace).
7. Verify: `pnpm run compile` (no TS errors), `pnpm run package` produces a vsix, manually check Command Palette listing via the Extension Development Host launch config.
8. Commit with `feat(blame): register blame commands and keybindings (T-011)` plus a separate `chore(scaffold): carry T-001 scaffold onto T-011 branch` commit.

## Technical Notes

- Commands must be registered in both `contributes.commands` (for palette) AND `vscode.commands.registerCommand` (for handler)
- `when` clause `editorTextFocus` ensures keybindings don't fire in other panels
- All disposables returned from `registerCommand` must be pushed to `context.subscriptions`
