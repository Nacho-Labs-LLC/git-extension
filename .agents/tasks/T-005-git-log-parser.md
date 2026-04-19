---
id: T-005
title: Git log parser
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
branch: feat/T-005-git-log-parser
github_issue: null
github_pr: null
---

## Objective

TypeScript module that returns structured commit history for a whole repo or a specific file, with pagination support. Powers the commit graph (E3) and file history panel (E4).

## Acceptance Criteria

- [ ] `getLog({ repoRoot, maxCount, skip })` returns correct repo-wide history
- [ ] `getFileLog({ repoRoot, filePath, maxCount, skip })` returns correct file history including across renames (`--follow`)
- [ ] `getCommitDetail(repoRoot, sha)` returns stat summary and full diff text
- [ ] Pagination (`maxCount` + `skip`) works correctly
- [ ] Returns `[]` gracefully for empty repos or paths not in git
- [ ] Unit tested against fixture repo
- [ ] Exported type: `Commit { sha: string, author: string, email: string, timestamp: number, subject: string, body: string, parentShas: string[] }`

## Implementation Plan

1. Create `src/git/log.ts`
2. Format string: `--format="%x00%H%n%an%n%ae%n%at%n%P%n%s%n%b%x01"` — use null byte as record separator, SOH as terminator (avoids issues with newlines in body)
3. Parse records by splitting on `\x00`, then fields by newline
4. `parentShas`: split the `%P` field on space
5. File log: append `--follow -- <file>` to args
6. `getCommitDetail`: `git show --stat --patch <sha>` — return raw string (UI formats it)
7. Tests: verify log, file log (with rename tracking), pagination, single commit detail

## Technical Notes

- `--follow` only works when a `-- <file>` path is specified
- `%P` is empty string for root commits — handle gracefully (parentShas = [])
- Body may contain newlines; the `%x01` terminator approach prevents body content from being parsed as a new record
