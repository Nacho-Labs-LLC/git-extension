import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const installed = JSON.parse(
  readFileSync(new URL('../node_modules/@types/vscode/package.json', import.meta.url), 'utf8'),
);

// A caret type range can silently admit APIs newer than our oldest supported editor.
// Keep this test in the package command so the existing CI exercises it too.
test('VS Code declarations are pinned to one stable API version', () => {
  assert.match(manifest.devDependencies['@types/vscode'], /^\d+\.\d+\.\d+$/,
    'Pin @types/vscode exactly; do not let fresh installs widen the supported API');
});

test('installed VS Code declarations match the manifest pin', () => {
  assert.equal(installed.version, manifest.devDependencies['@types/vscode']);
});

test('VS Code declarations do not exceed the minimum supported editor', () => {
  const floor = /^\^(\d+)\.(\d+)\.(\d+)$/.exec(manifest.engines.vscode);
  assert.ok(floor, 'Review the compatibility oracle when changing the engine range shape');
  const types = /^(\d+)\.(\d+)\.(\d+)$/.exec(installed.version);
  assert.ok(types, 'Expected a stable declaration version');
  for (let index = 1; index <= 3; index++) {
    const difference = Number(types[index]) - Number(floor[index]);
    if (difference < 0) return;
    assert.ok(difference === 0,
      `@types/vscode ${installed.version} exceeds minimum editor ${manifest.engines.vscode}`);
  }
});
