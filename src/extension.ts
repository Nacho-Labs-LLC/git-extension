import * as vscode from 'vscode';
import { registerBlameCommands } from './commands/blameCommands';
import { blameCache } from './git/cache';
import { InlineBlameDecoration } from './blame/inlineDecoration';
import { CommitGraphPanel } from './graph/panel';
import { resolveRepo } from './git/repo';
import { GitFileProvider } from './git/virtualDocumentProvider';
import { WorktreeProvider } from './worktrees/worktreeProvider';
import { registerWorktreeCommands } from './worktrees/commands';

/**
 * Extension entry point. Called the first time an activation event fires.
 *
 * Keep this fast — heavy work belongs behind lazy imports / command callbacks,
 * not at module load time.
 */
export function activate(context: vscode.ExtensionContext): void {
  const helloCmd = vscode.commands.registerCommand(
    'gitExtension.helloWorld',
    () => {
      void vscode.window.showInformationMessage('Git Extension is alive.');
    },
  );

  context.subscriptions.push(helloCmd);

  // T-011: register the six Git: … commands + keybindings. Toggle state is
  // exposed via the returned controller so T-008 / T-010 can subscribe.
  const blameController = registerBlameCommands(context);

  // T-008: inline blame decoration — shows author + relative date + subject at
  // the end of the cursor line in muted text. Starts enabled by default.
  const inlineBlame = new InlineBlameDecoration(
    blameController.getToggleState().inlineBlame,
  );
  context.subscriptions.push(
    inlineBlame,
    blameController.onDidChangeToggleState((state) => {
      inlineBlame.setEnabled(state.inlineBlame);
    }),
  );

  // T-006: wire blame cache watchers.
  //
  // On every file save:
  //   1. Drop the saved file's cache entry (next get() will re-blame).
  //   2. Schedule a debounced HEAD re-check. If HEAD has moved since the last
  //      check (commit, rebase, checkout, …), all cache entries are flushed.
  context.subscriptions.push(
    vscode.workspace.onDidSaveTextDocument((doc) => {
      const repoRoot = resolveRepo(doc.uri);
      if (repoRoot) {
        blameCache.onDidSave(repoRoot, doc.uri.fsPath);
      }
    }),
    // Ensure pending debounce timers are cancelled when the extension shuts down.
    { dispose: () => blameCache.dispose() },
  );

  // T-012: Commit graph webview panel.
  const graphCmd = vscode.commands.registerCommand(
    'gitextension.openCommitGraph',
    () => {
      let repoRoot: string | null = null;

      const activeUri = vscode.window.activeTextEditor?.document.uri;
      if (activeUri) {
        repoRoot = resolveRepo(activeUri);
      }

      if (!repoRoot) {
        const folders = vscode.workspace.workspaceFolders;
        if (folders && folders.length > 0) {
          repoRoot = resolveRepo(folders[0].uri);
        }
      }

      if (!repoRoot) {
        void vscode.window.showWarningMessage(
          'Git Extension: no git repository found in the current workspace.',
        );
        return;
      }

      CommitGraphPanel.createOrShow(context, repoRoot);
    },
  );

  context.subscriptions.push(graphCmd);

  // T-016: virtual document provider for the `gitfile:` URI scheme.
  // Serves file content at any git commit as a read-only document.
  // Used by file history (T-015), hover card (T-009), and commit diff views (T-013).
  context.subscriptions.push(
    vscode.workspace.registerTextDocumentContentProvider('gitfile', new GitFileProvider()),
  );

  // T-017 + T-018: Worktrees tree view + CRUD commands.
  const worktreeProvider = new WorktreeProvider();
  context.subscriptions.push(worktreeProvider);

  // Seed the repo root from the active editor or first workspace folder.
  function updateWorktreeRepoRoot(): void {
    const activeUri = vscode.window.activeTextEditor?.document.uri;
    let root: string | null = null;
    if (activeUri) {
      root = resolveRepo(activeUri);
    }
    if (!root) {
      const folders = vscode.workspace.workspaceFolders;
      if (folders && folders.length > 0) {
        root = resolveRepo(folders[0].uri);
      }
    }
    worktreeProvider.setRepoRoot(root);
  }

  updateWorktreeRepoRoot();

  context.subscriptions.push(
    // Keep the tree view in sync when the user switches files.
    vscode.window.onDidChangeActiveTextEditor(() => updateWorktreeRepoRoot()),
    // Register the tree view in the SCM panel.
    vscode.window.createTreeView('gitextension.worktrees', {
      treeDataProvider: worktreeProvider,
      showCollapseAll: false,
    }),
  );

  // Register CRUD commands (T-018).
  registerWorktreeCommands(context, worktreeProvider);

  console.log('[git-extension] activated');
}

/**
 * Called when the extension is deactivated. Disposables registered via
 * `context.subscriptions` are disposed automatically — only clean up
 * resources that live outside that lifecycle here.
 */
export function deactivate(): void {
  // Intentionally empty — blameCache.dispose() runs via context.subscriptions.
}
