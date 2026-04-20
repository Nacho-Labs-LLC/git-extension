---
id: T-018
title: Worktrees — create, delete, open
status: ready
priority: P2
created: 2026-04-19
depends_on:
- T-017
labels:
- worktrees
- git-ops
task_type: null
epic_id: null
agent: null
model: null
branch: feat/T-018-worktrees-crud
github_issue: null
github_pr: null
---

## Objective

Commands to create a new worktree, delete an existing one, and open a worktree in a new VS Code window. Available via right-click on tree items and Command Palette.

## Acceptance Criteria

- [ ] Create worktree for an existing branch: `git worktree add <path> <branch>`
- [ ] Create worktree with new branch: `git worktree add -b <new-branch> <path>`
- [ ] Delete worktree: confirmation dialog → `git worktree remove <path>`
- [ ] Force-delete option offered if worktree is dirty
- [ ] Open worktree: opens in a new VS Code window
- [ ] All operations refresh the tree view (T-017) on completion
- [ ] Available in right-click context menu on tree items AND Command Palette

## Implementation Plan

1. Create `src/worktrees/commands.ts`
2. **Create**: 
   - QuickPick: "Existing branch" or "New branch"
   - If existing: show branch list (`git branch -a`)
   - If new: `showInputBox` for branch name
   - `showInputBox` for directory path (default: sibling of current workspace)
   - Run `git worktree add [-b <branch>] <path> <branch>`
3. **Delete**:
   - Context menu on tree item (right-click → Delete)
   - Show confirmation: `"Delete worktree at <path>? This cannot be undone."`
   - Run `git worktree remove <path>`; if exit non-zero (dirty), offer "Force delete" → `git worktree remove --force <path>`
4. **Open**:
   - Context menu: "Open in New Window"
   - `vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(worktreePath), true)`
5. Register context menu in `package.json`: `contributes.menus["view/item/context"]` with `when: "view == gitextension.worktrees"`

## Technical Notes

- The directory for a new worktree must not already exist — validate and show error if it does
- `git worktree prune` cleans up stale entries after manual deletion — offer this as a separate command
