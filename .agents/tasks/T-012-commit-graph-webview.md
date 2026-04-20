---
id: T-012
title: Commit graph webview panel
status: done
priority: P1
created: 2026-04-19
depends_on:
- T-005
- T-007
labels:
- commit-graph
- ui
task_type: null
epic_id: null
agent: null
model: null
branch: feat/T-012-commit-graph-webview
github_issue: null
github_pr: null
---

## Objective

A VS Code webview panel showing an interactive DAG (directed acyclic graph) of commits with branch/tag labels. This is the primary feature that absorbs Git Graph's abandoned user base.

## Acceptance Criteria

- [ ] Panel opens via `gitextension.openCommitGraph` command
- [ ] Shows last 500 commits by default; loads more on scroll (virtual/windowed rendering)
- [ ] Branch labels shown on correct commits, each branch color-coded
- [ ] Tag labels shown on correct commits
- [ ] Clicking a commit selects it and shows details in a side panel within the webview
- [ ] Graph renders a 500-commit repo in < 1 second
- [ ] Panel title shows repo name
- [ ] `retainContextWhenHidden: true` so panel state persists when tab is backgrounded

## Implementation Plan

1. Create `src/graph/panel.ts` — manages webview lifecycle
2. Create `media/graph/` — HTML + CSS + JS for the webview UI (compiled separately from extension)
3. Data pipeline: extension host → `git log --all --format=... --decorate=full` → parse nodes + edges → `postMessage` to webview
4. Graph layout: greedy lane-packing algorithm
   - Assign each commit a lane (column)
   - A lane is "free" when the commit's child branch ends
   - Result: compact DAG, same approach as Git Graph and GitKraken
5. Rendering: SVG for graph lines and circles (simpler than canvas for hit-testing clicks)
6. Commit detail panel: right side of webview, shows sha/author/date/subject/body/changed files on click
7. Virtual scrolling: only render visible rows + 50 row buffer; fetch more data in batches of 200 as user scrolls

## Technical Notes

- Webview JS is a separate bundle — use esbuild for `media/graph/main.ts` → `media/graph/main.js`
- Use `webview.asWebviewUri()` for all asset URIs (required for CSP compliance)
- `postMessage` / `onmessage` for host ↔ webview communication
- Lane assignment is the hardest part — study the Git Graph open source implementation for reference
- Branch/tag data: parse `--decorate=full` output or run a separate `git for-each-ref` call
