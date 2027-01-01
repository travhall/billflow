# BillFlow

Personal bill/payment tracking app. Solo-developer, single-user, no
authentication by design — runs locally on the owner's machine.

## Stack

- Frontend: React 19 + Vite, `client/src/`
- Backend: Express 5, `server/`
- Database: PostgreSQL (Neon, managed) via Drizzle ORM, schema in `shared/schema.ts`
- Shared types/contract: `shared/routes.ts` (Zod-validated API contract), `shared/schema.ts`
- Package manager: **pnpm** (not npm/yarn — see `pnpm-lock.yaml`, `pnpm-workspace.yaml`)

## Commands

- `pnpm dev` — start dev server (tsx + Vite HMR) on port 5000 (or `$PORT`)
- `pnpm check` — TypeScript typecheck (`tsc`, no emit)
- `pnpm build` — production build (Vite for client, esbuild for server) to `dist/`
- `pnpm start` — run the production build
- `pnpm db:push` — push schema changes to the database (via `drizzle-kit push` — no versioned migrations, see Maintenance note below)
- `pnpm test` — run the test suite (Vitest, if `plans/019-add-test-harness-and-ci.md` has been applied)

## Path aliases

- `@/*` → `client/src/*`
- `@shared/*` → `shared/*`

## Required environment variables (`.env`, git-ignored)

- `DATABASE_URL` — Postgres connection string (Neon)
- `PORT` — server port, defaults to 5000
- `NODE_ENV` — `development` or `production`

## Architecture

- `server/routes.ts` — HTTP route handlers.
- `server/storage.ts` — data access layer (`DatabaseStorage` implementing `IStorage`).
- `server/db.ts` — Drizzle/pg connection setup.
- `shared/schema.ts` — Drizzle table definitions + Zod schemas (`bills`, `payments`, `categoryBudgets`).
- `shared/routes.ts` — typed API contract (`api.bills.*`, `api.payments.*`) consumed by `client/src/hooks/use-bills.ts`/`use-payments.ts`. Not all endpoints are covered by this contract yet (budgets, `/reset`, `/revert`) — see `plans/014-unify-api-contract.md`.
- `client/src/hooks/` — TanStack Query hooks, one per resource.
- `client/src/pages/` — route-level components (summary at `/`, year, history, analytics). `/upcoming` and `/calendar` redirect to `/year`. `Layout` (header, shared dialogs) wraps the router in `App.tsx`; pages return content only.
- `client/src/components/` — shared UI; `components/ui/` is vendored shadcn/ui, not hand-maintained.
- `client/src/lib/year-model.ts` — the single source of month rows and their state (`paid`, `overdue`, `dueSoon`, `toPay`, `expected`) for both Summary and Year. A payment belongs to the month it's due; months without a payment row get projected rows, which are always `expected`. `client/src/lib/bill-status.ts` now only supplies `DUE_SOON_DAYS` to it (`getBillCycleStatus` is left from the old dashboard and has no callers in the app).
- Theme ("Signal"): tokens in `client/src/index.css`. `primary` (lime) is a fill or outline, never text; lime-colored text uses `mark`. `due` (amber) means overdue only.

## Data model

- `bills`: recurring payment definitions (name, category, amount, frequency, due day/month, auto-pay, reminder settings). `archived` (boolean) soft-deletes a bill — "Delete" in the UI archives rather than destroys, preserving its payment history for History/Analytics. Archiving also removes that bill's not-yet-paid payment, if any.
  `endedAt` (nullable timestamp) marks a bill *ended* rather than deleted: "This is the final payment" in the Mark as Paid dialog (`recordFinalPayment`, `POST /api/bills/:id/final-payment`) marks the payment paid, queues no next cycle, drops other unpaid rows, and sets `archived = true` + `endedAt` = paid date in one transaction. Ended bills get an "Ended" badge in History and an "Ended Bills" section in Analytics, where `reopenBill` (`POST /api/bills/:id/reopen`) can undo it. Deleted bills (archived, no `endedAt`) can't be reopened.
- `payments`: individual payment records per billing cycle, linked to a bill. When a payment is marked paid, the next cycle's payment is created automatically (`resetPayment` in `server/storage.ts`) — a bill's current-cycle paid record and its next unpaid one typically coexist.
  `createBill` queues the bill's first pending payment, so a bill always has a payment row; `processAutoPay` also backfills one for any Auto Pay bill that has none (older bills) before its overdue sweep.
- `categoryBudgets`: optional monthly spending limit per category.
- Reverting a paid payment back to pending (`revertPayment`) is blocked server-side for bills with Auto Pay on — Auto Pay would otherwise immediately re-claim it as overdue on the next request, silently undoing the revert. Turn off Auto Pay on the bill first.

## Calendar days and safe writes

- Due and paid dates are calendar days read from a timestamp's UTC date. Server
  date math must go through `toCalendarDay`/`fromCalendarDay` in
  `shared/date-utils.ts`; local getters on a stored value are a day early on a
  US machine. Pass `bill.dueDay` to `getNextCycleDueDate` so short months don't
  drift it.
- A bill has one payment per month. Pay a cycle with no row through
  `POST /api/payments/record` (safe to retry), not by creating then resetting.
- Deleting a single payment, or an archived bill with its payments
  (`DELETE /api/bills/:id/permanent`), is permanent; both live in the bill sheet,
  which History opens from a bill's name.

## Backups

Nightly `pg_dump` of the Neon database to Cloudflare R2 via
`script/backup-db.sh`, run by a macOS LaunchAgent (not part of this repo).

## Deployment

Optionally deployed to [Render](https://render.com) (`render.yaml` at
repo root, free tier) for access away from the local machine. Render
runs the same build as local production mode, started with
`node dist/index.cjs` directly (skips pnpm's startup cost) — no code
differences between local and deployed. Protected by HTTP Basic
Auth (`BASIC_AUTH_USER`/`BASIC_AUTH_PASS` env vars, unset locally by
default) since the deployed instance has a public URL and this app has
no other authentication. Free-tier services sleep after 15 minutes idle;
the first request after a sleep period takes 30-60s to wake — expected
behavior, not a bug. `GET /healthz` (no auth, no database) is there for an
uptime monitor to ping so the service stays awake. The server listens before
its startup database work finishes; only `/api` waits for it
(`server/startup.ts`).

## Conventions

- Money amounts are stored as Postgres `numeric` (returned as strings by
  Drizzle) to avoid float precision issues — don't cast to `Number` and
  sum with `+` for aggregation; see `client/src/lib/money.ts` if
  `plans/006-cents-safe-money-summation.md` has been applied.
- Commit messages: imperative, capitalized sentences (e.g. "Add spending
  trend analysis and budget limits"), no enforced conventional-commit
  prefix.
