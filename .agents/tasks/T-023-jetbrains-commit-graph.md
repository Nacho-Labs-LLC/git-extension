---
id: T-023
title: JetBrains commit graph tool window
status: ready
priority: P3
created: 2026-04-19
depends_on:
- T-021
labels:
- jetbrains
- commit-graph
task_type: null
epic_id: null
agent: null
model: null
branch: feat/T-023-jetbrains-commit-graph
github_issue: null
github_pr: null
---

## Objective

A tool window in JetBrains IDEs showing the DAG commit graph. Assess whether to extend the existing "Git" log tab or build a standalone panel.

## Acceptance Criteria

- [ ] Commit graph visible in a JetBrains tool window
- [ ] Branch and tag labels shown, color-coded
- [ ] Clicking a commit shows details (sha, author, date, subject, changed files)
- [ ] Right-click context menu: checkout, cherry-pick, revert, reset, create branch, create tag
- [ ] Works in IDEA, WebStorm

## Implementation Plan

1. **Assessment first**: investigate `VcsLogUiCustomizer` and `VcsLogFileHistoryProviderEx` extension points — if JetBrains' built-in Git log can be extended (add columns, context menu items), prefer that over building from scratch
2. If extending built-in: implement `VcsLogCustomizer` to add custom columns and context menu actions
3. If standalone: implement `ToolWindowFactory` with a JPanel using `VcsProjectLog` for data
4. Data access: `ServiceManager.getService(project, VcsProjectLog::class.java)` → `VcsProjectLog.logProviders` → `VcsLogProvider.readAllHashes()`
5. Rendering: JTable with custom cell renderer for graph lanes (Swing `Graphics2D` for lane lines) — or re-use the JCEF (embedded Chromium) approach to render the same webview from T-012

## Technical Notes

- JCEF (JetBrains Chromium Embedded Framework) is available in IntelliJ Platform 2020.2+ — allows embedding the same HTML/JS graph from T-012 inside a JetBrains tool window. This is the fastest path to feature parity.
- JCEF docs: https://plugins.jetbrains.com/docs/intellij/jcef.html
- Check JCEF availability: `JBCefApp.isSupported()` — not all JetBrains IDEs/builds support it
- Marked P3 — complex; ship standalone VS Code extension first
