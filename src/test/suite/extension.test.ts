import * as assert from 'assert';
import * as vscode from 'vscode';

suite('Extension smoke tests', () => {
  test('Extension is registered in VS Code', () => {
    const ext = vscode.extensions.getExtension('naterchrdsn.git-extension');
    assert.ok(ext, 'Extension should be registered');
  });

  test('Extension activates without throwing', async () => {
    const ext = vscode.extensions.getExtension('naterchrdsn.git-extension');
    assert.ok(ext, 'Extension should be registered');

    await ext.activate();

    assert.strictEqual(ext.isActive, true, 'Extension should be active after activate()');
  });

  test('helloWorld command is registered', async () => {
    const commands = await vscode.commands.getCommands(true);
    assert.ok(
      commands.includes('gitExtension.helloWorld'),
      'gitExtension.helloWorld command should be registered',
    );
  });
});
