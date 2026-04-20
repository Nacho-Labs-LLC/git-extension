---
id: T-019
title: Amend last commit
status: ready
priority: P2
created: 2026-04-19
depends_on:
- T-007
labels:
- git-ops
- squash-amend
task_type: null
epic_id: null
agent: null
model: null
branch: feat/T-019-amend-last-commit
github_issue: null
github_pr: null
---

## Objective

A command to amend the last commit — edit message and/or include staged changes. Neither Git Graph nor GitLens free provides this. Direct competitive advantage.

## Acceptance Criteria

- [ ] `showInputBox` pre-populated with current last commit subject + body
- [ ] Amend updates commit with new message on confirm
- [ ] Staged changes are included in the amended commit
- [ ] Warning shown if commit is already on a remote (user not blocked, just warned)
- [ ] Error shown with git stderr on failure
- [ ] No-op if working directory has no last commit (empty repo)

## Implementation Plan

1. Create `src/ops/amend.ts`
2. Command: `gitextension.amendLastCommit`
3. Fetch current message: `git log -1 --format=%B` (full message including body)
4. Check if pushed: `git log @{u}..HEAD --oneline 2>/dev/null` — if empty output, commit is already on remote. Show warning: `"This commit has already been pushed. Amending will require a force push."`
5. `showInputBox` with current message as `value`, multi-line via `prompt` (VS Code input box is single-line — consider opening an untitled document for multi-line edit instead)
6. On confirm: `git commit --amend -m "<new message>"` (includes staged changes automatically)
7. On cancel: no-op

## Technical Notes

- VS Code `showInputBox` is single-line — for multi-line commit messages, consider: open an untitled text document, let user edit, then read it back. This is the pattern GitLens uses internally.
- `git commit --amend --no-edit` keeps existing message — use when user confirms without changing the message
- Alternative for including only message change (no staged): `git commit --amend --no-edit` vs `git commit --amend -m <msg>` — the latter replaces message; former keeps it
