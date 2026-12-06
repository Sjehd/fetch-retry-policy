# Contributing

- Open an issue before proposing a substantial API or policy change.
- Keep the runtime dependency-free unless a dependency is clearly justified.
- Add deterministic tests; tests must not depend on external network services.
- Run `npm test` and `npm run check`.
- Be especially careful with retry safety: never silently enable retries for non-idempotent methods.

Bug reports should include the Node.js version, a minimal reproduction, and the observed request method/status. Never include credentials or private request data.
