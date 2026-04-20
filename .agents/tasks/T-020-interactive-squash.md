---
id: T-020
title: Interactive squash UI
status: ready
priority: P3
created: 2026-04-19
depends_on:
- T-012
- T-019
labels:
- git-ops
- squash-amend
task_type: null
epic_id: null
agent: null
model: null
branch: feat/T-020-interactive-squash
github_issue: null
github_pr: null
---

## Objective

Select N commits in the commit graph and squash them into one, with an editor for the combined message. The #1 most-requested feature that neither Git Graph nor GitLens (free) provides. Significant complexity — do last.

## Acceptance Criteria

- [ ] Select 2+ contiguous commits in graph (T-012) → right-click → "Squash selected commits"
- [ ] Non-contiguous selection shows error explaining the constraint
- [ ] Combined commit message editor opens (pre-populated with all selected commit messages)
- [ ] Squash completes successfully on save
- [ ] Graph refreshes after squash
- [ ] Abort option: closing editor without saving cancels the squash

## Implementation Plan

1. Extend graph webview (T-012) to support multi-select (shift+click, ctrl+click)
2. Validate selection: must be contiguous and on same branch — check parent chain
3. Extension host receives `{ type: 'squash', shas: string[] }` from webview
4. Build rebase todo list:
   ```
   pick <oldest-sha> <message>
   squash <next-sha> <message>
   squash <next-sha> <message>
   ...
   ```
5. Write todo to temp file
6. Set `GIT_SEQUENCE_EDITOR=cat` to skip interactive editor, use our todo file
   - Actually: use `GIT_SEQUENCE_EDITOR="cp <todo-file>"` so git uses our prepared todo
7. Run `git rebase -i <parent-of-oldest>` with env overrides
8. For combined message: intercept at `GIT_EDITOR` step — open VS Code untitled doc pre-populated with combined messages, wait for user to save, then write to the file git is waiting on

## Technical Notes

- Rebase with env overrides: `execFile('git', ['rebase', '-i', parentSha], { env: { ...process.env, GIT_SEQUENCE_EDITOR: '...', GIT_EDITOR: '...' } })`
- This is complex because git's interactive rebase is inherently interactive (expects a terminal editor). The `GIT_SEQUENCE_EDITOR` and `GIT_EDITOR` env var approach is the standard way to script it.
- If rebase hits conflicts, git pauses — handle by checking exit code and showing instructions to resolve + `git rebase --continue` or `--abort`
- Marked P3 — ship after all other features are stable
