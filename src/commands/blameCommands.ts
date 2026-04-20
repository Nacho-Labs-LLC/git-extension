// T-011: blame commands & keybindings.
//
// This module owns the six `gitextension.*` commands declared in package.json.
// It is deliberately minimal: toggles are backed by an internal state bus that
// T-008 (inline blame) and T-010 (gutter blame) will subscribe to, and the
// sha-based commands delegate to a tiny local blame helper (to be replaced by
// T-004's full parser).
//
// Guard pattern (see T-011 acceptance criteria): every handler exits early
// when the active editor is missing or the file is not inside a git repo.
// Errors from subprocesses are surfaced as information messages, never
// thrown — the commands must behave as no-ops on non-git files.

import * as path from 'path';
import * as vscode from 'vscode';
import { gitBlameLineSha, gitRevParse } from '../git/gitBlameSha';

// ---------------------------------------------------------------------------
// vscode.git API shape — minimal subset we consume. Typed locally so we don't
// take a hard dependency on the vscode.git .d.ts file.
// ---------------------------------------------------------------------------

interface GitRepository {
  readonly rootUri: vscode.Uri;
}

interface GitApiV1 {
  readonly repositories: readonly GitRepository[];
  getRepository(uri: vscode.Uri): GitRepository | null;
  toGitUri(uri: vscode.Uri, ref: string): vscode.Uri;
}

interface GitExtensionApi {
  getAPI(version: 1): GitApiV1;
}

async function getGitApi(): Promise<GitApiV1 | null> {
  const ext = vscode.extensions.getExtension<GitExtensionApi>('vscode.git');
  if (!ext) {
    return null;
  }
  const api = ext.isActive ? ext.exports : await ext.activate();
  try {
    return api.getAPI(1);
  } catch {
    return null;
  }
}

async function resolveRepo(
  uri: vscode.Uri | undefined,
): Promise<GitRepository | null> {
  if (!uri || uri.scheme !== 'file') {
    return null;
  }
  const api = await getGitApi();
  if (!api) {
    return null;
  }
  return api.getRepository(uri);
}

interface ActiveLineContext {
  readonly uri: vscode.Uri;
  /** 1-based line number (what git blame's -L expects). */
  readonly line: number;
}

function getActiveLine(): ActiveLineContext | null {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    return null;
  }
  return {
    uri: editor.document.uri,
    line: editor.selection.active.line + 1,
  };
}

// ---------------------------------------------------------------------------
// Toggle state bus — public so T-008 / T-010 can subscribe without coupling
// to this module's command IDs.
// ---------------------------------------------------------------------------

export interface BlameToggleState {
  readonly inlineBlame: boolean;
  readonly gutterBlame: boolean;
}

const CTX_INLINE = 'gitextension.inlineBlame.enabled';
const CTX_GUTTER = 'gitextension.gutterBlame.enabled';

export class BlameCommandsController implements vscode.Disposable {
  private state: BlameToggleState = { inlineBlame: true, gutterBlame: false };
  private readonly emitter = new vscode.EventEmitter<BlameToggleState>();

  readonly onDidChangeToggleState = this.emitter.event;

  getToggleState(): BlameToggleState {
    return { ...this.state };
  }

  toggleInlineBlame(): void {
    this.state = { ...this.state, inlineBlame: !this.state.inlineBlame };
    void vscode.commands.executeCommand(
      'setContext',
      CTX_INLINE,
      this.state.inlineBlame,
    );
    this.emitter.fire(this.state);
  }

  toggleGutterBlame(): void {
    this.state = { ...this.state, gutterBlame: !this.state.gutterBlame };
    void vscode.commands.executeCommand(
      'setContext',
      CTX_GUTTER,
      this.state.gutterBlame,
    );
    this.emitter.fire(this.state);
  }

  async copyCommitSha(): Promise<void> {
    const active = getActiveLine();
    if (!active) {
      return;
    }
    const repo = await resolveRepo(active.uri);
    if (!repo) {
      return;
    }
    let sha: string | null;
    try {
      sha = await gitBlameLineSha(
        repo.rootUri.fsPath,
        active.uri.fsPath,
        active.line,
      );
    } catch (err) {
      void vscode.window.showInformationMessage(
        `Git: blame failed (${describeError(err)}).`,
      );
      return;
    }
    if (!sha) {
      void vscode.window.showInformationMessage(
        'Git: this line is not yet committed.',
      );
      return;
    }
    await vscode.env.clipboard.writeText(sha);
    void vscode.window.showInformationMessage(
      `Git: copied ${sha.slice(0, 7)} to clipboard.`,
    );
  }

  async openCommitDiff(): Promise<void> {
    const active = getActiveLine();
    if (!active) {
      return;
    }
    const repo = await resolveRepo(active.uri);
    if (!repo) {
      return;
    }
    const api = await getGitApi();
    if (!api) {
      return;
    }
    try {
      const sha = await gitBlameLineSha(
        repo.rootUri.fsPath,
        active.uri.fsPath,
        active.line,
      );
      if (!sha) {
        void vscode.window.showInformationMessage(
          'Git: this line is not yet committed.',
        );
        return;
      }
      const parentSha = await gitRevParse(repo.rootUri.fsPath, `${sha}^`);
      const before = api.toGitUri(active.uri, parentSha ?? sha);
      const after = api.toGitUri(active.uri, sha);
      const title = `${path.basename(active.uri.fsPath)} (${sha.slice(0, 7)})`;
      await vscode.commands.executeCommand('vscode.diff', before, after, title);
    } catch (err) {
      void vscode.window.showInformationMessage(
        `Git: open commit diff failed (${describeError(err)}).`,
      );
    }
  }

  async openFileAtCommit(): Promise<void> {
    const active = getActiveLine();
    if (!active) {
      return;
    }
    const repo = await resolveRepo(active.uri);
    if (!repo) {
      return;
    }
    const api = await getGitApi();
    if (!api) {
      return;
    }
    try {
      const sha = await gitBlameLineSha(
        repo.rootUri.fsPath,
        active.uri.fsPath,
        active.line,
      );
      if (!sha) {
        void vscode.window.showInformationMessage(
          'Git: this line is not yet committed.',
        );
        return;
      }
      const virtualUri = api.toGitUri(active.uri, sha);
      const doc = await vscode.workspace.openTextDocument(virtualUri);
      await vscode.window.showTextDocument(doc, { preview: true });
    } catch (err) {
      void vscode.window.showInformationMessage(
        `Git: open file at commit failed (${describeError(err)}).`,
      );
    }
  }

  async openCommitGraph(): Promise<void> {
    // T-012 will register 'gitextension.commitGraph.reveal'. Until then, fail
    // soft with a message so Command Palette invocation is a no-op rather
    // than an error toast.
    try {
      await vscode.commands.executeCommand('gitextension.commitGraph.reveal');
    } catch {
      void vscode.window.showInformationMessage(
        'Git: commit graph will be available once T-012 lands.',
      );
    }
  }

  dispose(): void {
    this.emitter.dispose();
  }
}

function describeError(err: unknown): string {
  if (err instanceof Error) {
    return err.message;
  }
  return String(err);
}

// ---------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------

export function registerBlameCommands(
  context: vscode.ExtensionContext,
): BlameCommandsController {
  const controller = new BlameCommandsController();
  context.subscriptions.push(controller);

  const bind = (
    id: string,
    handler: () => void | Promise<void>,
  ): void => {
    context.subscriptions.push(vscode.commands.registerCommand(id, handler));
  };

  bind('gitextension.toggleInlineBlame', () => controller.toggleInlineBlame());
  bind('gitextension.toggleGutterBlame', () => controller.toggleGutterBlame());
  bind('gitextension.copyCommitSha', () => controller.copyCommitSha());
  bind('gitextension.openCommitDiff', () => controller.openCommitDiff());
  bind('gitextension.openFileAtCommit', () => controller.openFileAtCommit());
  bind('gitextension.openCommitGraph', () => controller.openCommitGraph());

  // Seed the context keys so any `when` clauses using them have a defined
  // state from activation onward. Inline blame starts enabled by default (T-008).
  void vscode.commands.executeCommand('setContext', CTX_INLINE, true);
  void vscode.commands.executeCommand('setContext', CTX_GUTTER, false);

  return controller;
}
