import { describe, it, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import * as posix from 'node:path/posix';

import {
  createResolver,
  isValidGitFile,
  type ResolverFs,
  type ResolverPath,
  type ResolverStats,
} from './repoResolver';

/**
 * Tests use POSIX-style paths so they run identically on Windows and Linux.
 * The resolver is path-module agnostic — we feed it `node:path/posix` below.
 */
const posixPath: ResolverPath = {
  dirname: posix.dirname,
  join: posix.join,
  resolve: posix.resolve,
  isAbsolute: posix.isAbsolute,
};

type FakeEntry =
  | { kind: 'dir' }
  | { kind: 'file'; contents: string };

/**
 * Build a fake filesystem from a flat map of path → entry. Any path not in
 * the map is treated as non-existent (statSync returns null).
 */
function makeFs(entries: Record<string, FakeEntry>): ResolverFs {
  const statFor = (p: string): ResolverStats | null => {
    const entry = entries[p];
    if (!entry) return null;
    return {
      isDirectory: () => entry.kind === 'dir',
      isFile: () => entry.kind === 'file',
    };
  };
  return {
    statSync: statFor,
    readFileSync: (p) => {
      const entry = entries[p];
      if (!entry || entry.kind !== 'file') {
        throw Object.assign(new Error(`ENOENT: ${p}`), { code: 'ENOENT' });
      }
      return entry.contents;
    },
  };
}

describe('isValidGitFile', () => {
  it('accepts canonical submodule gitdir lines', () => {
    assert.equal(isValidGitFile('gitdir: ../.git/modules/sub\n'), true);
  });

  it('accepts worktree gitdir lines with absolute paths', () => {
    assert.equal(
      isValidGitFile('gitdir: /home/u/repo/.git/worktrees/feat\n'),
      true,
    );
  });

  it('tolerates leading whitespace', () => {
    assert.equal(isValidGitFile('  gitdir: ../.git\n'), true);
  });

  it('rejects junk with no gitdir line', () => {
    assert.equal(isValidGitFile('hello world\n'), false);
  });

  it('rejects empty files', () => {
    assert.equal(isValidGitFile(''), false);
  });

  it('rejects gitdir: with no target', () => {
    assert.equal(isValidGitFile('gitdir: \n'), false);
  });
});

describe('createResolver', () => {
  describe('vscode.git primary path', () => {
    it('returns the root reported by the vscode.git API without walking', () => {
      const fs = makeFs({}); // empty — if we walk, we fail
      const getRepoRootFromGitApi = mock.fn((_p: string) => '/ws/repo');
      const resolver = createResolver({
        fs,
        path: posixPath,
        getRepoRootFromGitApi,
      });

      assert.equal(resolver.resolve('/ws/repo/src/a.ts'), '/ws/repo');
      assert.equal(getRepoRootFromGitApi.mock.callCount(), 1);
    });

    it('falls back to the filesystem walk when the API returns null', () => {
      const fs = makeFs({
        '/ws/repo': { kind: 'dir' },
        '/ws/repo/.git': { kind: 'dir' },
      });
      const resolver = createResolver({
        fs,
        path: posixPath,
        getRepoRootFromGitApi: () => null,
      });

      assert.equal(resolver.resolve('/ws/repo/src/a.ts'), '/ws/repo');
    });

    it('falls back to the filesystem walk when the API throws', () => {
      const fs = makeFs({
        '/ws/repo': { kind: 'dir' },
        '/ws/repo/.git': { kind: 'dir' },
      });
      const resolver = createResolver({
        fs,
        path: posixPath,
        getRepoRootFromGitApi: () => {
          throw new Error('extension not active');
        },
      });

      assert.equal(resolver.resolve('/ws/repo/src/a.ts'), '/ws/repo');
    });
  });

  describe('filesystem walk', () => {
    it('finds the repo root for a file in a single-repo workspace', () => {
      const fs = makeFs({
        '/ws/repo/.git': { kind: 'dir' },
      });
      const resolver = createResolver({ fs, path: posixPath });
      assert.equal(
        resolver.resolve('/ws/repo/src/deep/nested/file.ts'),
        '/ws/repo',
      );
    });

    it('resolves each root independently in a multi-root workspace', () => {
      const fs = makeFs({
        '/ws/a/.git': { kind: 'dir' },
        '/ws/b/.git': { kind: 'dir' },
      });
      const resolver = createResolver({ fs, path: posixPath });
      assert.equal(resolver.resolve('/ws/a/x/y.ts'), '/ws/a');
      assert.equal(resolver.resolve('/ws/b/m/n.ts'), '/ws/b');
    });

    it('returns null for paths with no .git ancestor', () => {
      const fs = makeFs({});
      const resolver = createResolver({ fs, path: posixPath });
      assert.equal(resolver.resolve('/tmp/scratch/file.ts'), null);
    });

    it('does not throw when stat errors bubble out of the fs', () => {
      const fs: ResolverFs = {
        statSync: () => {
          throw new Error('EACCES');
        },
        readFileSync: () => {
          throw new Error('EACCES');
        },
      };
      const resolver = createResolver({ fs, path: posixPath });
      // Should complete and return null — not throw — even when every stat fails.
      assert.equal(resolver.resolve('/x/y/z.ts'), null);
    });
  });

  describe('submodules and worktrees', () => {
    it('returns the submodule root when .git is a file with a gitdir pointer', () => {
      const fs = makeFs({
        '/ws/parent/.git': { kind: 'dir' },
        '/ws/parent/modules/sub/.git': {
          kind: 'file',
          contents: 'gitdir: ../../.git/modules/sub\n',
        },
      });
      const resolver = createResolver({ fs, path: posixPath });
      assert.equal(
        resolver.resolve('/ws/parent/modules/sub/src/a.ts'),
        '/ws/parent/modules/sub',
      );
    });

    it('returns the worktree root when .git is a file pointing to worktrees/', () => {
      const fs = makeFs({
        '/ws/orig/.git': { kind: 'dir' },
        '/ws/feature-wt/.git': {
          kind: 'file',
          contents: 'gitdir: /ws/orig/.git/worktrees/feature\n',
        },
      });
      const resolver = createResolver({ fs, path: posixPath });
      assert.equal(
        resolver.resolve('/ws/feature-wt/src/a.ts'),
        '/ws/feature-wt',
      );
    });

    it('ignores malformed .git files and keeps walking to the parent repo', () => {
      const fs = makeFs({
        '/ws/parent/.git': { kind: 'dir' },
        '/ws/parent/weird/.git': { kind: 'file', contents: 'garbage\n' },
      });
      const resolver = createResolver({ fs, path: posixPath });
      assert.equal(
        resolver.resolve('/ws/parent/weird/src/a.ts'),
        '/ws/parent',
      );
    });
  });

  describe('caching', () => {
    let statCalls: number;
    let fs: ResolverFs;

    beforeEach(() => {
      statCalls = 0;
      const entries: Record<string, FakeEntry> = {
        '/ws/repo/.git': { kind: 'dir' },
      };
      fs = {
        statSync: (p) => {
          statCalls++;
          const entry = entries[p];
          if (!entry) return null;
          return {
            isDirectory: () => entry.kind === 'dir',
            isFile: () => entry.kind === 'file',
          };
        },
        readFileSync: () => {
          throw new Error('not expected');
        },
      };
    });

    it('serves repeat lookups from cache without re-walking', () => {
      const resolver = createResolver({ fs, path: posixPath });
      resolver.resolve('/ws/repo/src/a.ts');
      const afterFirst = statCalls;
      resolver.resolve('/ws/repo/src/a.ts');
      assert.equal(statCalls, afterFirst, 'second resolve should be fully cached');
    });

    it('populates cache for intermediate dirs so sibling files are cheap', () => {
      const resolver = createResolver({ fs, path: posixPath });
      resolver.resolve('/ws/repo/src/deep/a.ts');
      const afterFirst = statCalls;
      // A sibling inside an already-walked directory should hit cache at
      // its parent dir and avoid re-checking .git every step up.
      resolver.resolve('/ws/repo/src/deep/b.ts');
      assert.ok(
        statCalls - afterFirst < 2,
        `expected minimal stat calls on cached sibling, got ${statCalls - afterFirst}`,
      );
    });

    it('invalidate() with no arg clears everything', () => {
      const resolver = createResolver({ fs, path: posixPath });
      resolver.resolve('/ws/repo/src/a.ts');
      const afterFirst = statCalls;
      resolver.invalidate();
      resolver.resolve('/ws/repo/src/a.ts');
      assert.ok(
        statCalls > afterFirst,
        'expected fresh stat calls after invalidate()',
      );
    });

    it('invalidate(path) drops only the given entry', () => {
      const resolver = createResolver({ fs, path: posixPath });
      resolver.resolve('/ws/repo/src/a.ts');
      resolver.resolve('/ws/repo/src/b.ts');
      const afterBoth = statCalls;
      resolver.invalidate('/ws/repo/src/a.ts');
      resolver.resolve('/ws/repo/src/b.ts'); // still cached
      assert.equal(statCalls, afterBoth, 'b.ts should still be cached');
    });
  });
});
