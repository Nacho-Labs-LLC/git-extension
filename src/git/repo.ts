import * as vscode from 'vscode';
import * as fs from 'node:fs';
import * as path from 'node:path';

import { createResolver, type Resolver } from './repoResolver';

/**
 * Minimal structural shape of the vscode.git extension's v1 API — we only
 * use `getRepository`. Vendoring the full `git.d.ts` is overkill for one call.
 */
interface GitRepository {
  readonly rootUri: vscode.Uri;
}

interface GitApi1 {
  getRepository(uri: vscode.Uri): GitRepository | null;
}

interface GitExtensionExports {
  getAPI(version: 1): GitApi1;
}

function getRepoRootFromGitApi(fsPath: string): string | null {
  const ext = vscode.extensions.getExtension<GitExtensionExports>('vscode.git');
  if (!ext) return null;
  // If the extension hasn't activated yet we can't poke its API safely —
  // let the filesystem walk handle this call, and the next one will hit
  // the cache or the now-active API.
  if (!ext.isActive) return null;

  const api = ext.exports.getAPI(1);
  const repo = api.getRepository(vscode.Uri.file(fsPath));
  return repo ? repo.rootUri.fsPath : null;
}

const resolver: Resolver = createResolver({
  fs: {
    statSync: (p) => {
      // `fs.statSync` throws for missing paths; we swallow here so the
      // resolver's `safeStat` stays a thin wrapper.
      try {
        return fs.statSync(p);
      } catch {
        return null;
      }
    },
    readFileSync: (p) => fs.readFileSync(p, 'utf8'),
  },
  path: {
    dirname: path.dirname,
    join: path.join,
    resolve: path.resolve,
    isAbsolute: path.isAbsolute,
  },
  getRepoRootFromGitApi,
});

/**
 * Resolve the git working-tree root that owns `uri`, or `null` for files
 * outside any git repository (including non-file schemes like `untitled:`
 * or `git:` — those don't map to an on-disk repo directly).
 *
 * - Multi-root workspaces: each workspace folder resolves to its own root.
 * - Submodules: returns the submodule's working-tree root, not the parent.
 * - Linked worktrees: returns the linked working-tree root.
 */
export function resolveRepo(uri: vscode.Uri): string | null {
  if (uri.scheme !== 'file') return null;
  return resolver.resolve(uri.fsPath);
}

/**
 * Drop cached resolutions. Call from `.git` file/directory watchers when
 * a repo appears, disappears, or a submodule is (de)initialized.
 */
export function invalidateRepoCache(fsPath?: string): void {
  resolver.invalidate(fsPath);
}
