---
id: T-015
title: File history side panel
status: done
priority: P1
created: 2026-04-19
depends_on:
- T-005
- T-007
labels:
- file-history
- ui
task_type: null
epic_id: null
agent: null
model: null
branch: feat/T-015-file-history-panel
github_issue: null
github_pr: null
---

## Objective

A tree view in the Explorer sidebar showing every commit that touched the current file. Updates as the user switches between files. Clicking a commit opens a diff.

## Acceptance Criteria

- [ ] Panel shows correct commit history for the active file
- [ ] Updates within 500ms when switching between open files
- [ ] Clicking a commit opens a diff editor showing changes to that file in that commit
- [ ] Renames tracked correctly (`--follow` via T-005)
- [ ] Shows "Not a git file" placeholder when active file is outside git
- [ ] Shows loading indicator while fetching
- [ ] Each item shows: sha (short), subject, author, relative date

## Implementation Plan

1. Create `src/history/fileHistoryProvider.ts` implementing `vscode.TreeDataProvider<HistoryItem>`
2. Contribute view in `package.json`: `contributes.views.explorer` with id `gitextension.fileHistory`, name `File History`
3. Listen to `vscode.window.onDidChangeActiveTextEditor` → call `this._onDidChangeTreeData.fire()`
4. `getChildren()`: if no active editor or file not in git → return placeholder item. Else call `getFileLog()` from T-005.
5. `getTreeItem(item)`: return `TreeItem` with label, description (author + relative date), command (`gitextension.openFileCommitDiff`)
6. `openFileCommitDiff` command: uses virtual document provider (T-016) to open `before` and `after` versions, then `vscode.diff`

## Technical Notes

- `TreeDataProvider` must fire `_onDidChangeTreeData` to trigger a refresh — store the `EventEmitter` as a class field
- Show at most 200 commits in the panel (performance); add a "Load more" item if there are more
- `vscode.TreeItemCollapsibleState.None` for all items (flat list, not hierarchical)
- File path for `getFileLog` comes from `vscode.window.activeTextEditor.document.uri.fsPath`
