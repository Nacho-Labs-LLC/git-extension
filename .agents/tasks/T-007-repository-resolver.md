---
id: T-007
title: Repository resolver
status: backlog
priority: P1
created: 2026-04-19
depends_on:
- T-001
labels:
- git-data
- core
agent: null
model: null
branch: feat/T-007-repository-resolver
github_issue: null
github_pr: null
---

## Objective

Given a `vscode.Uri`, return the git repository root. Handle multi-root workspaces and submodules.

## Acceptance Criteria

- [ ] Correctly resolves root for a file in a single-repo workspace
- [ ] Correctly resolves root for each repo in a multi-root workspace
- [ ] Returns `null` for files outside any git repo (no throw)
- [ ] Handles git submodules (returns submodule root, not parent root)
- [ ] Unit tested
- [ ] Exported: `resolveRepo(uri: vscode.Uri): string | null`

## Implementation Plan

1. Create `src/git/repo.ts`
2. Primary: use `vscode.git` API — `gitExtension.getAPI(1).getRepository(uri)?.rootUri.fsPath`
3. Fallback (for unsupported URI schemes): walk up directory tree looking for `.git` entry (file or directory — both valid for submodules and worktrees)
4. For submodules: `.git` may be a file (not a dir) containing `gitdir: ../...` — resolve that path
5. Cache resolved roots in a `WeakMap<vscode.Uri, string | null>` to avoid repeated filesystem walks

## Technical Notes

- `vscode.git` API requires `extensionDependencies: ["vscode.git"]` in package.json
- Submodule `.git` is a file, not a directory — `fs.statSync` to distinguish
- Worktrees also use `.git` files pointing to the main worktree's `.git/worktrees/<name>` dir
