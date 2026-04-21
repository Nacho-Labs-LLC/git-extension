import { execFile } from 'child_process';
import { promisify } from 'util';
import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'node:path';

const execFileAsync = promisify(execFile);

// ─── Types ────────────────────────────────────────────────────────────────────

export interface CommitMessage {
  sha: string;
  subject: string;
  body: string;
}

export interface SquashOptions {
  repoRoot: string;
  /**
   * SHAs in oldest→newest order (reversed from display order).
   * shas[0] is the oldest commit (becomes the `pick`),
   * shas[1..n] become `squash` lines.
   */
  shas: string[];
  /** The combined commit message to write. */
  message: string;
}

export interface SquashResult {
  success: boolean;
  error?: string;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Fetch the full commit message (subject + body) for each SHA.
 * Returns entries in the same order as `shas`.
 */
export async function getCommitMessages(
  repoRoot: string,
  shas: string[],
): Promise<CommitMessage[]> {
  const results = await Promise.all(
    shas.map(async (sha) => {
      try {
        const { stdout } = await execFileAsync(
          'git',
          ['-C', repoRoot, 'log', '--format=%s%n%n%b', '-1', sha],
          { windowsHide: true },
        );
        const text = stdout.trimEnd();
        const newlineIdx = text.indexOf('\n');
        const subject = newlineIdx === -1 ? text : text.slice(0, newlineIdx);
        const body = newlineIdx === -1 ? '' : text.slice(newlineIdx + 1).trimStart();
        return { sha, subject, body };
      } catch {
        return { sha, subject: sha.slice(0, 8), body: '' };
      }
    }),
  );
  return results;
}

/**
 * Build a human-readable combined message template, similar to what git
 * generates during an interactive squash. Each commit gets a section.
 *
 * The first commit's message is the "primary" — it appears at the top.
 * Subsequent messages are appended below a separator comment.
 */
export function buildCombinedMessage(commits: CommitMessage[]): string {
  const parts: string[] = [];

  for (let i = 0; i < commits.length; i++) {
    const { subject, body } = commits[i];
    const isFirst = i === 0;

    if (!isFirst) {
      parts.push(`\n# This is the commit message #${i + 1}:\n`);
    }

    parts.push(subject);
    if (body) {
      parts.push('\n' + body);
    }
  }

  parts.push(
    '\n\n# Instructions:',
    '# Edit the combined commit message above.',
    '# Save and close this document to proceed with the squash.',
    '# Close without saving to abort.',
  );

  return parts.join('\n');
}

/**
 * Validate that `shas` (in display order, newest→oldest) form a contiguous
 * parent chain. Returns an error description string if invalid.
 */
export async function validateContiguous(
  repoRoot: string,
  displayOrderShas: string[],
): Promise<string | undefined> {
  if (displayOrderShas.length < 2) {
    return 'Select at least 2 commits to squash.';
  }

  // Display order is newest→oldest. Reverse for oldest→newest iteration.
  const ordered = [...displayOrderShas].reverse();

  for (let i = 0; i < ordered.length - 1; i++) {
    const olderSha = ordered[i];
    const newerSha = ordered[i + 1];

    try {
      const { stdout } = await execFileAsync(
        'git',
        ['-C', repoRoot, 'rev-parse', '--verify', `${newerSha}^`],
        { windowsHide: true },
      );
      const directParent = stdout.trim();

      if (directParent !== olderSha) {
        // Allow full SHA prefix matching
        if (!directParent.startsWith(olderSha) && !olderSha.startsWith(directParent)) {
          return 'Selected commits must be contiguous — there are gaps between them.';
        }
      }
    } catch {
      return `Cannot resolve parent of commit ${newerSha.slice(0, 8)}.`;
    }
  }

  return undefined;
}

/**
 * Perform a scripted interactive squash using `git rebase -i`.
 *
 * Both GIT_SEQUENCE_EDITOR and GIT_EDITOR are replaced by small Node.js
 * helper scripts written to a temp directory, so no shell interpolation
 * is needed and the approach works cross-platform.
 */
export async function squashCommits(options: SquashOptions): Promise<SquashResult> {
  const { repoRoot, shas, message } = options;

  // shas are oldest→newest
  const oldestSha = shas[0];

  // Resolve parent of the oldest commit (rebase base)
  let parentSha: string;
  try {
    const { stdout } = await execFileAsync(
      'git',
      ['-C', repoRoot, 'rev-parse', '--verify', `${oldestSha}^`],
      { windowsHide: true },
    );
    parentSha = stdout.trim();
    if (!parentSha) throw new Error('empty parent');
  } catch {
    return {
      success: false,
      error: `Cannot find the parent commit of ${oldestSha.slice(0, 8)}. Is it a root commit?`,
    };
  }

  // Fetch subjects for the todo list
  const subjects = await Promise.all(
    shas.map(async (sha) => {
      try {
        const { stdout } = await execFileAsync(
          'git',
          ['-C', repoRoot, 'log', '--format=%s', '-1', sha],
          { windowsHide: true },
        );
        return stdout.trim().replace(/\n/g, ' ');
      } catch {
        return sha.slice(0, 8);
      }
    }),
  );

  // Build rebase todo: pick oldest, squash the rest
  const todoLines = shas.map((sha, i) =>
    i === 0
      ? `pick ${sha} ${subjects[i]}`
      : `squash ${sha} ${subjects[i]}`,
  );
  const todo = todoLines.join('\n') + '\n';

  // Temp workspace
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'git-squash-'));
  const todoFile = path.join(tmpDir, 'rebase-todo');
  const msgFile = path.join(tmpDir, 'squash-msg');
  const seqEditorScript = path.join(tmpDir, 'seq-editor.js');
  const msgEditorScript = path.join(tmpDir, 'msg-editor.js');

  try {
    await Promise.all([
      fs.writeFile(todoFile, todo, 'utf8'),
      fs.writeFile(msgFile, message, 'utf8'),
    ]);

    // Helper scripts: git calls them as `<script> <git-controlled-file>`.
    // process.argv[2] is the git-controlled file path.
    const todoFileJson = JSON.stringify(todoFile);
    const msgFileJson = JSON.stringify(msgFile);

    await fs.writeFile(
      seqEditorScript,
      `"use strict";const fs=require("fs");fs.copyFileSync(${todoFileJson},process.argv[process.argv.length-1]);`,
      'utf8',
    );
    await fs.writeFile(
      msgEditorScript,
      `"use strict";const fs=require("fs");fs.copyFileSync(${msgFileJson},process.argv[process.argv.length-1]);`,
      'utf8',
    );

    // Quote paths for the shell on Windows/Unix
    const nodeExe = process.execPath;
    const q = (p: string): string => `"${p.replace(/"/g, '\\"')}"`;

    await execFileAsync(
      'git',
      ['-C', repoRoot, 'rebase', '-i', parentSha],
      {
        windowsHide: true,
        env: {
          ...process.env,
          GIT_SEQUENCE_EDITOR: `${q(nodeExe)} ${q(seqEditorScript)}`,
          GIT_EDITOR: `${q(nodeExe)} ${q(msgEditorScript)}`,
        },
      },
    );

    return { success: true };
  } catch (err: unknown) {
    const e = err as { stderr?: string; stdout?: string; message?: string };
    const detail = (e.stderr ?? e.stdout ?? e.message ?? 'Unknown error').trim();

    // Attempt to abort any in-progress rebase
    try {
      await execFileAsync('git', ['-C', repoRoot, 'rebase', '--abort'], {
        windowsHide: true,
      });
    } catch {
      // Ignore — may not be in a rebase state
    }

    return { success: false, error: detail };
  } finally {
    try {
      await fs.rm(tmpDir, { recursive: true, force: true });
    } catch {
      // Best-effort cleanup
    }
  }
}
