# Git Extension — Kanban Board

> VS Code extension (+ JetBrains port) that combines Git Graph's visual commit graph with GitLens's inline blame — fully free, actively maintained, no account required.
>
> **Competitive positioning:**
> - Git Graph: abandoned (April 2025 last release), no inline blame, no file history
> - GitLens: paywalls Commit Graph, Visual File History, Worktrees behind $8/mo Pro
> - **Ours:** all of the above, free forever, no login

---

## Ticket Format

Each ticket includes:
- **Goal** — what done looks like
- **Context** — technical background for the agent
- **Acceptance criteria** — explicit pass/fail checks
- **Size** — S (< 2h) / M (half day) / L (full day+)

---

## Epics

| ID | Epic | Description |
|----|------|-------------|
| E0 | Project Setup | Extension scaffold, toolchain, CI |
| E1 | Git Data Layer | Shell-out parsers, caching, file watching |
| E2 | Inline Blame | End-of-line blame, gutter, hover cards |
| E3 | Commit Graph | Webview DAG, branch labels, context menu ops |
| E4 | File History | Per-file commit list, diff viewer, blame stepping |
| E5 | Worktrees UI | Worktree management in SCM panel |
| E6 | Squash & Amend | Interactive squash, amend — missing from both competitors |
| E7 | JetBrains Port | Kotlin plugin, same features via IntelliJ Platform SDK |

---

## BACKLOG

---

### E0 — Project Setup

---

#### TICKET-001 · Scaffold VS Code extension · S

**Goal:** Working TypeScript VS Code extension that activates, shows a hello-world notification, and packages cleanly.

**Context:**
- Use `yo code` generator or hand-roll. TypeScript + ESBuild (not webpack — faster).
- `package.json` must include `"extensionDependencies": ["vscode.git"]` so the built-in Git extension activates first.
- Target VS Code engine `^1.85.0` minimum.
- Entry: `src/extension.ts` exporting `activate` and `deactivate`.

**Acceptance criteria:**
- [ ] `pnpm run compile` produces `dist/extension.js` with no TypeScript errors
- [ ] Extension activates in VS Code Extension Development Host without errors
- [ ] `pnpm run package` produces a `.vsix` file that installs cleanly
- [ ] `.vscodeignore` excludes `src/`, `node_modules/`, test files
- [ ] `strict: true` in `tsconfig.json`

**Size:** S

---

#### TICKET-002 · CI pipeline (GitHub Actions) · S

**Goal:** On every push and PR: typecheck, lint, run tests, produce a `.vsix` artifact.

**Context:**
- Use `pnpm` throughout (not npm/yarn)
- Actions: `actions/checkout`, `actions/setup-node` (Node 20), `pnpm/action-setup`
- Package step: `vsce package --no-dependencies`
- Upload artifact so `.vsix` can be downloaded from the Actions run

**Acceptance criteria:**
- [ ] Workflow runs on `push` to `main` and all PRs
- [ ] Fails fast if typecheck fails
- [ ] `.vsix` artifact available for download on every successful run
- [ ] No secrets required (marketplace publish is a separate workflow)

**Size:** S

---

#### TICKET-003 · Testing framework setup · S

**Goal:** Mocha + VS Code test runner configured so `pnpm test` runs unit tests in the extension host.

**Context:**
- Use `@vscode/test-electron` (not the deprecated `vscode` test helper)
- Unit tests live in `src/test/` with `.test.ts` suffix
- Write one smoke test: extension activates without throwing
- Git data layer (E1) will need unit tests against fixture repos — set up a `fixtures/` dir for small bare git repos

**Acceptance criteria:**
- [ ] `pnpm test` runs and exits 0
- [ ] One real test assertion passes (not just "no error")
- [ ] Test runner works in CI (TICKET-002) in headless mode

**Size:** S

---

### E1 — Git Data Layer

---

#### TICKET-101 · Git blame parser · M

**Goal:** A TypeScript module that runs `git blame --porcelain` on a file and returns structured per-line blame data.

**Context:**
- Shell out using Node's `child_process.execFile` (not `exec` — avoid shell injection)
- `git blame --porcelain <file>` format: each commit block starts with `<sha> <orig-line> <final-line> <num-lines>`, followed by key-value pairs (`author`, `author-mail`, `author-time`, `summary`), then tab-prefixed line content
- Parse into: `Array<{ line: number, sha: string, author: string, email: string, timestamp: number, summary: string }>`
- Must handle: uncommitted changes (shows `0000000...` sha), binary files (return empty), files not in git (return empty)
- Working directory: derive from file path by walking up to find `.git`

**Acceptance criteria:**
- [ ] Returns correct author/sha/summary for each line of a known fixture file
- [ ] Returns empty array for untracked files (no throw)
- [ ] Returns empty array for binary files
- [ ] No shell injection possible (file path is passed as argument, not interpolated)
- [ ] Unit tested against a fixture git repo

**Size:** M

---

#### TICKET-102 · Git log parser · M

**Goal:** A TypeScript module that returns structured commit history — for a whole repo or for a specific file.

**Context:**
- Command: `git log --format="%H%n%an%n%ae%n%at%n%s%n%b%n---END---" [--follow] [-- <file>]`
- Parse into: `Array<{ sha: string, author: string, email: string, timestamp: number, subject: string, body: string }>`
- `--follow` is needed for file history to track renames
- Support pagination: take a `maxCount` and `skip` param (`-n` and `--skip` flags)
- Separate method for getting a single commit's full diff: `git show --stat <sha>`

**Acceptance criteria:**
- [ ] Returns correct log for repo history
- [ ] Returns correct log for a specific file (including across renames with `--follow`)
- [ ] Pagination works correctly
- [ ] `getCommitDetail(sha)` returns stat summary and full diff text
- [ ] Unit tested

**Size:** M

---

#### TICKET-103 · Blame cache + file watcher · M

**Goal:** Cache blame results per file, invalidate on save. Prevent redundant git subprocess calls.

**Context:**
- Cache key: `{ filePath, headSha }` — invalidate on HEAD change (new commit) or file save
- Watch for saves via `vscode.workspace.onDidSaveTextDocument`
- Watch for HEAD changes by polling `git rev-parse HEAD` on a 2s debounce after any workspace file save (cheap; only runs on save)
- Expose: `BlameCache.get(uri)`, `BlameCache.invalidate(uri)`, `BlameCache.invalidateAll()`
- Max cache size: 50 files (LRU eviction) — don't hold unbounded memory on large repos

**Acceptance criteria:**
- [ ] Blame for a file is fetched once, then served from cache on repeated requests
- [ ] Cache entry is invalidated when the file is saved
- [ ] Cache entry is invalidated when HEAD changes (new commit, checkout)
- [ ] LRU eviction keeps cache under 50 entries
- [ ] No memory leak on repeated open/close of documents

**Size:** M

---

#### TICKET-104 · Repository resolver · S

**Goal:** Given a `vscode.Uri`, return the git repository root. Handle multi-root workspaces and submodules.

**Context:**
- First try the `vscode.git` API: `git.getAPI(1).getRepository(uri)`
- Fallback: walk up from the file path looking for `.git`
- Expose: `resolveRepo(uri: vscode.Uri): string | null` (returns root path or null if not in git)
- Must handle: workspaces with multiple repos, files inside git submodules (return submodule root, not parent)

**Acceptance criteria:**
- [ ] Correctly resolves root for a file in a single-repo workspace
- [ ] Correctly resolves root for each repo in a multi-root workspace
- [ ] Returns null for files outside any git repo (no throw)
- [ ] Unit tested

**Size:** S

---

### E2 — Inline Blame & Annotations

---

#### TICKET-201 · Current-line blame decoration · M

**Goal:** When the cursor is on a line, show blame info at the end of that line in muted text: `Jane Smith, 3 days ago · fix: handle null user`.

**Context:**
- Use `vscode.window.createTextEditorDecorationType` with `after` render option (isWholeLine: false, position after text)
- Style: `color: new ThemeColor('editorCodeLens.foreground')` — respects user theme
- Listen to `vscode.window.onDidChangeTextEditorSelection` to update decoration on cursor move
- Debounce 100ms — don't re-run on every keystroke
- Format timestamp as relative (`3 days ago`, `2 hours ago`) using a small local util (no date library)
- Show nothing for uncommitted lines

**Acceptance criteria:**
- [ ] Blame text appears at end of current line within 150ms of cursor move
- [ ] Text is visually muted (uses theme foreground color, not white/black)
- [ ] Shows author name + relative date + commit subject (truncated at 60 chars)
- [ ] Shows nothing for uncommitted changes
- [ ] Decoration clears when switching to a non-git file
- [ ] Togglable via `gitextension.toggleInlineBlame` command

**Size:** M

---

#### TICKET-202 · Blame hover card · M

**Goal:** Hovering over the inline blame decoration (or the line itself when blame is shown) pops up a rich hover with full commit details.

**Context:**
- Register a `languages.registerHoverProvider('*', ...)` — works on all file types
- Only show hover when blame data is loaded for that line
- Hover content (MarkdownString):
  - Commit sha (short, 8 chars) + full subject
  - Author name + email + absolute date
  - Body (if present, first 300 chars)
  - `[View Full Diff]` command link → opens diff editor
  - `[Copy SHA]` command link
- Use `vscode.MarkdownString` with `isTrusted: true` for command links

**Acceptance criteria:**
- [ ] Hover appears within 300ms on mouse-over of a blamed line
- [ ] Shows sha, author, date, subject
- [ ] Shows body if commit has one (truncated at 300 chars)
- [ ] "View Full Diff" opens the diff editor for that commit
- [ ] "Copy SHA" copies full sha to clipboard
- [ ] Hover does not appear on untracked or uncommitted lines

**Size:** M

---

#### TICKET-203 · Gutter blame (all lines) · M

**Goal:** A togglable mode that shows blame author + date in the gutter for every line in the file.

**Context:**
- This is a separate toggle from current-line blame (TICKET-201) — users may want one or both
- Use gutter decorations: `createTextEditorDecorationType` with `before` render option OR custom gutter icons — but text in gutter isn't directly supported. Instead use `before` with `contentText` and `width` to simulate a gutter column.
- Align text: pad author names to consistent width so columns line up
- Color-code by commit: same sha = same hue (cycle through a palette). This is the "heat map" effect.
- Performance: apply decorations in batches, not one per line. Single `setDecorations` call per decoration type.

**Acceptance criteria:**
- [ ] All lines show author + relative date when gutter blame is toggled on
- [ ] Lines from the same commit share a color
- [ ] Toggling off removes all gutter decorations
- [ ] Rendering a 1000-line file takes < 200ms
- [ ] Togglable via `gitextension.toggleGutterBlame` command

**Size:** M

---

#### TICKET-204 · Blame commands & keybindings · S

**Goal:** Register commands for all blame features and provide default keybindings.

**Context:**
- Commands to register:
  - `gitextension.toggleInlineBlame` — toggle current-line blame
  - `gitextension.toggleGutterBlame` — toggle full gutter blame
  - `gitextension.copyCommitSha` — copy sha of line under cursor
  - `gitextension.openCommitDiff` — open diff for commit under cursor
  - `gitextension.openFileAtCommit` — open file as it was at commit under cursor
- Default keybindings (use `when: editorTextFocus`):
  - Toggle inline blame: `Alt+B`
  - Toggle gutter blame: `Alt+Shift+B`
- All commands available in Command Palette with `Git:` prefix

**Acceptance criteria:**
- [ ] All commands appear in Command Palette
- [ ] Keybindings work in editor focus
- [ ] Commands are no-ops (no error) when file is not in a git repo

**Size:** S

---

### E3 — Commit Graph

---

#### TICKET-301 · Commit graph webview panel · L

**Goal:** A VS Code webview panel showing an interactive DAG (directed acyclic graph) of commits with branch/tag labels.

**Context:**
- Use `vscode.window.createWebviewPanel` with `retainContextWhenHidden: true`
- Render the graph in an HTML canvas or SVG inside the webview. Consider using a small graph layout library (e.g., `d3-dag` or hand-rolled lane assignment).
- Data flow: extension host runs `git log --all --format=... --decorate` → parses into nodes/edges → sends to webview via `postMessage`
- Each node: sha, subject, author, date, parent shas, branch/tag labels
- Lane assignment algorithm: greedy lane packing (same approach as GitKraken/Git Graph)
- Render: circles for commits, lines for parent edges, colored per branch, labels for branch/tag names

**Acceptance criteria:**
- [ ] Panel opens via `gitextension.openCommitGraph` command
- [ ] Shows last 500 commits by default, loads more on scroll (virtual/windowed rendering)
- [ ] Branch labels shown on correct commits, color-coded
- [ ] Tag labels shown on correct commits
- [ ] Clicking a commit selects it and shows details in a side panel
- [ ] Graph renders a 500-commit repo in < 1 second

**Size:** L

---

#### TICKET-302 · Commit graph — context menu operations · M

**Goal:** Right-clicking a commit in the graph offers Git operations: checkout, cherry-pick, revert, reset, create branch, create tag.

**Context:**
- Webview sends a `contextMenu` message to extension host with the selected sha
- Extension host executes git operations via `child_process.execFile` (not vscode.git API — it lacks some of these)
- Operations:
  - Checkout commit (detached HEAD)
  - Create branch at commit
  - Cherry-pick commit onto HEAD
  - Revert commit (creates a new revert commit)
  - Soft/mixed/hard reset to commit (show a picker for reset type)
  - Create tag at commit (prompt for tag name)
- After any operation: refresh graph data

**Acceptance criteria:**
- [ ] All six operations available via right-click on any commit
- [ ] Reset shows a QuickPick to select soft/mixed/hard before executing
- [ ] Success shows VS Code information message; failure shows error message with git stderr
- [ ] Graph refreshes automatically after each operation

**Size:** M

---

#### TICKET-303 · Commit graph — search & filter · M

**Goal:** A search bar in the graph panel to filter commits by message, author, sha, date range, or file path.

**Context:**
- Search input in the webview UI — sends query to extension host
- Extension host re-runs `git log --all` with appropriate flags:
  - Message: `--grep=<query>`
  - Author: `--author=<query>`
  - SHA: just filter already-loaded nodes client-side
  - File path: `-- <path>` at end of command
  - Date range: `--after=<date> --before=<date>`
- Highlight matching commits in the graph rather than hiding non-matching (keeps graph context visible)

**Acceptance criteria:**
- [ ] Search by message filters in < 500ms for repos up to 10k commits
- [ ] Search by author works (partial match, case-insensitive)
- [ ] Matching commits are highlighted; non-matching are dimmed
- [ ] Clear button resets to full graph
- [ ] "No results" state shown clearly

**Size:** M

---

### E4 — File History

---

#### TICKET-401 · File history side panel · M

**Goal:** A panel (tree view in the Explorer sidebar) showing every commit that touched the current file, in reverse chronological order.

**Context:**
- Contribute a view in `contributes.views.explorer` (or SCM panel)
- Data: `git log --follow -- <file>` (TICKET-102 already handles this)
- Each item: sha (short), subject, author, relative date
- Panel updates when the active editor changes
- Clicking a commit item: opens diff of that file at that commit vs previous version

**Acceptance criteria:**
- [ ] Panel shows correct commit history for the active file
- [ ] Updates within 500ms when switching between files
- [ ] Clicking a commit opens a diff editor showing changes to that file in that commit
- [ ] Shows "not a git file" placeholder when active file is outside git
- [ ] `--follow` means renames are tracked correctly

**Size:** M

---

#### TICKET-402 · Step through file at commit · S

**Goal:** From the file history panel, open the file as it was at any commit.

**Context:**
- `git show <sha>:<relative-path>` outputs file content at that commit
- Open as a read-only virtual document using `vscode.workspace.registerTextDocumentContentProvider`
- URI scheme: `gitfile://<sha>/<path>` 
- Title bar should show: `filename (sha short) — read only`

**Acceptance criteria:**
- [ ] Clicking "Open at this commit" on a history item opens the file content at that sha
- [ ] Document is read-only (no dirty indicator, no save prompt)
- [ ] Syntax highlighting works (language detected from file extension)
- [ ] Two versions can be opened side-by-side manually by the user

**Size:** S

---

### E5 — Worktrees UI

---

#### TICKET-501 · Worktrees tree view · M

**Goal:** A tree view in the SCM panel listing all git worktrees with status (branch, clean/dirty, HEAD sha).

**Context:**
- Data: `git worktree list --porcelain` — parse into: `{ path, sha, branch, isMain, isBare, isDetached, isLocked }`
- Contribute a view in `contributes.views.scm`
- Each worktree item shows: branch name, directory path, dirty indicator if uncommitted changes
- Refresh button in view title

**Acceptance criteria:**
- [ ] All worktrees listed with correct branch and path
- [ ] Dirty indicator shown for worktrees with uncommitted changes
- [ ] View is present in SCM panel
- [ ] Refresh button reloads the list

**Size:** M

---

#### TICKET-502 · Worktrees — create, delete, open · M

**Goal:** Commands to create a new worktree, delete an existing one, and open a worktree in a new VS Code window.

**Context:**
- Create: prompt for branch name (existing or new) and directory path → `git worktree add <path> <branch>`
- Delete: confirm dialog → `git worktree remove <path>` (with `--force` option if dirty)
- Open: `vscode.commands.executeCommand('vscode.openFolder', uri, { forceNewWindow: true })`
- Available via right-click on tree item and Command Palette

**Acceptance criteria:**
- [ ] Creating a worktree for an existing branch works
- [ ] Creating a worktree with a new branch works (`git worktree add -b <new-branch> <path>`)
- [ ] Deleting a worktree shows confirmation; offers force-delete if dirty
- [ ] Opening a worktree opens it in a new VS Code window
- [ ] All operations refresh the tree view on completion

**Size:** M

---

### E6 — Squash & Amend

_(Neither Git Graph nor GitLens free provides this — direct competitive advantage)_

---

#### TICKET-601 · Amend last commit · S

**Goal:** A command to amend the last commit — edit message and/or include staged changes.

**Context:**
- Command: `gitextension.amendLastCommit`
- Show an input box pre-populated with the last commit message (`git log -1 --format=%s%n%n%b`)
- On confirm: `git commit --amend -m "<new message>"` (includes currently staged changes)
- If nothing is staged, amend message only
- Safety: warn if the commit has already been pushed to a remote

**Acceptance criteria:**
- [ ] Input box pre-populated with current commit message
- [ ] Amend updates commit with new message
- [ ] Staged changes are included in amended commit
- [ ] Warning shown if commit is already on remote (not blocked, just warned)
- [ ] Error shown with git stderr if amend fails

**Size:** S

---

#### TICKET-602 · Interactive squash UI · L

**Goal:** Select N commits in the commit graph and squash them into one, with an editor for the combined commit message.

**Context:**
- Entry point: select multiple commits in the graph (TICKET-301) → right-click → "Squash selected commits"
- Only allow squashing contiguous commits on the same branch (validate before proceeding)
- Implementation: use `git rebase -i` in script mode (non-interactive):
  - Generate the rebase todo list: first commit `pick`, rest `squash`
  - Run `git rebase -i --autosquash` with `GIT_SEQUENCE_EDITOR` set to a script that writes the todo
  - The combined message editor: open a VS Code untitled document with combined messages for the user to edit, then complete the rebase
- This is complex — most users have never seen a UI for this

**Acceptance criteria:**
- [ ] Can select 2+ contiguous commits in graph and squash them
- [ ] Combined commit message editor opens (pre-populated with all squashed messages)
- [ ] Squash completes successfully and graph refreshes
- [ ] Non-contiguous selection shows an error explaining the constraint
- [ ] Abort option available if the user closes the message editor without saving

**Size:** L

---

### E7 — JetBrains Port

---

#### TICKET-701 · Kotlin plugin scaffold · M

**Goal:** Working IntelliJ Platform plugin that activates in IDEA/WebStorm, shows a hello-world tool window, and packages cleanly.

**Context:**
- Use Gradle + IntelliJ Platform Gradle Plugin v2 (`org.jetbrains.intellij.platform`)
- Language: Kotlin
- Target: IntelliJ IDEA 2024.1+ (build 241+)
- `plugin.xml`: id, name, vendor, description, `<depends>com.intellij.modules.platform</depends>`, `<depends>Git4Idea</depends>`
- Add `git4idea` to Gradle dependencies: `intellijPlatform { plugins.add("Git4Idea") }`
- Entry: a `ToolWindowFactory` contributing a single panel

**Acceptance criteria:**
- [ ] `./gradlew buildPlugin` produces a `.zip` in `build/distributions/`
- [ ] Plugin loads in a sandboxed IDE (`./gradlew runIde`) without errors
- [ ] Tool window appears in the IDE
- [ ] Kotlin strict mode enabled, no warnings

**Size:** M

---

#### TICKET-702 · Inline blame inlay — JetBrains · L

**Goal:** End-of-line blame annotation in the JetBrains editor, same UX as TICKET-201.

**Context:**
- Use `InlayHintsProvider` (declarative API, preferred over older param hints API)
- Or use `EditorCustomElementRenderer` for richer rendering
- Data: access via `GitAnnotationProvider` from Git4Idea — call `annotate(VirtualFile, FileRevisionNumber, Project)` 
- Show: author + relative date + subject on the current line
- Listen to `CaretListener` to update hint on cursor move
- The Git4Idea API returns `FileAnnotation` — each line maps to `VcsRevisionNumber` and `VcsUser`

**Acceptance criteria:**
- [ ] Blame annotation appears at end of caret line in JetBrains editor
- [ ] Uses IDE theme colors (not hardcoded)
- [ ] Updates on caret move
- [ ] Togglable via IDE action registered in `plugin.xml`
- [ ] Works in IDEA, WebStorm, and PyCharm (all run on same platform)

**Size:** L

---

#### TICKET-703 · Commit graph tool window — JetBrains · L

**Goal:** A tool window in JetBrains IDEs showing the same DAG commit graph as TICKET-301.

**Context:**
- JetBrains has a built-in "Git" tool window with a log tab — assess whether to extend it or build standalone
- Extending is preferred: implement `VcsLogUiCustomizer` or contribute to the existing Git log via extension points
- If standalone: use a `ToolWindowFactory` with a JPanel containing a custom graph renderer (Swing/Graphics2D)
- Data: use `VcsProjectLog` and `VcsLogProvider` from the platform — no need to shell out

**Acceptance criteria:**
- [ ] Commit graph visible in a tool window
- [ ] Branch and tag labels shown
- [ ] Clicking a commit shows details
- [ ] Right-click context menu with basic operations (checkout, cherry-pick, revert)

**Size:** L

---

#### TICKET-704 · Publish to JetBrains Marketplace · S

**Goal:** Plugin published to JetBrains Marketplace with correct metadata, screenshots, and a changelog.

**Context:**
- Requires a JetBrains Marketplace account
- Plugin XML must have accurate description (HTML), change-notes, version
- Screenshots: at least 3 (inline blame, commit graph, file history)
- Set up CI to publish on tag: `./gradlew publishPlugin` with `PUBLISH_TOKEN` secret
- Pricing: paid (one-time or annual) — JetBrains Marketplace handles payment

**Acceptance criteria:**
- [ ] Plugin visible and installable from JetBrains Marketplace
- [ ] CI auto-publishes on version tag
- [ ] All required metadata fields filled (description, screenshots, category)
- [ ] Passes JetBrains automated plugin verification

**Size:** S

---

## Status Legend

| Column | Meaning |
|--------|---------|
| **BACKLOG** | Defined, not yet started |
| **READY** | Unblocked, can be handed to an agent |
| **IN PROGRESS** | Agent or human actively working |
| **DONE** | Merged, acceptance criteria verified |

---

## Dependency Graph

```
TICKET-001 (scaffold)
  └── TICKET-002 (CI)
  └── TICKET-003 (testing)
        └── TICKET-104 (repo resolver)
              └── TICKET-101 (blame parser)
              └── TICKET-102 (log parser)
                    └── TICKET-103 (cache + watcher)
                          └── TICKET-201 (inline blame decoration)
                                └── TICKET-202 (hover card)
                                └── TICKET-204 (commands)
                          └── TICKET-203 (gutter blame)
                          └── TICKET-401 (file history panel)
                                └── TICKET-402 (open at commit)
              └── TICKET-301 (commit graph webview)
                    └── TICKET-302 (context menu ops)
                    └── TICKET-303 (search & filter)
                    └── TICKET-602 (squash UI)
              └── TICKET-501 (worktrees tree view)
                    └── TICKET-502 (create/delete/open)
              └── TICKET-601 (amend last commit)

TICKET-701 (JetBrains scaffold)
  └── TICKET-702 (JB inline blame)
  └── TICKET-703 (JB commit graph)
        └── TICKET-704 (publish)
```

---

## Agent Handoff Notes

When delegating a ticket to an agent, include in your prompt:
1. The ticket text verbatim
2. The path to this repo: `C:\DEV\git-extension\`
3. Any tickets it depends on (and whether they're done)
4. VS Code extension API docs context: `https://code.visualstudio.com/api`
5. Git4Idea source reference (JetBrains tickets): `https://github.com/JetBrains/intellij-community/tree/master/plugins/git4idea`
