# Git Extension

A VS Code extension for practical Git workflows: inline blame, commit history and graph views, file-at-commit viewing, and worktree tools.

## Features

- Inline and gutter blame controls
- Commit graph and file-history commands
- Open a file at a specific commit
- Worktree discovery and management commands
- A bundled JetBrains plugin project for related Git tooling

## Development

```bash
pnpm install --frozen-lockfile
pnpm run typecheck
pnpm run lint
pnpm run test
```

Use pnpm 9 and Node 22.12 or newer on the Node 22 release line for build,
packaging and the Electron launcher (`vsce` 4 and `test-electron` 3 require
Node 22). This does not change the extension's VS Code `^1.85.0` support:
VS Code 1.85 runs the extension on Node 18.15. Node declarations are pinned
to that API floor; CI also retains native unit coverage on Node 20.

The integration suite downloads a matching VS Code test runtime on its first run.
Set `VSCODE_VERSION=1.85.0` to test the minimum editor, or `stable` for the latest.
On headless Linux, use `xvfb-run -a pnpm run test:integration`. The test harness
uses Mocha 10 inside older editor hosts and Mocha 12 where its Node engine is
supported; build-tool Node is not the editor-host Node.

After packaging, `xvfb-run -a pnpm run test:vsix` installs the VSIX into a
temporary isolated profile and checks activation and commands from the installed
artifact. CI runs both integration and packaged smoke on the minimum and stable
editors. No publishing or signing credentials are needed for these checks.

## Build

```bash
pnpm run compile
pnpm run package
```

## License

[MIT](LICENSE)
