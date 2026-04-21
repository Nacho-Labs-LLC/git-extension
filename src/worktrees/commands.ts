/**
 * T-018: Worktrees CRUD commands.
 *
 * Commands registered here:
 *   gitextension.worktrees.create  — Command Palette + view title button
 *   gitextension.worktrees.delete  — Right-click context menu on linked worktrees
 *   gitextension.worktrees.open    — Right-click context menu on any worktree
 *   gitextension.worktrees.prune   — Command Palette; cleans stale entries
 *   gitextension.worktrees.refresh — View title bar refresh button
 *
 * Every mutating command (create / delete / prune) calls provider.refresh()
 * on completion so the tree view updates automatically (T-017 integration).
 */

import * as path from 'node:path';
import * as fs from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import * as vscode from 'vscode';
import { WorktreeProvider, WorktreeItem } from './worktreeProvider';

const execFileAsync = promisify(execFile);

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function describeError(err: unknown): string {
  if (err instanceof Error) {
    return err.message;
  }
  return String(err);
}

/**
 * Run a git command in `cwd`, return stdout.
 * Throws with the stderr text if the process exits non-zero.
 */
async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd });
  return stdout;
}

/**
 * Return all local and remote branch names for display in a QuickPick.
 */
async function listBranches(repoRoot: string): Promise<string[]> {
  try {
    const stdout = await git(repoRoot, ['branch', '-a', '--format=%(refname:short)']);
    return stdout
      .split('\n')
      .map((b) => b.trim())
      .filter((b) => b.length > 0);
  } catch {
    return [];
  }
}

/**
 * Derive a sensible default worktree directory path:
 * sibling of the current workspace root named after the branch.
 */
function defaultWorktreePath(repoRoot: string, branchName: string): string {
  const parent = path.dirname(repoRoot);
  const repoName = path.basename(repoRoot);
  // Sanitize branch name for use as a directory component.
  const safeBranch = branchName.replace(/[/\\:*?"<>|]/g, '-');
  return path.join(parent, `${repoName}-${safeBranch}`);
}

// ---------------------------------------------------------------------------
// Create worktree
// ---------------------------------------------------------------------------

async function createWorktree(provider: WorktreeProvider): Promise<void> {
  const repoRoot = provider.getRepoRoot();
  if (!repoRoot) {
    void vscode.window.showWarningMessage(
      'Git Worktrees: no repository found. Open a git repository first.',
    );
    return;
  }

  // Step 1: existing branch or new branch?
  const modeChoice = await vscode.window.showQuickPick(
    [
      { label: '$(git-branch) Existing branch', id: 'existing' },
      { label: '$(add) New branch', id: 'new' },
    ],
    { title: 'Create Worktree', placeHolder: 'Choose branch type' },
  );
  if (!modeChoice) {
    return;
  }

  let branchArg: string;      // branch to check out
  let newBranchArg = '';      // non-empty → use `git worktree add -b <newBranch>`

  if (modeChoice.id === 'existing') {
    // Step 2a: pick an existing branch.
    const branches = await listBranches(repoRoot);
    if (branches.length === 0) {
      void vscode.window.showWarningMessage('Git Worktrees: no branches found.');
      return;
    }
    const picked = await vscode.window.showQuickPick(branches, {
      title: 'Create Worktree — Select Branch',
      placeHolder: 'Branch to check out in the new worktree',
    });
    if (!picked) {
      return;
    }
    branchArg = picked;
  } else {
    // Step 2b: enter a new branch name.
    const newBranch = await vscode.window.showInputBox({
      title: 'Create Worktree — New Branch Name',
      prompt: 'Name for the new branch (e.g. feature/my-feature)',
      validateInput: (v) => {
        if (!v.trim()) {
          return 'Branch name cannot be empty.';
        }
        if (/\s/.test(v)) {
          return 'Branch name cannot contain spaces.';
        }
        return undefined;
      },
    });
    if (!newBranch) {
      return;
    }
    newBranchArg = newBranch.trim();
    branchArg = newBranchArg; // for default-path generation
  }

  // Step 3: pick a directory path.
  const defaultPath = defaultWorktreePath(repoRoot, branchArg);
  const worktreePath = await vscode.window.showInputBox({
    title: 'Create Worktree — Directory Path',
    prompt: 'Absolute path for the new worktree directory',
    value: defaultPath,
    validateInput: (v) => {
      if (!v.trim()) {
        return 'Path cannot be empty.';
      }
      if (!path.isAbsolute(v)) {
        return 'Path must be absolute.';
      }
      if (fs.existsSync(v)) {
        return `Directory already exists: ${v}`;
      }
      return undefined;
    },
  });
  if (!worktreePath) {
    return;
  }

  // Step 4: run git worktree add.
  const args: string[] = ['worktree', 'add'];
  if (newBranchArg) {
    args.push('-b', newBranchArg);
  }
  args.push(worktreePath.trim(), branchArg);

  try {
    await git(repoRoot, args);
    void vscode.window.showInformationMessage(
      `Git Worktrees: created worktree at ${worktreePath}.`,
    );
    provider.refresh();
  } catch (err) {
    void vscode.window.showErrorMessage(
      `Git Worktrees: create failed — ${describeError(err)}`,
    );
  }
}

// ---------------------------------------------------------------------------
// Delete worktree
// ---------------------------------------------------------------------------

async function deleteWorktree(
  provider: WorktreeProvider,
  item?: WorktreeItem,
): Promise<void> {
  const repoRoot = provider.getRepoRoot();
  if (!repoRoot) {
    void vscode.window.showWarningMessage(
      'Git Worktrees: no repository found.',
    );
    return;
  }

  // Resolve target: context-menu item takes priority; fall back to QuickPick.
  let targetPath: string;
  if (item) {
    targetPath = item.worktree.path;
  } else {
    // Command Palette path — fetch worktrees and let the user pick.
    let worktrees: { label: string; description: string; path: string }[] = [];
    try {
      const { stdout } = await execFileAsync(
        'git',
        ['worktree', 'list', '--porcelain'],
        { cwd: repoRoot },
      );
      const { parseWorktreeList } = await import('./worktreeParser');
      const parsed = parseWorktreeList(stdout);
      // Main worktree cannot be deleted.
      worktrees = parsed
        .filter((wt) => !wt.isMain)
        .map((wt) => ({
          label: wt.branch || wt.sha.slice(0, 7),
          description: wt.path,
          path: wt.path,
        }));
    } catch (err) {
      void vscode.window.showErrorMessage(
        `Git Worktrees: failed to list worktrees — ${describeError(err)}`,
      );
      return;
    }
    if (worktrees.length === 0) {
      void vscode.window.showInformationMessage(
        'Git Worktrees: no linked worktrees to delete.',
      );
      return;
    }
    const picked = await vscode.window.showQuickPick(worktrees, {
      title: 'Delete Worktree',
      placeHolder: 'Select a worktree to delete',
    });
    if (!picked) {
      return;
    }
    targetPath = picked.path;
  }

  // Confirmation dialog.
  const confirm = await vscode.window.showWarningMessage(
    `Delete worktree at "${targetPath}"? This cannot be undone.`,
    { modal: true },
    'Delete',
  );
  if (confirm !== 'Delete') {
    return;
  }

  // Attempt non-force delete first.
  try {
    await git(repoRoot, ['worktree', 'remove', targetPath]);
    void vscode.window.showInformationMessage(
      `Git Worktrees: deleted worktree at ${targetPath}.`,
    );
    provider.refresh();
    return;
  } catch (err) {
    // Non-zero exit likely means the worktree is dirty.
    const errorMsg = describeError(err);

    // Offer force-delete.
    const forceChoice = await vscode.window.showWarningMessage(
      `Git Worktrees: delete failed — ${errorMsg}\n\nForce-delete (discards uncommitted changes)?`,
      { modal: true },
      'Force Delete',
    );
    if (forceChoice !== 'Force Delete') {
      return;
    }

    try {
      await git(repoRoot, ['worktree', 'remove', '--force', targetPath]);
      void vscode.window.showInformationMessage(
        `Git Worktrees: force-deleted worktree at ${targetPath}.`,
      );
      provider.refresh();
    } catch (forceErr) {
      void vscode.window.showErrorMessage(
        `Git Worktrees: force-delete failed — ${describeError(forceErr)}`,
      );
    }
  }
}

// ---------------------------------------------------------------------------
// Open worktree in new window
// ---------------------------------------------------------------------------

async function openWorktree(
  provider: WorktreeProvider,
  item?: WorktreeItem,
): Promise<void> {
  const repoRoot = provider.getRepoRoot();

  let targetPath: string;
  if (item) {
    targetPath = item.worktree.path;
  } else {
    if (!repoRoot) {
      void vscode.window.showWarningMessage(
        'Git Worktrees: no repository found.',
      );
      return;
    }
    // Command Palette path — let user pick.
    let worktrees: { label: string; description: string; path: string }[] = [];
    try {
      const { stdout } = await execFileAsync(
        'git',
        ['worktree', 'list', '--porcelain'],
        { cwd: repoRoot },
      );
      const { parseWorktreeList } = await import('./worktreeParser');
      const parsed = parseWorktreeList(stdout);
      worktrees = parsed.map((wt) => ({
        label: wt.branch || wt.sha.slice(0, 7) || path.basename(wt.path),
        description: wt.path,
        path: wt.path,
      }));
    } catch (err) {
      void vscode.window.showErrorMessage(
        `Git Worktrees: failed to list worktrees — ${describeError(err)}`,
      );
      return;
    }
    if (worktrees.length === 0) {
      void vscode.window.showInformationMessage(
        'Git Worktrees: no worktrees found.',
      );
      return;
    }
    const picked = await vscode.window.showQuickPick(worktrees, {
      title: 'Open Worktree in New Window',
      placeHolder: 'Select a worktree to open',
    });
    if (!picked) {
      return;
    }
    targetPath = picked.path;
  }

  await vscode.commands.executeCommand(
    'vscode.openFolder',
    vscode.Uri.file(targetPath),
    true, // open in new window
  );
}

// ---------------------------------------------------------------------------
// Prune stale worktree entries
// ---------------------------------------------------------------------------

async function pruneWorktrees(provider: WorktreeProvider): Promise<void> {
  const repoRoot = provider.getRepoRoot();
  if (!repoRoot) {
    void vscode.window.showWarningMessage(
      'Git Worktrees: no repository found.',
    );
    return;
  }

  try {
    await git(repoRoot, ['worktree', 'prune']);
    void vscode.window.showInformationMessage(
      'Git Worktrees: stale worktree entries pruned.',
    );
    provider.refresh();
  } catch (err) {
    void vscode.window.showErrorMessage(
      `Git Worktrees: prune failed — ${describeError(err)}`,
    );
  }
}

// ---------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------

export function registerWorktreeCommands(
  context: vscode.ExtensionContext,
  provider: WorktreeProvider,
): void {
  const bind = (id: string, fn: (...args: unknown[]) => Promise<void>): void => {
    context.subscriptions.push(
      vscode.commands.registerCommand(id, fn),
    );
  };

  bind('gitextension.worktrees.refresh', async () => {
    provider.refresh();
  });

  bind('gitextension.worktrees.create', async () => {
    await createWorktree(provider);
  });

  bind('gitextension.worktrees.delete', async (...args: unknown[]) => {
    const item = args[0] instanceof WorktreeItem ? args[0] : undefined;
    await deleteWorktree(provider, item);
  });

  bind('gitextension.worktrees.open', async (...args: unknown[]) => {
    const item = args[0] instanceof WorktreeItem ? args[0] : undefined;
    await openWorktree(provider, item);
  });

  bind('gitextension.worktrees.prune', async () => {
    await pruneWorktrees(provider);
  });
}
