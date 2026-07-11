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

The integration suite downloads a matching VS Code test runtime on its first run.

## Build

```bash
pnpm run compile
pnpm run package
```

## License

[MIT](LICENSE)
