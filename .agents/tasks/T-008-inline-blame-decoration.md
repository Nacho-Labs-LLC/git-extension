---
id: T-008
title: Current-line blame decoration
status: done
priority: P1
created: 2026-04-19
depends_on:
- T-006
- T-011
labels:
- blame
- ui
task_type: null
epic_id: null
agent: null
model: null
branch: feat/T-008-inline-blame-decoration
github_issue: null
github_pr: null
---

## Objective

When the cursor is on a line, show blame info at the end of that line in muted text: `Jane Smith, 3 days ago · fix: handle null user`. This is the signature feature — the primary differentiator from Git Graph.

## Acceptance Criteria

- [ ] Blame text appears at end of current line within 150ms of cursor move
- [ ] Text is visually muted (uses `editorCodeLens.foreground` theme color)
- [ ] Shows: author name + relative date + commit subject (truncated at 60 chars)
- [ ] Shows nothing for uncommitted changes (`isUncommitted: true`)
- [ ] Decoration clears when switching to a non-git file
- [ ] Togglable via `gitextension.toggleInlineBlame` command (T-011)
- [ ] Enabled by default

## Implementation Plan

1. Create `src/blame/inlineDecoration.ts`
2. `createTextEditorDecorationType({ after: { margin: '0 0 0 2em', color: new ThemeColor('editorCodeLens.foreground') } })`
3. Listen to `vscode.window.onDidChangeTextEditorSelection` — debounce 100ms
4. On change: get active line → look up blame from cache (T-006) → set decoration
5. Relative time util: `src/utils/time.ts` — no external library. Thresholds: < 1min → "just now", < 1hr → "N minutes ago", < 24hr → "N hours ago", < 7d → "N days ago", < 30d → "N weeks ago", else → "MMM D, YYYY"
6. Truncate subject at 60 chars with ellipsis
7. Clear decoration on `onDidChangeActiveTextEditor` when new file is not in git

## Technical Notes

- `after` render option adds text after the line's content (not in gutter)
- `isWholeLine: false` — only decorate the specific line, not the full line background
- Do not use `before` — that shifts code rightward
- Decoration type should be created once in `activate()` and reused (creating per-update causes flicker)
