const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const vscode = require('vscode');

exports.run = async function () {
  const ext = vscode.extensions.getExtension('naterchrdsn.git-extension');
  assert.ok(ext, 'Installed VSIX must be registered');
  assert.equal(path.dirname(ext.extensionPath), process.env.VSIX_SMOKE_EXTENSIONS,
    'Must load installed artifact, not development source');
  assert.equal(ext.packageJSON.engines.vscode, '^1.85.0');
  assert.ok(fs.existsSync(path.join(ext.extensionPath, 'dist/extension.js')));
  assert.ok(fs.existsSync(path.join(ext.extensionPath, 'media/graph/main.js')));
  assert.equal(fs.existsSync(path.join(ext.extensionPath, 'node_modules')), false);
  await ext.activate();
  assert.equal(ext.isActive, true);
  const commands = await vscode.commands.getCommands(true);
  assert.ok(commands.includes('gitExtension.helloWorld'));
  assert.ok(commands.includes('gitextension.openCommitGraph'));
  console.log(`VSIX consumer PASS: ${ext.extensionPath}, VS Code ${vscode.version}, Node ${process.versions.node}`);
};
