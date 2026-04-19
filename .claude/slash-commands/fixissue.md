---
summary: Fix a bug or failing test end-to-end.
read_when:
  - Fixing a bug or failing CI check
---

# /fixissue

Purpose: fix it properly, with a test, committed and pushed.

Steps:
1. Read the issue or failing test output carefully — understand root cause before touching code
2. Read all files involved before editing
3. Fix the root cause (not the symptom)
4. Add a regression test that would have caught this
5. Run `pnpm test` — all tests must pass
6. Run `pnpm typecheck` — no TypeScript errors
7. Commit with message: `fix(<scope>): <what was broken and why>`
8. If there's a GitHub issue: comment with what changed and close it

If the issue URL/number isn't provided, ask before the comment/close step.
