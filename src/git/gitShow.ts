/**
 * `git show <sha>:<path>` driver — T-016.
 *
 * Extracted from `virtualDocumentProvider.ts` so it can be unit-tested via
 * `node:test` without importing the `vscode` module (which is unavailable
 * in that runtime).
 *
 * All VS Code-dependent exports (`makeGitFileUri`, `GitFileProvider`,
 * `openCommitDiff`) live in `virtualDocumentProvider.ts`.
 */

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

/**
 * The SHA of git's empty tree object — used as the "before" parent when
 * diffing a root commit (which has no parent).
 */
export const EMPTY_TREE_SHA = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';

/**
 * Run `git show <sha>:<relativePath>` in `repoRoot` and return the content.
 *
 * Returns `''` (never throws) for:
 * - Invalid or unknown SHA
 * - Path that does not exist at that commit
 * - Binary files (git exits non-zero with an error message)
 * - Missing `git` on PATH (ENOENT)
 * - Any other subprocess failure
 *
 * `relativePath` must use forward slashes (posix-style). Callers normalise
 * with `.split(path.sep).join('/')` before passing.
 */
export async function showFileAtCommit(
  repoRoot: string,
  sha: string,
  relativePath: string,
): Promise<string> {
  if (!repoRoot || !sha || !relativePath) return '';
  try {
    const { stdout } = await execFileAsync(
      'git',
      ['-C', repoRoot, 'show', `${sha}:${relativePath}`],
      { windowsHide: true, maxBuffer: 16 * 1024 * 1024 },
    );
    return stdout;
  } catch {
    // Binary file, missing path, invalid SHA, or git not found — all safe.
    return '';
  }
}
