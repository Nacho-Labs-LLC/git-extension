import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { FIXTURE_REPO } from '../fixtures';

const execFileAsync = promisify(execFile);

suite('Fixture repo sanity checks', () => {
  test('fixtures/repo.git exists and is a bare git repo', () => {
    assert.ok(fs.existsSync(FIXTURE_REPO), `Expected ${FIXTURE_REPO} to exist`);
    const head = path.join(FIXTURE_REPO, 'HEAD');
    assert.ok(fs.existsSync(head), 'Expected HEAD file in bare repo');
  });

  test('fixture repo has 8 commits', async () => {
    const { stdout } = await execFileAsync('git', [
      '--git-dir', FIXTURE_REPO,
      'rev-list', '--count', 'HEAD',
    ]);
    assert.strictEqual(stdout.trim(), '8', 'Expected exactly 8 commits in fixture repo');
  });

  test('fixture repo contains a rename (utils.ts → helpers.ts)', async () => {
    const { stdout } = await execFileAsync('git', [
      '--git-dir', FIXTURE_REPO,
      'log', '--diff-filter=R', '--name-status', '--format=', 'HEAD',
    ]);
    assert.ok(
      stdout.includes('helpers.ts'),
      'Expected a rename to helpers.ts in the fixture log',
    );
  });

  test('fixture repo has a deleted file (math.ts)', async () => {
    const { stdout } = await execFileAsync('git', [
      '--git-dir', FIXTURE_REPO,
      'log', '--diff-filter=D', '--name-status', '--format=', 'HEAD',
    ]);
    assert.ok(
      stdout.includes('math.ts'),
      'Expected math.ts to appear as deleted in the fixture log',
    );
  });
});
