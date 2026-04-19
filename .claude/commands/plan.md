---
description: Plan the implementation approach for a task before writing code
argument-hint: "<task-id> e.g. T-012"
---

Plan implementation for task `$ARGUMENTS`.

## Steps

1. Read the task file at `.agents/tasks/<id>-*.md`
2. Read all files the task will touch (or files it depends on if they exist)
3. Research any unfamiliar APIs needed (VS Code Extension API, git CLI flags, etc.)
4. Identify risks or ambiguities in the task spec
5. Propose a concrete implementation approach:
   - Which files to create/modify
   - Key data structures and interfaces
   - Any deviations from the task's Implementation Plan (with rationale)
6. Flag any acceptance criteria that seem under-specified

## Output

**Approach** — 3-5 bullet summary of the implementation  
**Files** — list of files to create/modify  
**Risks** — anything uncertain or potentially blocking  
**Ready to implement?** — yes / no (with blockers if no)

Do NOT write any code during planning. Planning only.
