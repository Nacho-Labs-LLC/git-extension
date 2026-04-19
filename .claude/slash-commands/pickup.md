---
summary: Rehydrate context when starting work on a task.
read_when:
  - Starting a new session on this project
  - Picking up a task after a break
---

# /pickup

Purpose: get oriented quickly before writing any code.

Steps:
1. Read `CLAUDE.md` for project context
2. Run `git status -sb` — check working tree state and current branch
3. Run `git log --oneline -10` — see recent commits
4. List in-progress tasks: check `.agents/tasks/` for any with `status: in_progress`
5. Read the relevant task file(s) to understand what's being worked on
6. Check if deps are done: for any `depends_on` entries, verify those tasks are `status: done`
7. Plan next 2-3 actions as bullets and execute

Output: concise bullet summary of current state and first actions.
