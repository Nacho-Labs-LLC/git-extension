import { execFile } from 'child_process';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

// Null byte (\x00) prefixes each record (separator between commits).
// SOH (\x01) terminates each record so body newlines don't split records.
const LOG_FORMAT = '%x00%H%n%an%n%ae%n%at%n%P%n%s%n%b%x01';

export interface Commit {
  sha: string;
  author: string;
  email: string;
  /** Unix epoch seconds. */
  timestamp: number;
  subject: string;
  body: string;
  /** Empty array for root commits (%P is empty). */
  parentShas: string[];
}

export interface LogOptions {
  repoRoot: string;
  maxCount?: number;
  skip?: number;
  /** Pass `--all` to include all branches/tags (used by the commit graph). */
  all?: boolean;
  /** Pass `--topo-order` for consistent topological ordering (used by the commit graph). */
  topoOrder?: boolean;
}

export interface FileLogOptions extends LogOptions {
  filePath: string;
}

function buildLogArgs(options: LogOptions): string[] {
  const args: string[] = [`--format=${LOG_FORMAT}`];
  if (options.all) args.push('--all');
  if (options.topoOrder) args.push('--topo-order');
  if (options.maxCount !== undefined) args.push(`--max-count=${options.maxCount}`);
  if (options.skip !== undefined) args.push(`--skip=${options.skip}`);
  return args;
}

function parseRecords(stdout: string): Commit[] {
  if (!stdout) return [];

  // Records are prefixed by \x00 and terminated by \x01.
  // Split on \x00 and discard the leading empty element.
  const records = stdout.split('\x00').filter(Boolean);
  const commits: Commit[] = [];

  for (const record of records) {
    // Strip the \x01 terminator and any trailing whitespace
    const cleaned = record.replace(/\x01\s*$/, '');

    // Fields (newline-delimited): sha, author, email, timestamp, parents, subject, ...body
    const lines = cleaned.split('\n');
    if (lines.length < 6) continue;

    const sha = lines[0] ?? '';
    if (!sha) continue;

    const author = lines[1] ?? '';
    const email = lines[2] ?? '';
    const timestampStr = lines[3] ?? '0';
    const parentsStr = lines[4] ?? '';
    const subject = lines[5] ?? '';
    const body = lines.slice(6).join('\n').trimEnd();

    const timestamp = parseInt(timestampStr, 10);
    const parentShas = parentsStr.length > 0
      ? parentsStr.split(' ').filter(Boolean)
      : [];

    commits.push({
      sha,
      author,
      email,
      timestamp: Number.isNaN(timestamp) ? 0 : timestamp,
      subject,
      body,
      parentShas,
    });
  }

  return commits;
}

/**
 * Returns structured commit history for the whole repository.
 * Returns `[]` for empty repos, non-git paths, or any git error.
 */
export async function getLog(options: LogOptions): Promise<Commit[]> {
  const { repoRoot } = options;
  try {
    const { stdout } = await execFileAsync(
      'git',
      ['-C', repoRoot, 'log', ...buildLogArgs(options)],
      { windowsHide: true, maxBuffer: 16 * 1024 * 1024 },
    );
    return parseRecords(stdout);
  } catch {
    return [];
  }
}

/**
 * Returns structured commit history for a specific file, following renames
 * via `--follow`.  Returns `[]` when the path was never tracked.
 *
 * Note: git silently ignores `--skip` (and truncates `--max-count` in
 * confusing ways) when `--follow` is on — the rename-detection pass runs
 * before the limit/skip filters are applied. To satisfy the T-005 pagination
 * contract we always fetch the full follow-log and paginate in JS.
 */
export async function getFileLog(options: FileLogOptions): Promise<Commit[]> {
  const { repoRoot, filePath, maxCount, skip } = options;
  try {
    const { stdout } = await execFileAsync(
      'git',
      [
        '-C',
        repoRoot,
        'log',
        `--format=${LOG_FORMAT}`,
        '--follow',
        '--',
        filePath,
      ],
      { windowsHide: true, maxBuffer: 16 * 1024 * 1024 },
    );
    const all = parseRecords(stdout);
    const start = skip ?? 0;
    const end = maxCount === undefined ? all.length : start + maxCount;
    return all.slice(start, end);
  } catch {
    return [];
  }
}

/**
 * Returns the raw `git show --stat --patch` output for a single commit.
 * Returns an empty string if the sha is unknown or on any error.
 */
export async function getCommitDetail(repoRoot: string, sha: string): Promise<string> {
  try {
    const { stdout } = await execFileAsync(
      'git',
      ['-C', repoRoot, 'show', '--stat', '--patch', sha],
      { windowsHide: true, maxBuffer: 100 * 1024 * 1024 },
    );
    return stdout;
  } catch {
    return '';
  }
}
