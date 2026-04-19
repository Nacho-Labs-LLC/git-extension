---
summary: Package current state for the next agent or session to resume.
read_when:
  - Ending a work session
  - Handing off to another agent
---

# /handoff

Purpose: leave clear breadcrumbs so the next agent (or future you) can resume without guessing.

Include (in order):
1. **Scope/status**: what task you were on, what's done, what's pending, any blockers
2. **Working tree**: `git status -sb` summary — uncommitted changes, staged files
3. **Branch**: current branch name, any PRs open
4. **Task file state**: confirm `.agents/tasks/<T-id>-*.md` has the correct `status` set
5. **Tests**: did `pnpm test` pass? Last known state.
6. **Next steps**: ordered bullets the next agent should do first
7. **Gotchas**: anything non-obvious — flaky areas, unresolved decisions, known edge cases

Output: concise bullet list.
