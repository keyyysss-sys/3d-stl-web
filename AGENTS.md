<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## This project

- Read [STATUS](docs/STATUS.md) for what works and what does not, [ARCHITECTURE](docs/ARCHITECTURE.md) for the rules the code keeps, and [DESIGN](docs/DESIGN.md) before changing a page or its words.
- [RUNBOOK](docs/RUNBOOK.md#tests) has the test commands. They need Postgres and OrcaSlicer on the machine. Where Postgres is installed but stopped, `pg_ctlcluster 16 main start` starts it.
- Never put a live Stripe key in a test. `npm run e2e` pretends to pay, and [INTEGRATIONS](docs/INTEGRATIONS.md#walk-through-it-in-test-mode) says how to try Stripe's test mode.
