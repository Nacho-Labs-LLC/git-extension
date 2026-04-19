import * as path from 'path';
import Mocha from 'mocha';
import { glob } from 'glob';

/**
 * Mocha test suite root.
 *
 * Loaded by @vscode/test-electron via the `extensionTestsPath` option in
 * runTests.ts. Discovers all *.test.js files under the compiled `out/test/`
 * tree and runs them with Mocha.
 *
 * To add new tests: create a file matching `src/test/**\/*.test.ts`.
 * TypeScript compiles it to `out/test/**\/*.test.js`, which is auto-discovered
 * here.
 */
export function run(): Promise<void> {
  const mocha = new Mocha({
    ui: 'tdd',
    color: true,
    timeout: 10_000,
  });

  const testsRoot = path.resolve(__dirname, '..');

  return new Promise<void>((resolve, reject) => {
    glob('**/**.test.js', { cwd: testsRoot })
      .then((files) => {
        files.forEach((f) => mocha.addFile(path.resolve(testsRoot, f)));

        mocha.run((failures) => {
          if (failures > 0) {
            reject(new Error(`${failures} test(s) failed.`));
          } else {
            resolve();
          }
        });
      })
      .catch(reject);
  });
}
