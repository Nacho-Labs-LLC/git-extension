import * as vscode from 'vscode';
import * as path from 'node:path';
import { getLog, getCommitDetail } from '../git/log';
import { getGraphRefs } from './refs';
import { computeLayout, type GraphRow } from './layout';
import {
  validateContiguous,
  getCommitMessages,
  buildCombinedMessage,
  squashCommits,
} from '../git/squash';

const INITIAL_PAGE = 500;
const MORE_PAGE = 200;

// ─── Message shapes ───────────────────────────────────────────────────────────

type SearchType = 'message' | 'author' | 'file';

type InboundMessage =
  | { type: 'ready' }
  | { type: 'loadMore' }
  | { type: 'selectCommit'; sha: string }
  | { type: 'search'; query: string; searchType: SearchType }
  | { type: 'clearSearch' }
  | { type: 'squash'; shas: string[] };

interface InitMessage {
  type: 'init';
  rows: GraphRow[];
  repoName: string;
  hasMore: boolean;
}

interface AppendMessage {
  type: 'append';
  rows: GraphRow[];
  hasMore: boolean;
}

interface CommitDetailMessage {
  type: 'commitDetail';
  sha: string;
  detail: string;
}

interface SearchResultMessage {
  type: 'searchResult';
  matchedShas: string[] | null;
}

interface SquashStartMessage {
  type: 'squashStart';
}

interface SquashDoneMessage {
  type: 'squashDone';
}

interface SquashCancelledMessage {
  type: 'squashCancelled';
}

interface SquashErrorMessage {
  type: 'squashError';
  message: string;
}

type OutboundMessage =
  | InitMessage
  | AppendMessage
  | CommitDetailMessage
  | SearchResultMessage
  | SquashStartMessage
  | SquashDoneMessage
  | SquashCancelledMessage
  | SquashErrorMessage;

// ─── Panel ────────────────────────────────────────────────────────────────────

/**
 * Manages the singleton commit-graph webview panel.
 *
 * Usage:
 *   CommitGraphPanel.createOrShow(context, repoRoot)
 */
export class CommitGraphPanel {
  private static instance: CommitGraphPanel | undefined;

  private readonly panel: vscode.WebviewPanel;
  private readonly repoRoot: string;
  private readonly extensionUri: vscode.Uri;
  private readonly disposables: vscode.Disposable[] = [];

  /** Cumulative count of commits loaded so far (for pagination skip). */
  private loadedCount = 0;
  private hasMore = true;

  /** True while a squash is in progress — prevents concurrent squash ops. */
  private squashInProgress = false;

  // ── Constructor (private — callers use createOrShow) ──────────────────────

  private constructor(
    panel: vscode.WebviewPanel,
    repoRoot: string,
    extensionUri: vscode.Uri,
  ) {
    this.panel = panel;
    this.repoRoot = repoRoot;
    this.extensionUri = extensionUri;

    this.panel.onDidDispose(() => this.dispose(), null, this.disposables);
    this.panel.webview.onDidReceiveMessage(
      (msg: unknown) => void this.handleMessage(msg),
      null,
      this.disposables,
    );
  }

  // ── Public API ────────────────────────────────────────────────────────────

  static createOrShow(context: vscode.ExtensionContext, repoRoot: string): CommitGraphPanel {
    if (CommitGraphPanel.instance) {
      CommitGraphPanel.instance.panel.reveal(vscode.ViewColumn.One);
      return CommitGraphPanel.instance;
    }

    const repoName = path.basename(repoRoot);
    const panel = vscode.window.createWebviewPanel(
      'gitExtensionCommitGraph',
      `Commit Graph — ${repoName}`,
      vscode.ViewColumn.One,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [
          vscode.Uri.joinPath(context.extensionUri, 'media'),
        ],
      },
    );

    CommitGraphPanel.instance = new CommitGraphPanel(
      panel,
      repoRoot,
      context.extensionUri,
    );
    void CommitGraphPanel.instance.initialize(repoName);
    return CommitGraphPanel.instance;
  }

  // ── Initialization ────────────────────────────────────────────────────────

  private async initialize(repoName: string): Promise<void> {
    this.panel.webview.html = this.buildHtml();
    await this.fetchAndPost('init', repoName);
  }

  // ── Data loading ──────────────────────────────────────────────────────────

  private async fetchAndPost(
    kind: 'init' | 'append',
    repoName?: string,
  ): Promise<void> {
    const maxCount = kind === 'init' ? INITIAL_PAGE : MORE_PAGE;
    const skip = kind === 'init' ? 0 : this.loadedCount;

    const [commits, refsMap] = await Promise.all([
      getLog({
        repoRoot: this.repoRoot,
        maxCount,
        skip,
        all: true,
        topoOrder: true,
      }),
      getGraphRefs(this.repoRoot),
    ]);

    if (commits.length === 0) {
      this.hasMore = false;
      if (kind === 'append') return;
    }

    this.loadedCount += commits.length;
    this.hasMore = commits.length === maxCount;

    const rows = computeLayout(commits, refsMap);

    if (kind === 'init') {
      this.post<InitMessage>({
        type: 'init',
        rows,
        repoName: repoName ?? path.basename(this.repoRoot),
        hasMore: this.hasMore,
      });
    } else {
      this.post<AppendMessage>({ type: 'append', rows, hasMore: this.hasMore });
    }
  }

  // ── Message handling ──────────────────────────────────────────────────────

  private async handleMessage(msg: unknown): Promise<void> {
    if (!msg || typeof msg !== 'object') return;
    const m = msg as InboundMessage;

    switch (m.type) {
      case 'ready':
        // Webview script is loaded; data is already being sent by initialize().
        break;

      case 'loadMore':
        if (this.hasMore) {
          await this.fetchAndPost('append');
        }
        break;

      case 'selectCommit': {
        const detail = await getCommitDetail(this.repoRoot, m.sha);
        this.post<CommitDetailMessage>({ type: 'commitDetail', sha: m.sha, detail });
        break;
      }

      case 'search': {
        const matchedShas = await this.runSearch(m.query, m.searchType);
        this.post<SearchResultMessage>({ type: 'searchResult', matchedShas });
        break;
      }

      case 'clearSearch': {
        this.post<SearchResultMessage>({ type: 'searchResult', matchedShas: null });
        break;
      }

      case 'squash':
        await this.handleSquash(m.shas);
        break;
    }
  }

  // ── Search ────────────────────────────────────────────────────────────────

  private async runSearch(query: string, searchType: SearchType): Promise<string[]> {
    const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    const commits = await getLog({
      repoRoot: this.repoRoot,
      topoOrder: false,
      maxCount: 10_000,
      grepPattern: searchType === 'message' ? escaped : undefined,
      authorPattern: searchType === 'author' ? escaped : undefined,
      touchedPath: searchType === 'file' ? query : undefined,
      all: searchType !== 'file',
    });

    return commits.map(c => c.sha);
  }

  // ── Squash orchestration ──────────────────────────────────────────────────

  /**
   * Full squash flow:
   * 1. Validate the selection is contiguous.
   * 2. Fetch commit messages and build a combined template.
   * 3. Open a VS Code untitled document for the user to edit the message.
   * 4. Wait for save → run the scripted rebase → refresh graph.
   * 5. Wait for close-without-save → cancel.
   */
  private async handleSquash(displayOrderShas: string[]): Promise<void> {
    if (this.squashInProgress) {
      void vscode.window.showWarningMessage(
        'Git Extension: a squash operation is already in progress.',
      );
      return;
    }

    // ── 1. Validate contiguity ──────────────────────────────────────────────
    const validationError = await validateContiguous(this.repoRoot, displayOrderShas);
    if (validationError) {
      this.post<SquashErrorMessage>({ type: 'squashError', message: validationError });
      void vscode.window.showErrorMessage(`Git Extension: ${validationError}`);
      return;
    }

    // Oldest→newest for the squash helpers
    const oldestFirstShas = [...displayOrderShas].reverse();

    // ── 2. Fetch messages ───────────────────────────────────────────────────
    const commitMessages = await getCommitMessages(this.repoRoot, oldestFirstShas);
    const combinedTemplate = buildCombinedMessage(commitMessages);

    // ── 3. Open editor ──────────────────────────────────────────────────────
    this.squashInProgress = true;
    this.post<SquashStartMessage>({ type: 'squashStart' });

    const doc = await vscode.workspace.openTextDocument({
      content: combinedTemplate,
      language: 'text',
    });

    await vscode.window.showTextDocument(doc, {
      viewColumn: vscode.ViewColumn.Beside,
      preserveFocus: false,
      preview: false,
    });

    // ── 4. Wait for save or close ───────────────────────────────────────────
    await this.waitForSquashMessage(doc, oldestFirstShas);
  }

  /**
   * Waits for the user to either save (confirm squash) or close without saving
   * (cancel squash). Resolves when the squash document is closed.
   */
  private waitForSquashMessage(
    doc: vscode.TextDocument,
    oldestFirstShas: string[],
  ): Promise<void> {
    return new Promise<void>((resolve) => {
      let saved = false;
      let done = false;

      const finish = (): void => {
        if (done) return;
        done = true;
        this.squashInProgress = false;
        savedSub.dispose();
        closedSub.dispose();
        resolve();
      };

      // Track saves for this specific document
      const savedSub = vscode.workspace.onDidSaveTextDocument(async (savedDoc) => {
        if (savedDoc !== doc || saved) return;
        saved = true;

        const message = savedDoc.getText();

        // Strip comment lines (lines starting with #)
        const cleanedMessage = message
          .split('\n')
          .filter((line) => !line.trimStart().startsWith('#'))
          .join('\n')
          .trim();

        if (!cleanedMessage) {
          void vscode.window.showErrorMessage(
            'Git Extension: squash message is empty — cancelling.',
          );
          this.post<SquashCancelledMessage>({ type: 'squashCancelled' });
          finish();
          return;
        }

        // Run the squash
        void vscode.window.withProgress(
          {
            location: vscode.ProgressLocation.Notification,
            title: `Squashing ${oldestFirstShas.length} commits…`,
            cancellable: false,
          },
          async () => {
            const result = await squashCommits({
              repoRoot: this.repoRoot,
              shas: oldestFirstShas,
              message: cleanedMessage,
            });

            if (result.success) {
              this.post<SquashDoneMessage>({ type: 'squashDone' });
              void vscode.window.showInformationMessage(
                `Git Extension: squashed ${oldestFirstShas.length} commits successfully.`,
              );

              // Refresh the graph
              this.loadedCount = 0;
              this.hasMore = true;
              await this.fetchAndPost('init');
            } else {
              this.post<SquashErrorMessage>({
                type: 'squashError',
                message: result.error ?? 'Squash failed.',
              });
              void vscode.window.showErrorMessage(
                `Git Extension: squash failed — ${result.error ?? 'unknown error'}`,
              );
            }

            finish();
          },
        );
      });

      // Detect close-without-save as cancellation
      const closedSub = vscode.workspace.onDidCloseTextDocument((closedDoc) => {
        if (closedDoc !== doc) return;
        if (!saved) {
          this.post<SquashCancelledMessage>({ type: 'squashCancelled' });
          void vscode.window.showInformationMessage('Git Extension: squash cancelled.');
          finish();
        }
      });
    });
  }

  private post<T extends OutboundMessage>(msg: T): void {
    void this.panel.webview.postMessage(msg);
  }

  // ── HTML ──────────────────────────────────────────────────────────────────

  private buildHtml(): string {
    const { webview } = this.panel;
    const nonce = getNonce();

    const scriptUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, 'media', 'graph', 'main.js'),
    );
    const styleUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, 'media', 'graph', 'style.css'),
    );

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width,initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy"
        content="default-src 'none';
                 style-src ${webview.cspSource};
                 script-src 'nonce-${nonce}';">
  <link rel="stylesheet" href="${styleUri}">
  <title>Commit Graph</title>
</head>
<body>
  <div id="app">
    <div id="loading" class="loading-indicator">Loading commit graph…</div>
  </div>
  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
  }

  // ── Lifecycle ─────────────────────────────────────────────────────────────

  private dispose(): void {
    CommitGraphPanel.instance = undefined;
    this.panel.dispose();
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;
  }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function getNonce(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let nonce = '';
  for (let i = 0; i < 32; i++) {
    nonce += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return nonce;
}
