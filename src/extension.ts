import * as vscode from 'vscode';
import { registerBlameCommands } from './commands/blameCommands';
import { blameCache } from './git/cache';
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
