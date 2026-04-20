---
id: T-010
title: Gutter blame (all lines)
status: ready
priority: P2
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
branch: feat/T-010-gutter-blame
github_issue: null
github_pr: null
---

## Objective

A togglable mode that shows blame author + date in the gutter for every line in the file, with commits color-coded by sha.

## Acceptance Criteria

- [ ] All lines show author + relative date when gutter blame is toggled on
- [ ] Lines from the same commit share a hue (color-coded by sha)
- [ ] Toggling off removes all gutter decorations completely
- [ ] Rendering a 1000-line file takes < 200ms
- [ ] Single `setDecorations` call per decoration type (not one per line)
- [ ] Togglable via `gitextension.toggleGutterBlame` command (T-011)

## Implementation Plan

1. Create `src/blame/gutterBlame.ts`
2. Render strategy: group lines by sha → one decoration type per unique sha (share color) → one `setDecorations` call per type
3. `before` render option with `contentText`, fixed `width: 12ch`, `color` per sha
4. Sha-to-color mapping: hash the sha string into HSL hue (0-360), use fixed saturation/lightness that works on both light and dark themes (e.g., `hsl(<hue>, 60%, 50%)`)
5. Author display: truncate to 10 chars, pad to consistent width so column aligns
6. Cap decoration types at 50 unique shas per file — group older/less-frequent shas into a "neutral" bucket to avoid creating too many decoration types
7. Performance: use `Promise.all` for any async work; apply all decorations synchronously after data is ready

## Technical Notes

- `before` render option adds text before line content (inside gutter area if width is set correctly)
- Creating too many `TextEditorDecorationType` instances is expensive — share types across files for the same sha where possible (use a module-level sha→type map)
- Must dispose all decoration types on `deactivate()` and when toggled off
