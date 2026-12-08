import * as path from 'path';
import { runTests } from '@vscode/test-electron';

async function main(): Promise<void> {
  const extensionDevelopmentPath = path.resolve(__dirname, '../../');
  const extensionTestsPath = path.resolve(__dirname, './suite/index');

  await runTests({
    version: process.env.VSCODE_VERSION ?? 'stable',
    extensionDevelopmentPath,
    extensionTestsPath,
    extensionTestsEnv: { VSCODE_VERSION: process.env.VSCODE_VERSION ?? 'stable' },
    launchArgs: [
      '--disable-extensions',   // faster CI — no other extensions interfere
      '--no-sandbox',           // required in headless Linux CI
      '--disable-gpu',
      '--skip-welcome',
      '--skip-release-notes',
      '--disable-workspace-trust',
    ],
  });
}

main().catch((err: unknown) => {
  console.error('Test run failed:', err);
  process.exit(1);
});
