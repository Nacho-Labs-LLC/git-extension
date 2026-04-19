---
description: Implement a task from the .agents/tasks board
argument-hint: "<task-id> e.g. T-004"
---

Implement task `$ARGUMENTS` from `.agents/tasks/`.

## Steps

1. **Read the task file** at `.agents/tasks/<id>-*.md`
2. **Check dependencies** listed in `depends_on` — confirm they are `status: done` before proceeding
3. **Read all files you will touch** before editing anything
4. **Implement** following the task's Implementation Plan exactly
5. **Verify all Acceptance Criteria** pass — run tests if applicable (`pnpm test`)
6. **Update the task file**: set `status: done`, set `branch` to current branch
7. **Do not** add features beyond the task spec

## Rules

- No file > 300 lines — split if needed
- No function > 50 lines — extract helpers
- TypeScript strict mode — no `any`
- All tests must pass before marking done
- Use `execFile` (never `exec`) for subprocess calls

## Output

Summarize: what files were created/modified, which acceptance criteria were verified, and any deviations from the plan (explain why).
