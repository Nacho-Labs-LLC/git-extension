---
id: T-007
title: Repository resolver
status: done
priority: P1
created: 2026-04-19
depends_on:
- T-001
labels:
- git-data
- core
task_type: null
epic_id: null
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

1. Bring T-001 scaffold into this worktree (package.json, tsconfig.json, esbuild.config.mjs, src/extension.ts, .vscode/, .vscodeignore, .env.example). T-001 is marked done but its files are uncommitted in its own worktree, so we stage them on this branch to unblock T-007.
2. Split the resolver into two files so the testable logic has zero `vscode` imports:
   - `src/git/repoResolver.ts` — pure. Exports `createResolver(deps)` and the `walkUpForGitDir` helper. Takes `{ fs, getGitRepoUri }` injection so tests can fake both filesystem and vscode.git API.
   - `src/git/repo.ts` — vscode wrapper. Imports vscode, wires real deps, exports `resolveRepo(uri: vscode.Uri): string | null`.
3. Resolution order inside `createResolver`:
   a. Try injected vscode.git `getGitRepoUri(uri)` → return its fsPath.
   b. Fallback: walk up from the file's directory looking for a `.git` entry.
      - `.git` is a **directory** → repo root is that directory's parent.
      - `.git` is a **file** (submodule or worktree) → read it, parse `gitdir: <path>` line, return the containing directory as the repo root (the resolved gitdir path points into the parent's `.git/modules/...` or `.git/worktrees/...`; the repo root is still the directory containing the `.git` file).
   c. Hit filesystem root without finding `.git` → return `null`.
4. Cache by resolved *directory* fsPath in a `Map<string, string | null>` — switching away from WeakMap since `vscode.Uri` instances aren't stable references, and multiple files in the same repo should share a cache entry keyed on their parent dir.
5. Unit tests: use Node's built-in `node:test` + `tsx` (no heavy framework — T-003 can swap later). Stub `fs` and `getGitRepoUri`:
   - resolves via vscode.git primary path
   - resolves via filesystem walk (single repo)
   - resolves submodule root (`.git` is a file containing `gitdir:`)
   - resolves worktree root (`.git` file pointing to `.git/worktrees/<name>`)
   - returns null for paths with no `.git` anywhere up the tree
   - does not throw when fs calls throw ENOENT
   - cache hit avoids repeated fs walks
6. Add minimal `tsx` devDep and `"test": "node --import tsx --test src/**/*.test.ts"` script.
7. Run `pnpm install`, `pnpm typecheck`, `pnpm test`. Commit.
## Technical Notes

- `vscode.git` API requires `extensionDependencies: ["vscode.git"]` in package.json
- Submodule `.git` is a file, not a directory — `fs.statSync` to distinguish
- Worktrees also use `.git` files pointing to the main worktree's `.git/worktrees/<name>` dir
