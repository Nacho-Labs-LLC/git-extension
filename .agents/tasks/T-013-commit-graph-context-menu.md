---
id: T-013
title: Commit graph — context menu operations
status: ready
priority: P2
created: 2026-04-19
depends_on:
- T-012
labels:
- commit-graph
- git-ops
task_type: null
epic_id: null
agent: null
model: null
branch: feat/T-013-commit-graph-context-menu
github_issue: null
github_pr: null
---

## Objective

Right-clicking a commit in the graph offers the six most common Git operations. This is what Git Graph does well — match it.

## Acceptance Criteria

- [ ] Right-click on any commit shows context menu
- [ ] All six operations available: checkout, create branch, cherry-pick, revert, reset (soft/mixed/hard), create tag
- [ ] Reset shows a VS Code QuickPick to select reset type before executing
- [ ] Success shows VS Code information message
- [ ] Failure shows error message with git stderr
- [ ] Graph refreshes automatically after each operation

## Operations

| Operation | Git Command |
|---|---|
| Checkout commit | `git checkout <sha>` (detached HEAD) |
| Create branch at commit | `git checkout -b <name> <sha>` (prompt for name) |
| Cherry-pick | `git cherry-pick <sha>` |
| Revert | `git revert <sha> --no-edit` |
| Reset to commit | `git reset --soft/--mixed/--hard <sha>` |
| Create tag | `git tag <name> <sha>` (prompt for name) |

## Implementation Plan

1. Webview sends `{ type: 'contextMenu', sha, x, y }` message to extension host on right-click
2. Extension host shows VS Code QuickPick with operation list
3. For "Reset": show nested QuickPick for reset type (soft / mixed / hard)
4. For "Create branch" and "Create tag": show `vscode.window.showInputBox` for name
5. Execute git operation via `execFile` in repo root
6. On success: `postMessage({ type: 'refresh' })` to webview → webview re-fetches graph data
7. On failure: `vscode.window.showErrorMessage(stderr)`

## Technical Notes

- Do not use `vscode.git` API for these — it doesn't expose all operations
- Cherry-pick may produce conflicts — detect exit code 1 with "CONFLICT" in stdout and show appropriate message with instructions to resolve
- Revert with `--no-edit` skips the commit message editor; if that's undesirable, use a virtual document approach (complex — defer)
