/**
 * Tests for showFileAtCommit (T-016).
 *
 * Run with: pnpm test:unit
 *
 * Only `showFileAtCommit` and `EMPTY_TREE_SHA` are tested here — they live
 * in `gitShow.ts` which has no VS Code imports and runs cleanly under
 * node:test.  `makeGitFileUri`, `GitFileProvider`, and `openCommitDiff`
 * depend on the VS Code runtime and are covered by the integration suite.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as path from 'node:path';
import { showFileAtCommit, EMPTY_TREE_SHA } from './gitShow';

// Bare fixture repository created by src/test/fixtures/create-fixtures.sh
const FIXTURE_REPO = path.resolve(__dirname, '../../fixtures/repo.git');

// Full SHAs from the fixture repo (see fixtures/create-fixtures.sh for provenance)
const SHA_WITH_HELPERS = '851263d5423786a96168bd6554dd679c62fd3b52'; // feat: add lerp
const SHA_INITIAL      = '53b9bd4ae595db28b3fbf29c6cecf7d885b281a8'; // chore: initial commit
const SHA_INVALID      = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

describe('showFileAtCommit', () => {
  it('returns correct file content for a known sha and path', async () => {
    const content = await showFileAtCommit(FIXTURE_REPO, SHA_WITH_HELPERS, 'src/helpers.ts');
    assert.ok(content.includes('export function clamp'), 'should contain clamp function');
    assert.ok(content.includes('export function lerp'), 'should contain lerp function');
  });

  it('returns empty string for an invalid SHA', async () => {
    const content = await showFileAtCommit(FIXTURE_REPO, SHA_INVALID, 'src/helpers.ts');
    assert.strictEqual(content, '');
  });

  it('returns empty string for a path that does not exist at the commit', async () => {
    // helpers.ts did not exist at the initial commit — only README.md and src/hello.ts did
    const content = await showFileAtCommit(FIXTURE_REPO, SHA_INITIAL, 'src/helpers.ts');
    assert.strictEqual(content, '');
  });

  it('returns correct content for a file at the root (initial) commit', async () => {
    const content = await showFileAtCommit(FIXTURE_REPO, SHA_INITIAL, 'src/hello.ts');
    // hello.ts existed at the initial commit
    assert.ok(content.length > 0, 'should return non-empty content for hello.ts');
  });

  it('returns empty string for an empty repoRoot', async () => {
    const content = await showFileAtCommit('', SHA_WITH_HELPERS, 'src/helpers.ts');
    assert.strictEqual(content, '');
  });

  it('returns empty string for an empty sha', async () => {
    const content = await showFileAtCommit(FIXTURE_REPO, '', 'src/helpers.ts');
    assert.strictEqual(content, '');
  });

  it('returns empty string for an empty relativePath', async () => {
    const content = await showFileAtCommit(FIXTURE_REPO, SHA_WITH_HELPERS, '');
    assert.strictEqual(content, '');
  });

  it('EMPTY_TREE_SHA is the canonical git empty tree object', () => {
    assert.strictEqual(EMPTY_TREE_SHA, '4b825dc642cb6eb9a060e54bf8d69288fbee4904');
  });

  it('returns empty string when diffed against the empty tree SHA', async () => {
    // The empty tree has no files — any path lookup should return ''
    const content = await showFileAtCommit(FIXTURE_REPO, EMPTY_TREE_SHA, 'src/helpers.ts');
    assert.strictEqual(content, '');
  });
});
