/**
 * Blame cache — T-006.
 *
 * Caches `git blame --porcelain` results per file and invalidates on:
 *   • File save   → the saved file's entry is dropped immediately.
 *   • HEAD change → detected via a debounced `git rev-parse HEAD` run after
 *                   every save. When the sha differs, all entries are cleared.
 *
 * Design notes:
 *
 * - No VS Code imports here — the cache is pure and fully unit-testable with
 *   `node:test`. VS Code event wiring lives in the `activate()` call site.
 *
 * - The `Map` preserves insertion order in JS/TS. We use that property for
 *   O(1) LRU: delete + re-insert on every cache hit moves the entry to the
 *   "most recently used" end; `keys().next()` yields the least recently used
 *   entry for O(1) eviction.
 *
 * - Cache key: absolute file path. Each value bundles the HEAD sha captured
 *   at fetch time. A hit requires both the key and the sha to match. This
 *   means a stale sha is detected on first access after HEAD moves (no timer,
 *   no poll).
 *
 * - HEAD is fetched lazily (first access per repo root) and cached in
 *   `headByRepo`. The debounced post-save check is the only way `headByRepo`
 *   is updated after the initial fetch.
 *
 * - Multi-root workspaces: absolute file paths are unique per repo so cache
 *   keys never collide. HEAD is tracked per `repoRoot` string.
 *
 * Complexity:
 *   get     — O(1) amortised (Map lookup + delete + re-insert)
 *   evict   — O(1) (Map front deletion)
 *   invalid — O(1)
 *   clear   — O(n) but only on HEAD change or explicit call
 */

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { blameFile, type BlameEntry } from './blame';

const execFileAsync = promisify(execFile);

// ─── defaults ───────────────────────────────────────────────────────────────

const DEFAULT_MAX_ENTRIES = 50;
const DEFAULT_HEAD_DEBOUNCE_MS = 500;

// ─── helpers ────────────────────────────────────────────────────────────────

/**
 * Run `git rev-parse HEAD` in `repoRoot`. Returns the 40-char sha, or `''`
 * if git fails (detached HEAD, no commits yet, missing git binary, etc.).
 */
async function defaultFetchHead(repoRoot: string): Promise<string> {
  try {
    const { stdout } = await execFileAsync(
      'git',
      ['-C', repoRoot, 'rev-parse', 'HEAD'],
      { windowsHide: true },
    );
    return stdout.trim();
  } catch {
    return '';
  }
}

// ─── cache entry ────────────────────────────────────────────────────────────

interface CacheEntry {
  /** HEAD sha at the time this entry was cached. */
  headSha: string;
  entries: BlameEntry[];
}

// ─── BlameCache ─────────────────────────────────────────────────────────────

/**
 * LRU blame cache. Inject `fetchBlame` and `fetchHead` for unit testing;
 * use the {@link blameCache} singleton in production (it uses the real git
 * subprocess calls).
 *
 * ## Usage in `activate()`
 *
 * ```ts
 * context.subscriptions.push(
 *   vscode.workspace.onDidSaveTextDocument((doc) => {
 *     const root = resolveRepo(doc.uri);
 *     if (root) blameCache.onDidSave(root, doc.uri.fsPath);
 *   }),
 *   { dispose: () => blameCache.dispose() },
 * );
 * ```
 */
export class BlameCache {
  /**
   * Absolute filePath → CacheEntry. Insertion order is LRU order:
   *   - Hits: delete + re-insert (move to "recently used" end).
   *   - Misses: insert at end; evict from front when full.
   */
  private readonly lru = new Map<string, CacheEntry>();

  /** Last-seen HEAD sha per repo root. Populated lazily on first `get()`. */
  private readonly headByRepo = new Map<string, string>();

  /**
   * Pending debounce timers for HEAD re-checks, keyed by repo root.
   * Cleared by `dispose()`.
   */
  private readonly headTimers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(
    private readonly _fetchBlame: (
      repoRoot: string,
      filePath: string,
    ) => Promise<BlameEntry[]> = blameFile,
    private readonly _fetchHead: (
      repoRoot: string,
    ) => Promise<string> = defaultFetchHead,
    private readonly maxEntries: number = DEFAULT_MAX_ENTRIES,
    private readonly headDebounceMs: number = DEFAULT_HEAD_DEBOUNCE_MS,
  ) {}

  // ─── public API ───────────────────────────────────────────────────────────

  /**
   * Return blame entries for `filePath` inside `repoRoot`.
   *
   * - **Cache hit** (filePath in map AND stored sha === current HEAD sha):
   *   Returns cached entries immediately; moves entry to "most recently used"
   *   position.
   * - **Cache miss or stale sha**: Fetches from git, updates the cache,
   *   returns fresh entries.
   *
   * Never throws — `blameFile` returns `[]` for untracked/binary/missing-git.
   */
  async get(repoRoot: string, filePath: string): Promise<BlameEntry[]> {
    const headSha = await this._getOrFetchHead(repoRoot);

    const cached = this.lru.get(filePath);

    if (cached !== undefined && cached.headSha === headSha) {
      // LRU promotion: delete + re-insert moves to "most recently used" end.
      this.lru.delete(filePath);
      this.lru.set(filePath, cached);
      return cached.entries;
    }

    // Cache miss or stale sha — fetch fresh blame.
    if (cached !== undefined) {
      // Remove the stale entry before re-inserting at the end. Because we're
      // replacing (not adding) an entry, no eviction is needed.
      this.lru.delete(filePath);
    } else {
      // New entry — make room if we're at capacity.
      this._evictIfNeeded();
    }

    const entries = await this._fetchBlame(repoRoot, filePath);
    this.lru.set(filePath, { headSha, entries });
    return entries;
  }

  /**
   * Remove the cached blame entries for `filePath` (absolute path).
   *
   * Call from `onDidSaveTextDocument` so the next `get()` fetches fresh data.
   */
  invalidate(filePath: string): void {
    this.lru.delete(filePath);
  }

  /**
   * Remove all cached entries.
   *
   * Called internally when HEAD changes; also useful when the extension
   * detects a branch switch or repo reset via other means.
   */
  invalidateAll(): void {
    this.lru.clear();
  }

  /**
   * Handle a file-save event.
   *
   * 1. Immediately invalidates `filePath` so the next `get()` is fresh.
   * 2. Schedules a debounced HEAD re-check for `repoRoot`. If HEAD has moved
   *    (commit, rebase, checkout, …) since the last check, `invalidateAll()`
   *    is called to flush the remaining stale entries.
   *
   * Wire this up in `activate()`:
   * ```ts
   * vscode.workspace.onDidSaveTextDocument((doc) => {
   *   const root = resolveRepo(doc.uri);
   *   if (root) blameCache.onDidSave(root, doc.uri.fsPath);
   * });
   * ```
   */
  onDidSave(repoRoot: string, filePath: string): void {
    this.invalidate(filePath);
    this._scheduleHeadCheck(repoRoot);
  }

  /**
   * Cancel all pending debounce timers. Call when the extension deactivates
   * to prevent leaked async callbacks.
   */
  dispose(): void {
    for (const timer of this.headTimers.values()) {
      clearTimeout(timer);
    }
    this.headTimers.clear();
  }

  // ─── private helpers ──────────────────────────────────────────────────────

  /** Return the cached HEAD sha for `repoRoot`, fetching it on first call. */
  private async _getOrFetchHead(repoRoot: string): Promise<string> {
    const known = this.headByRepo.get(repoRoot);
    if (known !== undefined) return known;

    const sha = await this._fetchHead(repoRoot);
    this.headByRepo.set(repoRoot, sha);
    return sha;
  }

  /**
   * Schedule a HEAD re-check for `repoRoot` after `headDebounceMs`. If a
   * timer is already pending for this root, reset it (coalesce rapid saves).
   */
  private _scheduleHeadCheck(repoRoot: string): void {
    const existing = this.headTimers.get(repoRoot);
    if (existing !== undefined) clearTimeout(existing);

    const timer = setTimeout(() => {
      this.headTimers.delete(repoRoot);
      void this._checkHead(repoRoot);
    }, this.headDebounceMs);

    this.headTimers.set(repoRoot, timer);
  }

  /**
   * Fetch the current HEAD sha for `repoRoot`. If it differs from the last
   * known sha, update `headByRepo` and flush all cached entries.
   */
  private async _checkHead(repoRoot: string): Promise<void> {
    const newSha = await this._fetchHead(repoRoot);
    const prevSha = this.headByRepo.get(repoRoot);

    if (newSha !== prevSha) {
      this.headByRepo.set(repoRoot, newSha);
      this.invalidateAll();
    }
  }

  /**
   * Evict the least recently used entry (front of the map) until
   * `lru.size < maxEntries`. Called only before inserting a *new* key.
   */
  private _evictIfNeeded(): void {
    while (this.lru.size >= this.maxEntries) {
      const [firstKey] = this.lru.keys();
      if (firstKey !== undefined) {
        this.lru.delete(firstKey);
      } else {
        break; // Map is empty — should never happen, but be defensive.
      }
    }
  }
}

// ─── singleton ───────────────────────────────────────────────────────────────

/**
 * Extension-wide blame cache singleton.
 *
 * Register VS Code watchers in `activate()`:
 *
 * ```ts
 * context.subscriptions.push(
 *   vscode.workspace.onDidSaveTextDocument((doc) => {
 *     const root = resolveRepo(doc.uri);
 *     if (root) blameCache.onDidSave(root, doc.uri.fsPath);
 *   }),
 *   { dispose: () => blameCache.dispose() },
 * );
 * ```
 */
export const blameCache = new BlameCache();
