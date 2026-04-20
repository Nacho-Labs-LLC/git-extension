import * as vscode from 'vscode';
import { registerBlameCommands } from './commands/blameCommands';
import { CommitGraphPanel } from './graph/panel';
import { resolveRepo } from './git/repo';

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
  // exposed via the returned controller so T-008 / T-010 can subscribe once
  // they land.
  registerBlameCommands(context);

  // T-012: Commit graph webview panel.
  const graphCmd = vscode.commands.registerCommand(
    'gitextension.openCommitGraph',
    () => {
      // Resolve the repo root from the active editor, first workspace folder,
      // or fall back to the workspace root.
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

  console.log('[git-extension] activated');
}

/**
 * Called when the extension is deactivated. Disposables registered via
 * `context.subscriptions` are disposed automatically — only clean up
 * resources that live outside that lifecycle here.
 */
export function deactivate(): void {
  // Intentionally empty.
}
