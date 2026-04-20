---
id: T-006
title: Blame cache + file watcher
status: done
priority: P1
created: 2026-04-19
depends_on:
- T-004
- T-005
labels:
- git-data
- performance
task_type: null
epic_id: null
agent: null
model: null
branch: feat/T-006-blame-cache-watcher
github_issue: null
github_pr: null
---

## Objective

Cache blame results per file and invalidate on save or HEAD change. Prevent redundant git subprocess calls on every cursor move.

## Acceptance Criteria

- [ ] Blame for a file is fetched once, then served from cache on repeated requests
- [ ] Cache entry is invalidated when the file is saved
- [ ] Cache entry is invalidated when HEAD changes (new commit, checkout, rebase)
- [ ] LRU eviction keeps cache under 50 entries
- [ ] No memory leak on repeated open/close of documents
- [ ] Exposes: `BlameCache.get(uri)`, `BlameCache.invalidate(uri)`, `BlameCache.invalidateAll()`

## Implementation Plan

1. Create `src/git/cache.ts`
2. Cache key: `filePath + headSha` (both must match for a hit)
3. LRU map: use a `Map` with manual eviction (delete oldest entry when size > 50)
4. File save invalidation: `vscode.workspace.onDidSaveTextDocument` → invalidate that file's entry
5. HEAD change detection: after any file save, `execFile('git', ['rev-parse', 'HEAD'])` in the repo root, debounced 500ms. If sha changed → `invalidateAll()`
6. Register all listeners in `activate()`, dispose in `deactivate()`

## Technical Notes

- Do not poll HEAD on a timer — only check on save events (cheap enough, avoids CPU waste)
- `Map` preserves insertion order in JS — use that for LRU (delete + re-insert on access to move to end; evict from front)
- Must handle multiple repos in a multi-root workspace (one cache instance per repo root, or include repo root in cache key)
