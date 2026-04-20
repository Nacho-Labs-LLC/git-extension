---
id: T-014
title: Commit graph — search & filter
status: ready
priority: P2
created: 2026-04-19
depends_on:
- T-012
labels:
- commit-graph
- ui
task_type: null
epic_id: null
agent: null
model: null
branch: feat/T-014-commit-graph-search
github_issue: null
github_pr: null
---

## Objective

A search bar in the graph panel to filter commits by message, author, sha, or file path. Matching commits are highlighted rather than hidden, preserving graph context.

## Acceptance Criteria

- [ ] Search input visible in webview header
- [ ] Search by message: `--grep=<query>` (case-insensitive)
- [ ] Search by author: `--author=<query>` (partial, case-insensitive)
- [ ] Search by SHA: client-side prefix match on already-loaded commits
- [ ] Search by file path: `-- <path>` filter
- [ ] Matching commits highlighted; non-matching commits dimmed (not hidden)
- [ ] Search in a 10k-commit repo completes in < 500ms
- [ ] Clear button (×) resets to full graph
- [ ] "No results" empty state shown clearly

## Implementation Plan

1. Add search bar to webview HTML (input + type selector dropdown + clear button)
2. On input change (debounced 300ms): webview sends `{ type: 'search', query, searchType }` to extension host
3. Extension host re-runs `git log --all` with appropriate flags
4. Returns matching sha set to webview
5. Webview dims non-matching nodes (CSS opacity) without removing them from DOM
6. SHA search: purely client-side — filter the already-loaded commit array

## Technical Notes

- `--grep` is case-insensitive by default with `-i` flag; add it
- `--author` accepts regex — escape user input before passing
- File path search requires `-- <path>` at end of command AND no `--all` flag (file path filter doesn't work well with --all for all branches; apply to current branch or prompt user)
- Dimming approach: add CSS class `dimmed` to non-matching SVG elements; matching elements get `highlighted` class with a subtle glow or border
