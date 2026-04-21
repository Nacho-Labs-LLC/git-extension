/**
 * T-017: Parse `git worktree list --porcelain` output into WorktreeInfo objects.
 *
 * Porcelain format (blank line separates entries):
 *
 *   worktree /abs/path/to/main
 *   HEAD abc123def456
 *   branch refs/heads/main
 *
 *   worktree /abs/path/to/feature
 *   HEAD def456abc123
 *   branch refs/heads/feature/foo
 *
 *   worktree /abs/path/to/detached
 *   HEAD deadbeef
 *   detached
 *
 *   worktree /abs/path/to/bare
 *   HEAD 0000000000000000000000000000000000000000
 *   bare
 *
 * The first entry is always the main worktree.
 */

export interface WorktreeInfo {
  /** Absolute path to the worktree working directory. */
  path: string;
  /** Full 40-char SHA of HEAD, or empty for bare worktrees. */
  sha: string;
  /**
   * Branch short name (e.g. "main", "feature/foo").
   * Empty string for detached HEAD or bare worktrees.
   */
  branch: string;
  /** True for the primary worktree (first entry in the list). */
  isMain: boolean;
  /** True when `bare` attribute is present. */
  isBare: boolean;
  /** True when `detached` attribute is present. */
  isDetached: boolean;
  /** True when `locked` attribute is present. */
  isLocked: boolean;
  /**
   * True when the worktree has uncommitted changes.
   * Populated separately by running `git -C <path> status --porcelain`.
   */
  isDirty: boolean;
}

/**
 * Parse the raw stdout of `git worktree list --porcelain`.
 * Returns one entry per worktree in list order (main first).
 */
export function parseWorktreeList(raw: string): WorktreeInfo[] {
  const entries = raw.trim().split(/\n\n+/);
  return entries
    .map((block, index) => parseWorktreeBlock(block, index === 0))
    .filter((e): e is WorktreeInfo => e !== null);
}

function parseWorktreeBlock(block: string, isFirst: boolean): WorktreeInfo | null {
  const lines = block.trim().split('\n');
  if (lines.length === 0) {
    return null;
  }

  let worktreePath = '';
  let sha = '';
  let branch = '';
  let isBare = false;
  let isDetached = false;
  let isLocked = false;

  for (const line of lines) {
    if (line.startsWith('worktree ')) {
      worktreePath = line.slice('worktree '.length).trim();
    } else if (line.startsWith('HEAD ')) {
      sha = line.slice('HEAD '.length).trim();
    } else if (line.startsWith('branch ')) {
      const ref = line.slice('branch '.length).trim();
      // Convert refs/heads/foo → foo
      branch = ref.startsWith('refs/heads/') ? ref.slice('refs/heads/'.length) : ref;
    } else if (line === 'bare') {
      isBare = true;
    } else if (line === 'detached') {
      isDetached = true;
    } else if (line === 'locked' || line.startsWith('locked ')) {
      isLocked = true;
    }
  }

  if (!worktreePath) {
    return null;
  }

  return {
    path: worktreePath,
    sha,
    branch,
    isMain: isFirst,
    isBare,
    isDetached,
    isLocked,
    isDirty: false, // populated separately
  };
}
