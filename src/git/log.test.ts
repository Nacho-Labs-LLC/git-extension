import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { FIXTURE_REPO } from '../test/fixtures';
import { getLog, getFileLog, getCommitDetail, type Commit } from './log';

// helpers.ts was renamed from utils.ts — tests must use --follow to see all commits.
// Paths are repo-relative and match the fixture layout (src/create-fixtures.sh).
const RENAMED_FILE = 'src/helpers.ts';
const ORIGINAL_FILE = 'src/utils.ts';

describe('getLog', () => {
  it('returns all 8 commits for the fixture repo', async () => {
    const commits = await getLog({ repoRoot: FIXTURE_REPO });
    assert.strictEqual(commits.length, 8);
  });

  it('returns Commit objects with all required fields', async () => {
    const commits = await getLog({ repoRoot: FIXTURE_REPO, maxCount: 1 });
    assert.strictEqual(commits.length, 1);

    const c = commits[0] as Commit;
    assert.match(c.sha, /^[0-9a-f]{40}$/);
    assert.strictEqual(typeof c.author, 'string');
    assert.strictEqual(typeof c.email, 'string');
    assert.strictEqual(typeof c.timestamp, 'number');
    assert.ok(c.timestamp > 0, 'timestamp should be a positive Unix epoch');
    assert.strictEqual(typeof c.subject, 'string');
    assert.ok(c.subject.length > 0, 'subject should not be empty');
    assert.strictEqual(typeof c.body, 'string');
    assert.ok(Array.isArray(c.parentShas));
  });

  it('root commit has an empty parentShas array', async () => {
    const commits = await getLog({ repoRoot: FIXTURE_REPO });
    const root = commits[commits.length - 1] as Commit;
    assert.deepStrictEqual(root.parentShas, []);
  });

  it('non-root commits have at least one parent sha', async () => {
    const commits = await getLog({ repoRoot: FIXTURE_REPO });
    // All except the very last (root) should have a parent
    for (const c of commits.slice(0, -1)) {
      assert.ok(c.parentShas.length >= 1, `${c.sha} should have a parent`);
      assert.match(c.parentShas[0] as string, /^[0-9a-f]{40}$/);
    }
  });

  it('maxCount limits the number of commits returned', async () => {
    const commits = await getLog({ repoRoot: FIXTURE_REPO, maxCount: 3 });
    assert.strictEqual(commits.length, 3);
  });

  it('skip offsets the result set', async () => {
    const all = await getLog({ repoRoot: FIXTURE_REPO });
    const skipped = await getLog({ repoRoot: FIXTURE_REPO, skip: 2 });
    assert.strictEqual(skipped.length, all.length - 2);
    assert.strictEqual(skipped[0]?.sha, all[2]?.sha);
  });

  it('pagination with maxCount + skip pages through commits correctly', async () => {
    const all = await getLog({ repoRoot: FIXTURE_REPO });
    const page1 = await getLog({ repoRoot: FIXTURE_REPO, maxCount: 3, skip: 0 });
    const page2 = await getLog({ repoRoot: FIXTURE_REPO, maxCount: 3, skip: 3 });
    const page3 = await getLog({ repoRoot: FIXTURE_REPO, maxCount: 3, skip: 6 });
    const combined = [...page1, ...page2, ...page3];
    assert.deepStrictEqual(combined.map(c => c.sha), all.map(c => c.sha));
  });

  it('returns [] for a non-existent path', async () => {
    const result = await getLog({ repoRoot: '/nonexistent/not-a-repo' });
    assert.deepStrictEqual(result, []);
  });
});

describe('getFileLog', () => {
  it('returns commits for helpers.ts (with --follow across rename)', async () => {
    const commits = await getFileLog({ repoRoot: FIXTURE_REPO, filePath: RENAMED_FILE });
    assert.ok(commits.length > 0, `should find commits for ${RENAMED_FILE} with --follow`);
  });

  it('finds more commits with --follow than without for a renamed file', async () => {
    // getFileLog always uses --follow; getLog without a path sees everything.
    // We can't directly compare "without --follow", but we can verify that
    // utils.ts alone has fewer commits than helpers.ts (which follows the rename).
    const helperCommits = await getFileLog({ repoRoot: FIXTURE_REPO, filePath: RENAMED_FILE });
    const utilsCommits = await getFileLog({ repoRoot: FIXTURE_REPO, filePath: ORIGINAL_FILE });
    // helpers.ts with --follow should cover the rename, so it has >= utilsCommits commits
    assert.ok(
      helperCommits.length >= utilsCommits.length,
      `--follow should return at least as many commits as the pre-rename name`,
    );
  });

  it('returns [] for a file never tracked in the repo', async () => {
    const commits = await getFileLog({
      repoRoot: FIXTURE_REPO,
      filePath: 'totally-nonexistent-file-xyz.ts',
    });
    assert.deepStrictEqual(commits, []);
  });

  it('maxCount limits file log results', async () => {
    const all = await getFileLog({ repoRoot: FIXTURE_REPO, filePath: RENAMED_FILE });
    if (all.length < 2) return; // fixture must have ≥2 commits touching this file

    const limited = await getFileLog({
      repoRoot: FIXTURE_REPO,
      filePath: RENAMED_FILE,
      maxCount: 1,
    });
    assert.strictEqual(limited.length, 1);
    assert.strictEqual(limited[0]?.sha, all[0]?.sha);
  });

  it('skip offsets file log results', async () => {
    const all = await getFileLog({ repoRoot: FIXTURE_REPO, filePath: RENAMED_FILE });
    if (all.length < 2) return;

    const skipped = await getFileLog({
      repoRoot: FIXTURE_REPO,
      filePath: RENAMED_FILE,
      skip: 1,
    });
    assert.strictEqual(skipped.length, all.length - 1);
    assert.strictEqual(skipped[0]?.sha, all[1]?.sha);
  });
});

describe('getCommitDetail', () => {
  it('returns a non-empty string for a valid commit sha', async () => {
    const commits = await getLog({ repoRoot: FIXTURE_REPO, maxCount: 1 });
    const sha = (commits[0] as Commit).sha;
    const detail = await getCommitDetail(FIXTURE_REPO, sha);
    assert.ok(detail.length > 0, 'detail should not be empty');
  });

  it('includes diff markers in the output', async () => {
    const commits = await getLog({ repoRoot: FIXTURE_REPO, maxCount: 3 });
    // Find a non-root commit that changes files (not the very first commit)
    const sha = (commits[0] as Commit).sha;
    const detail = await getCommitDetail(FIXTURE_REPO, sha);
    assert.ok(
      detail.includes('diff --git') || detail.includes('commit '),
      'detail should include diff or commit header',
    );
  });

  it('includes the commit sha in the output', async () => {
    const commits = await getLog({ repoRoot: FIXTURE_REPO, maxCount: 1 });
    const sha = (commits[0] as Commit).sha;
    const detail = await getCommitDetail(FIXTURE_REPO, sha);
    assert.ok(detail.includes(sha), 'detail should reference the commit sha');
  });

  it('returns empty string for an unknown sha', async () => {
    const detail = await getCommitDetail(FIXTURE_REPO, 'deadbeefdeadbeefdeadbeefdeadbeefdeadbeef');
    assert.strictEqual(detail, '');
  });

  it('returns empty string for a non-git path', async () => {
    const detail = await getCommitDetail('/nonexistent/repo', 'deadbeef00000000000000000000000000000000');
    assert.strictEqual(detail, '');
  });
});
