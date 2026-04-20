/**
 * Virtual document provider — T-016.
 *
 * Registers the `gitfile:` URI scheme with VS Code so any part of the
 * extension can open a file as it existed at any git commit, as a read-only
 * document with full syntax highlighting.
 *
 * URI structure:
 *   gitfile://<encodeURIComponent(repoRoot)>/<sha>/<posix-relative-path>
 *
 * The authority holds the percent-encoded repo root — `encodeURIComponent`
 * handles Windows drive letters (`:` → `%3A`) and backslashes (`\` → `%5C`).
 * VS Code's Uri.parse() decodes the authority automatically, so
 * `uri.authority` in the provider already equals the original repoRoot.
 *
 * Read-only enforcement and language detection are both free from VS Code:
 * any non-`file:` scheme document is read-only by default, and language is
 * inferred from the file extension at the end of the URI path.
 *
 * Design notes:
 * - `showFileAtCommit` has no VS Code imports and is unit-tested in
 *   `virtualDocumentProvider.test.ts` via the `node:test` runner.
 * - `makeGitFileUri` and `openCommitDiff` are VS Code-dependent; their
 *   correctness is verified by the extension integration test suite.
 * - `execFile` only — never `exec` or shell interpolation (CLAUDE.md rule).
 */

import * as path from 'node:path';
import * as vscode from 'vscode';

import { gitRevParse } from './gitBlameSha';
import { showFileAtCommit, EMPTY_TREE_SHA } from './gitShow';

export { showFileAtCommit, EMPTY_TREE_SHA };

// ---------------------------------------------------------------------------
// URI helpers
// ---------------------------------------------------------------------------

/** Minimal duck-typed interface used by parseGitFileUri (keeps it testable). */
interface UriLike {
  readonly authority: string;
  readonly path: string;
}

/**
 * Decode a `gitfile:` URI back into its constituent parts.
 * Returns `null` for any malformed URI (missing authority, sha, or path).
 */
function parseGitFileUri(
  uri: UriLike,
): { repoRoot: string; sha: string; relativePath: string } | null {
  // uri.authority is decoded by VS Code's Uri.parse() → original repoRoot
  const repoRoot = uri.authority;
  if (!repoRoot) return null;

  // uri.path starts with '/' — strip it then split on '/'
  const parts = uri.path.replace(/^\//, '').split('/');
  const sha = parts[0] ?? '';
  const relativePath = parts.slice(1).join('/');

  if (!sha || !relativePath) return null;
  return { repoRoot, sha, relativePath };
}

/**
 * Build a `gitfile:` URI for `relativePath` at `sha` inside `repoRoot`.
 *
 * `relativePath` may use OS-native separators; they are normalised to
 * forward slashes automatically.  `repoRoot` may be an absolute Windows
 * path — `encodeURIComponent` handles the colon and backslashes.
 */
export function makeGitFileUri(
  repoRoot: string,
  sha: string,
  relativePath: string,
): vscode.Uri {
  const posixRel = relativePath.split(path.sep).join('/');
  const encodedRoot = encodeURIComponent(repoRoot);
  return vscode.Uri.parse(`gitfile://${encodedRoot}/${sha}/${posixRel}`);
}

// ---------------------------------------------------------------------------
// VS Code TextDocumentContentProvider
// ---------------------------------------------------------------------------

/**
 * VS Code content provider for the `gitfile:` scheme.
 *
 * Register once in `activate()`:
 *   context.subscriptions.push(
 *     vscode.workspace.registerTextDocumentContentProvider('gitfile', new GitFileProvider()),
 *   );
 */
export class GitFileProvider implements vscode.TextDocumentContentProvider {
  async provideTextDocumentContent(uri: vscode.Uri): Promise<string> {
    const parsed = parseGitFileUri(uri);
    if (!parsed) return '';
    return showFileAtCommit(parsed.repoRoot, parsed.sha, parsed.relativePath);
  }
}

// ---------------------------------------------------------------------------
// Diff helper
// ---------------------------------------------------------------------------

/**
 * Open a side-by-side diff editor showing changes to `filePath` at commit
 * `sha` versus its parent.  For root commits (no parent), diffs against
 * the empty tree so the entire file appears as an addition.
 *
 * Calls `vscode.diff` — consumers do not need to handle URI construction.
 *
 * @param repoRoot  Absolute path to the git repository root.
 * @param sha       Full or abbreviated commit SHA.
 * @param filePath  Absolute path to the file (must be inside `repoRoot`).
 */
export async function openCommitDiff(
  repoRoot: string,
  sha: string,
  filePath: string,
): Promise<void> {
  const relPath = path.relative(repoRoot, filePath).split(path.sep).join('/');
  const parentSha = await gitRevParse(repoRoot, `${sha}^`);
  const beforeSha = parentSha ?? EMPTY_TREE_SHA;

  const beforeUri = makeGitFileUri(repoRoot, beforeSha, relPath);
  const afterUri = makeGitFileUri(repoRoot, sha, relPath);
  const title = `${path.basename(filePath)} @ ${sha.slice(0, 7)}`;

  await vscode.commands.executeCommand('vscode.diff', beforeUri, afterUri, title);
}
