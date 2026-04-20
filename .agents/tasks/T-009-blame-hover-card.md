---
id: T-009
title: Blame hover card
status: ready
priority: P2
created: 2026-04-19
depends_on:
- T-008
labels:
- blame
- ui
task_type: null
epic_id: null
agent: null
model: null
branch: feat/T-009-blame-hover-card
github_issue: null
github_pr: null
---

## Objective

Hovering over any line in a blamed file pops up a rich hover with full commit details, action links, and optionally a mini diff.

## Acceptance Criteria

- [ ] Hover appears within 300ms on mouse-over of a blamed line
- [ ] Shows: sha (8 chars), author name, email, absolute date, full subject
- [ ] Shows commit body if present (truncated at 300 chars)
- [ ] "View Full Diff" command link opens diff editor for that commit
- [ ] "Copy SHA" command link copies full sha to clipboard
- [ ] Hover does not appear on uncommitted lines
- [ ] Works for all file types (registered on language selector `*`)

## Implementation Plan

1. Create `src/blame/hoverProvider.ts`
2. `languages.registerHoverProvider('*', { provideHover(doc, position) {...} })`
3. Look up blame for `position.line` from cache (T-006)
4. Build `vscode.MarkdownString` with `isTrusted: true`:
   ```
   **a1b2c3d4** — fix: handle null user
   Jane Smith <jane@example.com> · April 19, 2026

   Optional body text here...

   [View Full Diff](command:gitextension.openCommitDiff?...) · [Copy SHA](command:gitextension.copyCommitSha?...)
   ```
5. Command args in links: JSON-encode sha as URI component
6. Register `gitextension.openCommitDiff` and `gitextension.copyCommitSha` commands (T-011 covers command registration)

## Technical Notes

- `isTrusted: true` required for `command:` links in MarkdownString
- Command args must be URI-encoded JSON: `command:gitextension.openCommitDiff?${encodeURIComponent(JSON.stringify({ sha }))}`
- `provideHover` runs on every mouseover — must be fast; blame data comes from cache, no git subprocess
- Return `undefined` (not null) when no blame data — tells VS Code to fall through to other hover providers
