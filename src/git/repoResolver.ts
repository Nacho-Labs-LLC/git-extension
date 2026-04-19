/**
 * Pure repository-resolution logic, decoupled from `vscode` and `node:fs`
 * so it can be unit-tested with injected fakes.
 *
 * See `repo.ts` for the vscode-facing wrapper that exports `resolveRepo`.
 */

export interface ResolverStats {
  isDirectory(): boolean;
  isFile(): boolean;
}

export interface ResolverFs {
  /**
   * Return stats for `p`, or `null` if the path does not exist.
   * Implementations MUST NOT throw — callers treat `null` as "not present."
   */
  statSync(p: string): ResolverStats | null;
  /**
   * Read `p` as UTF-8 text. Should throw on missing files; callers only
   * call this after a successful `statSync` reported a file.
   */
  readFileSync(p: string): string;
}

export interface ResolverPath {
  dirname(p: string): string;
  join(...parts: string[]): string;
  resolve(...parts: string[]): string;
  isAbsolute(p: string): boolean;
}

export interface ResolverDeps {
  fs: ResolverFs;
  path: ResolverPath;
  /**
   * Optional primary resolver — typically wraps the vscode.git extension's
   * `getRepository(uri)?.rootUri.fsPath`. Returns the repo root fsPath if
   * known, `null` to fall back to the filesystem walk.
   *
   * Any thrown error is swallowed so the fallback still runs.
   */
  getRepoRootFromGitApi?: (fsPath: string) => string | null;
}

export interface Resolver {
  /**
   * Resolve the git working-tree root for `fsPath` (a file or directory).
   * Returns `null` for paths that are not inside any git repository.
   * Never throws.
   */
  resolve(fsPath: string): string | null;
  /**
   * Drop a cached answer (or the whole cache if no path given). Useful for
   * watchers that detect `.git` appearing or disappearing.
   */
  invalidate(fsPath?: string): void;
}

/**
 * Parse the contents of a `.git` *file* (submodules, linked worktrees) and
 * return true if the `gitdir:` line is well-formed. We don't actually need
 * the target — the repo root is always the directory containing the `.git`
 * file — but we validate the file to avoid claiming stray junk is a repo.
 */
export function isValidGitFile(contents: string): boolean {
  // Format per git docs: a single line `gitdir: <path>` (trailing newline
  // optional, leading/trailing whitespace tolerated).
  return /^\s*gitdir:\s*\S.*$/m.test(contents);
}

export function createResolver(deps: ResolverDeps): Resolver {
  const { fs, path, getRepoRootFromGitApi } = deps;
  const cache = new Map<string, string | null>();

  function walkForGitDir(startDir: string): string | null {
    let current = startDir;
    // Track directories we visit so we can populate the cache for all of
    // them once we know the answer — subsequent lookups for siblings hit O(1).
    const visited: string[] = [];

    while (true) {
      if (cache.has(current)) {
        const hit = cache.get(current) ?? null;
        for (const dir of visited) cache.set(dir, hit);
        return hit;
      }
      visited.push(current);

      const gitPath = path.join(current, '.git');
      const stat = safeStat(gitPath);
      if (stat) {
        if (stat.isDirectory()) {
          for (const dir of visited) cache.set(dir, current);
          return current;
        }
        if (stat.isFile()) {
          const contents = safeReadFile(gitPath);
          if (contents !== null && isValidGitFile(contents)) {
            for (const dir of visited) cache.set(dir, current);
            return current;
          }
          // Malformed `.git` file — keep walking; there may be a real repo
          // further up (e.g. a parent repo containing this broken thing).
        }
      }

      const parent = path.dirname(current);
      if (parent === current) {
        // Hit filesystem root without finding a repo.
        for (const dir of visited) cache.set(dir, null);
        return null;
      }
      current = parent;
    }
  }

  function safeStat(p: string): ResolverStats | null {
    try {
      return fs.statSync(p);
    } catch {
      return null;
    }
  }

  function safeReadFile(p: string): string | null {
    try {
      return fs.readFileSync(p);
    } catch {
      return null;
    }
  }

  function resolve(fsPath: string): string | null {
    if (cache.has(fsPath)) return cache.get(fsPath) ?? null;

    // Primary: ask the vscode.git extension. This handles the repo list
    // that VS Code already tracks and covers the multi-root case directly.
    if (getRepoRootFromGitApi) {
      try {
        const fromApi = getRepoRootFromGitApi(fsPath);
        if (fromApi) {
          cache.set(fsPath, fromApi);
          return fromApi;
        }
      } catch {
        // Intentional: fall through to the filesystem walk. The vscode.git
        // API can throw during startup before it's activated.
      }
    }

    // Fallback: walk up from the containing directory. If `fsPath` is a
    // directory itself we'll start by checking for `<fsPath>/.git`, which
    // is correct; if it's a file the first probe misses and we step up.
    const startDir = isDirectory(fsPath)
      ? fsPath
      : path.dirname(fsPath);

    const root = walkForGitDir(startDir);
    cache.set(fsPath, root);
    return root;
  }

  function isDirectory(p: string): boolean {
    const stat = safeStat(p);
    return stat !== null && stat.isDirectory();
  }

  function invalidate(fsPath?: string): void {
    if (fsPath === undefined) {
      cache.clear();
      return;
    }
    cache.delete(fsPath);
  }

  return { resolve, invalidate };
}
