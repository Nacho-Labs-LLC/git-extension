import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const runner = fileURLToPath(new URL('./run-unit-tests.mjs', import.meta.url));

function fixture(t) {
  const cwd = mkdtempSync(path.join(tmpdir(), 'git-extension-unit-runner-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  function write(name, contents) {
    const file = path.join(cwd, 'src/git', name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, contents);
  }
  function run() {
    const env = { ...process.env };
    // This is an independent CLI invocation, not a nested Node test worker.
    // Node otherwise skips the child --test process and can falsely pass it.
    delete env.NODE_TEST_CONTEXT;
    return spawnSync(process.execPath, [runner], { cwd, env, encoding: 'utf8' });
  }
  return { write, run };
}

// Exercise the real glob API and child Node+tsx process, not a mocked filename list.
test('unit runner discovers flat and nested TypeScript tests with spaces', (t) => {
  const { write, run } = fixture(t);
  write('flat.test.ts', "import { test } from 'node:test'; const n: number = 1; test('flat executed', () => { if (n !== 1) throw Error('bad'); });");
  write('nested space/with space.test.ts', "import { test } from 'node:test'; const n: number = 2; test('nested executed', () => { if (n !== 2) throw Error('bad'); });");
  write('ignored.ts', "throw Error('non-test source must not execute');");
  write('directory.test.ts/ignored.ts', "throw Error('matching directory must not execute');");
  const result = run();
  assert.equal(result.error, undefined);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /flat executed/);
  assert.match(result.stdout, /nested executed/);
  assert.match(result.stdout, /# tests 2\b/);
});

test('unit runner propagates a discovered failing test', (t) => {
  const { write, run } = fixture(t);
  write('nested/fails.test.ts', "import { test } from 'node:test'; test('failure executed', () => { throw Error('intentional runner oracle'); });");
  const result = run();
  assert.equal(result.error, undefined);
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stdout, /intentional runner oracle/);
  assert.match(result.stdout, /# fail 1\b/);
});

test('unit runner rejects an empty match instead of reporting a false pass', (t) => {
  const result = fixture(t).run();
  assert.equal(result.error, undefined);
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stderr, /No unit test files matched/);
});
