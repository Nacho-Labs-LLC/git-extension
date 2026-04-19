---
id: T-004
title: Git blame parser
status: ready
priority: P1
created: 2026-04-19
depends_on:
- T-003
- T-007
labels:
- git-data
- core
task_type: null
epic_id: null
agent: null
model: null
branch: feat/T-004-git-blame-parser
github_issue: null
github_pr: null
---

## Objective

TypeScript module that runs `git blame --porcelain` on a file and returns structured per-line blame data. This is the foundation for all inline blame features (E2).

## Acceptance Criteria

- [ ] Returns correct author/sha/summary for each line of a fixture file
- [ ] Returns empty array for untracked files (no throw)
- [ ] Returns empty array for binary files (no throw)
- [ ] No shell injection possible — file path passed as argument, never interpolated
- [ ] Unit tested against the fixture git repo from T-003
- [ ] Exported type: `BlameEntry { line: number, sha: string, author: string, email: string, timestamp: number, summary: string, isUncommitted: boolean }`

## Implementation Plan

1. Create `src/git/blame.ts`
2. Shell out using `child_process.execFile` (not `exec`) — avoids shell injection
3. Parse `--porcelain` output: each block starts with `<sha> <orig> <final> <count>`, followed by key-value lines, then tab-prefixed content
4. Handle uncommitted lines: sha `0000000000000000000000000000000000000000` → `isUncommitted: true`
5. Handle binary files: git outputs `binary file ... not shown` — catch and return `[]`
6. Handle untracked files: `execFile` exits non-zero — catch ENOENT/non-zero exit, return `[]`
7. Unit tests against fixture repo

## Technical Notes

- `git blame --porcelain` format reference: https://git-scm.com/docs/git-blame#_the_porcelain_format
- Working directory for `execFile` must be the repo root (use T-007 resolver)
- Porcelain format repeats the commit header only on first occurrence of each sha — parser must carry state across lines
