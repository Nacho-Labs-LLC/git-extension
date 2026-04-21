/**
 * T-017: Worktrees tree view — lists all git worktrees in the SCM panel.
 *
 * Each tree item shows:
 *  - label:       branch name (or "(detached HEAD)" / "(bare)")
 *  - description: absolute path to the worktree directory
 *  - icons:       $(git-branch) for main, $(warning) if dirty, $(lock) if locked
 *
 * The provider refreshes when `gitextension.worktrees.refresh` is called.
 * T-018 CRUD commands call that command after every create / delete.
 */

import * as path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import * as vscode from 'vscode';
import { parseWorktreeList, WorktreeInfo } from './worktreeParser';

const execFileAsync = promisify(execFile);

/** Maximum number of worktrees for which we run the dirty-status check. */
const MAX_DIRTY_CHECK = 10;

// ---------------------------------------------------------------------------
// WorktreeItem — tree node
// ---------------------------------------------------------------------------

export class WorktreeItem extends vscode.TreeItem {
  constructor(public readonly worktree: WorktreeInfo) {
    const label = worktreeLabel(worktree);
    super(label, vscode.TreeItemCollapsibleState.None);

    this.description = worktree.path;
    this.tooltip = buildTooltip(worktree);
    this.iconPath = buildIcon(worktree);
    this.contextValue = worktreeContextValue(worktree);

    // Clicking does nothing (actions live in the context menu, T-018).
    this.command = undefined;
  }
}

function worktreeLabel(wt: WorktreeInfo): string {
  if (wt.isBare) {
    return `${path.basename(wt.path)} (bare)`;
  }
  if (wt.isDetached) {
    return `${wt.sha.slice(0, 7)} (detached HEAD)`;
  }
  return wt.branch || path.basename(wt.path);
}

function buildTooltip(wt: WorktreeInfo): string {
  const lines: string[] = [`Path: ${wt.path}`];
  if (wt.branch) {
    lines.push(`Branch: ${wt.branch}`);
  }
  if (wt.sha) {
    lines.push(`HEAD: ${wt.sha.slice(0, 7)}`);
  }
  if (wt.isMain) {
    lines.push('(main worktree)');
  }
  if (wt.isDirty) {
    lines.push('⚠ dirty — has uncommitted changes');
  }
  if (wt.isLocked) {
    lines.push('🔒 locked');
  }
  return lines.join('\n');
}

function buildIcon(wt: WorktreeInfo): vscode.ThemeIcon {
  if (wt.isLocked) {
    return new vscode.ThemeIcon('lock', new vscode.ThemeColor('gitDecoration.modifiedResourceForeground'));
  }
  if (wt.isDirty) {
    return new vscode.ThemeIcon('warning', new vscode.ThemeColor('gitDecoration.modifiedResourceForeground'));
  }
  if (wt.isMain) {
    return new vscode.ThemeIcon('git-branch');
  }
  return new vscode.ThemeIcon('git-branch');
}

/**
 * Context value controls which context-menu items appear.
 *
 *   "worktree"      — any worktree (open command)
 *   "worktree:main" — main worktree (no delete)
 *   "worktree:link" — linked worktree (delete + open)
 */
function worktreeContextValue(wt: WorktreeInfo): string {
  return wt.isMain ? 'worktree:main' : 'worktree:link';
}

// ---------------------------------------------------------------------------
// WorktreeProvider — TreeDataProvider
// ---------------------------------------------------------------------------

export class WorktreeProvider
  implements vscode.TreeDataProvider<WorktreeItem>, vscode.Disposable {

  private readonly _onDidChangeTreeData =
    new vscode.EventEmitter<WorktreeItem | undefined | null | void>();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  /** The repo root from which `git worktree list` is run. */
  private repoRoot: string | null = null;

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  /**
   * Update the repo root and immediately refresh.
   * Called from `extension.ts` when the active editor changes workspace.
   */
  setRepoRoot(root: string | null): void {
    this.repoRoot = root;
    this.refresh();
  }

  getRepoRoot(): string | null {
    return this.repoRoot;
  }

  /** Trigger a full re-fetch. Called by T-018 commands after mutations. */
  refresh(): void {
    this._onDidChangeTreeData.fire();
  }

  // ---------------------------------------------------------------------------
  // TreeDataProvider implementation
  // ---------------------------------------------------------------------------

  getTreeItem(element: WorktreeItem): vscode.TreeItem {
    return element;
  }

  async getChildren(element?: WorktreeItem): Promise<WorktreeItem[]> {
    if (element) {
      // No child nodes — flat list.
      return [];
    }

    const root = this.repoRoot;
    if (!root) {
      return [];
    }

    try {
      const worktrees = await fetchWorktrees(root);
      return worktrees.map((wt) => new WorktreeItem(wt));
    } catch (err) {
      console.error('[git-extension] WorktreeProvider.getChildren failed:', err);
      return [];
    }
  }

  dispose(): void {
    this._onDidChangeTreeData.dispose();
  }
}

// ---------------------------------------------------------------------------
// Git helpers
// ---------------------------------------------------------------------------

async function fetchWorktrees(repoRoot: string): Promise<WorktreeInfo[]> {
  const { stdout } = await execFileAsync('git', ['worktree', 'list', '--porcelain'], {
    cwd: repoRoot,
  });

  const worktrees = parseWorktreeList(stdout);

  // Check dirty status for up to MAX_DIRTY_CHECK worktrees (parallel).
  const checkTargets = worktrees.slice(0, MAX_DIRTY_CHECK);
  const dirtyFlags = await Promise.all(
    checkTargets.map((wt) => checkDirty(wt.path)),
  );
  checkTargets.forEach((wt, i) => {
    wt.isDirty = dirtyFlags[i];
  });

  return worktrees;
}

async function checkDirty(worktreePath: string): Promise<boolean> {
  try {
    const { stdout } = await execFileAsync(
      'git',
      ['-C', worktreePath, 'status', '--porcelain'],
      { cwd: worktreePath },
    );
    return stdout.trim().length > 0;
  } catch {
    // If the worktree path no longer exists or is unreachable, treat as not dirty.
    return false;
  }
}
