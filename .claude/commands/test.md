---
description: Run tests and report results
argument-hint: "[test pattern]"
---

Run the test suite${ '$ARGUMENTS' ? ' filtering for: `$ARGUMENTS`' : '' }.

## Steps

1. Run `pnpm test` (or `pnpm test -- --grep "$ARGUMENTS"` if a pattern is given)
2. Report: total tests, passing, failing
3. For any failures: show the test name, expected vs actual, and the relevant source line
4. If TypeScript errors exist, show them (run `pnpm typecheck` separately)
5. Suggest fixes for any failures — do not auto-fix without confirmation

## Pass Criteria

- All tests pass
- No TypeScript errors (`pnpm typecheck` exits 0)
- No linter warnings (if lint is configured)
