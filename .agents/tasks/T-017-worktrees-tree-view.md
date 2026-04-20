---
id: T-017
title: Worktrees tree view
status: ready
priority: P2
created: 2026-04-19
depends_on:
- T-007
labels:
- worktrees
- ui
task_type: null
epic_id: null
agent: null
model: null
branch: feat/T-017-worktrees-tree-view
github_issue: null
github_pr: null
---

## Objective

A tree view in the SCM panel listing all git worktrees with branch, path, and dirty status. GitLens charges $8/mo for this. We give it free.

## Acceptance Criteria

- [ ] All worktrees listed with correct branch name and directory path
- [ ] Main worktree distinguished visually (label or icon)
- [ ] Dirty indicator shown for worktrees with uncommitted changes
- [ ] Locked worktrees show a lock indicator
- [ ] View is in the SCM panel
- [ ] Refresh button in view title bar
- [ ] Clicking a worktree item does nothing (actions via context menu, T-018)

## Worktree Data Shape

From `git worktree list --porcelain`:
```
worktree /path/to/main
HEAD abc123
branch refs/heads/main

worktree /path/to/feature
HEAD def456
branch refs/heads/feature/foo
```

Parse into: `{ path: string, sha: string, branch: string, isMain: boolean, isBare: boolean, isDetached: boolean, isLocked: boolean, isDirty: boolean }`

`isDirty`: run `git -C <worktree-path> status --porcelain` — non-empty output = dirty.

## Implementation Plan

1. Create `src/worktrees/worktreeProvider.ts` implementing `vscode.TreeDataProvider<WorktreeItem>`
2. Contribute view in `package.json`: `contributes.views.scm`, id `gitextension.worktrees`, name `Worktrees`
3. `getWorktrees()`: parse `git worktree list --porcelain` output
4. For each worktree, check dirty status (run in parallel with `Promise.all`)
5. Contribute refresh command in `contributes.viewsWelcome` or view title
6. `getTreeItem`: show branch name as label, path as description, icons for main/dirty/locked

## Technical Notes

- `git worktree list --porcelain` output has blank line between each worktree entry
- Dirty check is an extra subprocess per worktree — cap at 10 worktrees before showing "too many to check" placeholder for dirty status
- Icon options: use `$(git-branch)`, `$(warning)`, `$(lock)` from VS Code's built-in Codicons set
