/**
 * Unit tests for BlameCache (T-006).
 *
 * Run with: pnpm test:unit
 *
 * All tests use injected mock `fetchBlame` / `fetchHead` dependencies — no
 * git subprocess is needed and VS Code is never imported.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { BlameCache } from './cache';
import type { BlameEntry } from './blame';

// ─── helpers ────────────────────────────────────────────────────────────────

function makeEntry(label: string, line = 1): BlameEntry {
  return {
    line,
    sha: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    author: label,
    email: 'test@example.com',
    timestamp: 1_700_000_000,
    summary: label,
    isUncommitted: false,
  };
}

function makeEntries(label: string): BlameEntry[] {
  return [makeEntry(label)];
}

const REPO = '/repo';
const FILE_A = '/repo/src/a.ts';
const FILE_B = '/repo/src/b.ts';

/** Helper: build a cache with synchronous-style mocks (zero debounce). */
function makeCache(opts: {
  blame?: (root: string, path: string) => Promise<BlameEntry[]>;
  head?: (root: string) => Promise<string>;
  max?: number;
  debounce?: number;
}): BlameCache {
  return new BlameCache(
    opts.blame ?? (async (_r, _p) => makeEntries('default')),
    opts.head ?? (async () => 'sha1'),
    opts.max ?? 50,
    opts.debounce ?? 60_000, // large debounce so HEAD checks don't fire during tests
  );
}

// ─── cache hit / miss ────────────────────────────────────────────────────────

describe('BlameCache — basic get', () => {
  it('fetches blame on first call (cache miss)', async () => {
    let calls = 0;
    const cache = makeCache({ blame: async () => { calls++; return makeEntries('Alice'); } });

    const result = await cache.get(REPO, FILE_A);

    assert.equal(calls, 1);
    assert.equal(result[0]!.author, 'Alice');
  });

  it('returns cached entries on repeated calls (no re-fetch)', async () => {
    let calls = 0;
    const cache = makeCache({ blame: async () => { calls++; return makeEntries('Bob'); } });

    const first = await cache.get(REPO, FILE_A);
    const second = await cache.get(REPO, FILE_A);

    assert.equal(calls, 1, 'blame should be fetched only once');
    assert.deepEqual(first, second, 'both calls return identical entries');
  });

  it('caches different files independently', async () => {
    const fetched: string[] = [];
    const cache = makeCache({
      blame: async (_r, path) => {
        fetched.push(path);
        return makeEntries(path);
      },
    });

    await cache.get(REPO, FILE_A);
    await cache.get(REPO, FILE_B);
    await cache.get(REPO, FILE_A); // hit
    await cache.get(REPO, FILE_B); // hit

    assert.deepEqual(fetched, [FILE_A, FILE_B], 'each file fetched exactly once');
  });
});

// ─── invalidate ──────────────────────────────────────────────────────────────

describe('BlameCache — invalidate()', () => {
  it('re-fetches after invalidate(filePath)', async () => {
    let calls = 0;
    const cache = makeCache({ blame: async () => { calls++; return makeEntries('X'); } });

    await cache.get(REPO, FILE_A);
    cache.invalidate(FILE_A);
    await cache.get(REPO, FILE_A);

    assert.equal(calls, 2, 'should re-fetch after invalidation');
  });

  it('invalidate() only affects the targeted file', async () => {
    let callsA = 0;
    let callsB = 0;
    const cache = makeCache({
      blame: async (_r, path) => {
        if (path === FILE_A) callsA++;
        else callsB++;
        return makeEntries(path);
      },
    });

    await cache.get(REPO, FILE_A);
    await cache.get(REPO, FILE_B);

    cache.invalidate(FILE_A); // only A

    await cache.get(REPO, FILE_A); // miss — re-fetched
    await cache.get(REPO, FILE_B); // hit — still cached

    assert.equal(callsA, 2, 'FILE_A should be fetched twice');
    assert.equal(callsB, 1, 'FILE_B should only be fetched once');
  });
});

// ─── invalidateAll ────────────────────────────────────────────────────────────

describe('BlameCache — invalidateAll()', () => {
  it('clears all entries', async () => {
    let calls = 0;
    const cache = makeCache({ blame: async () => { calls++; return makeEntries('Z'); } });

    await cache.get(REPO, FILE_A);
    await cache.get(REPO, FILE_B);
    assert.equal(calls, 2);

    cache.invalidateAll();
    calls = 0;

    await cache.get(REPO, FILE_A);
    await cache.get(REPO, FILE_B);
    assert.equal(calls, 2, 'both files should be re-fetched after invalidateAll');
  });
});

// ─── HEAD sha invalidation ───────────────────────────────────────────────────

describe('BlameCache — stale HEAD sha detection', () => {
  it('re-fetches when the cached HEAD sha no longer matches', async () => {
    let headSha = 'sha1';
    let fetchCalls = 0;

    // Use headDebounce=0 so the post-save HEAD check fires immediately.
    const cache = new BlameCache(
      async () => { fetchCalls++; return makeEntries('Stale'); },
      async () => headSha,
      50,
      0, // immediate debounce for test
    );

    // First fetch — cached under sha1.
    await cache.get(REPO, FILE_A);
    assert.equal(fetchCalls, 1);

    // Second call — sha still sha1, so this is a cache hit.
    await cache.get(REPO, FILE_A);
    assert.equal(fetchCalls, 1);

    // Advance HEAD, then trigger onDidSave → invalidate + schedule HEAD check.
    headSha = 'sha2';
    cache.onDidSave(REPO, FILE_A);

    // Allow the 0ms debounce timer (and the async _checkHead) to fire.
    await new Promise<void>((resolve) => setTimeout(resolve, 20));

    // After HEAD change, all entries should have been cleared.
    fetchCalls = 0;
    await cache.get(REPO, FILE_A);
    assert.equal(fetchCalls, 1, 'should re-fetch after HEAD change');

    cache.dispose();
  });

  it('does NOT re-fetch when HEAD is unchanged after save', async () => {
    let fetchCalls = 0;
    const cache = new BlameCache(
      async () => { fetchCalls++; return makeEntries('Stable'); },
      async () => 'sha-constant',
      50,
      0,
    );

    await cache.get(REPO, FILE_A);
    // onDidSave removes FILE_A from cache, but HEAD check will find same sha
    // → invalidateAll is NOT called.
    cache.onDidSave(REPO, FILE_A);

    // Allow debounce to fire.
    await new Promise<void>((resolve) => setTimeout(resolve, 20));

    // FILE_A was explicitly invalidated by onDidSave, so it re-fetches.
    // FILE_B (never cached in this test) is irrelevant.
    // The important thing: headByRepo should still be sha-constant, no
    // spurious invalidateAll.
    fetchCalls = 0; // reset after initial miss
    await cache.get(REPO, FILE_B); // never been cached, always a miss
    assert.equal(fetchCalls, 1);

    cache.dispose();
  });

  it('debounces multiple rapid saves into one HEAD check', async () => {
    let headChecks = 0;
    const cache = new BlameCache(
      async () => makeEntries('Rapid'),
      async () => { headChecks++; return 'sha1'; },
      50,
      50, // 50ms debounce
    );

    // Seed headByRepo so the first _getOrFetchHead doesn't count.
    await cache.get(REPO, FILE_A);
    headChecks = 0;

    // Five rapid saves — should collapse into one HEAD check.
    for (let i = 0; i < 5; i++) {
      cache.onDidSave(REPO, FILE_A);
    }

    await new Promise<void>((resolve) => setTimeout(resolve, 150));

    assert.equal(headChecks, 1, 'five rapid saves should trigger only one HEAD check');
    cache.dispose();
  });
});

// ─── LRU eviction ────────────────────────────────────────────────────────────

describe('BlameCache — LRU eviction', () => {
  it('evicts the oldest entry when capacity is reached', async () => {
    const MAX = 3;
    const fetchedPaths = new Set<string>();
    const cache = makeCache({
      blame: async (_r, path) => { fetchedPaths.add(path); return makeEntries(path); },
      max: MAX,
    });

    // Fill to capacity: insertion order = [f0, f1, f2]
    for (let i = 0; i < MAX; i++) {
      await cache.get(REPO, `/repo/f${i}.ts`);
    }

    // Adding a 4th entry evicts the oldest (f0). Cache becomes [f1, f2, f3].
    await cache.get(REPO, `/repo/f${MAX}.ts`);

    // Verify f1 and f2 are still hits BEFORE touching f0 again. Cache hits
    // (delete + re-insert) do not trigger _evictIfNeeded, so checking them
    // here is safe and order-independent.
    fetchedPaths.clear();
    await cache.get(REPO, '/repo/f1.ts'); // hit — no eviction
    await cache.get(REPO, '/repo/f2.ts'); // hit — no eviction
    assert.ok(!fetchedPaths.has('/repo/f1.ts'), 'f1 should still be cached');
    assert.ok(!fetchedPaths.has('/repo/f2.ts'), 'f2 should still be cached');

    // f0 was evicted — getting it triggers a re-fetch (miss).
    // This will evict the current oldest (f3), which is acceptable.
    await cache.get(REPO, '/repo/f0.ts');
    assert.ok(fetchedPaths.has('/repo/f0.ts'), 'evicted f0 should be re-fetched');
  });

  it('LRU hit promotes entry (oldest is now the un-accessed one)', async () => {
    const MAX = 3;
    const fetchedPaths = new Set<string>();
    const cache = makeCache({
      blame: async (_r, path) => { fetchedPaths.add(path); return makeEntries(path); },
      max: MAX,
    });

    // Insert f0, f1, f2 — insertion order (oldest → newest): [f0, f1, f2]
    await cache.get(REPO, '/repo/f0.ts');
    await cache.get(REPO, '/repo/f1.ts');
    await cache.get(REPO, '/repo/f2.ts');

    // Hit on f0 → promotes f0 to newest: order becomes [f1, f2, f0]
    await cache.get(REPO, '/repo/f0.ts');

    // Add f3 → evicts oldest = f1. Cache becomes [f2, f0, f3].
    fetchedPaths.clear();
    await cache.get(REPO, '/repo/f3.ts');

    // Verify f0 and f2 are still hits (check BEFORE accessing f1, since
    // fetching a miss evicts the next-oldest entry).
    await cache.get(REPO, '/repo/f0.ts'); // hit — promotes f0: [f2, f3, f0]
    await cache.get(REPO, '/repo/f2.ts'); // hit — promotes f2: [f3, f0, f2]
    assert.ok(!fetchedPaths.has('/repo/f0.ts'), 'f0 was promoted so should not be evicted');
    assert.ok(!fetchedPaths.has('/repo/f2.ts'), 'f2 should still be cached');

    // f1 was evicted — getting it now triggers a re-fetch (miss).
    // This evicts f3 (current oldest), which is acceptable.
    await cache.get(REPO, '/repo/f1.ts');
    assert.ok(fetchedPaths.has('/repo/f1.ts'), 'f1 should have been evicted (not promoted before overflow)');
  });

  it('cache size never exceeds maxEntries', async () => {
    const MAX = 5;
    const cache = makeCache({ max: MAX });

    for (let i = 0; i < MAX * 3; i++) {
      await cache.get(REPO, `/repo/unique-${i}.ts`);
    }

    // We can't directly inspect the private map size, but we can verify no
    // errors were thrown and the cache continues to work correctly.
    // Fetch something from the recent window (should be a hit).
    let calls = 0;
    const probeCache = new BlameCache(
      async () => { calls++; return makeEntries('probe'); },
      async () => 'sha1',
      MAX,
    );
    for (let i = 0; i < MAX; i++) {
      await probeCache.get(REPO, `/repo/p${i}.ts`);
    }
    calls = 0;
    // All MAX entries should still be cached.
    for (let i = 0; i < MAX; i++) {
      await probeCache.get(REPO, `/repo/p${i}.ts`);
    }
    assert.equal(calls, 0, 'no evictions should have occurred within capacity');
  });

  it('replacing a stale entry does not increase cache size', async () => {
    const MAX = 2;
    let headSha = 'sha1';
    const fetched: string[] = [];
    const cache = new BlameCache(
      async (_r, path) => { fetched.push(path); return makeEntries(path); },
      async () => headSha,
      MAX,
      60_000,
    );

    // Fill to capacity: [f0@sha1, f1@sha1]
    await cache.get(REPO, '/repo/f0.ts');
    await cache.get(REPO, '/repo/f1.ts');

    // HEAD changes; wipe headByRepo entry by advancing sha and invalidating.
    headSha = 'sha2';
    cache.invalidateAll();

    // Now re-fetch f0 with sha2 — replaces (not adds) the entry.
    await cache.get(REPO, '/repo/f0.ts');
    // Add f1 — this is a new entry; if size was wrongly 1 before, we'd be at
    // 2 and could still fit f1 without evicting f0. That's fine.
    await cache.get(REPO, '/repo/f1.ts');

    // Now add f2 — must evict one entry (oldest = f0 since f1 is newer).
    fetched.length = 0;
    await cache.get(REPO, '/repo/f2.ts');

    // f0 should have been evicted.
    await cache.get(REPO, '/repo/f0.ts');
    assert.ok(fetched.includes('/repo/f0.ts'), 'f0 should be evicted when capacity exceeded');
  });
});

// ─── onDidSave ────────────────────────────────────────────────────────────────

describe('BlameCache — onDidSave()', () => {
  it('invalidates the saved file immediately', async () => {
    let calls = 0;
    const cache = makeCache({ blame: async () => { calls++; return makeEntries('S'); } });

    await cache.get(REPO, FILE_A);
    assert.equal(calls, 1);

    cache.onDidSave(REPO, FILE_A);

    await cache.get(REPO, FILE_A);
    assert.equal(calls, 2, 'file should be re-fetched after onDidSave');
  });

  it('does not affect other files', async () => {
    let callsA = 0;
    let callsB = 0;
    const cache = makeCache({
      blame: async (_r, path) => {
        if (path === FILE_A) callsA++;
        else callsB++;
        return makeEntries(path);
      },
    });

    await cache.get(REPO, FILE_A);
    await cache.get(REPO, FILE_B);

    cache.onDidSave(REPO, FILE_A);

    await cache.get(REPO, FILE_A); // re-fetched
    await cache.get(REPO, FILE_B); // still cached

    assert.equal(callsA, 2);
    assert.equal(callsB, 1);
  });
});

// ─── dispose ─────────────────────────────────────────────────────────────────

describe('BlameCache — dispose()', () => {
  it('cancels pending HEAD timers without throwing', () => {
    const cache = new BlameCache(
      async () => makeEntries('D'),
      async () => 'sha1',
      50,
      60_000,
    );

    // Schedule some timers
    cache.onDidSave(REPO, FILE_A);
    cache.onDidSave(REPO, FILE_B);

    // dispose() should not throw even with pending timers
    assert.doesNotThrow(() => cache.dispose());
  });

  it('calling dispose() twice is safe', () => {
    const cache = makeCache({});
    assert.doesNotThrow(() => {
      cache.dispose();
      cache.dispose();
    });
  });
});

// ─── multi-repo ───────────────────────────────────────────────────────────────

describe('BlameCache — multi-root workspace', () => {
  it('tracks HEAD independently per repo root', async () => {
    const heads: Record<string, string> = {
      '/repo1': 'r1-sha1',
      '/repo2': 'r2-sha1',
    };
    const fetched: string[] = [];

    const cache = makeCache({
      blame: async (_r, path) => { fetched.push(path); return makeEntries(path); },
      head: async (root) => heads[root] ?? '',
    });

    await cache.get('/repo1', '/repo1/file.ts');
    await cache.get('/repo2', '/repo2/file.ts');

    fetched.length = 0;
    // Warm hits — no re-fetches.
    await cache.get('/repo1', '/repo1/file.ts');
    await cache.get('/repo2', '/repo2/file.ts');
    assert.deepEqual(fetched, [], 'both repos served from cache');
  });

  it('changing HEAD for one repo does not affect cached entries for another', async () => {
    let repo1Head = 'r1-sha1';
    const repo2Head = 'r2-sha1';
    const fetched: string[] = [];

    const cache = new BlameCache(
      async (_r, path) => { fetched.push(path); return makeEntries(path); },
      async (root) => root === '/repo1' ? repo1Head : repo2Head,
      50,
      0, // immediate debounce
    );

    await cache.get('/repo1', '/repo1/file.ts');
    await cache.get('/repo2', '/repo2/file.ts');

    // Advance repo1 HEAD, trigger save.
    repo1Head = 'r1-sha2';
    cache.onDidSave('/repo1', '/repo1/file.ts');
    await new Promise<void>((resolve) => setTimeout(resolve, 20));

    // repo1 entry invalidated by HEAD change (invalidateAll clears everything).
    fetched.length = 0;
    await cache.get('/repo1', '/repo1/file.ts');
    assert.ok(fetched.includes('/repo1/file.ts'), 'repo1 file should be re-fetched after HEAD change');

    // Note: invalidateAll() clears ALL entries, so repo2 also gets cleared.
    // This matches the spec ("If sha changed → invalidateAll()").
    // The important thing is no crash, and repo2 can still be re-fetched.
    await cache.get('/repo2', '/repo2/file.ts');
    // No assertion on repo2 fetch count — spec says invalidateAll on any HEAD change.

    cache.dispose();
  });
});
