import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, mkdir, writeFile, rm, readFile, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { mochaPackage, discoverTests } from '../src/test/suiteSupport.ts';

const require = createRequire(import.meta.url);
const manifest = require('../package.json');

test('Mocha is selected for the editor host, not the launcher Node', () => {
  for (const version of ['18.15.0', '18.20.8', '20.18.0', '22.11.0']) {
    assert.equal(mochaPackage(version), 'mocha-vscode-legacy', version);
  }
  for (const version of ['20.19.0', '22.12.0', '24.0.0', '26.0.0']) {
    assert.equal(mochaPackage(version), 'mocha', version);
  }
});

test('integration discovery finds nested/spaced tests, ignores symlinks and non-tests', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'electron-suite-'));
  try {
    await mkdir(path.join(root, 'nested space'));
    await writeFile(path.join(root, 'nested space', 'smoke.test.js'), '');
    await writeFile(path.join(root, 'ignored.js'), '');
    await symlink(path.join(root, 'nested space'), path.join(root, 'linked-directory'), 'dir');
    await symlink(path.join(root, 'nested space', 'smoke.test.js'), path.join(root, 'linked.test.js'));
    assert.deepEqual(await discoverTests(root), [path.join(root, 'nested space', 'smoke.test.js')]);
    await rm(path.join(root, 'nested space', 'smoke.test.js'));
    assert.deepEqual(await discoverTests(root), []);
    await assert.rejects(discoverTests(path.join(root, 'missing')), { code: 'ENOENT' });
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('runtime declarations cannot silently widen past the oldest editor Node API', () => {
  assert.equal(manifest.engines.vscode, '^1.85.0');
  assert.equal(manifest.devDependencies['@types/node'], '18.15.13');
  assert.equal(require('../node_modules/@types/node/package.json').version, '18.15.13');
});

test('unsupported runtime APIs stay rejected by the actual compiler', () => {
  const ts = require('typescript');
  const program = ts.createProgram([new URL('./runtime-api.ts', import.meta.url).pathname], {
    noEmit: true, strict: true, skipLibCheck: true, types: ['node'],
    target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS,
  });
  const diagnostics = ts.getPreEmitDiagnostics(program);
  assert.equal(diagnostics.length, 0, ts.formatDiagnosticsWithColorAndContext(diagnostics, {
    getCurrentDirectory: () => process.cwd(), getCanonicalFileName: (name) => name,
    getNewLine: () => '\n',
  }));
});

test('CI keeps Node 20 unit coverage and exercises minimum/stable Electron on supported build tooling', async () => {
  const workflow = await readFile(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
  assert.match(workflow, /node-version: 20/);
  assert.match(workflow, /node-version: 22/);
  assert.match(workflow, /vscode: \['1\.85\.0', 'stable'\]/);
  assert.match(workflow, /pnpm run compile:test/);
  assert.match(workflow, /xvfb-run -a pnpm run test:integration/);
  assert.match(workflow, /VSCODE_VERSION: \$\{\{ matrix\.vscode \}\}/);
  assert.match(workflow, /pnpm run package/);
});
