import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { promisify } from 'node:util';

import { blameFile, parseBlamePorcelain, type BlameEntry } from './blame';
import { gitBlameLineSha } from './gitBlameSha';

const execFileAsync = promisify(execFile);

const FIXTURE_BARE = path.resolve(__dirname, '../../fixtures/repo.git');

// ───────────────────────────────────────────────────────────────────────────
// parseBlamePorcelain — pure parser tests against synthetic input. These
// don't touch disk and exercise the exact format cases we care about.
// ───────────────────────────────────────────────────────────────────────────

describe('parseBlamePorcelain', () => {
  it('parses a single-line blame hunk with full metadata', () => {
    const stdout = [
      'abcdef0123456789abcdef0123456789abcdef01 1 1 1',
      'author Jane Doe',
      'author-mail <jane@example.com>',
      'author-time 1700000000',
      'author-tz +0000',
      'committer Jane Doe',
      'committer-mail <jane@example.com>',
      'committer-time 1700000000',
      'committer-tz +0000',
      'summary first commit',
      'filename src/a.ts',
      '\texport const x = 1;',
      '',
    ].join('\n');

    const entries = parseBlamePorcelain(stdout);
    assert.equal(entries.length, 1);
    assert.deepEqual(entries[0], {
      line: 1,
      sha: 'abcdef0123456789abcdef0123456789abcdef01',
      author: 'Jane Doe',
      email: 'jane@example.com',
      timestamp: 1700000000,
      summary: 'first commit',
      isUncommitted: false,
    });
  });

  it('carries commit metadata across repeated sha headers', () => {
    // The porcelain format emits extended metadata only on the first hunk
    // for each sha. Subsequent hunks have the header but no author/summary.
    const stdout = [
      'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa 1 1 3',
      'author Alice',
      'author-mail <alice@example.com>',
      'author-time 1700000100',
      'author-tz +0000',
      'summary first commit',
      'filename a.ts',
      '\tline one',
      'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa 2 2',
      'filename a.ts',
      '\tline two',
      'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa 3 3',
      'filename a.ts',
      '\tline three',
      '',
    ].join('\n');

    const entries = parseBlamePorcelain(stdout);
    assert.equal(entries.length, 3);
    for (const entry of entries) {
      assert.equal(entry.author, 'Alice');
      assert.equal(entry.email, 'alice@example.com');
      assert.equal(entry.timestamp, 1700000100);
      assert.equal(entry.summary, 'first commit');
      assert.equal(entry.isUncommitted, false);
    }
    assert.deepEqual(
      entries.map((e) => e.line),
      [1, 2, 3],
    );
  });

  it('flags the null sha as uncommitted', () => {
    const stdout = [
      '0000000000000000000000000000000000000000 1 1 1',
      'author Not Committed Yet',
      'author-mail <not.committed.yet@example.com>',
      'author-time 1700000200',
      'author-tz +0000',
      'summary Version of x.ts from x.ts',
      'filename x.ts',
      '\tconst y = 2;',
      '',
    ].join('\n');

    const entries = parseBlamePorcelain(stdout);
    assert.equal(entries.length, 1);
    assert.equal(entries[0]!.isUncommitted, true);
    assert.equal(
      entries[0]!.sha,
      '0000000000000000000000000000000000000000',
    );
  });

  it('returns [] when the blame output contains NUL bytes (binary)', () => {
    const stdout = [
      'abcdef0123456789abcdef0123456789abcdef01 1 1 1',
      'author Bob',
      'author-mail <bob@example.com>',
      'author-time 1700000000',
      'summary bin',
      'filename b.png',
      '\tbinary\0payload',
    ].join('\n');
    assert.deepEqual(parseBlamePorcelain(stdout), []);
  });

  it('returns [] on empty input', () => {
    assert.deepEqual(parseBlamePorcelain(''), []);
  });

  it('tolerates unknown header keys (committer-*, boundary, previous)', () => {
    const stdout = [
      'abcdef0123456789abcdef0123456789abcdef01 1 1 1',
      'author Jane',
      'author-mail <jane@example.com>',
      'author-time 1700000000',
      'author-tz +0000',
      'committer Jane',
      'committer-mail <jane@example.com>',
      'committer-time 1700000000',
      'committer-tz +0000',
      'summary hi',
      'boundary',
      'previous deadbeefdeadbeefdeadbeefdeadbeefdeadbeef src/a.ts',
      'filename src/a.ts',
      '\tcode',
      '',
    ].join('\n');

    const entries = parseBlamePorcelain(stdout);
    assert.equal(entries.length, 1);
    assert.equal(entries[0]!.author, 'Jane');
    assert.equal(entries[0]!.summary, 'hi');
  });

  it('returns entries sorted by line number even if input is out of order', () => {
    const stdout = [
      'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa 1 2 1',
      'author A',
      'author-mail <a@e>',
      'author-time 1',
      'summary s',
      'filename f',
      '\ttwo',
      'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb 1 1 1',
      'author B',
      'author-mail <b@e>',
      'author-time 2',
      'summary t',
      'filename f',
      '\tone',
      '',
    ].join('\n');

    const entries = parseBlamePorcelain(stdout);
    assert.deepEqual(
      entries.map((e) => e.line),
      [1, 2],
    );
  });
});

// ───────────────────────────────────────────────────────────────────────────
// blameFile — integration tests against a clone of the T-003 fixture repo.
// The fixture is bare, so we clone it into a tmpdir per test-suite so
// `git blame` has a working tree to operate against.
// ───────────────────────────────────────────────────────────────────────────

describe('blameFile (integration against fixture)', () => {
  let workTree: string;

  before(() => {
    // Precondition: the bare fixture must exist. If not, skip these tests
    // with a loud error — regenerating fixtures is a scripts/ concern.
    assert.ok(
      fs.existsSync(FIXTURE_BARE),
      `Fixture repo missing at ${FIXTURE_BARE} — run scripts/create-fixtures.sh`,
    );
    workTree = fs.mkdtempSync(path.join(os.tmpdir(), 'blame-fixture-'));
    execFileSync('git', ['clone', '--quiet', FIXTURE_BARE, workTree], {
      stdio: 'pipe',
    });
    // Make author ident predictable for any fresh commits we add below.
    execFileSync('git', ['-C', workTree, 'config', 'user.name', 'Test Runner'], {
      stdio: 'pipe',
    });
    execFileSync(
      'git',
      ['-C', workTree, 'config', 'user.email', 'test@example.com'],
      { stdio: 'pipe' },
    );
  });

  after(() => {
    if (workTree && fs.existsSync(workTree)) {
      fs.rmSync(workTree, { recursive: true, force: true, maxRetries: 3 });
    }
  });

  it('returns correct author/sha/summary for each line of src/hello.ts', async () => {
    const filePath = path.join(workTree, 'src', 'hello.ts');
    const entries = await blameFile(workTree, filePath);

    // hello.ts at HEAD has 7 lines:
    //   1  export function hello(name: string): string {
    //   2    return `Hello, ${name}! Welcome.`;
    //   3  }
    //   4  (blank)
    //   5  export function goodbye(name: string): string {
    //   6    return `Goodbye, ${name}.`;
    //   7  }
    assert.equal(entries.length, 7, 'expected 7 blame entries');
    assert.deepEqual(
      entries.map((e) => e.line),
      [1, 2, 3, 4, 5, 6, 7],
    );

    for (const entry of entries) {
      assert.equal(entry.author, 'Fixture Author');
      assert.equal(entry.email, 'fixture@example.com');
      assert.match(entry.sha, /^[0-9a-f]{40}$/);
      assert.equal(entry.isUncommitted, false);
      assert.ok(entry.summary.length > 0, 'summary should be non-empty');
      assert.ok(entry.timestamp > 0, 'timestamp should be populated');
    }

    // The goodbye function (lines 5-6) was introduced by the
    // "feat: add goodbye function" commit — those lines must share a sha
    // and their summary must reference goodbye. We don't assert anything
    // about the blank line (line 4) or the trailing `}` (line 7) because
    // git's diff heuristic can attribute those to adjacent commits when
    // the content matches (e.g. the `}` at line 7 often matches the `}`
    // at line 3 in the initial commit).
    const goodbyeSha = entries[4]!.sha;
    assert.equal(entries[5]!.sha, goodbyeSha);
    assert.match(entries[4]!.summary, /goodbye/);

    // Line 2 was rewritten by commit 3 ("! Welcome.") — its summary must
    // also reference goodbye since that's the commit that changed it.
    assert.match(entries[1]!.summary, /goodbye/);
  });

  it('returns [] for an untracked file (no throw)', async () => {
    const untrackedPath = path.join(workTree, 'src', 'brand-new.ts');
    fs.writeFileSync(untrackedPath, 'export const x = 1;\n', 'utf8');

    const entries = await blameFile(workTree, untrackedPath);
    assert.deepEqual(entries, []);
  });

  it('returns [] for a binary file (no throw)', async () => {
    // Commit a file with NUL bytes into the clone so we exercise the
    // binary-detection path on a real blame invocation. The fixture's
    // icon.png doesn't have NUL bytes so we add our own.
    const binaryPath = path.join(workTree, 'assets', 'blob.bin');
    fs.mkdirSync(path.dirname(binaryPath), { recursive: true });
    fs.writeFileSync(
      binaryPath,
      Uint8Array.from([0x00, 0x01, 0x02, 0x00, 0xff, 0x00, 0xab, 0xcd]),
    );
    execFileSync('git', ['-C', workTree, 'add', 'assets/blob.bin'], {
      stdio: 'pipe',
    });
    execFileSync(
      'git',
      ['-C', workTree, 'commit', '-m', 'chore: add binary blob'],
      { stdio: 'pipe' },
    );

    const entries = await blameFile(workTree, binaryPath);
    assert.deepEqual(entries, []);
  });

  for (const relativePath of ['..notes.ts', path.join('..config', 'settings.ts')]) {
    it(`blames an in-repository path beginning with two dots: ${relativePath}`, async () => {
      const filePath = path.join(workTree, relativePath);
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, 'export const value = true;\n', 'utf8');
      execFileSync('git', ['-C', workTree, 'add', '--', relativePath], { stdio: 'pipe' });
      execFileSync('git', ['-C', workTree, 'commit', '-m', 'test: add dot-prefixed path'], {
        stdio: 'pipe',
      });
      const sha = execFileSync('git', ['-C', workTree, 'rev-parse', 'HEAD'], {
        encoding: 'utf8',
      }).trim();

      const entries = await blameFile(workTree, filePath);
      assert.equal(entries.length, 1);
      assert.equal(entries[0]!.line, 1);
      assert.equal(entries[0]!.sha, sha);
      assert.equal(entries[0]!.author, 'Test Runner');
      assert.equal(entries[0]!.summary, 'test: add dot-prefixed path');
      assert.equal(entries[0]!.isUncommitted, false);
      assert.equal(await gitBlameLineSha(workTree, filePath, 1), sha);
    });
  }

  for (const [rootDir, relativePath] of [['src', 'README.md'], ['sr', 'src/hello.ts']] as const) {
    it(`rejects a tracked path outside the supplied ${rootDir} root`, async () => {
      const root = path.join(workTree, rootDir);
      const filePath = path.join(workTree, relativePath);
      fs.mkdirSync(root, { recursive: true });
      // Git can blame this path from the nested root. Only our containment
      // guard rejects it; an empty result caused by a Git error cannot pass.
      const raw = execFileSync('git', [
        '-C', root, 'blame', '--porcelain', '--', path.relative(root, filePath),
      ], { encoding: 'utf8' });
      assert.ok(parseBlamePorcelain(raw).length > 0);
      assert.deepEqual(await blameFile(root, filePath), []);
      assert.equal(await gitBlameLineSha(root, filePath, 1), null);
    });
  }

  it('returns [] when filePath is repoRoot itself', async () => {
    assert.deepEqual(await blameFile(workTree, workTree), []);
    assert.equal(await gitBlameLineSha(workTree, workTree, 1), null);
  });

  it('returns [] for a path outside repoRoot (traversal guard)', async () => {
    // A sibling tmpdir outside the clone — the resolver guard should kick in
    // before we even invoke git.
    const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'blame-outside-'));
    const outside = path.join(outsideDir, 'evil.ts');
    fs.writeFileSync(outside, '// not in repo\n', 'utf8');
    try {
      const entries = await blameFile(workTree, outside);
      assert.deepEqual(entries, []);
    } finally {
      fs.rmSync(outsideDir, { recursive: true, force: true });
    }
  });

  it('accepts a file path that starts with "-" without treating it as a flag', async () => {
    // Add `--weird.ts` to the repo; if our guard leaked the arg-list
    // separator, git would interpret `--weird.ts` as an unknown flag and
    // the call would throw (→ []). So this test both proves the injection
    // defence works and that we can still blame adversarially-named files.
    const weirdPath = path.join(workTree, '--weird.ts');
    fs.writeFileSync(weirdPath, 'export const weird = true;\n', 'utf8');
    execFileSync('git', ['-C', workTree, 'add', '--', '--weird.ts'], {
      stdio: 'pipe',
    });
    execFileSync(
      'git',
      ['-C', workTree, 'commit', '-m', 'chore: add weirdly-named file'],
      { stdio: 'pipe' },
    );

    const entries = await blameFile(workTree, weirdPath);
    assert.equal(entries.length, 1);
    assert.equal(entries[0]!.line, 1);
    assert.match(entries[0]!.sha, /^[0-9a-f]{40}$/);
    assert.equal(entries[0]!.author, 'Test Runner');
  });

  it('blames at an explicit ref when `options.ref` is given', async () => {
    // Blame hello.ts at HEAD and at its initial commit — the initial version
    // only has 3 lines, so the result shapes differ.
    const filePath = path.join(workTree, 'src', 'hello.ts');

    const { stdout: firstShaStdout } = await execFileAsync('git', [
      '-C',
      workTree,
      'rev-list',
      '--max-parents=0',
      'HEAD',
    ]);
    const initialSha = firstShaStdout.trim();
    assert.match(initialSha, /^[0-9a-f]{40}$/);

    const entries: BlameEntry[] = await blameFile(workTree, filePath, {
      ref: initialSha,
    });
    assert.equal(entries.length, 3, 'initial hello.ts had 3 lines');
    for (const entry of entries) {
      assert.equal(entry.sha, initialSha);
    }
  });
});
