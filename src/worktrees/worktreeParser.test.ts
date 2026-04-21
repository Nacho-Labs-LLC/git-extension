import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseWorktreeList } from './worktreeParser';

const BASIC_PORCELAIN = `worktree /home/user/project
HEAD abc123def456789012345678901234567890abcd
branch refs/heads/main

worktree /home/user/project-feature
HEAD def456abc123789012345678901234567890abcd
branch refs/heads/feature/foo

`;

const DETACHED_PORCELAIN = `worktree /home/user/project
HEAD abc123def456789012345678901234567890abcd
branch refs/heads/main

worktree /home/user/project-detached
HEAD beef0123456789012345678901234567890abcd
detached

`;

const LOCKED_PORCELAIN = `worktree /home/user/project
HEAD abc123def456789012345678901234567890abcd
branch refs/heads/main

worktree /home/user/project-locked
HEAD cafe1234567890123456789012345678901234ab
branch refs/heads/locked-branch
locked reason goes here

`;

const BARE_PORCELAIN = `worktree /home/user/project.git
HEAD 0000000000000000000000000000000000000000
bare

`;

describe('parseWorktreeList', () => {
  it('parses a basic two-worktree list', () => {
    const result = parseWorktreeList(BASIC_PORCELAIN);
    assert.equal(result.length, 2);

    const [main, feature] = result;
    assert.equal(main.path, '/home/user/project');
    assert.equal(main.sha, 'abc123def456789012345678901234567890abcd');
    assert.equal(main.branch, 'main');
    assert.equal(main.isMain, true);
    assert.equal(main.isBare, false);
    assert.equal(main.isDetached, false);
    assert.equal(main.isLocked, false);
    assert.equal(main.isDirty, false);

    assert.equal(feature.path, '/home/user/project-feature');
    assert.equal(feature.branch, 'feature/foo');
    assert.equal(feature.isMain, false);
  });

  it('strips refs/heads/ prefix from branch names', () => {
    const [{ branch }] = parseWorktreeList(BASIC_PORCELAIN);
    assert.equal(branch, 'main');
  });

  it('parses a detached HEAD worktree', () => {
    const result = parseWorktreeList(DETACHED_PORCELAIN);
    assert.equal(result.length, 2);

    const detached = result[1];
    assert.equal(detached.isDetached, true);
    assert.equal(detached.branch, '');
  });

  it('parses a locked worktree', () => {
    const result = parseWorktreeList(LOCKED_PORCELAIN);
    assert.equal(result.length, 2);
    assert.equal(result[1].isLocked, true);
  });

  it('parses a bare worktree', () => {
    const result = parseWorktreeList(BARE_PORCELAIN);
    assert.equal(result.length, 1);
    assert.equal(result[0].isBare, true);
    assert.equal(result[0].isMain, true);
  });

  it('returns [] for empty input', () => {
    const result = parseWorktreeList('');
    assert.equal(result.length, 0);
  });

  it('isDirty defaults to false for all entries', () => {
    const result = parseWorktreeList(BASIC_PORCELAIN);
    assert.ok(result.every((wt) => wt.isDirty === false));
  });

  it('handles single-worktree repos (no linked worktrees)', () => {
    const single = `worktree /home/user/project\nHEAD abc123def456789012345678901234567890abcd\nbranch refs/heads/main\n`;
    const result = parseWorktreeList(single);
    assert.equal(result.length, 1);
    assert.equal(result[0].isMain, true);
  });
});
