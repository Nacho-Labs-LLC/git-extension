---
id: T-022
title: JetBrains inline blame inlay
status: ready
priority: P2
created: 2026-04-19
depends_on:
- T-021
labels:
- jetbrains
- blame
task_type: null
epic_id: null
agent: null
model: null
branch: feat/T-022-jetbrains-inline-blame
github_issue: null
github_pr: null
---

## Objective

End-of-line blame annotation in the JetBrains editor. Same UX as T-008 but implemented via IntelliJ Platform's inlay hints API. Works across IDEA, WebStorm, PyCharm, GoLand (same platform).

## Acceptance Criteria

- [ ] Blame annotation appears at end of caret line in any JetBrains IDE editor
- [ ] Shows: author + relative date + commit subject
- [ ] Uses IDE theme colors (not hardcoded)
- [ ] Updates on caret move (within 150ms)
- [ ] Togglable via an IDE Action registered in `plugin.xml`
- [ ] No annotation shown for uncommitted lines
- [ ] Works in IDEA, WebStorm, PyCharm

## Implementation Plan

1. Create `BlameInlayHintsProvider` implementing `InlayHintsProvider<NoSettings>`
2. Access blame data: `GitAnnotationProvider(project).annotate(virtualFile, null, indicator)` returns `FileAnnotation`
3. `FileAnnotation.getLineRevisionNumber(lineIndex)` → `VcsRevisionNumber`
4. `FileAnnotation.getAuthor(lineIndex)` → author string
5. Listen to caret changes: `editor.caretModel.addCaretListener { updateHints() }`
6. Register in `plugin.xml`:
   ```xml
   <codeInsight.inlayProvider language="" implementationClass="...BlameInlayHintsProvider"/>
   ```
7. Toggle via `ToggleAction` registered in `<actions>` section, bound to a keymap shortcut

## Technical Notes

- `GitAnnotationProvider.annotate()` is a blocking call — run on a background thread (`ApplicationManager.application.executeOnPooledThread`)
- Never call git operations on the Event Dispatch Thread (EDT) — will freeze the IDE
- IntelliJ's `FileAnnotation` object caches blame data internally — call `annotate()` once per file, not per line
- GitToolBox plugin (open source: https://github.com/zielu/GitToolBox) is a reference implementation — study its blame provider
