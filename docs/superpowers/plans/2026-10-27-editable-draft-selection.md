# Editable draft selection plan

1. Update reducer tests for pending selections, reselection, duplicate ownership, Ready locking (including late Ready), timeout, and no double commit.
2. Add draft lock state and implement selection/commit rules in the pure reducer.
3. Update panel and screen tests for editable choices, locked controls, and the pending hand preview; wire lock state through the screen.
4. Update session documentation and tests, run focused checks, then the full test suite, typecheck, lint, and diff checks. Report unrelated existing failures without expanding scope.
