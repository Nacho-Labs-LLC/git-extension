---
id: T-016
title: Open file at commit (virtual document provider)
status: done
priority: P1
created: 2026-04-19
depends_on:
- T-007
labels:
- file-history
- git-data
task_type: null
epic_id: null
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

## Implementation Plan

### Overview

The virtual document provider registers a custom `gitfile:` URI scheme with VS Code. When any code opens a `gitfile:` URI, VS Code calls our provider's `provideTextDocumentContent()` which runs `git show <sha>:<relPath>` and returns the file content as a string. The document is read-only (VS Code enforces this for non-`file:` scheme documents).

---

### File to create: `src/git/virtualDocumentProvider.ts`

**Exports:**
- `class GitFileProvider implements vscode.TextDocumentContentProvider`
- `function makeGitFileUri(repoRoot, sha, relativePath): vscode.Uri`
- `function openCommitDiff(repoRoot, sha, filePath): Promise<void>`

**URI design:**

```
gitfile://<encodeURIComponent(repoRoot)>/<sha>/<posix-relative-path>
```

- Scheme: `gitfile`  
- Authority: `encodeURIComponent(repoRoot)` — handles Windows drive letters (`C:` → `C%3A`) and backslashes  
- Path: `/<sha>/<relativePath>` — posix-normalized (replace `path.sep` → `/`)  
- Construction: use `vscode.Uri.parse()` with a manually built string to control encoding exactly  
- Decoding in provider: `uri.authority` is already decoded by VS Code's URI parser → `repoRoot`

```ts
export function makeGitFileUri(repoRoot: string, sha: string, relativePath: string): vscode.Uri {
  const posixRel = relativePath.split(path.sep).join('/');
  const encodedRoot = encodeURIComponent(repoRoot);
  // uri.authority will be decoded by VS Code's Uri.parse() → repoRoot
  return vscode.Uri.parse(`gitfile://${encodedRoot}/${sha}/${posixRel}`);
}
```

**Provider implementation:**

```ts
export class GitFileProvider implements vscode.TextDocumentContentProvider {
  async provideTextDocumentContent(uri: vscode.Uri): Promise<string> {
    // uri.authority is decoded by VS Code's Uri.parse()
    const repoRoot = uri.authority;
    const parts = uri.path.replace(/^\//, '').split('/');
    const sha = parts[0] ?? '';
    const relativePath = parts.slice(1).join('/');

    if (!sha || !relativePath || !repoRoot) return '';

    try {
      const { stdout } = await execFileAsync(
        'git',
        ['-C', repoRoot, 'show', `${sha}:${relativePath}`],
        { windowsHide: true, maxBuffer: 16 * 1024 * 1024 },
      );
      return stdout;
    } catch {
      return '';  // binary file, missing path, invalid sha — all safe no-ops
    }
  }
}
```

**`openCommitDiff` helper:**

```ts
const EMPTY_TREE_SHA = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';

export async function openCommitDiff(repoRoot: string, sha: string, filePath: string): Promise<void> {
  const relPath = path.relative(repoRoot, filePath).split(path.sep).join('/');
  
  // Resolve parent sha; null means root commit → use empty tree
  let parentSha: string | null = null;
  try {
    const { stdout } = await execFileAsync(
      'git', ['-C', repoRoot, 'rev-parse', '--verify', `${sha}^`],
      { windowsHide: true, maxBuffer: 64 * 1024 },
    );
    parentSha = stdout.trim() || null;
  } catch {
    // Root commit — parent is the empty tree
  }

  const beforeSha = parentSha ?? EMPTY_TREE_SHA;
  const beforeUri = makeGitFileUri(repoRoot, beforeSha, relPath);
  const afterUri  = makeGitFileUri(repoRoot, sha, relPath);
  const title = `${path.basename(filePath)} @ ${sha.slice(0, 7)}`;

  await vscode.commands.executeCommand('vscode.diff', beforeUri, afterUri, title);
}
```

---

### Registration in `src/extension.ts`

Add after existing registrations:

```ts
import { GitFileProvider } from './git/virtualDocumentProvider';

// T-016: virtual document provider for gitfile: URIs
const gitFileProvider = new GitFileProvider();
context.subscriptions.push(
  vscode.workspace.registerTextDocumentContentProvider('gitfile', gitFileProvider),
);
```

No `package.json` changes needed — `TextDocumentContentProvider` is purely programmatic.

---

### Update `src/commands/blameCommands.ts`

The existing `openFileAtCommit()` and `openCommitDiff()` use `api.toGitUri()` (vscode.git's built-in scheme). After T-016 lands, update these to use `makeGitFileUri` / `openCommitDiff` from our provider instead, removing the `vscode.git` API dependency for URI construction.

---

### Tests: `src/git/virtualDocumentProvider.test.ts`

Follow the project's `node:test` pattern (same as `blame.test.ts`):

1. **Pure unit tests (no subprocess)**
   - `makeGitFileUri(repoRoot, sha, relPath)` round-trips correctly
   - Windows paths with drive letters encode/decode without corruption
   - `uri.scheme === 'gitfile'`
   - SHA is first segment of decoded path
   - Relative path reconstructed correctly for nested paths

2. **Integration tests** (against temp git repo, same pattern as `blame.test.ts`)
   - `provideTextDocumentContent()` returns correct file content for a known sha
   - Returns `''` for an invalid sha
   - Returns `''` for a path that doesn't exist at the given sha
   - Root commit handled correctly (no crash on `<sha>^`)

---

### Edge cases to handle

| Case | Behavior |
|---|---|
| Binary file | `git show` exits non-zero → return `''` |
| Invalid SHA | `git show` exits non-zero → return `''` |
| Path missing at that commit | `git show` exits non-zero → return `''` |
| Root commit diff | parentSha = null → use `EMPTY_TREE_SHA` (`4b825dc...`) |
| Windows paths in repoRoot | `encodeURIComponent` handles `:` and `\` |
| File at repo root | `parts.slice(1).join('/')` → single segment, works correctly |

---

### Read-only enforcement

VS Code automatically treats non-`file:` scheme documents as read-only — no dirty indicator, no save prompt. No extra work needed. Language detection is automatic from the file extension in the URI path.

---

### Dependency on T-007

T-007 (repo resolver) is already implemented (`src/git/repo.ts`). T-016 consumers (T-015, T-009, T-013) pass `repoRoot` from `resolveRepo()` — T-016 itself doesn't call `resolveRepo` internally, it trusts its callers.

## Technical Notes

- URI authority and path components must be encoded with `encodeURIComponent` — slashes in paths need careful handling
- `git show <sha>:<path>` exits non-zero for binary files or missing paths — catch and return empty string
- For the root commit, `<sha>^` fails — handle by using the empty tree sha `4b825dc642cb6eb9a060e54bf8d69288fbee4904` as the "before"
- Language detection: VS Code auto-detects from file extension when you set the URI's path correctly
