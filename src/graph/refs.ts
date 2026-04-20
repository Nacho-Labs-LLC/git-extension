import { execFile } from 'child_process';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

export type RefType = 'branch' | 'remoteBranch' | 'tag';

export interface RefLabel {
  name: string;
  fullName: string;
  type: RefType;
  /** True when this branch is the current HEAD (checked-out branch). */
  isHead: boolean;
}

/**
 * Returns a map from full commit SHA → array of ref labels pointing to that commit.
 * Includes local branches, remote branches (excluding remote HEADs), and tags.
 * Annotated tags are resolved to their tagged commit SHA.
 */
export async function getGraphRefs(repoRoot: string): Promise<Map<string, RefLabel[]>> {
  const map = new Map<string, RefLabel[]>();

  try {
    // Determine the currently checked-out branch (null when in detached HEAD state).
    let headBranch: string | null = null;
    try {
      const { stdout } = await execFileAsync(
        'git',
        ['-C', repoRoot, 'symbolic-ref', '--short', 'HEAD'],
        { windowsHide: true, maxBuffer: 1024 * 1024 },
      );
      headBranch = stdout.trim() || null;
    } catch {
      // Detached HEAD — headBranch stays null.
    }

    // %(objectname)     – SHA of the ref's object (tag object for annotated tags)
    // %(*objectname)    – SHA of the tagged commit (non-empty for annotated tags only)
    // %(refname)        – full refname, e.g. refs/heads/main
    // %(refname:short)  – short name, e.g. main
    const { stdout } = await execFileAsync(
      'git',
      [
        '-C', repoRoot,
        'for-each-ref',
        '--format=%(objectname)\t%(*objectname)\t%(refname)\t%(refname:short)',
        'refs/heads',
        'refs/remotes',
        'refs/tags',
      ],
      { windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
    );

    for (const line of stdout.split('\n')) {
      if (!line.trim()) continue;

      const parts = line.split('\t');
      if (parts.length < 4) continue;

      const sha = parts[0]?.trim() ?? '';
      const peeledSha = parts[1]?.trim() ?? '';
      const fullName = parts[2]?.trim() ?? '';
      const shortName = parts[3]?.trim() ?? '';

      if (!sha || !fullName || !shortName) continue;

      // For annotated tags the peeled SHA points to the commit; use that.
      const effectiveSha = peeledSha.length === 40 ? peeledSha : sha;

      let type: RefType;
      if (fullName.startsWith('refs/heads/')) {
        type = 'branch';
      } else if (fullName.startsWith('refs/remotes/')) {
        type = 'remoteBranch';
      } else if (fullName.startsWith('refs/tags/')) {
        type = 'tag';
      } else {
        continue;
      }

      // Skip synthetic remote HEAD pointers (e.g. refs/remotes/origin/HEAD).
      if (fullName.endsWith('/HEAD')) continue;

      const isHead = type === 'branch' && shortName === headBranch;
      const label: RefLabel = { name: shortName, fullName, type, isHead };

      const existing = map.get(effectiveSha);
      if (existing) {
        existing.push(label);
      } else {
        map.set(effectiveSha, [label]);
      }
    }
  } catch {
    // Return whatever we managed to collect; callers tolerate an empty map.
  }

  return map;
}
