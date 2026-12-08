import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { downloadAndUnzipVSCode, resolveCliArgsFromVSCodeExecutablePath, runTests } from '@vscode/test-electron';

const root = fileURLToPath(new URL('../', import.meta.url));
const profile = await mkdtemp(path.join(tmpdir(), 'vsix-smoke-'));
try {
  const version = process.env.VSCODE_VERSION ?? '1.85.0';
  const executable = await downloadAndUnzipVSCode(version);
  const [cli, ...args] = resolveCliArgsFromVSCodeExecutablePath(executable);
  const isolated = ['--user-data-dir', path.join(profile, 'user'), '--extensions-dir', path.join(profile, 'extensions')];
  const installed = execFileSync(cli, [...args, ...isolated, '--no-sandbox', '--install-extension', path.join(root, 'git-extension-0.0.1.vsix'), '--force'], { encoding: 'utf8' });
  console.log(installed);
  assert.match(installed, /successfully installed/i);
  const extensions = await readdir(path.join(profile, 'extensions'));
  const artifact = extensions.filter((name) => name.startsWith('naterchrdsn.git-extension-'));
  assert.equal(artifact.length, 1);
  await runTests({
    vscodeExecutablePath: executable,
    // VS Code 1.85 requires a development path to enter test mode. Point only
    // at the freshly installed artifact, never the source checkout.
    extensionDevelopmentPath: path.join(profile, 'extensions', artifact[0]),
    extensionTestsPath: path.join(root, 'tests/vsix-consumer.cjs'),
    extensionTestsEnv: { VSIX_SMOKE_EXTENSIONS: path.join(profile, 'extensions') },
    launchArgs: [...isolated, '--no-sandbox', '--disable-gpu', '--skip-welcome', '--skip-release-notes', '--disable-workspace-trust'],
  });
} finally {
  await rm(profile, { recursive: true, force: true });
}
