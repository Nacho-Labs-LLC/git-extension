import { createRequire } from 'module';
import * as path from 'path';
import type MochaType from 'mocha';
import { discoverTests, mochaPackage } from '../suiteSupport';

/** Loaded by test-electron inside the editor's extension host. */
export async function run(): Promise<void> {
  const packageName = mochaPackage(process.versions.node);
  const Mocha = createRequire(__filename)(packageName) as typeof MochaType;
  console.log(`Integration host: VS Code ${process.env.VSCODE_VERSION ?? 'stable'}, Node ${process.versions.node}, ${packageName}`);
  const mocha = new Mocha({ ui: 'tdd', color: true, timeout: 10_000 });
  const files = await discoverTests(path.resolve(__dirname, '..'));
  if (files.length === 0) throw new Error('No integration test files matched.');
  files.forEach((file) => mocha.addFile(file));
  await new Promise<void>((resolve, reject) => {
    mocha.run((failures) => failures > 0
      ? reject(new Error(`${failures} test(s) failed.`)) : resolve());
  });
}
