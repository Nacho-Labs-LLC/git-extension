---
id: T-011
title: Blame commands & keybindings
status: backlog
priority: P1
created: 2026-04-19
depends_on:
- T-001
labels:
- blame
- ux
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

1. Register all commands in `package.json` under `contributes.commands`
2. Register keybindings in `package.json` under `contributes.keybindings` with `when: "editorTextFocus"`
3. Wire command handlers in `src/extension.ts` `activate()` — each handler delegates to the relevant module
4. Guard pattern for non-git files: `if (!resolveRepo(uri)) return;`
5. `openCommitDiff`: `vscode.commands.executeCommand('vscode.diff', beforeUri, afterUri, title)` using git virtual document provider (T-016)

## Technical Notes

- Commands must be registered in both `contributes.commands` (for palette) AND `vscode.commands.registerCommand` (for handler)
- `when` clause `editorTextFocus` ensures keybindings don't fire in other panels
- All disposables returned from `registerCommand` must be pushed to `context.subscriptions`
