import * as vscode from 'vscode';
import { registerBlameCommands } from './commands/blameCommands';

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
