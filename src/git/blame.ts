/**
 * Git blame parser — T-004.
 *
 * Runs `git blame --porcelain` on a file and returns structured per-line
 * entries. This is the foundation for all inline-blame features (E2).
 *
 * Design notes:
 *
 * - `execFile` only. We never interpolate into a shell, and we always use `--`
 *   before the path so a filename starting with `-` cannot masquerade as a
 *   flag. This is the project-wide rule in CLAUDE.md.
 * - The parser is split from the subprocess driver so it can be unit tested
 *   with synthetic stdout; the driver itself is thin and easy to exercise
 *   against the T-003 fixture repo.
 * - Errors are swallowed. Untracked files, binary files, missing git, and
 *   permission errors all resolve to `[]`. Callers display blame data and
 *   have nothing sensible to render on error — throwing would force every
 *   call site to duplicate the same `try/catch → []` boilerplate.
 */

import { execFile } from 'node:child_process';
import * as path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

/**
 * The 40-char all-zeros sha that `git blame` emits for lines that are not
 * yet committed (local unsaved edits, staged-but-uncommitted, etc.).
 */
const NULL_SHA = '0000000000000000000000000000000000000000';

/** Structured per-line blame entry. Stable output shape for the E2 features. */
export interface BlameEntry {
  /** 1-based line number in the final (current) file. */
  line: number;
  /** 40-char commit sha. Equal to `NULL_SHA` when `isUncommitted` is true. */
  sha: string;
  /** Author display name (never `null`; empty string if unknown). */
  author: string;
  /** Author email, with the surrounding `<>` stripped. */
  email: string;
  /** Author timestamp in Unix seconds (not milliseconds). */
  timestamp: number;
  /** First line of the commit message. */
  summary: string;
  /** True when the line is not yet committed (sha is all zeros). */
  isUncommitted: boolean;
}

/**
 * Mutable accumulator used while parsing — the porcelain format emits the
 * extended metadata (author, summary, …) only once per sha, and subsequent
 * hunks from the same commit reuse what we've already learned.
 */
interface CommitMeta {
  author: string;
  email: string;
  timestamp: number;
  summary: string;
}

/**
 * Parse the output of `git blame --porcelain`.
 *
 * Porcelain format (per https://git-scm.com/docs/git-blame#_the_porcelain_format):
 *
 * ```
 * <sha> <origLine> <finalLine> [numLinesInHunk]
 * author <name>
 * author-mail <<email>>
 * author-time <seconds>
 * author-tz <+HHMM>
 * committer <name>
 * committer-mail <<email>>
 * committer-time <seconds>
 * committer-tz <+HHMM>
 * summary <first line of message>
 * [previous <sha> <path>]
 * filename <path>
 * \t<line content>
 * ```
 *
 * The extended header block only appears the first time a sha is encountered;
 * later hunks from the same commit emit just the `<sha> …` header and the
 * `\t<content>` line. We keep a per-sha meta cache to bridge that gap.
 *
 * The parser is defensively lenient — malformed lines are skipped rather than
 * thrown — because `git blame` occasionally emits diagnostic lines we don't
 * model (e.g. the `boundary` tag) and we don't want a parser tweak to break
 * a future git release.
 */
export function parseBlamePorcelain(stdout: string): BlameEntry[] {
  // Binary defence: `git blame` happily blames files containing NUL bytes,
  // producing garbled content lines. Refuse to treat that as valid text blame.
  if (stdout.includes('\0')) {
    return [];
  }

  const lines = stdout.split('\n');
  const metaBySha = new Map<string, CommitMeta>();
  const entries: BlameEntry[] = [];

  let i = 0;
  while (i < lines.length) {
    const headerLine = lines[i];
    if (headerLine === undefined || headerLine === '') {
      i++;
      continue;
    }

    // Header: <sha> <origLine> <finalLine> [numLines]
    const header = /^([0-9a-f]{40})\s+(\d+)\s+(\d+)(?:\s+(\d+))?$/.exec(
      headerLine,
    );
    if (!header) {
      i++;
      continue;
    }

    const sha = header[1]!;
    const finalLine = parseInt(header[3]!, 10);
    i++;

    // Consume extended header entries until we hit the content line (which
    // is prefixed by a literal tab). If we hit the end of output without a
    // content line, we still record the entry using whatever metadata we
    // have so malformed tails don't swallow earlier data.
    const meta: CommitMeta = {
      author: '',
      email: '',
      timestamp: 0,
      summary: '',
      ...metaBySha.get(sha),
    };

    while (i < lines.length && lines[i] !== undefined && !lines[i]!.startsWith('\t')) {
      const ext = lines[i]!;
      if (ext === '') {
        // Blank line between records shouldn't happen in porcelain output,
        // but tolerate it.
        i++;
        continue;
      }
      const spaceIdx = ext.indexOf(' ');
      const key = spaceIdx === -1 ? ext : ext.slice(0, spaceIdx);
      const value = spaceIdx === -1 ? '' : ext.slice(spaceIdx + 1);

      switch (key) {
        case 'author':
          meta.author = value;
          break;
        case 'author-mail':
          // Strip the surrounding `<>` that porcelain always wraps email in.
          meta.email =
            value.startsWith('<') && value.endsWith('>')
              ? value.slice(1, -1)
              : value;
          break;
        case 'author-time': {
          const ts = parseInt(value, 10);
          meta.timestamp = Number.isFinite(ts) ? ts : 0;
          break;
        }
        case 'summary':
          meta.summary = value;
          break;
        // Intentional no-op: committer*, author-tz, previous, filename,
        // boundary. We don't surface them today; future tasks (E2 hover
        // card, file history) can extend BlameEntry when they need them.
        default:
          break;
      }
      i++;
    }

    metaBySha.set(sha, meta);

    // Consume the tab-prefixed content line. We don't need the content —
    // the caller already has the file buffer — but we must advance past it.
    if (i < lines.length && lines[i]!.startsWith('\t')) {
      i++;
    }

    entries.push({
      line: finalLine,
      sha,
      author: meta.author,
      email: meta.email,
      timestamp: meta.timestamp,
      summary: meta.summary,
      isUncommitted: sha === NULL_SHA,
    });
  }

  // Porcelain output is already ordered by final line, but sort defensively
  // so downstream consumers can index by line without surprises.
  entries.sort((a, b) => a.line - b.line);
  return entries;
}

/** Options for {@link blameFile}. */
export interface BlameFileOptions {
  /**
   * Optional git revision to blame (e.g. `'HEAD'`, a sha, `'main~3'`).
   * Defaults to blaming the working-tree copy.
   */
  ref?: string;
  /**
   * Maximum stdout size in bytes. Defaults to 16 MiB — enough for very
   * large source files while still capping accidental runaway output.
   */
  maxBuffer?: number;
  /** Abort signal for cancellation (e.g. when the editor closes the file). */
  signal?: AbortSignal;
}

/**
 * Run `git blame --porcelain` against `filePath` inside `repoRoot` and
 * return structured per-line entries.
 *
 * Returns `[]` (never throws) for:
 *
 * - Files outside `repoRoot` (path traversal guard).
 * - Untracked files (git exits non-zero).
 * - Binary files (detected via NUL-byte in stdout — see the parser).
 * - Missing `git` on PATH (ENOENT).
 * - Any other subprocess failure.
 *
 * Security: the file path is always passed as an argv element after `--`;
 * it is never concatenated into a shell command and a leading `-` cannot
 * be interpreted as a flag.
 */
export async function blameFile(
  repoRoot: string,
  filePath: string,
  options: BlameFileOptions = {},
): Promise<BlameEntry[]> {
  const absRoot = path.resolve(repoRoot);
  const absFile = path.resolve(filePath);
  const rel = path.relative(absRoot, absFile);

  // Empty means "filePath === repoRoot" (not a file we can blame). A parent
  // path component or absolute result means the path escaped the repo;
  // names like `..notes.ts` and `..config/file.ts` are still inside it.
  if (!rel || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
    return [];
  }

  // `--` before the path prevents git from interpreting a filename that
  // starts with `-` as a flag. Normalise to forward slashes so the git
  // pathspec matches regardless of OS (git accepts either on Windows, but
  // forward slashes are universally safe).
  const relPosix = rel.split(path.sep).join('/');

  const args = ['-C', absRoot, 'blame', '--porcelain'];
  if (options.ref !== undefined && options.ref !== '') {
    args.push(options.ref);
  }
  args.push('--', relPosix);

  try {
    const { stdout } = await execFileAsync('git', args, {
      windowsHide: true,
      maxBuffer: options.maxBuffer ?? 16 * 1024 * 1024,
      signal: options.signal,
    });
    return parseBlamePorcelain(stdout);
  } catch {
    return [];
  }
}
