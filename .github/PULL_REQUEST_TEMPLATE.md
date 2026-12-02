## Change

Describe the user-facing outcome and link the related issue.

## Verification

List commands run, results and any checks that need a reviewer’s environment.

- [ ] `pnpm run verify:all`
- [ ] For HTTP changes, run `pnpm run openapi:export && pnpm run openapi:check` and review the snapshot diff.
- [ ] Verify affected callers with `pnpm run check:contract -- --strict` in the frontend.
