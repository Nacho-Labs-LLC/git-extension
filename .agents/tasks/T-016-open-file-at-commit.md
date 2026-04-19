---
id: T-016
title: Open file at commit (virtual document provider)
status: backlog
priority: P1
created: 2026-04-19
depends_on:
- T-007
labels:
- file-history
- git-data
agent: null
model: null
branch: feat/T-016-open-file-at-commit
github_issue: null
github_pr: null
---

## Objective

A virtual document provider that serves file content at any git commit as a read-only document. Used by file history (T-015), hover card (T-009), and commit diff views (T-013).

## Acceptance Criteria

- [ ] `gitfile://<repoRoot>/<sha>/<relativePath>` URI opens file content at that sha
- [ ] Document is read-only (no dirty indicator, no save prompt)
- [ ] Syntax highlighting works (language detected from file extension)
- [ ] Two versions can be opened and diffed side-by-side
- [ ] Used by `vscode.diff` command for commit diffs
- [ ] Gracefully returns empty document if sha or path is invalid

## Implementation Plan

1. Create `src/git/virtualDocumentProvider.ts`
2. Implement `vscode.TextDocumentContentProvider` interface with `provideTextDocumentContent(uri)`
3. Parse URI: scheme `gitfile`, authority = repo root (encoded), path = `/<sha>/<relative-path>`
4. Run `git show <sha>:<relative-path>` in repo root → return stdout as string
5. Register in `activate()`: `vscode.workspace.registerTextDocumentContentProvider('gitfile', provider)`
6. Helper `makeGitFileUri(repoRoot, sha, relativePath): vscode.Uri` for consumers to build URIs cleanly
7. `openCommitDiff(repoRoot, sha, filePath)`: compute parent sha (`git rev-parse <sha>^`), build two URIs, call `vscode.commands.executeCommand('vscode.diff', beforeUri, afterUri, title)`

## Technical Notes

- URI authority and path components must be encoded with `encodeURIComponent` — slashes in paths need careful handling
- `git show <sha>:<path>` exits non-zero for binary files or missing paths — catch and return empty string
- For the root commit, `<sha>^` fails — handle by using the empty tree sha `4b825dc642cb6eb9a060e54bf8d69288fbee4904` as the "before"
- Language detection: VS Code auto-detects from file extension when you set the URI's path correctly
