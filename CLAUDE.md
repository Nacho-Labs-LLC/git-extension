# Git Extension

Free VS Code extension (+ JetBrains port) replacing GitLens and the abandoned Git Graph.

## What We're Building

| Feature | GitLens | Git Graph | Ours |
|---|---|---|---|
| Inline blame | Free | ❌ | Free |
| Commit graph | $8/mo | Free (abandoned) | Free |
| File history | $8/mo | ❌ | Free |
| Worktrees UI | $8/mo | ❌ | Free |
| Squash/amend | ❌ | ❌ | Free |

## Stack

- **VS Code extension**: TypeScript, VS Code Extension API, ESBuild, pnpm, Mocha
- **JetBrains plugin**: Kotlin, IntelliJ Platform SDK, Gradle, Git4Idea

## Task Board

All tasks live in `.agents/tasks/` as Faber-format markdown files.

**Status values**: `backlog` → `in_progress` → `done`

**Critical path**:
```
T-001 (scaffold) → T-003 (testing) → T-007 (repo resolver)
  → T-004 (blame parser) + T-005 (log parser)
    → T-006 (cache) → T-008 (inline blame) → T-009 (hover card)
  → T-012 (commit graph)
  → T-015 (file history)
```

**Unblocked right now**: T-001, T-002, T-003, T-021

## Commands

- `/implement <T-id>` — implement a task
- `/plan <T-id>` — plan before implementing
- `/test` — run test suite
- `/research <topic>` — look up an API or approach
- `/pickup` — rehydrate context at session start
- `/handoff` — package state for next session

## Agents

| Agent | Use for |
|---|---|
| `vscode-extension-engineer` | Extension API, decorations, providers, webviews |
| `git-data-engineer` | Blame/log parsers, cache, subprocess calls |
| `graph-ui-engineer` | Commit graph DAG, SVG rendering, virtual scroll |
| `jetbrains-plugin-engineer` | Kotlin plugin, Git4Idea API, Gradle |

## Key Rules

- `execFile` only — never `exec` or shell interpolation for git commands
- Debounce all `onDidChangeTextEditorSelection` handlers (100ms min)
- Every `registerX` disposable goes into `context.subscriptions`
- No EDT blocking in JetBrains code — always background thread
- pnpm only (no npm/yarn)

<!-- Faber:MCP -->
## Faber Integration

You have MCP tools provided by the Faber IDE. IMPORTANT: Call the `get_instructions` MCP tool FIRST before doing any work. It provides your session-specific workflow, available tools, and task context.
<!-- /Faber:MCP -->
