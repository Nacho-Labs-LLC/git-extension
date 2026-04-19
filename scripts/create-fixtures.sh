#!/usr/bin/env bash
# Creates (or recreates) the fixtures/repo bare git repository used by
# data-layer unit tests.
#
# Run from the project root:  bash scripts/create-fixtures.sh
# The resulting fixtures/repo directory is committed to the repo so CI never
# needs network access to recreate it.

set -euo pipefail

FIXTURE_DIR="fixtures/_repo_work"
BARE_DIR="fixtures/repo.git"

echo "==> Removing old fixtures if present…"
rm -rf "$FIXTURE_DIR" "$BARE_DIR"
mkdir -p "$FIXTURE_DIR"

echo "==> Initialising git repo…"
git -C "$FIXTURE_DIR" init

# Use a deterministic author so snapshot tests remain stable across machines.
GIT_AUTHOR_NAME="Fixture Author"
GIT_AUTHOR_EMAIL="fixture@example.com"
GIT_COMMITTER_NAME="Fixture Author"
GIT_COMMITTER_EMAIL="fixture@example.com"
export GIT_AUTHOR_NAME GIT_AUTHOR_EMAIL GIT_COMMITTER_NAME GIT_COMMITTER_EMAIL
# Pin dates so hashes are reproducible
export GIT_AUTHOR_DATE="2024-01-01T00:00:00Z"
export GIT_COMMITTER_DATE="2024-01-01T00:00:00Z"

commit() {
  local msg="$1"
  shift
  git -C "$FIXTURE_DIR" add -A
  GIT_AUTHOR_DATE="$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
  GIT_COMMITTER_DATE="$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
  git -C "$FIXTURE_DIR" commit -m "$msg" "$@"
}

# ── Commit 1: initial files ───────────────────────────────────────────────────
cat > "$FIXTURE_DIR/README.md" <<'MD'
# fixture-repo
Tiny git repository used as a test fixture for the git-extension data layer.
MD
mkdir -p "$FIXTURE_DIR/src"
cat > "$FIXTURE_DIR/src/hello.ts" <<'TS'
export function hello(name: string): string {
  return `Hello, ${name}!`;
}
TS
commit "chore: initial commit"

# ── Commit 2: add a second source file ───────────────────────────────────────
cat > "$FIXTURE_DIR/src/math.ts" <<'TS'
export function add(a: number, b: number): number {
  return a + b;
}
TS
commit "feat: add math utilities"

# ── Commit 3: modify hello.ts ─────────────────────────────────────────────────
cat > "$FIXTURE_DIR/src/hello.ts" <<'TS'
export function hello(name: string): string {
  return `Hello, ${name}! Welcome.`;
}

export function goodbye(name: string): string {
  return `Goodbye, ${name}.`;
}
TS
commit "feat: add goodbye function"

# ── Commit 4: add a file that will later be renamed ───────────────────────────
cat > "$FIXTURE_DIR/src/utils.ts" <<'TS'
export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
TS
commit "feat: add utils (will be renamed)"

# ── Commit 5: rename utils.ts → helpers.ts ────────────────────────────────────
git -C "$FIXTURE_DIR" mv src/utils.ts src/helpers.ts
commit "refactor: rename utils.ts to helpers.ts"

# ── Commit 6: modify helpers.ts post-rename ───────────────────────────────────
cat >> "$FIXTURE_DIR/src/helpers.ts" <<'TS'

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
TS
commit "feat: add lerp to helpers"

# ── Commit 7: add a binary-ish file (empty PNG placeholder) ──────────────────
mkdir -p "$FIXTURE_DIR/assets"
printf '\x89PNG\r\n\x1a\n' > "$FIXTURE_DIR/assets/icon.png"
commit "chore: add placeholder icon"

# ── Commit 8: delete a file ───────────────────────────────────────────────────
git -C "$FIXTURE_DIR" rm src/math.ts
commit "refactor: remove math.ts (moved inline)"

echo ""
echo "==> Cloning to bare repo at $BARE_DIR…"
git clone --bare "$FIXTURE_DIR" "$BARE_DIR"
rm -rf "$FIXTURE_DIR"

echo ""
echo "==> $BARE_DIR created with $(git -C "$BARE_DIR" rev-list --count HEAD) commits."
git -C "$BARE_DIR" log --oneline
