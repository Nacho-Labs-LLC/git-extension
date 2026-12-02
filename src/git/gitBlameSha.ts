// Minimal single-line blame helper used by the T-011 commands. This exists
// only so the commands branch can typecheck and run without T-004 in place —
// once the full blame parser lands, the commands can swap to it and this
// file should be deleted.
//
// IMPORTANT: Uses execFile (never exec / shell interpolation), per CLAUDE.md.

import { execFile } from 'child_process';
import * as path from 'path';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

const NULL_SHA = '0000000000000000000000000000000000000000';

/**
 * Returns the full commit sha that last touched the given line, or null if
 * the line is uncommitted (e.g. local edits, or blame output missing).
 *
 * @param repoRoot  absolute path to the git repository root
 * @param filePath  absolute path to the file under blame
 * @param line      1-based line number
 */
export async function gitBlameLineSha(
  repoRoot: string,
  filePath: string,
  line: number,
): Promise<string | null> {
  if (!Number.isInteger(line) || line < 1) {
    return null;
  }
  const relPath = path.relative(repoRoot, filePath);
  // Reject parent components, not valid names such as `..notes.ts`.
  if (!relPath || relPath === '..' || relPath.startsWith(`..${path.sep}`) || path.isAbsolute(relPath)) {
    return null;
  }

  const { stdout } = await execFileAsync(
    'git',
    [
      '-C',
      repoRoot,
      'blame',
      '-p',
      '-L',
      `${line},${line}`,
      '--',
      relPath,
    ],
    { windowsHide: true, maxBuffer: 256 * 1024 },
  );

  const firstLine = stdout.split('\n', 1)[0] ?? '';
  const sha = firstLine.split(' ', 1)[0] ?? '';
  if (!sha || sha === NULL_SHA) {
    return null;
  }
  return sha;
}

/**
 * Resolves a revision expression (e.g. `"<sha>~"`) to a full sha. Returns
 * null if the revision doesn't exist (common for the initial commit).
 */
export async function gitRevParse(
  repoRoot: string,
  rev: string,
): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync(
      'git',
      ['-C', repoRoot, 'rev-parse', '--verify', rev],
      { windowsHide: true, maxBuffer: 64 * 1024 },
    );
    const sha = stdout.trim();
    return sha || null;
  } catch {
    return null;
  }
}
