/**
 * Inline blame decoration — T-008.
 *
 * Renders blame info at the end of the cursor line in muted text:
 *   "Jane Smith, 3 days ago · fix: handle null user"
 *
 * Design:
 * - Decoration type created once (constructor) and reused — creating a new
 *   type per update causes visible flicker as VS Code tears down/rebuilds the
 *   renderer layer.
 * - `onDidChangeTextEditorSelection` is debounced 100ms per CLAUDE.md rules.
 * - Blame is read from the LRU cache (T-006); the cache call is async but we
 *   never block the UI thread — setDecorations is called from the microtask
 *   queue once the promise resolves.
 * - `isWholeLine: false` → only the cursor line gets the decoration, not the
 *   full line background.
 * - `after` (not `before`) keeps code positions stable.
 */

import * as vscode from 'vscode';
import { blameCache } from '../git/cache';
import { resolveRepo } from '../git/repo';
import { relativeTime, truncateSubject } from '../utils/time';

const MAX_SUBJECT_LEN = 60;

export class InlineBlameDecoration implements vscode.Disposable {
  /**
   * Decoration type is created once and reused for the lifetime of this
   * instance. Disposing it clears all decorations from every editor.
   */
  private readonly decorationType: vscode.TextEditorDecorationType;

  /** Pending debounce timer. Cleared on disposal to avoid leaked callbacks. */
  private debounceTimer: ReturnType<typeof setTimeout> | undefined;

  /** Disposables for VS Code event subscriptions. */
  private readonly disposables: vscode.Disposable[] = [];

  private _enabled: boolean;

  constructor(initialEnabled: boolean) {
    this._enabled = initialEnabled;

    this.decorationType = vscode.window.createTextEditorDecorationType({
      after: {
        margin: '0 0 0 2em',
        color: new vscode.ThemeColor('editorCodeLens.foreground'),
      },
      isWholeLine: false,
      rangeBehavior: vscode.DecorationRangeBehavior.ClosedClosed,
    });

    this.disposables.push(
      // Debounce selection changes — this fires on every cursor move.
      vscode.window.onDidChangeTextEditorSelection(() => {
        this._scheduleUpdate();
      }),
      // When the active editor changes, clear the old decoration immediately
      // then (re)render for the new file. Clearing synchronously avoids a
      // flash of stale blame on the outgoing file while the async cache fetch
      // for the new file is in flight.
      vscode.window.onDidChangeActiveTextEditor((editor) => {
        if (editor) {
          editor.setDecorations(this.decorationType, []);
        }
        this._scheduleUpdate();
      }),
    );

    // Render immediately if a file is already open when the extension activates.
    this._scheduleUpdate();
  }

  // ─── public API ─────────────────────────────────────────────────────────────

  /**
   * Enable or disable the decoration. Disabling immediately clears any visible
   * decoration; enabling triggers a fresh render.
   */
  setEnabled(enabled: boolean): void {
    this._enabled = enabled;
    if (!enabled) {
      this._clearActiveEditor();
    } else {
      this._scheduleUpdate();
    }
  }

  get enabled(): boolean {
    return this._enabled;
  }

  // ─── private helpers ────────────────────────────────────────────────────────

  private _scheduleUpdate(): void {
    if (this.debounceTimer !== undefined) {
      clearTimeout(this.debounceTimer);
    }
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = undefined;
      void this._update();
    }, 100);
  }

  private _clearActiveEditor(): void {
    const editor = vscode.window.activeTextEditor;
    if (editor) {
      editor.setDecorations(this.decorationType, []);
    }
  }

  private async _update(): Promise<void> {
    const editor = vscode.window.activeTextEditor;

    if (!editor || !this._enabled) {
      if (editor) {
        editor.setDecorations(this.decorationType, []);
      }
      return;
    }

    const { uri } = editor.document;
    const repoRoot = resolveRepo(uri);

    if (!repoRoot) {
      // Not a git file — clear and bail.
      editor.setDecorations(this.decorationType, []);
      return;
    }

    // 0-based cursor line → 1-based line number (matches BlameEntry.line).
    const lineIndex = editor.selection.active.line;
    const lineNumber = lineIndex + 1;

    const entries = await blameCache.get(repoRoot, uri.fsPath);
    const entry = entries.find((e) => e.line === lineNumber);

    // Nothing to show: no entry or the line is uncommitted.
    if (!entry || entry.isUncommitted) {
      editor.setDecorations(this.decorationType, []);
      return;
    }

    const relDate = relativeTime(entry.timestamp);
    const subject = truncateSubject(entry.summary, MAX_SUBJECT_LEN);
    const contentText = `  ${entry.author}, ${relDate} · ${subject}`;

    // Attach the decoration to the end of the line (zero-length range at EOL).
    const lineRange = editor.document.lineAt(lineIndex).range;
    const eolPosition = lineRange.end;
    const range = new vscode.Range(eolPosition, eolPosition);

    editor.setDecorations(this.decorationType, [
      {
        range,
        renderOptions: {
          after: { contentText },
        },
      },
    ]);
  }

  // ─── disposal ───────────────────────────────────────────────────────────────

  dispose(): void {
    if (this.debounceTimer !== undefined) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = undefined;
    }
    // Disposing the decoration type automatically removes all rendered
    // decorations from every open editor.
    this.decorationType.dispose();
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}
